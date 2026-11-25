import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import { nameServerFilter, nameMatches } from '@/services/accessSearch'
import {
  PILATES_SLOTS,
  SLOT_BY_ID,
  slotCorrente,
  nivelFalta,
  ehNaoSocio,
  FALTAS_PERDA,
} from '@/services/pilates'
import { submitAdhesionRequest } from '@/services/adhesions'
import type {
  MatriculaStatus,
  PilatesMatricula,
  PilatesPresenca,
  PilatesEspera,
  StatusInteressado,
} from '@/services/pilates'
import type { AdimplenciaStatus } from '@/services/legalCases'
import { batchGetMemberAdimplencia } from '@/services/legalCases'

/** Mês corrente no fuso local (AAAA-MM). */
export function mesCorrente(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** Data local AAAA-MM-DD. */
export function dataLocal(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
}

/** Dia da semana 1..5 (seg..sex); 0/6 = fim de semana. */
export function diaSemana(date = new Date()): number {
  const d = date.getDay()
  return d >= 1 && d <= 5 ? d : 0
}

/** Lista de matrículas ativas + histórico recente (para contagem de faltas). */
export async function listMatriculas(): Promise<PilatesMatricula[]> {
  try {
    const list = await pb.collection('pilates_matriculas').getFullList({
      filter: "status = 'ativo'",
      sort: 'dia_semana,slot,member_nome',
      requestKey: null,
    })
    return list as unknown as PilatesMatricula[]
  } catch (err) {
    console.warn('[pilates] Erro ao listar matrículas:', err)
    return []
  }
}

/** Lista de espera aguardando vaga, por dia/horário. */
export async function listEspera(): Promise<PilatesEspera[]> {
  try {
    const list = await pb.collection('pilates_espera').getFullList({
      filter: "status = 'aguardando'",
      sort: 'created',
      requestKey: null,
    })
    return list as unknown as PilatesEspera[]
  } catch (err) {
    console.warn('[pilates] Erro ao listar lista de espera:', err)
    return []
  }
}

/**
 * Presenças do mês corrente, derivadas de DUAS fontes:
 * (a) pilates_presencas (registro local, gerado automaticamente pela entrada
 *     no /acesso com destino Pilates via hook, ou falta marcada manualmente);
 * (b) fallback: access_logs com código de destino Pilates (caso o hook não rode).
 */
export async function listPresencasDoMes(): Promise<PilatesPresenca[]> {
  const mes = mesCorrente()
  const inicio = `${mes}-01`
  const fim = `${mes}-31`
  const out: PilatesPresenca[] = []
  try {
    const list = await pb.collection('pilates_presencas').getFullList({
      filter: `data >= '${inicio}' && data <= '${fim}'`,
      sort: '-data,-hora',
      requestKey: null,
    })
    out.push(...(list as unknown as PilatesPresenca[]))
  } catch (err) {
    console.warn('[pilates] Erro ao listar presenças:', err)
  }
  // Fallback access_logs (destino Pilates gravado em access_logs.codigo)
  try {
    const destFilter = await filtroDestinoPilates()
    if (destFilter) {
      const logs = await pb.collection('access_logs').getFullList({
        filter: `${destFilter} && dataEntrada >= '${inicio} 00:00:00' && dataEntrada <= '${fim} 23:59:59'`,
        sort: '-dataEntrada,-horaEntrada',
        requestKey: null,
      })
      for (const log of logs as unknown as Array<{
        id: string
        cpf?: string
        nome?: string
        dataEntrada?: string
        horaEntrada?: string
      }>) {
        const data = (log.dataEntrada || '').slice(0, 10)
        if (!data) continue
        if (out.some((p) => p.access_log === log.id)) continue
        // Presença derivada sem matrícula vinculada: procura matrícula ativa do CPF no slot da hora
        const slot = slotCorrente(log.horaEntrada)
        out.push({
          id: `log-${log.id}`,
          matricula: '',
          data,
          slot: slot?.id || '',
          origem: 'acesso',
          access_log: log.id,
          hora: log.horaEntrada || '',
          created: '',
          member_cpf: log.cpf || '',
          member_nome: log.nome || '',
        })
      }
    }
  } catch (err) {
    console.warn('[pilates] Erro no fallback de presenças via access_logs:', err)
  }
  return out
}

/** Filtro access_logs para destino Pilates (código 'PILATES' ou descrição Pilates). */
async function filtroDestinoPilates(): Promise<string> {
  try {
    const dests = await pb.collection('access_destinations').getFullList({
      filter: "codigo ~ 'PILATES' || descricao ~ 'Pilates'",
      requestKey: null,
    })
    const codigos = (dests as unknown as Array<{ codigo: string }>).map((d) => d.codigo)
    if (codigos.length > 0) {
      return `codigo IN (${codigos.map((c) => `'${c.replace(/'/g, "\\'")}'`).join(',')})`
    }
  } catch {
    /* coleção pode estar vazia */
  }
  return "(codigo = 'PILATES' || codigo ~ 'pilates' || codigo ~ 'Pilates')"
}

/**
 * Contagem de faltas/presenças de UM mês de referência (AAAA-MM) por matrícula:
 * para cada dia de aula (2ª-6ª) do mês, a matrícula sem presença registrada
 * naquele dia/horário conta 1 falta. Presenças consideram pilates_presencas E
 * access_logs (destino Pilates). Faltas antes da matrícula não contam (created
 * da matrícula é o início da contagem).
 * Regras por data:
 * - data futura: nada é contado;
 * - data corrente: falta automática só quando o horário da aula já terminou;
 * - data passada: a falta automática já conta normalmente (permite recortes
 *   retroativos, inclusive de meses anteriores ao corrente).
 */
export function contarFaltas(
  matricula: PilatesMatricula,
  presencas: PilatesPresenca[],
  ref = new Date(),
): { faltas: number; presencas: number } {
  const mes = mesCorrente(ref)
  const y = Number(mes.slice(0, 4))
  const m = Number(mes.slice(5, 7))
  const hojeISO = dataLocal()
  const agoraMin = new Date().getHours() * 60 + new Date().getMinutes()
  const diasNoMes = new Date(y, m, 0).getDate()
  const ultimoDia = mes === mesCorrente() ? new Date().getDate() : diasNoMes
  let faltas = 0
  let qtPresencas = 0
  for (let d = 1; d <= ultimoDia; d++) {
    const data = new Date(y, m - 1, d)
    const dow = data.getDay()
    if (dow < 1 || dow > 5) continue
    if (dow !== matricula.dia_semana) continue
    const iso = dataLocal(data)
    // Presença do aluno no dia (por matrícula OU pelo CPF — presença derivada
    // de access_logs pode não ter a matrícula vinculada)
    const registros = presencas.filter(
      (p) =>
        p.data === iso &&
        (p.matricula === matricula.id ||
          (p.member_cpf && matricula.member_cpf && p.member_cpf === matricula.member_cpf)),
    )
    const faltaManual = registros.some((p) => p.origem === 'falta_manual')
    // Presença real apenas por acesso (🎫) ou marcação manual (🖊️) — toda
    // origem de falta ('falta_manual' E 'falta_auto') conta como FALTA.
    const temPresenca = registros.some((p) => p.origem === 'acesso' || p.origem === 'manual')
    if (temPresenca) {
      qtPresencas++
      continue
    }
    if (faltaManual) {
      faltas++
      continue
    }
    // Falta automática: dia de aula já decorrido sem entrada no /acesso.
    // No dia corrente só conta quando o horário da aula já terminou.
    if (iso === hojeISO) {
      const fim = SLOT_BY_ID[matricula.slot]?.fim || ''
      const [fh, fm] = fim.split(':').map(Number)
      if (!(Number.isFinite(fh) && Number.isFinite(fm)) || agoraMin <= fh * 60 + fm) continue
    }
    // Faltas só contam a partir da matrícula no horário
    const created = (matricula.created || '').slice(0, 10)
    if (created && iso < created) continue
    faltas++
  }
  return { faltas, presencas: qtPresencas }
}

/** Lista presenças/faltas manuais do mês de referência (contém fontes acessos). */
export async function listPresencasDoMesRef(mes: string): Promise<PilatesPresenca[]> {
  const inicio = `${mes}-01`
  const fim = `${mes}-31`
  const out: PilatesPresenca[] = []
  try {
    const list = await pb.collection('pilates_presencas').getFullList({
      filter: `data >= '${inicio}' && data <= '${fim}'`,
      sort: '-data,-hora',
      requestKey: null,
    })
    out.push(...(list as unknown as PilatesPresenca[]))
  } catch (err) {
    console.warn('[pilates] Erro ao listar presenças do mês:', err)
  }
  // Fallback access_logs (destino Pilates gravado em access_logs.codigo)
  try {
    const destFilter = await filtroDestinoPilates()
    if (destFilter) {
      const logs = await pb.collection('access_logs').getFullList({
        filter: `${destFilter} && dataEntrada >= '${inicio} 00:00:00' && dataEntrada <= '${fim} 23:59:59'`,
        sort: '-dataEntrada,-horaEntrada',
        requestKey: null,
      })
      for (const log of logs as unknown as Array<{
        id: string
        cpf?: string
        nome?: string
        dataEntrada?: string
        horaEntrada?: string
      }>) {
        const data = (log.dataEntrada || '').slice(0, 10)
        if (!data) continue
        if (out.some((p) => p.access_log === log.id)) continue
        const slot = slotCorrente(log.horaEntrada)
        out.push({
          id: `log-${log.id}`,
          matricula: '',
          data,
          slot: slot?.id || '',
          origem: 'acesso',
          access_log: log.id,
          hora: log.horaEntrada || '',
          created: '',
          member_cpf: log.cpf || '',
          member_nome: log.nome || '',
        })
      }
    }
  } catch (err) {
    console.warn('[pilates] Erro no fallback de presenças via access_logs:', err)
  }
  return out
}

/** Access_logs de DESTINO Pilates (código/descrição) do dia — fonte real do 🎫. */
export async function listLogsAcessoPilatesDoDia(data: string): Promise<
  Array<{
    id: string
    cpf: string
    nome: string
    horaEntrada: string
  }>
> {
  try {
    const destFilter = await filtroDestinoPilates()
    if (!destFilter) return []
    const logs = await pb.collection('access_logs').getFullList({
      filter: `${destFilter} && dataEntrada >= '${data} 00:00:00' && dataEntrada <= '${data} 23:59:59'`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    return (
      logs as unknown as Array<{
        id: string
        cpf?: string
        nome?: string
        dataEntrada?: string
        horaEntrada?: string
      }>
    ).map((log) => ({
      id: log.id,
      cpf: log.cpf || '',
      nome: log.nome || '',
      horaEntrada: log.horaEntrada || '',
    }))
  } catch (err) {
    console.warn('[pilates] Erro ao listar acessos com destino Pilates:', err)
    return []
  }
}

/**
 * Verifica se o sócio (member) pode se matricular: apenas membros da tabela
 * members (não excluídos) são aceitos — regra "somente Sócio participa".
 */
export async function buscarSocios(
  termo: string,
): Promise<Array<{ id: string; nome: string; cpf: string; vinculo?: string }>> {
  const clean = termo.trim()
  if (!clean) return []
  const digits = clean.replace(/\D/g, '')
  const isCpf = digits.length >= 5 && !/[a-zA-Z]/.test(clean)
  const cpfNorm = isCpf ? normalizeCpf(clean) || '' : ''
  const scope = cpfNorm ? `cpf = '${cpfNorm}'` : nameServerFilter(clean)
  try {
    const list = await pb.collection('members').getList(1, 20, {
      filter: scope,
      sort: 'nome',
      requestKey: null,
    })
    return (
      list.items as unknown as Array<{ id: string; nome?: string; cpf?: string; vinculo?: string }>
    )
      .filter((m) => cpfNorm || nameMatches(m.nome, clean))
      .map((m) => ({
        id: m.id,
        nome: m.nome || '',
        cpf: m.cpf ? formatCpf(m.cpf) : '',
        vinculo: m.vinculo,
      }))
  } catch (err) {
    console.warn('[pilates] Erro ao buscar sócios:', err)
    return []
  }
}

/**
 * CPFs dos sócios cujo número de matrícula (members.controle) corresponde ao
 * termo informado. Usado pela consulta pontual da tela /pilates.
 */
export async function cpfsPorMatricula(termo: string): Promise<string[]> {
  const dig = (termo || '').replace(/\D/g, '')
  if (!dig) return []
  try {
    const list = await pb.collection('members').getList(1, 50, {
      filter: `controle = ${Number(dig)}`,
      requestKey: null,
    })
    return (list.items as unknown as Array<{ cpf?: string }>)
      .map((m) => normalizeCpf(m.cpf || ''))
      .filter(Boolean)
  } catch (err) {
    console.warn('[pilates] Erro ao buscar matrícula:', err)
    return []
  }
}

/** Adimplência em lote (verde/amarelo/vermelho) reutilizando a lógica de mensalidades. */
export async function adimplenciaPorMember(
  members: Array<{ memberId?: string | null }>,
): Promise<Record<string, AdimplenciaStatus>> {
  const targets = members
    .filter((m) => m.memberId)
    .map((m) => ({
      key: m.memberId as string,
      memberId: m.memberId,
      memberObj: null,
    }))
  try {
    return await batchGetMemberAdimplencia(targets)
  } catch (err) {
    console.warn('[pilates] Erro ao calcular adimplência:', err)
    return {}
  }
}

/**
 * Matricula o sócio no dia/horário. Valida:
 * - member obrigatório (somente sócio);
 * - sem matrícula duplicada ativa no mesmo dia/horário;
 * - turma cheia → erro com listaDeEspera sugerida (o chamador oferece a fila).
 */
export async function matricular(input: {
  memberId: string
  nome: string
  cpf: string
  diaSemana: number
  slot: string
  lotacaoAtual: number
  capacidade: number
}): Promise<{ ok: boolean; cheia?: boolean; matricula?: PilatesMatricula }> {
  const { memberId, nome, cpf, diaSemana, slot, lotacaoAtual, capacidade } = input
  if (!memberId) throw new Error('Somente sócios podem se matricular no Pilates.')
  if (!SLOT_BY_ID[slot]) throw new Error('Horário inválido.')
  if (diaSemana < 1 || diaSemana > 5) throw new Error('Dia inválido (2ª a 6ª-feira).')
  if (lotacaoAtual >= capacidade) {
    return { ok: false, cheia: true }
  }
  const duplicada = await pb.collection('pilates_matriculas').getList(1, 1, {
    filter: `member = '${memberId}' && dia_semana = ${diaSemana} && slot = '${slot}' && status = 'ativo'`,
    requestKey: null,
  })
  if (duplicada.totalItems > 0) {
    throw new Error('Sócio já matriculado neste dia e horário.')
  }
  const created = await pb.collection('pilates_matriculas').create({
    member: memberId,
    member_nome: nome.trim().toUpperCase(),
    member_cpf: normalizeCpf(cpf || ''),
    dia_semana: diaSemana,
    slot,
    status: 'ativo',
    faltas_mes: 0,
    faltas_mes_ref: mesCorrente(),
  })
  return { ok: true, matricula: created as unknown as PilatesMatricula }
}

/**
 * Entrar na lista de espera do horário.
 * Aceita sócio (memberId preenchido — contato puxado do cadastro como antes) e
 * pretendente NÃO sócio (sem member: nome, CPF, telefone, e-mail e status do
 * interessado ficam no próprio registro).
 */
export async function entrarListaEspera(input: {
  memberId?: string
  nome: string
  cpf: string
  diaSemana: number
  slot: string
  telefone?: string
  email?: string
  statusInteressado?: StatusInteressado
}): Promise<PilatesEspera> {
  if (!SLOT_BY_ID[input.slot]) throw new Error('Horário inválido.')
  if (input.diaSemana < 1 || input.diaSemana > 5) throw new Error('Dia inválido (2ª a 6ª-feira).')
  const cpfNorm = normalizeCpf(input.cpf || '')
  if (!cpfNorm) throw new Error('CPF do pretendente é obrigatório.')
  const socio = Boolean(input.memberId)

  // Duplicidade: mesmo CPF (sócio OU não sócio) já aguardando neste dia/horário.
  const existente = await pb.collection('pilates_espera').getList(1, 1, {
    filter: `member_cpf = '${cpfNorm}' && dia_semana = ${input.diaSemana} && slot = '${input.slot}' && status = 'aguardando'`,
    requestKey: null,
  })
  if (existente.totalItems > 0) {
    throw new Error('Pretendente já está na lista de espera deste horário.')
  }

  const created = await pb.collection('pilates_espera').create({
    member: input.memberId || '',
    member_nome: input.nome.trim().toUpperCase(),
    member_cpf: cpfNorm,
    dia_semana: input.diaSemana,
    slot: input.slot,
    status: 'aguardando',
    telefone: socio ? '' : (input.telefone || '').trim(),
    email: socio ? '' : (input.email || '').trim(),
    status_interessado: socio ? 'nao_associado' : input.statusInteressado || 'nao_associado',
  })
  return created as unknown as PilatesEspera
}

/**
 * Edita os dados do pretendente na fila (sócio OU não sócio): contato e status
 * do interessado. Campos de dia/horário/matriculador não mudam por aqui.
 */
export async function editarPretendente(
  esperaId: string,
  dados: {
    telefone?: string
    email?: string
    statusInteressado?: StatusInteressado
  },
): Promise<void> {
  const patch: Record<string, unknown> = {}
  if (dados.telefone !== undefined) patch.telefone = dados.telefone.trim()
  if (dados.email !== undefined) patch.email = dados.email.trim()
  if (dados.statusInteressado) patch.status_interessado = dados.statusInteressado
  if (Object.keys(patch).length === 0) return
  await pb.collection('pilates_espera').update(esperaId, patch)
}

export interface ResultadoPromocao {
  ok: boolean
  /** NÃO sócio: pedido de adesão encaminhado em vez de matrícula direta. */
  adesaoEncaminhada?: boolean
  adesaoId?: string
  /** Preenchido quando ok = false (ex.: turma cheia). */
  erro?: string
}

/**
 * Promove um pretendente da fila de espera quando a vaga abre.
 * - SÓCIO: matricula direto no dia/horário (comportamento atual).
 * - NÃO SÓCIO: NÃO é matriculado — encaminha para pedido de adesão
 *   (adhesion_requests, modo 'adesao') e mantém a posição na fila; ele só
 *   inicia o pilates após a adesão ser aprovada e a matrícula ser feita.
 */
export async function promoverDaEspera(
  espera: PilatesEspera,
  lotacaoAtual: number,
  capacidade: number,
): Promise<ResultadoPromocao> {
  if (ehNaoSocio(espera)) {
    // Não sócio: a vaga não é ocupada ainda — apenas inicia o pedido de adesão
    const existente = await pb.collection('adhesion_requests').getList(1, 1, {
      filter: `cpf = '${espera.member_cpf}' && modo = 'adesao'`,
      sort: '-created',
      requestKey: null,
    })
    if (existente.totalItems > 0) {
      // Já há ficha em andamento para este CPF — só marca a intenção na fila
      const jaTem = existente.items[0] as unknown as { id: string }
      return { ok: true, adesaoEncaminhada: true, adesaoId: jaTem.id }
    }
    const ficha = await submitAdhesionRequest({
      modo: 'adesao',
      nome: espera.member_nome || '',
      cpf: espera.member_cpf,
      telefone: espera.telefone || '',
      email: espera.email || '',
      dependentes: [],
      declaracao_maior_70: false,
      declaracao_estatuto: true,
    })
    return { ok: true, adesaoEncaminhada: true, adesaoId: ficha.id }
  }

  // Sócio: matrícula direta, exigindo vaga real
  if (lotacaoAtual >= capacidade) {
    return { ok: false, erro: 'Não há vaga neste dia/horário.' }
  }
  const res = await matricular({
    memberId: espera.member,
    nome: espera.member_nome,
    cpf: espera.member_cpf,
    diaSemana: espera.dia_semana,
    slot: espera.slot,
    lotacaoAtual,
    capacidade,
  })
  if (res.ok) {
    await pb.collection('pilates_espera').update(espera.id, { status: 'promovido' })
    return { ok: true }
  }
  return { ok: false, erro: 'Não foi possível matricular o sócio.' }
}

/** Promove o próximo (1º) da fila de espera quando a vaga abre. */
export async function promoverProximoDaEspera(
  diaSemana: number,
  slot: string,
  lotacaoAtual: number,
  capacidade: number,
): Promise<PilatesEspera | null> {
  if (lotacaoAtual >= capacidade) return null
  const fila = await pb.collection('pilates_espera').getList(1, 1, {
    filter: `dia_semana = ${diaSemana} && slot = '${slot}' && status = 'aguardando'`,
    sort: 'created',
    requestKey: null,
  })
  const proximo = fila.items[0] as unknown as PilatesEspera | undefined
  if (!proximo) return null
  const r = await promoverDaEspera(proximo, lotacaoAtual, capacidade)
  return r.ok ? proximo : null
}

/** Remove um sócio da lista de espera (status = desistente; sai da fila). */
export async function removerDaEspera(esperaId: string): Promise<void> {
  await pb.collection('pilates_espera').update(esperaId, { status: 'desistente' })
}

/** Dados de contato (telefone/e-mail) do cadastro de um pretendente associado, por CPF. */
export async function contatoPorCpf(
  cpfs: string[],
): Promise<Record<string, { telefone: string; email: string }>> {
  const unicos = [...new Set(cpfs.map(normalizeCpf).filter(Boolean))]
  const out: Record<string, { telefone: string; email: string }> = {}
  for (const cpf of unicos) {
    try {
      const list = await pb.collection('members').getList(1, 1, {
        filter: `cpf = '${cpf}'`,
        requestKey: null,
      })
      const m = list.items[0] as unknown as { telefone?: string; email?: string } | undefined
      if (m) {
        out[cpf] = { telefone: m.telefone || '', email: m.email || '' }
      }
    } catch (err) {
      console.warn('[pilates] Erro ao buscar contato por CPF:', err)
    }
  }
  return out
}

/**
 * Marca a perda do horário (>4 faltas) ou libera a vaga (desistência):
 * matrícula sai do quadro ativo e o próximo da lista de espera é promovido.
 */
export async function liberarVaga(
  matricula: PilatesMatricula,
  motivo: 'perdeu' | 'inativo',
  contexto: { lotacaoAtual: number; capacidade: number },
): Promise<void> {
  await pb.collection('pilates_matriculas').update(matricula.id, {
    status: motivo,
    data_perda: motivo === 'perdeu' ? dataLocal() : '',
  })
  try {
    await promoverProximoDaEspera(
      matricula.dia_semana,
      matricula.slot,
      Math.max(0, contexto.lotacaoAtual - 1),
      contexto.capacidade,
    )
  } catch (err) {
    console.warn('[pilates] Falha ao promover lista de espera:', err)
  }
}

/** Remove matrícula (desistência) liberando vaga para a fila. */
export async function desistir(
  matricula: PilatesMatricula,
  lotacaoAtual: number,
  capacidade: number,
) {
  return liberarVaga(matricula, 'inativo', { lotacaoAtual, capacidade })
}

/** Aplica perda por faltas quando a matrícula passa do limite mensal. */
export async function aplicarPerdaPorFaltas(
  matricula: PilatesMatricula,
  faltas: number,
  lotacaoAtual: number,
  capacidade: number,
) {
  if (faltas <= FALTAS_PERDA) return false
  const ativa = await pb.collection('pilates_matriculas').getOne(matricula.id)
  if ((ativa as unknown as PilatesMatricula).status !== 'ativo') return false
  await liberarVaga(matricula, 'perdeu', { lotacaoAtual, capacidade })
  return true
}

/** Presença confirmada manualmente (ou falta manual quando origem='falta_manual'). */
export async function registrarPresencaManual(input: {
  matricula: PilatesMatricula
  data: string
  origem: 'manual' | 'falta_manual'
}): Promise<void> {
  await pb.collection('pilates_presencas').create({
    matricula: input.matricula.id,
    data: input.data,
    slot: input.matricula.slot,
    origem: input.origem,
    access_log: '',
    hora: new Date().toTimeString().slice(0, 5),
  })
}

/** Remove o registro de presença manual (origem 'manual') do aluno na data — desfaz o 🖊️. */
export async function desmarcarPresencaManual(
  matricula: PilatesMatricula,
  data: string,
  presencas: PilatesPresenca[],
): Promise<void> {
  const manuais = presencas.filter(
    (p) =>
      p.data === data &&
      p.origem === 'manual' &&
      (p.matricula === matricula.id ||
        (p.member_cpf && matricula.member_cpf && p.member_cpf === matricula.member_cpf)),
  )
  for (const p of manuais) {
    await pb.collection('pilates_presencas').delete(p.id)
  }
}

/** Presença automática ao dar entrada no /acesso com destino Pilates (chamado pelo hook). */
export function presencaDeAcesso(
  horaEntrada: string,
  dataEntrada: string,
  matriculasDoDia: PilatesMatricula[],
): { matricula: PilatesMatricula | null; dentroDaFaixa: boolean } {
  const slot = slotCorrente(horaEntrada)
  if (!slot) return { matricula: null, dentroDaFaixa: false }
  const matricula = matriculasDoDia.find((m) => m.slot === slot.id && m.status === 'ativo') || null
  return { matricula, dentroDaFaixa: true }
}

export type { MatriculaStatus, PilatesMatricula, PilatesPresenca, PilatesEspera }

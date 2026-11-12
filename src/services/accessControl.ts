import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'

export interface AccessDestination {
  id: string
  codigo: string
  descricao: string
  agenda?: boolean
  operador?: string
  dataCadastro?: string
}

export interface AccessLog {
  id: string
  socio?: string | number // '1' = Sócio, '2' = Visitante
  cpf?: string
  nome?: string
  codigo?: string
  dataEntrada?: string
  horaEntrada?: string
  dataSaida?: string
  horaSaida?: string
  operador?: string
  dataCadastro?: string
  foto?: string
  collectionId?: string
  expand?: Record<string, unknown>
}

export interface AccessLogFilters {
  dataEntradaDe?: string
  dataEntradaAte?: string
  nome?: string
}

export interface AccessCandidate {
  source: 'access_log' | 'historico' | 'member' | 'excluido' | 'novo'
  socio: '1' | '2'
  cpf: string
  nome: string
  situacao: string // rótulo para a lista de correspondências
  situacaoTipo: 'dentro' | 'historico' | 'socio' | 'excluido' | 'visitante'
  destino?: string
  destinoCodigo?: string
  openLog?: AccessLog // quando source === 'access_log'
  lastLog?: AccessLog // último registro histórico fechado (source === 'historico')
  photoUrl?: string | null
}

export const SOCIO_LABEL: Record<string, string> = {
  '1': 'Sócio',
  '2': 'Visitante',
}

export function getAccessLogFileUrl(log: AccessLog): string | null {
  if (!log.foto || !log.collectionId) return null
  return pb.files.getUrl(log as unknown as Record<string, unknown>, log.foto, { thumb: '100x100' })
}

export async function listAccessDestinations(): Promise<AccessDestination[]> {
  try {
    const list = await pb.collection('access_destinations').getFullList({
      sort: 'codigo',
      requestKey: null,
    })
    return list as unknown as AccessDestination[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar destinos:', err)
    return []
  }
}

export async function listOpenAccessLogs(): Promise<AccessLog[]> {
  try {
    const list = await pb.collection('access_logs').getList(1, 200, {
      filter: "dataSaida = ''",
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    return list.items as unknown as AccessLog[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar entradas abertas:', err)
    return []
  }
}

export async function listAccessHistory(filters: AccessLogFilters): Promise<AccessLog[]> {
  const parts: string[] = []
  if (filters.dataEntradaDe) parts.push(`dataEntrada >= '${filters.dataEntradaDe} 00:00:00'`)
  if (filters.dataEntradaAte) parts.push(`dataEntrada <= '${filters.dataEntradaAte} 23:59:59'`)
  if (filters.nome) parts.push(`nome ~ '${filters.nome.replace(/'/g, "\\'")}'`)
  try {
    const list = await pb.collection('access_logs').getList(1, 200, {
      filter: parts.join(' && '),
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    return list.items as unknown as AccessLog[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar histórico:', err)
    return []
  }
}

/**
 * Cascade de pesquisa do Controle de Acesso:
 * (a) entrada aberta em access_logs (cpf exato ou nome ~) — caso do botão SAÍDA
 * (b) histórico em access_logs SEM filtro de saída (registro mais recente) — cargas antigas
 * (c) members (cpf exato ou nome ~)
 * (d) excluidos (cpf exato ou nome ~)
 * O chamador decide se abre formulário de novo cadastro quando vazio.
 */
export async function searchAccessCandidates(term: string): Promise<AccessCandidate[]> {
  const clean = term.trim()
  if (!clean) return []
  const digits = clean.replace(/\D/g, '')
  const isCpfSearch = digits.length >= 5 && !/[a-zA-Z]/.test(clean)
  const candidates: AccessCandidate[] = []

  // (a) entradas abertas em access_logs
  const logFilters: string[] = []
  if (isCpfSearch) {
    const cpf = normalizeCpf(clean)
    if (cpf) logFilters.push(`cpf = '${cpf}'`)
  } else {
    logFilters.push(`nome ~ '${clean.replace(/'/g, "\\'")}'`)
  }
  try {
    const openLogs = await pb.collection('access_logs').getFullList({
      filter: logFilters.join(' || ') + ` && dataSaida = ''`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    for (const log of openLogs as unknown as AccessLog[]) {
      candidates.push({
        source: 'access_log',
        socio: log.socio === '2' || log.socio === 2 ? '2' : '1',
        cpf: log.cpf ? formatCpf(log.cpf) : '',
        nome: log.nome || '',
        situacao: 'Entrada aberta no prédio',
        situacaoTipo: 'dentro',
        openLog: log,
        photoUrl: getAccessLogFileUrl(log),
      })
    }
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar entradas abertas:', err)
  }

  if (isCpfSearch && candidates.length > 0) return dedupe(candidates)

  // (b) histórico em access_logs sem filtro de saída — pega o registro mais recente
  // (cobre cargas antigas, ex. 2013, cujas entradas já foram fechadas)
  try {
    const histLogs = await pb.collection('access_logs').getList(1, 1, {
      filter: logFilters.join(' || '),
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    for (const log of histLogs.items as unknown as AccessLog[]) {
      // já apareceu como entrada aberta acima — não duplica
      if (candidates.some((c) => c.openLog?.id === log.id)) continue
      const dataEntrada = log.dataEntrada ? log.dataEntrada.slice(0, 10) : ''
      candidates.push({
        source: 'historico',
        socio: log.socio === '2' || log.socio === 2 ? '2' : '1',
        cpf: log.cpf ? formatCpf(log.cpf) : '',
        nome: log.nome || '',
        situacao: `Última visita: ${dataEntrada.split('-').reverse().join('/')} às ${
          log.horaEntrada || '—'
        }${log.codigo ? ` • Destino: ${log.codigo}` : ''}`,
        situacaoTipo: 'historico',
        destinoCodigo: log.codigo || undefined,
        lastLog: log,
        photoUrl: getAccessLogFileUrl(log),
      })
    }
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar histórico de acessos:', err)
  }

  // (c) members
  const memberFilter = isCpfSearch
    ? `cpf = '${normalizeCpf(clean)}'`
    : `nome ~ '${clean.replace(/'/g, "\\'")}'`
  try {
    const members = await pb.collection('members').getFullList({
      filter: memberFilter,
      sort: 'nome',
      requestKey: null,
    })
    for (const m of members as unknown as Array<{
      id: string
      cpf?: string
      nome?: string
      foto?: string
    }>) {
      candidates.push({
        source: 'member',
        socio: '1',
        cpf: m.cpf ? formatCpf(m.cpf) : '',
        nome: m.nome || '',
        situacao: 'Sócio ativo',
        situacaoTipo: 'socio',
        photoUrl: null,
      })
      void m.id
      void (m as unknown as { foto?: string }).foto
    }
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar members:', err)
  }

  if (isCpfSearch && candidates.length > 0) return dedupe(candidates)

  // (d) excluidos (data_exclusao preenchida)
  const excluidoFilter =
    (isCpfSearch ? `cpf = '${normalizeCpf(clean)}'` : `nome ~ '${clean.replace(/'/g, "\\'")}'`) +
    ` && data_exclusao != ''`
  try {
    const excluidos = await pb.collection('excluidos').getFullList({
      filter: excluidoFilter,
      sort: 'nome',
      requestKey: null,
    })
    for (const e of excluidos as unknown as Array<{ cpf?: string; nome?: string }>) {
      candidates.push({
        source: 'excluido',
        socio: '1',
        cpf: e.cpf ? formatCpf(e.cpf) : '',
        nome: e.nome || '',
        situacao: 'Associado excluído',
        situacaoTipo: 'excluido',
        photoUrl: null,
      })
    }
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar excluídos:', err)
  }

  return dedupe(candidates)
}

/** Remove duplicados por cpf normalizado (mesma pessoa achada em mais de uma base). */
function dedupe(candidates: AccessCandidate[]): AccessCandidate[] {
  const seen = new Set<string>()
  return candidates.filter((c) => {
    const key = normalizeCpf(c.cpf || '') || `nome:${c.nome.toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export interface RegisterEntradaInput {
  socio: '1' | '2'
  cpf: string
  nome: string
  codigo: string
  operador: string
  fotoFile?: File | null
}

const todayIso = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const nowHHmm = () => {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/** Registra a entrada da pessoa (data/hora atuais + operador logado). */
export async function registrarEntrada(input: RegisterEntradaInput): Promise<AccessLog> {
  const nowIso = new Date().toISOString()
  const payload: Record<string, unknown> = {
    socio: input.socio,
    cpf: normalizeCpf(input.cpf || ''),
    nome: input.nome.trim(),
    codigo: input.codigo,
    dataEntrada: `${todayIso()} 00:00:00.000Z`,
    horaEntrada: nowHHmm(),
    operador: input.operador,
    dataCadastro: nowIso,
  }
  const created = await pb.collection('access_logs').create(payload)
  if (input.fotoFile) {
    const form = new FormData()
    form.append('foto', input.fotoFile)
    await pb.collection('access_logs').update((created as unknown as AccessLog).id, form)
  }
  return created as unknown as AccessLog
}

/** Grava a saída (dataSaida/horaSaida atuais) de uma entrada aberta. */
export async function registrarSaida(logId: string): Promise<AccessLog> {
  const nowIso = new Date().toISOString()
  const updated = await pb.collection('access_logs').update(logId, {
    dataSaida: `${todayIso()} 00:00:00.000Z`,
    horaSaida: nowHHmm(),
  })
  void nowIso
  return updated as unknown as AccessLog
}

/** Anexa/atualiza a foto de um registro de acesso existente (arquivada por CPF). */
export async function anexarFotoAcesso(logId: string, file: File): Promise<AccessLog> {
  const form = new FormData()
  form.append('foto', file)
  const updated = await pb.collection('access_logs').update(logId, form)
  return updated as unknown as AccessLog
}

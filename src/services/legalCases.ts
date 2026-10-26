import pb from '@/lib/pocketbase/client'
import {
  LegalCase,
  LegalCaseEvent,
  LegalCaseTipo,
  LegalCaseStatus,
  LegalCaseEventTipo,
  Member,
  Payment,
} from '@/types/association'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import {
  isCompetenciaVencida,
  isCompetenciaMesCorrente,
  formatCompetenciaAbrev,
} from '@/lib/competencia'

export interface AdimplenciaStatus {
  status: 'adimplente' | 'inadimplente' | 'isento' | 'nao_socio'
  label: string
  detalhe?: string
  competenciaMaisAntigaAtraso?: string
  atrasadosCount: number
}

/**
 * Calcula a adimplência completa de um associado ou não sócio:
 * - Isenção vem do vínculo ('funcionario' ou 'diretoria')
 * - Regra consolidada: pendência do mês corrente NÃO conta como atraso
 * - Inadimplência: apenas competências vencidas (meses anteriores) não pagas
 * - Identifica a competência mais antiga em atraso (ex: "03/2026")
 */
export async function getMemberAdimplenciaFull(
  memberId?: string,
  memberObj?: Partial<Member> | null,
): Promise<AdimplenciaStatus> {
  if (!memberId) {
    return {
      status: 'nao_socio',
      label: 'Não Sócio',
      detalhe: 'Não associado',
      atrasadosCount: 0,
    }
  }

  try {
    let member = memberObj
    if (!member || !member.vinculo) {
      try {
        member = await pb.collection('members').getOne<Member>(memberId)
      } catch {
        // Se falhar o getOne, prossegue
      }
    }

    // Isenção por vínculo
    if (member?.vinculo === 'funcionario' || member?.vinculo === 'diretoria') {
      const vinculoLabel = member.vinculo === 'funcionario' ? 'Funcionário' : 'Diretoria'
      return {
        status: 'isento',
        label: `Isento (${vinculoLabel})`,
        detalhe: `Isento por vínculo de ${vinculoLabel}`,
        atrasadosCount: 0,
      }
    }

    const payments = await pb.collection('payments').getFullList<Payment>({
      filter: `member = '${memberId}' && (status = 'atrasado' || status = 'pendente')`,
      sort: 'mes_referencia',
    })

    const referenceDate = new Date()
    const atrasadas: Payment[] = []

    for (const p of payments) {
      if (p.status === 'pago') continue
      const isVencido = isCompetenciaVencida(p.mes_referencia, referenceDate)
      const isCorrente = isCompetenciaMesCorrente(p.mes_referencia, referenceDate)

      if (isVencido && !isCorrente) {
        atrasadas.push(p)
      }
    }

    if (atrasadas.length > 0) {
      // Ordena pelas competências mais antigas para exibir a mais antiga em atraso
      const oldest = atrasadas[0]
      const compLabel = formatCompetenciaAbrev(oldest.mes_referencia)
      return {
        status: 'inadimplente',
        label: `Inadimplente desde ${compLabel}`,
        detalhe: `${atrasadas.length} mensalidade(s) vencida(s) em atraso`,
        competenciaMaisAntigaAtraso: compLabel,
        atrasadosCount: atrasadas.length,
      }
    }

    return {
      status: 'adimplente',
      label: 'Adimplente',
      detalhe: 'Sem pendências vencidas',
      atrasadosCount: 0,
    }
  } catch (err) {
    console.warn('Erro ao consultar adimplência do associado:', err)
    return {
      status: 'adimplente',
      label: 'Adimplente',
      detalhe: 'Situação regular',
      atrasadosCount: 0,
    }
  }
}

/**
 * Busca casos jurídicos com filtros de busca por nome ou CPF
 */
export async function getLegalCases(params?: {
  search?: string
  status?: string
  tipo?: string
  page?: number
  perPage?: number
}): Promise<{
  items: LegalCase[]
  totalItems: number
  totalPages: number
}> {
  const filters: string[] = []

  if (params?.status && params.status !== 'todos') {
    filters.push(`status = '${params.status}'`)
  }
  if (params?.tipo && params.tipo !== 'todos') {
    filters.push(`tipo = '${params.tipo}'`)
  }

  if (params?.search && params.search.trim()) {
    const q = params.search.trim()
    const digits = normalizeCpf(q)
    const safeQ = q.replace(/'/g, "\\'")

    if (digits && digits.length >= 3) {
      filters.push(
        `(member_nome ~ '${safeQ}' || member_cpf ~ '${digits}' || numero_processo ~ '${safeQ}' || assunto ~ '${safeQ}')`,
      )
    } else {
      filters.push(
        `(member_nome ~ '${safeQ}' || numero_processo ~ '${safeQ}' || assunto ~ '${safeQ}')`,
      )
    }
  }

  const page = params?.page || 1
  const perPage = params?.perPage || 50

  const res = await pb.collection('legal_cases').getList<LegalCase>(page, perPage, {
    filter: filters.length > 0 ? filters.join(' && ') : undefined,
    sort: '-created',
    expand: 'member',
  })

  // Enriquecer com último evento e contagem de eventos de cada caso
  const enrichedItems = await Promise.all(
    res.items.map(async (c) => {
      try {
        const events = await pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
          filter: `case = '${c.id}'`,
          sort: '-data,-created',
        })
        const atendimentos = events.filter((e) => e.tipo === 'atendimento').length
        const emails = events.filter((e) => e.tipo === 'email').length
        return {
          ...c,
          ultimoEvento: events[0] || null,
          eventCount: {
            atendimentos,
            emails,
            total: events.length,
          },
        }
      } catch {
        return c
      }
    }),
  )

  return {
    items: enrichedItems,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
  }
}

/**
 * Busca caso jurídico por ID com dados expandidos do associado
 */
export async function getLegalCaseById(id: string): Promise<LegalCase> {
  const caseItem = await pb.collection('legal_cases').getOne<LegalCase>(id, {
    expand: 'member',
  })

  // Se tiver member_cpf mas não tiver member associado, tenta localizar em members
  if (!caseItem.expand?.member && caseItem.member_cpf) {
    try {
      const clean = normalizeCpf(caseItem.member_cpf)
      const found = await pb
        .collection('members')
        .getFirstListItem<Member>(`cpf = '${clean}' || cpf = '${formatCpf(clean)}'`)
      if (found) {
        caseItem.expand = { ...caseItem.expand, member: found }
        if (!caseItem.member) {
          // Atualiza em background a relação
          pb.collection('legal_cases')
            .update(caseItem.id, { member: found.id })
            .catch(() => {})
        }
      }
    } catch {
      // ignore
    }
  }

  return caseItem
}

/**
 * Busca caso jurídico existente por CPF
 */
export async function findLegalCaseByCpf(cpf: string): Promise<LegalCase | null> {
  const clean = normalizeCpf(cpf)
  if (!clean) return null
  try {
    const res = await pb.collection('legal_cases').getList<LegalCase>(1, 1, {
      filter: `member_cpf = '${clean}' || member_cpf = '${formatCpf(clean)}'`,
      sort: '-created',
      expand: 'member',
    })
    return res.items[0] || null
  } catch {
    return null
  }
}

/**
 * Criação de caso jurídico
 */
export async function createLegalCase(data: {
  member?: string
  member_cpf?: string
  member_nome: string
  tipo: LegalCaseTipo
  numero_processo?: string
  assunto: string
  status?: LegalCaseStatus
  registrado_por?: string
  criado_a_partir_da_agenda?: boolean
  adverso?: string
  adv_adverso?: string
  comarca?: string
  forum?: string
  vara?: string
  tribunal?: string
  instancia?: string
  pasta_matriz?: string
  status_origem?: string
}): Promise<LegalCase> {
  const normCpf = data.member_cpf ? normalizeCpf(data.member_cpf) : ''

  const payload: Record<string, unknown> = {
    member: data.member || null,
    member_cpf: normCpf,
    member_nome: data.member_nome.trim(),
    tipo: data.tipo,
    numero_processo: data.numero_processo?.trim() || '',
    assunto: data.assunto.trim(),
    status: data.status || 'aberto',
    registrado_por: data.registrado_por || '',
    criado_a_partir_da_agenda: Boolean(data.criado_a_partir_da_agenda),
    adverso: data.adverso?.trim() || '',
    adv_adverso: data.adv_adverso?.trim() || '',
    comarca: data.comarca?.trim() || '',
    forum: data.forum?.trim() || '',
    vara: data.vara?.trim() || '',
    tribunal: data.tribunal?.trim() || '',
    instancia: data.instancia?.trim() || '',
    pasta_matriz: data.pasta_matriz?.trim() || '',
    status_origem: data.status_origem?.trim() || '',
  }

  return await pb.collection('legal_cases').create<LegalCase>(payload, {
    expand: 'member',
  })
}

/**
 * Atualização dos campos de controle de um caso
 */
export async function updateLegalCase(
  id: string,
  data: Partial<{
    tipo: LegalCaseTipo
    numero_processo: string
    assunto: string
    status: LegalCaseStatus
    member?: string
    member_cpf?: string
    member_nome?: string
    adverso?: string
    adv_adverso?: string
    comarca?: string
    forum?: string
    vara?: string
    tribunal?: string
    instancia?: string
    pasta_matriz?: string
    status_origem?: string
  }>,
): Promise<LegalCase> {
  const payload: Record<string, unknown> = {}
  if (data.tipo !== undefined) payload.tipo = data.tipo
  if (data.numero_processo !== undefined) payload.numero_processo = data.numero_processo.trim()
  if (data.assunto !== undefined) payload.assunto = data.assunto.trim()
  if (data.status !== undefined) payload.status = data.status
  if (data.member !== undefined) payload.member = data.member || null
  if (data.member_cpf !== undefined) payload.member_cpf = normalizeCpf(data.member_cpf)
  if (data.member_nome !== undefined) payload.member_nome = data.member_nome.trim()
  if (data.adverso !== undefined) payload.adverso = data.adverso.trim()
  if (data.adv_adverso !== undefined) payload.adv_adverso = data.adv_adverso.trim()
  if (data.comarca !== undefined) payload.comarca = data.comarca.trim()
  if (data.forum !== undefined) payload.forum = data.forum.trim()
  if (data.vara !== undefined) payload.vara = data.vara.trim()
  if (data.tribunal !== undefined) payload.tribunal = data.tribunal.trim()
  if (data.instancia !== undefined) payload.instancia = data.instancia.trim()
  if (data.pasta_matriz !== undefined) payload.pasta_matriz = data.pasta_matriz.trim()
  if (data.status_origem !== undefined) payload.status_origem = data.status_origem.trim()

  return await pb.collection('legal_cases').update<LegalCase>(id, payload, {
    expand: 'member',
  })
}

/**
 * Lista de eventos do histórico de um caso (atendimentos e trocas de e-mail)
 */
export async function getLegalCaseEvents(caseId: string): Promise<LegalCaseEvent[]> {
  return await pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
    filter: `case = '${caseId}'`,
    sort: '-data,-created',
  })
}

/**
 * Registro de novo evento no histórico do caso
 */
export async function createLegalCaseEvent(data: {
  case: string
  tipo: LegalCaseEventTipo
  categoria?: string
  data: string // YYYY-MM-DD ou ISO
  descricao: string
  autor?: string
}): Promise<LegalCaseEvent> {
  return await pb.collection('legal_case_events').create<LegalCaseEvent>({
    case: data.case,
    tipo: data.tipo,
    categoria: data.categoria || '',
    data: data.data,
    descricao: data.descricao.trim(),
    autor: data.autor || '',
  })
}

/**
 * Exclusão de evento
 */
export async function deleteLegalCaseEvent(id: string): Promise<boolean> {
  return await pb.collection('legal_case_events').delete(id)
}

/**
 * Helper para escapar células CSV
 */
function escapeCsv(val: unknown): string {
  if (val === undefined || val === null) return '""'
  const str = String(val).replace(/"/g, '""')
  return `"${str}"`
}

/**
 * Exportação dos casos jurídicos em CSV
 * Colunas: dados do associado (nome, CPF, telefone, e-mail), situação de adimplência,
 * tipo, nº processo, assunto, status, data de criação, contagem de atendimentos e de e-mails.
 */
export async function exportLegalCasesToCsv(casesList?: LegalCase[]): Promise<{
  totalExported: number
  fileName: string
}> {
  let cases = casesList
  if (!cases) {
    const res = await pb.collection('legal_cases').getFullList<LegalCase>({
      sort: '-created',
      expand: 'member',
    })
    cases = res
  }

  // Enriquecer cada caso com eventos e status de adimplência
  const rows = await Promise.all(
    cases.map(async (c) => {
      const member = c.expand?.member
      const memberId = c.member || member?.id
      const adimp = await getMemberAdimplenciaFull(memberId, member)

      let atendimentosCount = c.eventCount?.atendimentos ?? 0
      let emailsCount = c.eventCount?.emails ?? 0

      if (c.eventCount === undefined) {
        try {
          const events = await pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
            filter: `case = '${c.id}'`,
          })
          atendimentosCount = events.filter((e) => e.tipo === 'atendimento').length
          emailsCount = events.filter((e) => e.tipo === 'email').length
        } catch {
          // ignore
        }
      }

      const cpfFormatted = c.member_cpf
        ? formatCpf(c.member_cpf)
        : member?.cpf
          ? formatCpf(member.cpf)
          : ''

      const telefone = member?.telefone || ''
      const email = member?.email || ''
      const dataCriacao = c.created ? new Date(c.created).toLocaleDateString('pt-BR') : ''

      const statusMap: Record<LegalCaseStatus, string> = {
        aberto: 'Aberto',
        acompanhamento: 'Em Acompanhamento',
        concluido: 'Concluído',
        arquivado: 'Arquivado',
      }

      const tipoMap: Record<LegalCaseTipo, string> = {
        consulta: 'Consulta',
        processo: 'Processo',
      }

      return [
        escapeCsv(c.member_nome || member?.nome || ''),
        escapeCsv(cpfFormatted),
        escapeCsv(telefone),
        escapeCsv(email),
        escapeCsv(adimp.label),
        escapeCsv(tipoMap[c.tipo] || c.tipo),
        escapeCsv(c.numero_processo || '-'),
        escapeCsv(c.assunto),
        escapeCsv(statusMap[c.status] || c.status),
        escapeCsv(c.status_origem || ''),
        escapeCsv(c.comarca || ''),
        escapeCsv(c.forum || ''),
        escapeCsv(c.vara || ''),
        escapeCsv(c.tribunal || ''),
        escapeCsv(c.instancia || ''),
        escapeCsv(c.adverso || ''),
        escapeCsv(c.adv_adverso || ''),
        escapeCsv(c.pasta_matriz || ''),
        escapeCsv(dataCriacao),
        escapeCsv(atendimentosCount),
        escapeCsv(emailsCount),
        escapeCsv(c.criado_a_partir_da_agenda ? 'Sim' : 'Não'),
        escapeCsv(c.registrado_por || ''),
      ].join(';')
    }),
  )

  const headers = [
    'Nome do Associado / Solicitante',
    'CPF',
    'Telefone',
    'E-mail',
    'Situação de Adimplência',
    'Tipo',
    'Nº do Processo',
    'Assunto / Natureza',
    'Status',
    'Status de Origem',
    'Comarca',
    'Fórum',
    'Vara',
    'Tribunal',
    'Instância',
    'Parte Adversa',
    'Advogado Parte Adversa',
    'Pasta Matriz',
    'Data de Criação',
    'Qtd Atendimentos',
    'Qtd E-mails',
    'Origem Agenda',
    'Registrado Por',
  ]
    .map(escapeCsv)
    .join(';')

  const csvContent = '\uFEFF' + [headers, ...rows].join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  const fileName = `juridico_casos_${dateStr}.csv`
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  return { totalExported: rows.length, fileName }
}

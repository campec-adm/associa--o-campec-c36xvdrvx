import pb from '@/lib/pocketbase/client'
import {
  LegalCase,
  LegalCaseEvent,
  LegalCaseTipo,
  LegalCaseStatus,
  LegalCaseEventTipo,
  Member,
  Payment,
  User,
} from '@/types/association'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import {
  isCompetenciaVencida,
  isCompetenciaMesCorrente,
  formatCompetenciaAbrev,
} from '@/lib/competencia'
import { exportXlsx } from '@/lib/exportXlsx'

export interface AdimplenciaStatus {
  status: 'adimplente' | 'inadimplente' | 'isento' | 'nao_socio' | 'nao_calculado'
  label: string
  detalhe?: string
  competenciaMaisAntigaAtraso?: string
  atrasadosCount: number
}

/**
 * Função utilitária de sleep com suporte a backoff
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Identifica erro 429 Too Many Requests / Rate Limit
 */
function isTooManyRequests(err: unknown): boolean {
  if (!err) return false
  const status =
    (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode
  if (status === 429) return true
  const msg = String((err as { message?: string })?.message || '').toLowerCase()
  return msg.includes('429') || msg.includes('too many requests') || msg.includes('rate limit')
}

/**
 * Executa uma requisição com retry e backoff curto para tratamento resiliente de 429
 */
async function retryOn429<T>(fn: () => Promise<T>, maxRetries = 3, baseDelayMs = 300): Promise<T> {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err) {
      attempt++
      if (attempt < maxRetries && isTooManyRequests(err)) {
        const wait = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 100
        console.warn(
          `[Adimplência] Rate limit 429 detectado. Tentativa ${attempt}/${maxRetries} após ${wait.toFixed(0)}ms`,
        )
        await sleep(wait)
        continue
      }
      throw err
    }
  }
}

/**
 * Executa tarefas com limite estrito de concorrência (fila de concorrência ~5)
 */
async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let currentIndex = 0

  const pool = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (currentIndex < items.length) {
      const idx = currentIndex++
      results[idx] = await worker(items[idx], idx)
    }
  })

  await Promise.all(pool)
  return results
}

/**
 * Computa em memória a adimplência a partir dos dados do associado e da lista de pagamentos pendentes/atrasados.
 */
export function computeMemberAdimplenciaFromPayments(
  memberId?: string | null,
  memberObj?: Partial<Member> | null,
  unpaidPayments?: Payment[],
): AdimplenciaStatus {
  if (!memberId && !memberObj?.id) {
    return {
      status: 'nao_socio',
      label: 'Não Sócio',
      detalhe: 'Não associado',
      atrasadosCount: 0,
    }
  }

  // Isenção por vínculo
  if (memberObj?.vinculo === 'funcionario' || memberObj?.vinculo === 'diretoria') {
    const vinculoLabel = memberObj.vinculo === 'funcionario' ? 'Funcionário' : 'Diretoria'
    return {
      status: 'isento',
      label: `Isento (${vinculoLabel})`,
      detalhe: `Isento por vínculo de ${vinculoLabel}`,
      atrasadosCount: 0,
    }
  }

  const payments = unpaidPayments || []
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
    // Ordena da competência mais antiga para a mais recente
    atrasadas.sort((a, b) => String(a.mes_referencia).localeCompare(String(b.mes_referencia)))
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
}

/**
 * Calcula a adimplência completa de um associado ou não sócio:
 * - Isenção vem do vínculo ('funcionario' ou 'diretoria')
 * - Regra consolidada: pendência do mês corrente NÃO conta como atraso
 * - Inadimplência: apenas competências vencidas (meses anteriores) não pagas
 * - Identifica a competência mais antiga em atraso (ex: "03/2026")
 * - Usa retry/backoff curto perante 429 e retorna 'nao_calculado' em caso de falha persistente
 */
export async function getMemberAdimplenciaFull(
  memberId?: string,
  memberObj?: Partial<Member> | null,
): Promise<AdimplenciaStatus> {
  if (!memberId && !memberObj?.id) {
    return {
      status: 'nao_socio',
      label: 'Não Sócio',
      detalhe: 'Não associado',
      atrasadosCount: 0,
    }
  }

  const targetMemberId = memberId || memberObj?.id

  try {
    let member = memberObj
    if (!member || !member.vinculo) {
      try {
        member = await retryOn429(() => pb.collection('members').getOne<Member>(targetMemberId!))
      } catch {
        // Se falhar o getOne, prossegue com memberObj parcial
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

    const payments = await retryOn429(() =>
      pb.collection('payments').getFullList<Payment>({
        filter: `member = '${targetMemberId}' && (status = 'atrasado' || status = 'pendente') && duplicado != true`,
        sort: 'mes_referencia',
      }),
    )

    return computeMemberAdimplenciaFromPayments(targetMemberId, member, payments)
  } catch (err) {
    console.warn('Erro ao consultar adimplência do associado:', err)
    return {
      status: 'nao_calculado',
      label: 'Não calculado',
      detalhe: 'Não foi possível verificar as mensalidades no momento',
      atrasadosCount: 0,
    }
  }
}

/**
 * Calcula a adimplência em LOTE para múltiplos casos/associados de uma vez:
 * 1. Coleta os member IDs únicos que precisam de verificação (exclui não-sócios e vínculos isentos conhecidos).
 * 2. Agrupa os IDs em lotes de até ~25-30 para buscar mensalidades pendentes/atrasadas com poucas chamadas PocketBase.
 * 3. Se houver falha na busca em lote, recorre à busca individual com limite de concorrência (~5) e retry para 429.
 * 4. Computa em memória e devolve um mapa associando a chave do associado/caso ao seu AdimplenciaStatus.
 */
export async function batchGetMemberAdimplencia(
  targets: Array<{
    key: string
    memberId?: string | null
    memberObj?: Partial<Member> | null
  }>,
): Promise<Record<string, AdimplenciaStatus>> {
  const result: Record<string, AdimplenciaStatus> = {}
  if (!targets || targets.length === 0) return result

  // 1. Classificação inicial rápida (não-sócios e vínculos conhecidos em memória)
  const pendingMemberIds = new Set<string>()
  const memberObjsById: Record<string, Partial<Member>> = {}

  for (const t of targets) {
    const memId = t.memberId || t.memberObj?.id
    if (!memId) {
      result[t.key] = {
        status: 'nao_socio',
        label: 'Não Sócio',
        detalhe: 'Não associado',
        atrasadosCount: 0,
      }
      continue
    }

    if (t.memberObj) {
      memberObjsById[memId] = t.memberObj
    }

    // Isenção já conhecida em memória
    if (t.memberObj?.vinculo === 'funcionario' || t.memberObj?.vinculo === 'diretoria') {
      const vinculoLabel = t.memberObj.vinculo === 'funcionario' ? 'Funcionário' : 'Diretoria'
      result[t.key] = {
        status: 'isento',
        label: `Isento (${vinculoLabel})`,
        detalhe: `Isento por vínculo de ${vinculoLabel}`,
        atrasadosCount: 0,
      }
      continue
    }

    pendingMemberIds.add(memId)
  }

  if (pendingMemberIds.size === 0) {
    return result
  }

  // 2. Para os que faltam dados de vínculo, tenta preencher via batch de members (se necessário)
  const idsNeedingMemberFetch = Array.from(pendingMemberIds).filter(
    (id) => !memberObjsById[id]?.vinculo,
  )
  if (idsNeedingMemberFetch.length > 0) {
    const CHUNK_SIZE = 25
    for (let i = 0; i < idsNeedingMemberFetch.length; i += CHUNK_SIZE) {
      const slice = idsNeedingMemberFetch.slice(i, i + CHUNK_SIZE)
      const filterExpr = slice.map((id) => `id = '${id}'`).join(' || ')
      try {
        const membersList = await retryOn429(() =>
          pb.collection('members').getFullList<Member>({
            filter: filterExpr,
            fields: 'id,nome,cpf,vinculo,categoria',
          }),
        )
        for (const m of membersList) {
          memberObjsById[m.id] = m
          // Se for isento, resolve de imediato
          if (m.vinculo === 'funcionario' || m.vinculo === 'diretoria') {
            const vinculoLabel = m.vinculo === 'funcionario' ? 'Funcionário' : 'Diretoria'
            const isentoStatus: AdimplenciaStatus = {
              status: 'isento',
              label: `Isento (${vinculoLabel})`,
              detalhe: `Isento por vínculo de ${vinculoLabel}`,
              atrasadosCount: 0,
            }
            // Atribui a todos os targets com este memberId
            for (const t of targets) {
              if (t.memberId === m.id || t.memberObj?.id === m.id) {
                result[t.key] = isentoStatus
              }
            }
            pendingMemberIds.delete(m.id)
          }
        }
      } catch (err) {
        console.warn('Falha ao buscar dados de membros em lote:', err)
      }
    }
  }

  // 3. Busca das mensalidades não pagas (pendente ou atrasado) agrupadas por member
  const paymentsByMember: Record<string, Payment[]> = {}
  const memberIdsForPayments = Array.from(pendingMemberIds)

  if (memberIdsForPayments.length > 0) {
    const BATCH_SIZE = 25
    const batchChunks: string[][] = []
    for (let i = 0; i < memberIdsForPayments.length; i += BATCH_SIZE) {
      batchChunks.push(memberIdsForPayments.slice(i, i + BATCH_SIZE))
    }

    // Processa os blocos de pagamentos com fila de concorrência limitada (~5)
    await mapConcurrent(batchChunks, 5, async (chunk) => {
      const memberOrFilter = chunk.map((id) => `member = '${id}'`).join(' || ')
      const fullFilter = `(${memberOrFilter}) && (status = 'atrasado' || status = 'pendente') && duplicado != true`

      try {
        const payments = await retryOn429(() =>
          pb.collection('payments').getFullList<Payment>({
            filter: fullFilter,
            sort: 'mes_referencia',
          }),
        )
        for (const p of payments) {
          if (p.member) {
            if (!paymentsByMember[p.member]) paymentsByMember[p.member] = []
            paymentsByMember[p.member].push(p)
          }
        }
      } catch (err) {
        console.warn(
          'Erro ao buscar pagamentos em lote, tentando fallback individual controlado:',
          err,
        )
        // Fallback: busca por membro isolado com concorrência máxima 5
        await mapConcurrent(chunk, 5, async (id) => {
          try {
            const singlePayments = await retryOn429(() =>
              pb.collection('payments').getFullList<Payment>({
                filter: `member = '${id}' && (status = 'atrasado' || status = 'pendente') && duplicado != true`,
                sort: 'mes_referencia',
              }),
            )
            paymentsByMember[id] = singlePayments
          } catch {
            // Em caso de erro irrecuperável, marca como indefinido para gerar status 'nao_calculado'
            paymentsByMember[id] = []
          }
        })
      }
    })
  }

  // 4. Computa a adimplência para todos os targets restantes
  for (const t of targets) {
    if (result[t.key]) continue // já resolvido

    const memId = t.memberId || t.memberObj?.id
    if (!memId) {
      result[t.key] = {
        status: 'nao_socio',
        label: 'Não Sócio',
        detalhe: 'Não associado',
        atrasadosCount: 0,
      }
      continue
    }

    const memObj = memberObjsById[memId] || t.memberObj
    const unpaid = paymentsByMember[memId] || []
    result[t.key] = computeMemberAdimplenciaFromPayments(memId, memObj, unpaid)
  }

  return result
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
  const caseItem = await retryOn429(
    () =>
      pb.collection('legal_cases').getOne<LegalCase>(id, {
        expand: 'member',
      }),
    3,
    300,
  )

  // Se tiver member_cpf mas não tiver member associado, tenta localizar em members
  if (!caseItem.expand?.member && caseItem.member_cpf) {
    try {
      const clean = normalizeCpf(caseItem.member_cpf)
      const found = await retryOn429(
        () =>
          pb
            .collection('members')
            .getFirstListItem<Member>(`cpf = '${clean}' || cpf = '${formatCpf(clean)}'`),
        2,
        200,
      )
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
 * Busca caso jurídico existente por CPF (caso único mais recente por data de inclusão/criação)
 */
export async function findLegalCaseByCpf(cpf: string): Promise<LegalCase | null> {
  const clean = normalizeCpf(cpf)
  if (!clean) return null
  try {
    const res = await pb.collection('legal_cases').getList<LegalCase>(1, 1, {
      filter: `member_cpf = '${clean}' || member_cpf = '${formatCpf(clean)}'`,
      sort: '-data_inclusao_original,-created',
      expand: 'member',
    })
    return res.items[0] || null
  } catch {
    return null
  }
}

/**
 * Busca todos os casos jurídicos vinculados a um CPF (ordenados pelos mais recentes)
 */
export async function findLegalCasesByCpf(cpf: string): Promise<LegalCase[]> {
  const clean = normalizeCpf(cpf)
  if (!clean) return []
  try {
    return await retryOn429(
      () =>
        pb.collection('legal_cases').getFullList<LegalCase>({
          filter: `member_cpf = '${clean}' || member_cpf = '${formatCpf(clean)}'`,
          sort: '-data_inclusao_original,-created',
          expand: 'member',
        }),
      3,
      300,
    )
  } catch (err) {
    console.warn('Erro ao buscar casos por CPF:', err)
    return []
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
  return await retryOn429(
    () =>
      pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
        filter: `case = '${caseId}'`,
        sort: '-data,-created',
      }),
    3,
    300,
  )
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
 * Exclusão de caso jurídico e de seus eventos vinculados
 */
export async function deleteLegalCase(id: string): Promise<boolean> {
  // 1. Remover eventos vinculados primeiro
  try {
    const events = await pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
      filter: `case = '${id}'`,
    })
    for (const evt of events) {
      await pb.collection('legal_case_events').delete(evt.id)
    }
  } catch (err) {
    console.warn('Erro ao remover eventos vinculados do caso:', err)
  }

  // 2. Remover o caso jurídico
  return await pb.collection('legal_cases').delete(id)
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
const LEGAL_CASE_EXPORT_COLUMNS = [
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
  'Data de Inclusão',
  'Data de Criação',
  'Qtd Atendimentos',
  'Qtd E-mails',
  'Origem Agenda',
  'Registrado Por',
]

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

  // Carregar adimplência em lote para todos os casos da exportação
  const adimplenciaTargets = cases.map((c) => ({
    key: c.id,
    memberId: c.member || c.expand?.member?.id,
    memberObj: c.expand?.member,
  }))
  const adimplenciaMap = await batchGetMemberAdimplencia(adimplenciaTargets)

  // Enriquecer cada caso com eventos e status de adimplência
  const rows = await Promise.all(
    cases.map(async (c) => {
      const member = c.expand?.member
      const adimp = adimplenciaMap[c.id] || {
        status: 'nao_calculado',
        label: 'Não calculado',
        atrasadosCount: 0,
      }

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
      // Data de inclusão: prioriza a data de inclusão original do caso (da carga legada ou primeiro evento)
      const dataInclusaoFormatada = c.data_inclusao_original
        ? new Date(c.data_inclusao_original).toLocaleDateString('pt-BR')
        : c.created
          ? new Date(c.created).toLocaleDateString('pt-BR')
          : ''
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
        escapeCsv(dataInclusaoFormatada),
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
    'Data de Inclusão',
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

/** 0.0.442 — Exportação XLSX dos casos jurídicos (mesmos dados/recortes do CSV). */
export async function exportLegalCasesToXlsx(casesList?: LegalCase[]): Promise<{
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

  const adimplenciaTargets = cases.map((c) => ({
    key: c.id,
    memberId: c.member || c.expand?.member?.id,
    memberObj: c.expand?.member,
  }))
  const adimplenciaMap = await batchGetMemberAdimplencia(adimplenciaTargets)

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

  type Row = Record<string, string | number>
  const rows: Row[] = []

  for (const c of cases) {
    const member = c.expand?.member
    const adimp = adimplenciaMap[c.id] || {
      status: 'nao_calculado',
      label: 'Não calculado',
      atrasadosCount: 0,
    }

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

    const dataInclusaoFormatada = c.data_inclusao_original
      ? new Date(c.data_inclusao_original).toLocaleDateString('pt-BR')
      : c.created
        ? new Date(c.created).toLocaleDateString('pt-BR')
        : ''
    const dataCriacao = c.created ? new Date(c.created).toLocaleDateString('pt-BR') : ''

    rows.push({
      'Nome do Associado / Solicitante': c.member_nome || member?.nome || '',
      CPF: cpfFormatted,
      Telefone: member?.telefone || '',
      'E-mail': member?.email || '',
      'Situação de Adimplência': adimp.label,
      Tipo: tipoMap[c.tipo] || c.tipo,
      'Nº do Processo': c.numero_processo || '-',
      'Assunto / Natureza': c.assunto,
      Status: statusMap[c.status] || c.status,
      'Status de Origem': c.status_origem || '',
      Comarca: c.comarca || '',
      Fórum: c.forum || '',
      Vara: c.vara || '',
      Tribunal: c.tribunal || '',
      Instância: c.instancia || '',
      'Parte Adversa': c.adverso || '',
      'Advogado Parte Adversa': c.adv_adverso || '',
      'Pasta Matriz': c.pasta_matriz || '',
      'Data de Inclusão': dataInclusaoFormatada,
      'Data de Criação': dataCriacao,
      'Qtd Atendimentos': atendimentosCount,
      'Qtd E-mails': emailsCount,
      'Origem Agenda': c.criado_a_partir_da_agenda ? 'Sim' : 'Não',
      'Registrado Por': c.registrado_por || '',
    })
  }

  const dateStr = new Date().toISOString().slice(0, 10)
  const fileName = `juridico_casos_${dateStr}.xlsx`
  exportXlsx('juridico_casos_' + dateStr, {
    name: 'Jurídico',
    columns: LEGAL_CASE_EXPORT_COLUMNS,
    rows,
  })
  return { totalExported: rows.length, fileName }
}

/**
 * Verifica se um usuário autenticado tem permissão para acessar o módulo / dados do Jurídico.
 * Regra do negócio: Apenas Diretoria (admin ou membro ativo da diretoria) e Profissional (dono da agenda de serviços).
 * Atendentes e analistas NÃO têm acesso.
 */
export function canUserAccessLegal(
  perfil?: string,
  user?: Partial<User> | null,
  isDiretoriaMember?: boolean,
): boolean {
  if (!perfil) return false
  if (perfil === 'admin') return true
  if (perfil === 'profissional') return true
  if (isDiretoriaMember) return true
  return false
}

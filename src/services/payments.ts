import pb from '@/lib/pocketbase/client'
import { Payment } from '@/types/association'

// Cache em memória e deduplicação de requisições ativas para getPayments
const paymentsRequestCache = new Map<
  string,
  { timestamp: number; promise: Promise<any>; result?: any }
>()
// In-flight deduplication map para garantir que requisições idênticas em andamento nunca dupliquem
const paymentsInFlightMap = new Map<string, Promise<any>>()
const CACHE_TTL_MS = 3000 // 3 segundos de cache rápido para absorver rajadas

export async function getPayments(
  page = 1,
  perPage = 25,
  status?: string,
  forma?: string,
  mesReferencia?: string,
  search?: string,
  forceRefresh = false,
) {
  const filters: string[] = ['duplicado != true']

  if (status && status !== 'todos') {
    filters.push(`status = '${status}'`)
  }

  if (forma && forma !== 'todas') {
    filters.push(`forma_cobranca = '${forma}'`)
  }

  if (mesReferencia && mesReferencia !== 'todos') {
    filters.push(`mes_referencia ~ '${mesReferencia}'`)
  }

  if (search && search.trim()) {
    const rawTerm = search.trim().replace(/'/g, "\\'")
    const digitsOnly = search.replace(/\D/g, '')

    const orClauses: string[] = [
      `nome ~ '${rawTerm}'`,
      `member.nome ~ '${rawTerm}'`,
      `cpf ~ '${rawTerm}'`,
      `member.cpf ~ '${rawTerm}'`,
    ]

    if (digitsOnly && digitsOnly !== rawTerm) {
      orClauses.push(`cpf ~ '${digitsOnly}'`)
      orClauses.push(`member.cpf ~ '${digitsOnly}'`)
    }

    filters.push(`(${orClauses.join(' || ')})`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''
  const cacheKey = `${page}_${perPage}_${filter}`

  const now = Date.now()
  const cached = paymentsRequestCache.get(cacheKey)
  if (!forceRefresh && cached) {
    if (now - cached.timestamp < CACHE_TTL_MS) {
      if (cached.result) return cached.result
      return await cached.promise
    }
  }

  // Deduplicação estrita de requisições em voo (in-flight)
  const inFlight = paymentsInFlightMap.get(cacheKey)
  if (inFlight) {
    return await inFlight
  }

  // Função com retry e backoff exponencial com jitter em caso de 429
  const executeWithRetry = async (attempt = 0): Promise<any> => {
    try {
      return await pb.collection('payments').getList<Payment>(page, perPage, {
        filter,
        sort: '-mes_referencia',
        expand: 'member',
      })
    } catch (err: any) {
      const isRateLimit =
        err?.status === 429 ||
        err?.statusCode === 429 ||
        (err?.message && String(err.message).includes('429')) ||
        (err?.message && String(err.message).toLowerCase().includes('too many requests'))

      if (isRateLimit && attempt < 4) {
        // Backoff exponencial com jitter: 500ms, 1000ms, 2000ms, 4000ms (+ jitter aleatório)
        const baseDelay = 500 * Math.pow(2, attempt)
        const jitter = Math.random() * 250
        const delayMs = Math.min(5000, baseDelay + jitter)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        return executeWithRetry(attempt + 1)
      }
      throw err
    }
  }

  const reqPromise = (async () => {
    try {
      const data = await executeWithRetry()
      const entry = paymentsRequestCache.get(cacheKey)
      if (entry) {
        entry.result = data
      }
      return data
    } finally {
      paymentsInFlightMap.delete(cacheKey)
      setTimeout(() => {
        const cur = paymentsRequestCache.get(cacheKey)
        if (cur && cur.promise === reqPromise) {
          paymentsRequestCache.delete(cacheKey)
        }
      }, CACHE_TTL_MS)
    }
  })()

  paymentsInFlightMap.set(cacheKey, reqPromise)
  paymentsRequestCache.set(cacheKey, { timestamp: now, promise: reqPromise })
  return await reqPromise
}

export async function getMemberPayments(memberId: string) {
  return await pb.collection('payments').getFullList<Payment>({
    filter: `member = '${memberId}' && duplicado != true`,
    sort: '-mes_referencia',
  })
}

export async function updatePayment(id: string, data: Partial<Payment>) {
  return await pb.collection('payments').update<Payment>(id, data)
}

export async function createPayment(data: Partial<Payment>) {
  return await pb.collection('payments').create<Payment>(data)
}

export async function deletePayment(id: string) {
  return await pb.collection('payments').delete(id)
}

/**
 * Marca um pagamento (baixa) como duplicado: grava `duplicado = true`,
 * volta o status para 'pendente' e deixa a anotação na observação.
 * Usada pelo botão administrativo da tela de Mensalidades.
 */
export async function marcarPagamentoComoDuplicado(id: string, motivo?: string) {
  const rec = await pb.collection('payments').getOne<Payment>(id)
  const obs = rec.observacao || ''
  const anotacao =
    'REGISTRO DUPLICADO - não contar' + (motivo ? ': ' + motivo : '') + ' (marcação manual)'
  const novaObs =
    obs.indexOf('REGISTRO DUPLICADO') === -1 ? (obs ? obs + ' | ' : '') + anotacao : obs

  const atualizado = await pb.collection('payments').update<Payment>(id, {
    duplicado: true,
    status: 'pendente',
    observacao: novaObs,
  })

  // Recalcular o status do associado no backend (adimplência/inadimplência)
  try {
    const rawMember = (atualizado as unknown as { member?: string | { id?: string } }).member
    const memberId = typeof rawMember === 'string' ? rawMember : rawMember?.id
    if (memberId) {
      await pb.send(`/backend/v1/mensalidades/recalcular-status/${memberId}`, { method: 'POST' })
    }
  } catch (err) {
    // Recálculo é melhor-effort: o próprio save do payment pode já ter recalculado
    console.warn('Falha ao recalcular status do associado após marcar duplicado:', err)
  }

  return atualizado
}

export async function generateBatchPayments(
  mesReferencia: string,
  formaCobranca: string,
  memberId?: string,
) {
  return await pb.send<{
    success: boolean
    created: number
    skipped: number
    total_eligible: number
    mes_referencia: string
  }>('/backend/v1/mensalidades/gerar', {
    method: 'POST',
    body: {
      mes_referencia: mesReferencia,
      forma_cobranca: formaCobranca,
      member_id: memberId,
    },
  })
}

// Cache e retry para unmatched
const unmatchedRequestCache = new Map<
  string,
  { timestamp: number; promise: Promise<any>; result?: any }
>()
const unmatchedInFlightMap = new Map<string, Promise<any>>()

export async function getUnmatchedAsaasPayments(
  page = 1,
  perPage = 25,
  status = 'pendente',
  forceRefresh = false,
) {
  const filter = status && status !== 'todos' ? `status = '${status}'` : ''
  const cacheKey = `${page}_${perPage}_${filter}`
  const now = Date.now()
  const cached = unmatchedRequestCache.get(cacheKey)
  if (!forceRefresh && cached) {
    if (now - cached.timestamp < CACHE_TTL_MS) {
      if (cached.result) return cached.result
      return await cached.promise
    }
  }

  const inFlight = unmatchedInFlightMap.get(cacheKey)
  if (inFlight) {
    return await inFlight
  }

  const executeWithRetry = async (attempt = 0): Promise<any> => {
    try {
      return await pb.collection('unmatched_asaas_payments').getList(page, perPage, {
        filter,
        sort: '-created',
        expand: 'member_candidato,payment_conciliado',
      })
    } catch (err: any) {
      const isRateLimit =
        err?.status === 429 ||
        err?.statusCode === 429 ||
        (err?.message && String(err.message).includes('429')) ||
        (err?.message && String(err.message).toLowerCase().includes('too many requests'))
      if (isRateLimit && attempt < 4) {
        const baseDelay = 500 * Math.pow(2, attempt)
        const jitter = Math.random() * 250
        const delayMs = Math.min(5000, baseDelay + jitter)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        return executeWithRetry(attempt + 1)
      }
      throw err
    }
  }

  const reqPromise = (async () => {
    try {
      const data = await executeWithRetry()
      const entry = unmatchedRequestCache.get(cacheKey)
      if (entry) {
        entry.result = data
      }
      return data
    } finally {
      unmatchedInFlightMap.delete(cacheKey)
      setTimeout(() => {
        const cur = unmatchedRequestCache.get(cacheKey)
        if (cur && cur.promise === reqPromise) {
          unmatchedRequestCache.delete(cacheKey)
        }
      }, CACHE_TTL_MS)
    }
  })()

  unmatchedInFlightMap.set(cacheKey, reqPromise)
  unmatchedRequestCache.set(cacheKey, { timestamp: now, promise: reqPromise })
  return await reqPromise
}

export async function conciliarAsaasUnmatched(params: {
  unmatched_id: string
  member_id?: string
  payment_id?: string
  mes_referencia?: string
  apenas_marcar_conciliado?: boolean
  justificativa?: string
  juros_multa?: number
}) {
  return await pb.send<{
    success: boolean
    message: string
    payment_id?: string | null
    unmatched_id: string
  }>('/backend/v1/asaas/unmatched/conciliar', {
    method: 'POST',
    body: params,
  })
}

export async function ignoreUnmatchedAsaasPayment(id: string, motivo?: string) {
  return await pb.send<{
    success: boolean
    message: string
    unmatched_id: string
  }>('/backend/v1/asaas/unmatched/ignorar', {
    method: 'POST',
    body: {
      unmatched_id: id,
      motivo: motivo || '',
    },
  })
}

export interface RegistrarPagamentoManualParams {
  member_id: string
  valor?: number
  juros_multa?: number
  data_pagamento?: string
  forma_cobranca?: string
  mes_referencia?: string // 'auto' ou 'YYYY-MM'
  observacao?: string
  qtd_competencias?: number
}

export interface RegistrarPagamentoManualResult {
  success: boolean
  message: string
  /** Número sequencial do recibo emitido nesta baixa (RC-0001, RC-0002, ...) */
  numero_recibo?: string
  quitadas: Array<{
    id: string
    mes_referencia: string
    valor: number
    valor_total_pago: number
    juros_multa: number
    numero_recibo?: string
  }>
  em_aberto: Array<{
    mes_referencia: string
    payment_id?: string | null
  }>
  member: {
    id: string
    nome: string
    cpf: string
  }
}

export async function registrarPagamentoManual(
  params: RegistrarPagamentoManualParams,
): Promise<RegistrarPagamentoManualResult> {
  return await pb.send<RegistrarPagamentoManualResult>(
    '/backend/v1/mensalidades/registrar-manual',
    {
      method: 'POST',
      body: params,
    },
  )
}

export interface SyncAsaasResult {
  success: boolean
  total_consultados: number
  baixas_aplicadas: number
  ja_estavam_pagos: number
  na_fila_nao_conciliados: number
  agrupadas_criadas?: number
  boletos_cancelados?: number
  agrupadas_detalhes?: Array<{
    memberId: string
    memberNome: string
    asaasGroupedPaymentId: string
    valorTotal: number
    meses: string[]
    boletosCancelados: string[]
  }>
  detalhes?: Array<{
    asaasPaymentId: string
    paymentId?: string
    status: 'baixado' | 'already_paid' | 'unmatched' | 'descartado'
    memberId?: string
    memberNome?: string
    mesReferencia?: string
    valor?: number
    motivo?: string
    cliente?: string
  }>
  casos_descartados?: number
  erros_processamento?: Array<{ asaasPaymentId: string; erro: string }>
  total_erros?: number
}

export async function syncAsaasPayments(days = 60): Promise<SyncAsaasResult> {
  return await pb.send<SyncAsaasResult>('/backend/v1/asaas/sync', {
    method: 'POST',
    body: { days },
  })
}

export interface ReprocessarUnmatchedResult {
  success: boolean
  total_processados: number
  conciliados_automaticamente: number
  continuam_pendentes: number
  detalhes: Array<{
    id: string
    cpf?: string
    associado?: string
    cliente?: string
    competencia?: string
    metodo?: string
    descricao?: string
    status: string
  }>
}

export async function reprocessarFilaUnmatchedAsaas(): Promise<ReprocessarUnmatchedResult> {
  return await pb.send<ReprocessarUnmatchedResult>('/backend/v1/asaas/unmatched/reprocessar', {
    method: 'POST',
  })
}

export interface InadimplenteMember {
  id: string
  nome: string
  cpf: string
  formadesconto: number
  forma_key: 'holerite' | 'debito' | 'boleto' | 'outro'
  forma_label: string
  total_em_aberto: number
  total_valor: number
  competencias: string[]
}

export interface InadimplenciaStatsResult {
  success: boolean
  mes_corrente_limite: string
  total_inadimplentes: number
  por_forma_pagamento: {
    boleto: {
      codigo: 3
      label: string
      count: number
    }
    holerite: {
      codigo: 1
      label: string
      count: number
    }
    debito: {
      codigo: 2
      label: string
      count: number
    }
    outro: {
      codigo: 0
      label: string
      count: number
    }
  }
  por_quantidade: {
    grupo_1: {
      qtd: 1
      label: string
      count: number
      membros: InadimplenteMember[]
    }
    grupo_2: {
      qtd: 2
      label: string
      count: number
      membros: InadimplenteMember[]
    }
    grupo_3_plus: {
      qtd: '3+'
      label: string
      count: number
      destaque: boolean
      membros: InadimplenteMember[]
    }
  }
}

export async function getInadimplenciaStats(): Promise<InadimplenciaStatsResult> {
  return await pb.send<InadimplenciaStatsResult>('/backend/v1/mensalidades/inadimplencia', {
    method: 'GET',
  })
}

// ------------------------------------------------------------------
// Boleto mensal Asaas — execução única manual (0.0.401)
// ------------------------------------------------------------------

export interface AsaasBoletoMensalResumo {
  competencia: string
  mes_formatado: string
  total_esperado?: number
  total_alvo: number
  total_final?: number
  faltam?: number
  faltantes?: string[]
  criados: number
  vinculados?: number
  cancelados_duplicado?: number
  save_falhou?: number
  erros: number
  erros_detalhe: string[]
  fatal: string
}

/**
 * Executa AGORA o mesmo fluxo do cron asaas_boleto_mensal (20 9 1 * *):
 * cria boletos Asaas para as mensalidades de BOLETO pendentes da competência
 * corrente e grava asaas_payment_id/asaas_customer_id. IDEMPOTENTE — uma
 * mensalidade que já tem asaas_payment_id nunca é recriada (segunda chamada
 * = no-op). Admin-only (rota protegida no backend).
 */
export async function executarBoletoMensalAsaas(
  competencia?: string,
): Promise<AsaasBoletoMensalResumo> {
  try {
    return await pb.send<AsaasBoletoMensalResumo>('/backend/v1/asaas/boleto-mensal', {
      method: 'POST',
      body: competencia ? { competencia } : {},
    })
  } catch (e) {
    // Recusa pela trava anti-paralelismo (0.0.470): o backend responde 409 com
    // { success: false, error: 'Já existe execução em andamento (iniciada HH:MM). Aguarde.' }.
    // Normaliza a mensagem para o modal de resumo do botão.
    const err = e as { status?: number; response?: { error?: string }; message?: string }
    const msgBackend = err?.response?.error || err?.message || ''
    if (err?.status === 409 || msgBackend.includes('execução em andamento')) {
      throw new Error(
        msgBackend || 'Já existe execução em andamento. Aguarde o término da execução atual.',
      )
    }
    throw e
  }
}

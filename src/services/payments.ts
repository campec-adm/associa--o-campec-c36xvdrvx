import pb from '@/lib/pocketbase/client'
import { Payment } from '@/types/association'

// Cache em memória e deduplicação de requisições ativas para getPayments
const paymentsRequestCache = new Map<string, { timestamp: number; promise: Promise<any> }>()
const CACHE_TTL_MS = 1500 // 1.5s de deduplicação e cache rápido

export async function getPayments(
  page = 1,
  perPage = 25,
  status?: string,
  forma?: string,
  mesReferencia?: string,
  forceRefresh = false,
) {
  const filters: string[] = []

  if (status && status !== 'todos') {
    filters.push(`status = '${status}'`)
  }

  if (forma && forma !== 'todas') {
    filters.push(`forma_cobranca = '${forma}'`)
  }

  if (mesReferencia && mesReferencia !== 'todos') {
    filters.push(`mes_referencia ~ '${mesReferencia}'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''
  const cacheKey = `${page}_${perPage}_${filter}`

  const now = Date.now()
  const cached = paymentsRequestCache.get(cacheKey)
  if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
    return await cached.promise
  }

  // Função interna com retry e backoff exponencial em caso de 429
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

      if (isRateLimit && attempt < 3) {
        const delayMs = Math.min(3000, 400 * Math.pow(2, attempt) + Math.random() * 200)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        return executeWithRetry(attempt + 1)
      }
      throw err
    }
  }

  const reqPromise = executeWithRetry().finally(() => {
    // Mantém a chave no cache por CACHE_TTL_MS mesmo após resolução
    setTimeout(() => {
      const cur = paymentsRequestCache.get(cacheKey)
      if (cur && cur.promise === reqPromise) {
        paymentsRequestCache.delete(cacheKey)
      }
    }, CACHE_TTL_MS)
  })

  paymentsRequestCache.set(cacheKey, { timestamp: now, promise: reqPromise })
  return await reqPromise
}

export async function getMemberPayments(memberId: string) {
  return await pb.collection('payments').getFullList<Payment>({
    filter: `member = '${memberId}'`,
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
const unmatchedRequestCache = new Map<string, { timestamp: number; promise: Promise<any> }>()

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
  if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
    return await cached.promise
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
        (err?.message && String(err.message).includes('429'))
      if (isRateLimit && attempt < 3) {
        const delayMs = Math.min(3000, 400 * Math.pow(2, attempt) + Math.random() * 200)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        return executeWithRetry(attempt + 1)
      }
      throw err
    }
  }

  const reqPromise = executeWithRetry().finally(() => {
    setTimeout(() => {
      const cur = unmatchedRequestCache.get(cacheKey)
      if (cur && cur.promise === reqPromise) {
        unmatchedRequestCache.delete(cacheKey)
      }
    }, CACHE_TTL_MS)
  })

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
}

export interface RegistrarPagamentoManualResult {
  success: boolean
  message: string
  quitadas: Array<{
    id: string
    mes_referencia: string
    valor: number
    valor_total_pago: number
    juros_multa: number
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
  detalhes?: Array<{
    asaasPaymentId: string
    paymentId?: string
    status: 'baixado' | 'already_paid' | 'unmatched'
    memberId?: string
    memberNome?: string
    mesReferencia?: string
    valor?: number
    motivo?: string
    cliente?: string
  }>
}

export async function syncAsaasPayments(days = 60): Promise<SyncAsaasResult> {
  return await pb.send<SyncAsaasResult>('/backend/v1/asaas/sync', {
    method: 'POST',
    body: { days },
  })
}

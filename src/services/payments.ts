import pb from '@/lib/pocketbase/client'
import { Payment } from '@/types/association'

export async function getPayments(
  page = 1,
  perPage = 25,
  status?: string,
  forma?: string,
  mesReferencia?: string,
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

  return await pb.collection('payments').getList<Payment>(page, perPage, {
    filter,
    sort: '-mes_referencia',
    expand: 'member',
  })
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

export async function getUnmatchedAsaasPayments(page = 1, perPage = 25, status = 'pendente') {
  const filter = status && status !== 'todos' ? `status = '${status}'` : ''
  return await pb.collection('unmatched_asaas_payments').getList(page, perPage, {
    filter,
    sort: '-created',
    expand: 'member_candidato,payment_conciliado',
  })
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

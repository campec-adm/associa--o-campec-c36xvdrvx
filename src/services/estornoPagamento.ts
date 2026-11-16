import pb from '@/lib/pocketbase/client'
import type { Payment } from '@/types/association'

/** Pagamento originado no Asaas (baixa via webhook/sync Asaas). */
export function isPagamentoAsaas(p: Payment): boolean {
  return (p.origem || '').toLowerCase().trim() === 'asaas' || !!p.asaas_payment_id
}

/** true quando o pagamento tem cobrança correspondente no Asaas (exige conferência lá). */
export function temCobrancaAsaas(p: Payment): boolean {
  return !!p.asaas_payment_id
}

function dataLocalIso(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/**
 * Estorna um pagamento pago (inclusive de origem Asaas cuja baixa veio do sync):
 * status vira 'estornado', data_pagamento/valor_total_pago são limpos e o motivo
 * é gravado no início da observação, com menção à cobrança do Asaas quando houver.
 * O numero_recibo NÃO é alterado (recibo emitido fica invalidado, número não reutilizado).
 */
export async function estornarPagamento(payment: Payment, motivo: string) {
  const texto = motivo.trim()
  if (!texto) throw new Error('Informe o motivo do estorno.')
  let prefixo = `[ESTORNADO em ${dataLocalIso()}] ${texto}`
  if (payment.asaas_payment_id) {
    prefixo += ` — conferir cobrança no Asaas (${payment.asaas_payment_id})`
  }
  const observacao = payment.observacao ? `${prefixo} | ${payment.observacao}` : prefixo
  return pb.collection('payments').update(payment.id, {
    status: 'estornado',
    data_pagamento: '',
    valor_total_pago: 0,
    observacao,
  })
}

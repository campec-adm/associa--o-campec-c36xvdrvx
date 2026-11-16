import pb from '@/lib/pocketbase/client'
import type { Payment } from '@/types/association'

/** Pagamento originado no Asaas: o estorno manual é bloqueado (cancelar no Asaas + sincronizar). */
export function isPagamentoAsaas(p: Payment): boolean {
  return (p.origem || '').toLowerCase().trim() === 'asaas' || !!p.asaas_payment_id
}

function dataLocalIso(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/**
 * Estorna um pagamento pago: status vira 'estornado', data_pagamento é limpa e o
 * motivo é gravado no início da observação. O numero_recibo NÃO é alterado.
 */
export async function estornarPagamento(payment: Payment, motivo: string) {
  const texto = motivo.trim()
  if (!texto) throw new Error('Informe o motivo do estorno.')
  const prefixo = `[ESTORNADO em ${dataLocalIso()}] ${texto}`
  const observacao = payment.observacao ? `${prefixo} | ${payment.observacao}` : prefixo
  return pb.collection('payments').update(payment.id, {
    status: 'estornado',
    data_pagamento: '',
    observacao,
  })
}

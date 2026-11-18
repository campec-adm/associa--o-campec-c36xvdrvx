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

export type EstornoSnapshot = {
  status_anterior?: string
  data_pagamento?: string
  valor_total_pago?: number
}

function dataLocalIso(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/**
 * Estorna um pagamento pago (inclusive de origem Asaas cuja baixa veio do sync):
 * status vira 'estornado', data_pagamento/valor_total_pago são limpos, o motivo
 * é gravado no início da observação (com menção à cobrança do Asaas quando houver)
 * e é gravado o snapshot {status_anterior, data_pagamento, valor_total_pago} para
 * permitir o "Desfazer estorno". O numero_recibo NÃO é alterado.
 */
export async function estornarPagamento(payment: Payment, motivo: string) {
  const texto = motivo.trim()
  if (!texto) throw new Error('Informe o motivo do estorno.')
  let prefixo = `[ESTORNADO em ${dataLocalIso()}] ${texto}`
  if (payment.asaas_payment_id) {
    prefixo += ` — conferir cobrança no Asaas (${payment.asaas_payment_id})`
  }
  const observacao = payment.observacao ? `${prefixo} | ${payment.observacao}` : prefixo
  const snapshot: EstornoSnapshot = {
    status_anterior: payment.status || 'pago',
    data_pagamento: payment.data_pagamento || '',
    valor_total_pago: payment.valor_total_pago ?? payment.valor ?? 0,
  }
  return pb.collection('payments').update(payment.id, {
    status: 'estornado',
    data_pagamento: '',
    valor_total_pago: 0,
    observacao,
    estorno_snapshot: snapshot,
  })
}

/**
 * Desfaz um estorno (cancelamento de estorno feito por erro do operador):
 * restaura status/data/valor do snapshot gravado no ato do estorno (ou, sem
 * snapshot, usa os valores informados na UI), registra a auditoria
 * "[ESTORNO DESFEITO em AAAA-MM-DD] por <usuário> — <motivo>" no início da
 * observação e limpa o snapshot.
 */
export async function desfazerEstornoPagamento(
  payment: Payment,
  motivo: string,
  usuarioNome: string,
  dadosManuais?: { data_pagamento?: string; valor_total_pago?: number },
) {
  const texto = motivo.trim()
  if (!texto) throw new Error('Informe o motivo do desfazimento.')
  if (!usuarioNome || !usuarioNome.trim()) throw new Error('Usuário não identificado.')

  const snap = (payment.estorno_snapshot || null) as EstornoSnapshot | null
  const temSnapshot = !!(snap && (snap.valor_total_pago || snap.data_pagamento))
  if (!temSnapshot && !dadosManuais?.valor_total_pago) {
    throw new Error(
      'Sem snapshot do estorno e sem valor informado — informe data e valor para restaurar.',
    )
  }

  const statusAnterior = snap?.status_anterior || 'pago'
  const dataRestaurar = snap?.data_pagamento || dadosManuais?.data_pagamento || ''
  const valorRestaurar = snap?.valor_total_pago ?? dadosManuais?.valor_total_pago ?? 0
  const dataDesf = dataLocalIso()

  let prefixo = `[ESTORNO DESFEITO em ${dataDesf}] por ${usuarioNome.trim()} — ${texto}`
  if (payment.asaas_payment_id) {
    prefixo += ` — conferir cobrança no Asaas (${payment.asaas_payment_id})`
  }
  const observacao = payment.observacao ? `${prefixo} | ${payment.observacao}` : prefixo

  return pb.collection('payments').update(payment.id, {
    status: statusAnterior || 'pago',
    data_pagamento: dataRestaurar,
    valor_total_pago: valorRestaurar,
    observacao,
    estorno_snapshot: null,
    estorno_desfeito_por: usuarioNome.trim(),
    estorno_desfeito_em: new Date().toISOString().slice(0, 19) + 'Z',
  })
}

/** true quando o pagamento tem dados suficientes para desfazer sem digitar data/valor. */
export function temSnapshotRestauravel(p: Payment): boolean {
  const snap = (p.estorno_snapshot || null) as EstornoSnapshot | null
  return !!(snap && (snap.valor_total_pago || snap.data_pagamento))
}

import pb from '@/lib/pocketbase/client'
import type { Payment } from '@/types/association'

/**
 * Lista pagamentos pagos marcados como duplicados (flag duplicado = true),
 * com o associado expandido para nome/controle.
 */
export async function listarPagamentosDuplicados(page = 1, perPage = 50) {
  return pb.collection('payments').getList(page, perPage, {
    filter: "status = 'pago' && duplicado = true",
    sort: '-updated',
    expand: 'member',
    requestKey: null,
  })
}

/**
 * "Manter como válido": remove a marca de duplicado e o trecho de observação
 * de duplicidade — o registro volta a contar nos totais recebidos
 * (dashboards/mensalidades somam quando `duplicado != true`) e a importação
 * mensal deixa de bloquear a reimportação da competência.
 * Garante status 'pago' (a marcação da migration pode ter puxado para
 * pendente). Registra quem e quando agiu nos campos de auditoria
 * duplicado_conferido_por / duplicado_conferido_em (migration 0157).
 */
export async function manterComoValido(payment: Payment, operadorNome: string) {
  const obsOriginal = payment.observacao || ''
  const marcador = / ?\|?\s*REGISTRO DUPLICADO[^|]*/i
  const novaObs = obsOriginal.replace(marcador, '').trim()
  return pb.collection('payments').update(payment.id, {
    duplicado: false,
    observacao: novaObs,
    status: 'pago',
    duplicado_conferido_por: operadorNome,
    duplicado_conferido_em: new Date().toISOString(),
  })
}

/**
 * "Confirmar duplicado": mantém a marca e grava/edita a justificativa na
 * observação (remonta o texto sem o marcador antigo + justificativa nova).
 * Registra quem e quando agiu nos campos de auditoria da conferência.
 */
export async function confirmarDuplicado(
  payment: Payment,
  justificativa: string,
  operadorNome: string,
) {
  const obsOriginal = payment.observacao || ''
  const marcador = / ?\|?\s*REGISTRO DUPLICADO[^|]*/i
  const semMarca = obsOriginal.replace(marcador, '').trim()
  const novaObs = (semMarca ? semMarca + ' | ' : '') + justificativa
  return pb.collection('payments').update(payment.id, {
    duplicado: true,
    observacao: novaObs,
    status: 'pago',
    duplicado_conferido_por: operadorNome,
    duplicado_conferido_em: new Date().toISOString(),
  })
}

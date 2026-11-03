/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook disparado após atualização em benefit_requests.
 * Quando o status muda para 'aprovada' (e o tipo é natalidade, funeral_conjuge ou solidariedade),
 * cria automaticamente um registro na fila de pagamentos (benefit_payments)
 * com status 'aguardando', copiando associado, valor, dados bancários/PIX e auditoria do aprovador.
 *
 * É IDEMPOTENTE: caso já exista um registro em benefit_payments com benefit_request = request.id,
 * não duplica.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const currentStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    // Apenas agir quando o status transitar para 'aprovada' ou caso ainda não exista pagamento para o requerimento aprovado
    if (currentStatus !== 'aprovada') {
      e.next()
      return
    }

    const tipo = current.getString('tipo')
    // Funeral do Titular não entra no fluxo de pagamentos (segue direto com a corretora Icatu)
    if (tipo === 'funeral_titular') {
      e.next()
      return
    }

    const reqId = current.id

    // Verificar se já existe pagamento criado para este requerimento (idempotência)
    let alreadyExists = false
    try {
      const existing = $app.findFirstRecordByData('benefit_payments', 'benefit_request', reqId)
      if (existing) {
        alreadyExists = true
      }
    } catch (_) {
      alreadyExists = false
    }

    if (alreadyExists) {
      e.next()
      return
    }

    const payCol = $app.findCollectionByNameOrId('benefit_payments')
    const payment = new Record(payCol)

    payment.set('benefit_request', reqId)

    const memberId = current.getString('member')
    if (memberId) {
      payment.set('member', memberId)
    }

    payment.set('member_cpf', current.getString('member_cpf'))
    payment.set('member_nome', current.getString('member_nome'))
    payment.set('benefit_type', tipo)
    const valorFinal =
      Number(current.getFloat('valor_aprovado')) ||
      Number(current.getFloat('valor_solicitado')) ||
      0
    payment.set('valor', valorFinal)

    // Dados bancários e PIX
    payment.set('banco', current.getString('banco'))
    payment.set('agencia', current.getString('agencia'))
    payment.set('conta', current.getString('conta'))
    payment.set('dgconta', current.getString('dgconta'))
    payment.set('chave_pix', current.getString('chave_pix'))
    payment.set('tipo_chave_pix', current.getString('tipo_chave_pix'))

    payment.set('status', 'aguardando')
    payment.set('aprovado_por', current.getString('decidido_por') || 'Diretoria')
    payment.set('aprovado_em', current.getString('data_decisao') || new Date().toISOString())

    $app.save(payment)
  } catch (err) {
    console.error('[benefit_payments_hook] Erro ao criar pagamento para benefício aprovado:', err)
  }

  e.next()
}, 'benefit_requests')

// Rota custom para geração em lote de mensalidades
routerAdd(
  'POST',
  '/backend/v1/mensalidades/gerar',
  (e) => {
    const body = e.requestInfo().body || {}
    const mesReferencia = body.mes_referencia // e.g. "2026-10-01" ou timestamp ISO
    const formaCobranca = body.forma_cobranca || 'holerite'
    const memberId = body.member_id // opcional

    if (!mesReferencia) {
      return e.json(400, { message: 'O campo mes_referencia é obrigatório.' })
    }

    // Ref normalize: YYYY-MM-01
    const d = new Date(mesReferencia)
    const ano = d.getUTCFullYear()
    const mes = String(d.getUTCMonth() + 1).padStart(2, '0')
    const refDateStr = ano + '-' + mes + '-01 00:00:00.000Z'

    const paymentsCol = $app.findCollectionByNameOrId('payments')
    let filter = "vinculo = 'associado'"
    if (memberId) {
      filter += " && id = '" + memberId.replace(/'/g, '') + "'"
    }

    // Buscar todos os associados elegíveis (usando paginação segura em lotes de 500 se necessário)
    let eligibleMembers = []
    let page = 0
    const pageSize = 500
    while (true) {
      const batch = $app.findRecordsByFilter('members', filter, 'nome', pageSize, page * pageSize)
      if (!batch || batch.length === 0) break
      eligibleMembers = eligibleMembers.concat(batch)
      if (batch.length < pageSize) break
      page++
    }

    let createdCount = 0
    let skippedCount = 0

    for (let i = 0; i < eligibleMembers.length; i++) {
      const m = eligibleMembers[i]
      const mid = m.id

      // Verificar se já existe mensalidade para este associado neste mês
      const checkFilter = "member = '" + mid + "' && mes_referencia ~ '" + ano + '-' + mes + "'"
      const existing = $app.findRecordsByFilter('payments', checkFilter, '', 1, 0)

      if (existing && existing.length > 0) {
        skippedCount++
        continue
      }

      // Mapear forma de cobrança a partir da forma de desconto do cadastro do associado:
      // 1 -> holerite, 2 -> debito, 3 -> boleto
      // Se não definido no cadastro do associado, utiliza o fallback informado na requisição (ou 'holerite')
      let formaAssociado = formaCobranca || 'holerite'
      const fd = m.getInt('formadesconto')
      if (fd === 1) {
        formaAssociado = 'holerite'
      } else if (fd === 2) {
        formaAssociado = 'debito'
      } else if (fd === 3) {
        formaAssociado = 'boleto'
      }

      const valorMensal = m.getFloat('valormensal') || 105.0
      const payment = new Record(paymentsCol)
      payment.set('member', mid)
      payment.set('mes_referencia', refDateStr)
      payment.set('valor', valorMensal)
      payment.set('desconto', 0)
      payment.set('status', 'pendente')
      payment.set('forma_cobranca', formaAssociado)
      payment.set('origem', 'lote')
      payment.set('observacao', 'Gerado automaticamente pelo sistema')
      $app.save(payment)
      createdCount++
    }

    return e.json(200, {
      success: true,
      created: createdCount,
      skipped: skippedCount,
      total_eligible: eligibleMembers.length,
      mes_referencia: refDateStr,
    })
  },
  $apis.requireAuth(),
)

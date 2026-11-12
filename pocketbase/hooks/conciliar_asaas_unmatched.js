// Endpoint autenticado para conciliação / baixa manual em 1 clique de pagamentos do Asaas
// POST /backend/v1/asaas/unmatched/conciliar
routerAdd(
  'POST',
  '/backend/v1/asaas/unmatched/conciliar',
  (e) => {
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const authRecord = e.auth

    const unmatchedId = String(body.unmatched_id || '').trim()
    const targetPaymentId = String(body.payment_id || '').trim()
    const targetMemberId = String(body.member_id || '').trim()
    const targetMesReferencia = String(body.mes_referencia || '').trim()
    const apenasMarcarConciliado = Boolean(body.apenas_marcar_conciliado)
    const justificativa = String(body.justificativa || '').trim()

    if (!unmatchedId) {
      return e.json(400, { success: false, error: 'O campo unmatched_id é obrigatório.' })
    }

    let unmatchedRec = null
    try {
      unmatchedRec = $app.findRecordById('unmatched_asaas_payments', unmatchedId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Registro da fila não encontrado.' })
    }

    if (unmatchedRec.getString('status') === 'conciliado') {
      return e.json(400, {
        success: false,
        error: 'Este pagamento já foi conciliado anteriormente.',
      })
    }

    const userName = authRecord ? authRecord.getString('name') || authRecord.email : 'Operador'

    // Caso A: O usuário optou por apenas marcar como conciliado sem gerar nova baixa
    // (ex.: motivo indicava que a mensalidade do mês já estava paga e não há duplicidade a baixar)
    if (apenasMarcarConciliado) {
      unmatchedRec.set('status', 'conciliado')
      unmatchedRec.set('conciliado_por', userName)
      unmatchedRec.set('data_conciliacao', new Date().toISOString())
      if (justificativa) {
        const motivoAtual = unmatchedRec.getString('motivo') || ''
        unmatchedRec.set(
          'motivo',
          motivoAtual
            ? motivoAtual + ' | [Baixa já existente / Conciliado manual]: ' + justificativa
            : '[Baixa já existente / Conciliado manual]: ' + justificativa,
        )
      }
      if (targetPaymentId) {
        unmatchedRec.set('payment_conciliado', targetPaymentId)
      }
      if (targetMemberId) {
        unmatchedRec.set('member_candidato', targetMemberId)
      }
      $app.save(unmatchedRec)

      return e.json(200, {
        success: true,
        message: 'Registro marcado como conciliado sem duplicar a baixa!',
        unmatched_id: unmatchedRec.id,
        payment_id: targetPaymentId || null,
      })
    }

    const asaasPaymentId = unmatchedRec.getString('asaas_payment_id')
    const asaasCustomerId = unmatchedRec.getString('asaas_customer_id')
    const paidValue = unmatchedRec.getFloat('valor') || 105.0
    const rawPayDate = unmatchedRec.getString('payment_date') || new Date().toISOString()
    const billingType = unmatchedRec.getString('billing_type') || 'BOLETO'

    // Extrair dados do raw_payload para identificar principal e juros/multa caso presentes
    let rawPayload = {}
    try {
      const rawPayloadStr = unmatchedRec.getString('raw_payload')
      if (rawPayloadStr) {
        rawPayload = JSON.parse(rawPayloadStr) || {}
      }
    } catch (_) {}

    const payloadOriginalVal =
      rawPayload.originalValue !== undefined && rawPayload.originalValue !== null
        ? parseFloat(rawPayload.originalValue)
        : null
    const payloadInterestVal =
      rawPayload.interestValue !== undefined && rawPayload.interestValue !== null
        ? parseFloat(rawPayload.interestValue)
        : null

    const itemPrincipal =
      payloadOriginalVal !== null && !isNaN(payloadOriginalVal) && payloadOriginalVal > 0
        ? payloadOriginalVal
        : paidValue

    let itemEncargos = 0
    if (payloadInterestVal !== null && !isNaN(payloadInterestVal) && payloadInterestVal >= 0) {
      itemEncargos = payloadInterestVal
    } else if (paidValue > itemPrincipal) {
      itemEncargos = Math.max(0, Math.round((paidValue - itemPrincipal) * 100) / 100)
    }

    // Permitir também que o operador informe juros/multa explicitamente no body se quiser
    if (body.juros_multa !== undefined && body.juros_multa !== null) {
      const manualJuros = parseFloat(body.juros_multa)
      if (!isNaN(manualJuros) && manualJuros >= 0) {
        itemEncargos = manualJuros
      }
    }

    const formatMoedaPtBr = (num) => {
      if (num === null || num === undefined || isNaN(num)) return '0,00'
      return Number(num).toFixed(2).replace('.', ',')
    }

    let paymentToUpdate = null

    // Caso 1: Foi fornecido um payment_id direto
    if (targetPaymentId) {
      try {
        paymentToUpdate = $app.findRecordById('payments', targetPaymentId)
      } catch (_) {
        return e.json(404, { success: false, error: 'Mensalidade de destino não encontrada.' })
      }
    }

    // Caso 2: Não forneceu payment_id, mas forneceu member_id (ou temos member_candidato)
    const effectiveMemberId = targetMemberId || unmatchedRec.getString('member_candidato') || ''

    if (!paymentToUpdate && effectiveMemberId) {
      let memberRec = null
      try {
        memberRec = $app.findRecordById('members', effectiveMemberId)
      } catch (_) {
        return e.json(404, { success: false, error: 'Associado indicado não encontrado.' })
      }

      // Procurar se há mensalidade aberta para o mês de referência informado ou mais antiga
      if (targetMesReferencia) {
        try {
          const mList = $app.findRecordsByFilter(
            'payments',
            "member = '" +
              memberRec.id +
              "' && mes_referencia ~ '" +
              targetMesReferencia.substring(0, 7) +
              "'",
            '-created',
            1,
            0,
          )
          if (mList && mList.length > 0) {
            paymentToUpdate = mList[0]
          }
        } catch (_) {}
      }

      // Se ainda não achou, pegar a pendente/atrasada mais antiga
      if (!paymentToUpdate) {
        try {
          const pendings = $app.findRecordsByFilter(
            'payments',
            "member = '" + memberRec.id + "' && (status = 'pendente' || status = 'atrasado')",
            'mes_referencia',
            1,
            0,
          )
          if (pendings && pendings.length > 0) {
            paymentToUpdate = pendings[0]
          }
        } catch (_) {}
      }

      // Se o associado não tinha nenhuma mensalidade criada, criar uma nova para ele
      if (!paymentToUpdate) {
        try {
          const paymentsCol = $app.findCollectionByNameOrId('payments')
          const newPay = new Record(paymentsCol)
          newPay.set('member', memberRec.id)

          const now = new Date()
          const year = now.getFullYear()
          const month = String(now.getMonth() + 1).padStart(2, '0')
          const refDate = targetMesReferencia
            ? targetMesReferencia.length === 7
              ? targetMesReferencia + '-01 00:00:00.000Z'
              : targetMesReferencia
            : `${year}-${month}-01 00:00:00.000Z`

          newPay.set('mes_referencia', refDate)
          const newPayVal =
            itemPrincipal > 0 ? itemPrincipal : memberRec.getFloat('valormensal') || 105.0
          newPay.set('valor', newPayVal)
          newPay.set('desconto', 0)
          newPay.set('status', 'pendente')
          newPay.set('forma_cobranca', 'boleto')
          newPay.set('observacao', 'Criada na conciliação manual Asaas')
          $app.save(newPay)
          paymentToUpdate = newPay
        } catch (crErr) {
          return e.json(500, {
            success: false,
            error: 'Erro ao gerar registro de mensalidade para o associado: ' + crErr,
          })
        }
      }
    }

    if (!paymentToUpdate) {
      return e.json(400, {
        success: false,
        error:
          'Não foi possível determinar a mensalidade a ser baixada. Selecione o associado ou a mensalidade.',
      })
    }

    // Preencher cpf/nome do associado vinculado se vierem vazios (registros antigos
    // conciliados antes dessa gravação ficavam só com o campo member preenchido)
    try {
      const payMemberId = paymentToUpdate.getString('member') || effectiveMemberId
      if (
        payMemberId &&
        (!paymentToUpdate.getString('cpf') || !paymentToUpdate.getString('nome'))
      ) {
        let memberForCpfNome = null
        try {
          memberForCpfNome = $app.findRecordById('members', payMemberId)
        } catch (_) {}
        if (memberForCpfNome) {
          if (!paymentToUpdate.getString('cpf') && memberForCpfNome.getString('cpf')) {
            paymentToUpdate.set('cpf', memberForCpfNome.getString('cpf'))
          }
          if (!paymentToUpdate.getString('nome') && memberForCpfNome.getString('nome')) {
            paymentToUpdate.set('nome', memberForCpfNome.getString('nome'))
          }
        }
      }
    } catch (_) {}

    // Efetuar a baixa da mensalidade
    // Regra 3 e 4: NÃO sobrescrever o valor da mensalidade (principal).
    // Gravar juros_multa e valor_total_pago nos campos próprios.
    const currentMensalidadeVal = paymentToUpdate.getFloat('valor')
    if ((!currentMensalidadeVal || currentMensalidadeVal <= 0) && itemPrincipal > 0) {
      paymentToUpdate.set('valor', itemPrincipal)
    }

    let obsTexto =
      'Baixa conciliada manualmente via painel Asaas (' +
      billingType +
      ') - Cobrança: ' +
      asaasPaymentId

    if (itemEncargos > 0.009) {
      obsTexto += ' (juros/multa R$ ' + formatMoedaPtBr(itemEncargos) + ')'
    }
    obsTexto += ' por ' + userName + (justificativa ? ' - Obs: ' + justificativa : '')

    paymentToUpdate.set('status', 'pago')
    paymentToUpdate.set('data_pagamento', rawPayDate)
    paymentToUpdate.set('forma_cobranca', 'boleto')
    paymentToUpdate.set('origem', 'asaas')
    paymentToUpdate.set('observacao', obsTexto)
    paymentToUpdate.set('juros_multa', itemEncargos)
    paymentToUpdate.set(
      'valor_total_pago',
      paidValue > 0 ? paidValue : paymentToUpdate.getFloat('valor') + itemEncargos,
    )
    if (asaasPaymentId) {
      paymentToUpdate.set('asaas_payment_id', asaasPaymentId)
    }
    if (asaasCustomerId) {
      paymentToUpdate.set('asaas_customer_id', asaasCustomerId)
    }
    $app.save(paymentToUpdate)

    // Atualizar registro na fila unmatched
    unmatchedRec.set('status', 'conciliado')
    unmatchedRec.set('payment_conciliado', paymentToUpdate.id)
    unmatchedRec.set('conciliado_por', userName)
    unmatchedRec.set('data_conciliacao', new Date().toISOString())
    if (paymentToUpdate.getString('member')) {
      unmatchedRec.set('member_candidato', paymentToUpdate.getString('member'))
    }
    $app.save(unmatchedRec)

    // Lançamento financeiro automático na conta Asaas (tipo virtual)
    try {
      let asaasAccount = null
      try {
        asaasAccount = $app.findFirstRecordByFilter(
          'accounts',
          "tipo = 'virtual' && apelido ~ 'Asaas' && ativa = true",
        )
      } catch (_) {
        try {
          asaasAccount = $app.findFirstRecordByFilter(
            'accounts',
            "tipo = 'virtual' && ativa = true",
          )
        } catch (_) {}
      }

      if (asaasAccount) {
        const totalConciliado = paymentToUpdate.getFloat('valor_total_pago') || paidValue || 105.0
        const memberDesc = candidateMember
          ? candidateMember.getString('nome')
          : unmatchedRec.getString('customer_name') || 'Associado'
        const compDesc = (paymentToUpdate.getString('mes_referencia') || '').substring(0, 7)

        const ftxCol = $app.findCollectionByNameOrId('finance_transactions')
        const ftx = new Record(ftxCol)
        ftx.set('conta', asaasAccount.id)
        ftx.set('tipo', 'entrada')
        ftx.set('valor', totalConciliado)
        ftx.set('data', paymentToUpdate.getString('data_pagamento') || new Date().toISOString())
        ftx.set('descricao', `Mensalidade ${compDesc} - ${memberDesc} (conciliação Asaas)`)
        ftx.set('origem', 'mensalidade')
        ftx.set('mensalidade', paymentToUpdate.id)
        $app.save(ftx)
      }
    } catch (errTx) {
      console.log('[FINANCE_TX] Erro ao registrar entrada Asaas:', errTx)
    }

    return e.json(200, {
      success: true,
      message: 'Mensalidade baixada e conciliada com sucesso!',
      payment_id: paymentToUpdate.id,
      unmatched_id: unmatchedRec.id,
    })
  },
  $apis.requireAuth(),
)

// Endpoint autenticado para marcar como ignorado / descartado com motivo
// POST /backend/v1/asaas/unmatched/ignorar
routerAdd(
  'POST',
  '/backend/v1/asaas/unmatched/ignorar',
  (e) => {
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const authRecord = e.auth

    const unmatchedId = String(body.unmatched_id || '').trim()
    const motivoIgnorado = String(body.motivo || '').trim()

    if (!unmatchedId) {
      return e.json(400, { success: false, error: 'O campo unmatched_id é obrigatório.' })
    }

    let unmatchedRec = null
    try {
      unmatchedRec = $app.findRecordById('unmatched_asaas_payments', unmatchedId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Registro da fila não encontrado.' })
    }

    const userName = authRecord ? authRecord.getString('name') || authRecord.email : 'Operador'
    unmatchedRec.set('status', 'ignorado')
    unmatchedRec.set('conciliado_por', userName + ' (descartado)')
    unmatchedRec.set('data_conciliacao', new Date().toISOString())

    const motivoAtual = unmatchedRec.getString('motivo') || ''
    const complemento = motivoIgnorado
      ? ' | [Descartado por ' + userName + ']: ' + motivoIgnorado
      : ' | [Descartado por ' + userName + ']'
    unmatchedRec.set('motivo', (motivoAtual + complemento).trim())

    $app.save(unmatchedRec)

    return e.json(200, {
      success: true,
      message: 'Cobrança descartada da fila com sucesso!',
      unmatched_id: unmatchedRec.id,
    })
  },
  $apis.requireAuth(),
)

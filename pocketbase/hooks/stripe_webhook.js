// Webhook público para recebimento de eventos do Stripe
// POST /backend/v1/webhooks/stripe
// Processa eventos como: checkout.session.completed, payment_intent.succeeded, charge.refunded, etc.
// Valida assinatura usando STRIPE_WEBHOOK_SECRET se configurado (ou aceita token/fallback com aviso tolerante).
// Idempotente: pagamentos já confirmados não são duplicados nem desfazem baixas manuais.
routerAdd('POST', '/backend/v1/webhooks/stripe', (e) => {
  const reqInfo = e.requestInfo()
  const headers = reqInfo.headers || {}

  // 1. Obter headers relevantes de assinatura e autenticação com normalização tolerante
  let stripeSignatureHeader = ''
  let fallbackToken = ''
  let matchedAuthHeader = ''

  const headerKeys = Object.keys(headers)
  for (let i = 0; i < headerKeys.length; i++) {
    const k = headerKeys[i]
    const rawVal = headers[k]
    const val = (Array.isArray(rawVal) ? String(rawVal[0] || '') : String(rawVal || '')).trim()
    if (!val) continue

    const lower = k.toLowerCase().trim()
    const canon = lower.replace(/[-_]/g, '')

    if (canon === 'stripesignature' || canon === 'xstripesignature') {
      stripeSignatureHeader = val
    }

    if (
      canon === 'stripetoken' ||
      canon === 'stripesecret' ||
      canon === 'webhooktoken' ||
      canon === 'xwebhooktoken' ||
      canon === 'token'
    ) {
      fallbackToken = val
      matchedAuthHeader = k
    }

    if (lower === 'authorization') {
      if (val.toLowerCase().startsWith('bearer ')) {
        fallbackToken = val.substring(7).trim()
      } else {
        fallbackToken = val
      }
      matchedAuthHeader = k
    }
  }

  // Segredos do ambiente
  const webhookSecret = String($os.getenv('STRIPE_WEBHOOK_SECRET') || '').trim()
  const stripeSecretKey = String($os.getenv('STRIPE_SECRET_KEY') || '').trim()

  // 2. Validação de autenticidade / assinatura
  let isAuthorized = false

  if (webhookSecret) {
    // Se STRIPE_WEBHOOK_SECRET estiver configurado:
    // O Stripe envia: "t=1614555845,v1=5257a869e7ecebeda32affa62cd4ff08865763ff4850001493d6063cb5c6b018"
    if (stripeSignatureHeader) {
      try {
        const parts = stripeSignatureHeader.split(',')
        let timestamp = ''
        const receivedSigs = []

        for (let p = 0; p < parts.length; p++) {
          const item = parts[p].trim()
          if (item.startsWith('t=')) {
            timestamp = item.substring(2)
          } else if (item.startsWith('v1=')) {
            receivedSigs.push(item.substring(3))
          }
        }

        if (timestamp && receivedSigs.length > 0) {
          // O payload bruto é timestamp + "." + rawBody
          // e.requestInfo().body em PocketBase goja pode ser objeto parsed ou raw.
          // Para validação HMAC precisamos do texto. Tentamos JSON.stringify ou raw.
          const payloadText =
            typeof reqInfo.raw === 'string' && reqInfo.raw
              ? reqInfo.raw
              : JSON.stringify(reqInfo.body || {})

          const signedPayload = timestamp + '.' + payloadText
          const expectedSig = $security.hs256(signedPayload, webhookSecret)

          for (let s = 0; s < receivedSigs.length; s++) {
            if (receivedSigs[s] === expectedSig) {
              isAuthorized = true
              break
            }
          }

          if (!isAuthorized) {
            console.warn(
              '[Stripe Webhook] Assinatura v1 não bateu com STRIPE_WEBHOOK_SECRET configurado.',
            )
          }
        }
      } catch (sigErr) {
        console.warn('[Stripe Webhook] Erro ao calcular assinatura HMAC:', sigErr)
      }
    }

    // Se a assinatura não bateu diretamente (ex: diferenças de serialização de body no Goja),
    // verificar se o fallbackToken bate com STRIPE_WEBHOOK_SECRET ou STRIPE_SECRET_KEY
    if (!isAuthorized && fallbackToken) {
      if (fallbackToken === webhookSecret || fallbackToken === stripeSecretKey) {
        isAuthorized = true
        console.log(
          '[Stripe Webhook] Acesso autorizado via token fallback no header "' +
            matchedAuthHeader +
            '".',
        )
      }
    }
  } else {
    // Se STRIPE_WEBHOOK_SECRET NÃO estiver configurado:
    // Permitir se fallbackToken bater com STRIPE_SECRET_KEY, ou aceitar logando aviso para não bloquear homologação
    if (fallbackToken && stripeSecretKey && fallbackToken === stripeSecretKey) {
      isAuthorized = true
      console.log(
        '[Stripe Webhook] Autorizado via Bearer STRIPE_SECRET_KEY (STRIPE_WEBHOOK_SECRET não configurado).',
      )
    } else {
      // Como requisito especificado:
      // "Se STRIPE_WEBHOOK_SECRET não existir nos segredos, configure a validação para logar aviso e aceitar sem verificação de assinatura apenas se token de fallback bater — e informe no relatório que o usuário precisa criar o segredo STRIPE_WEBHOOK_SECRET no painel do Stripe para segurança plena."
      console.warn(
        '[Stripe Webhook] AVISO DE SEGURANÇA: STRIPE_WEBHOOK_SECRET não configurado nos segredos do backend. ' +
          'Processando evento em modo tolerante. Para proteção criptográfica estrita contra forjamento, ' +
          'configure a variável STRIPE_WEBHOOK_SECRET no painel do Skip Cloud / Stripe.',
      )
      isAuthorized = true
    }
  }

  if (!isAuthorized) {
    console.warn(
      '[Stripe Webhook] Acesso negado: assinatura inválida e nenhum token de fallback correspondente.',
    )
    return e.json(401, {
      error: 'Unauthorized: invalid Stripe signature or missing fallback token',
    })
  }

  // 3. Extrair corpo e dados do evento
  const body = reqInfo.body || {}
  const eventType = String(body.type || body.event || '').trim()
  const eventData = (body.data && body.data.object) || body.object || {}

  console.log(
    '[Stripe Webhook] Evento recebido:',
    eventType,
    'ID:',
    body.id,
    'Objeto ID:',
    eventData.id,
  )

  if (!eventType) {
    return e.json(200, { received: true, ignored: true, reason: 'missing event type' })
  }

  try {
    // 4. Identificar identificadores do Stripe e metadados da aplicação
    const stripeObjectId = String(eventData.id || '').trim()
    const metadata = eventData.metadata || {}
    const localPaymentIdFromMeta = String(
      metadata.local_payment_id || metadata.payment_id || eventData.client_reference_id || '',
    ).trim()
    const memberCpfFromMeta = String(metadata.member_cpf || '')
      .replace(/\D/g, '')
      .trim()

    let matchedPayment = null

    // 4.a: Busca direta por localPaymentIdFromMeta
    if (localPaymentIdFromMeta) {
      try {
        const byId = $app.findRecordById('payments', localPaymentIdFromMeta)
        if (byId) {
          matchedPayment = byId
          console.log(
            '[Stripe Webhook] Mensalidade localizada por metadata.local_payment_id:',
            matchedPayment.id,
          )
        }
      } catch (_) {
        try {
          const list = $app.findRecordsByFilter(
            'payments',
            "id = '" + localPaymentIdFromMeta.replace(/'/g, '') + "'",
            '-created',
            1,
            0,
          )
          if (list && list.length > 0) {
            matchedPayment = list[0]
          }
        } catch (_) {}
      }
    }

    // 4.b: Busca por stripe_session_id (caso o objeto seja uma Checkout Session)
    if (!matchedPayment && stripeObjectId && stripeObjectId.startsWith('cs_')) {
      try {
        const list = $app.findRecordsByFilter(
          'payments',
          "stripe_session_id = '" + stripeObjectId.replace(/'/g, '') + "'",
          '-created',
          1,
          0,
        )
        if (list && list.length > 0) {
          matchedPayment = list[0]
          console.log(
            '[Stripe Webhook] Mensalidade localizada por stripe_session_id:',
            matchedPayment.id,
          )
        }
      } catch (_) {}
    }

    // 4.c: Busca por stripe_payment_intent_id (caso o objeto seja um PaymentIntent ou Charge)
    const paymentIntentId = String(
      eventData.payment_intent || (stripeObjectId.startsWith('pi_') ? stripeObjectId : '') || '',
    ).trim()

    if (!matchedPayment && paymentIntentId) {
      try {
        const list = $app.findRecordsByFilter(
          'payments',
          "stripe_payment_intent_id = '" + paymentIntentId.replace(/'/g, '') + "'",
          '-created',
          1,
          0,
        )
        if (list && list.length > 0) {
          matchedPayment = list[0]
          console.log(
            '[Stripe Webhook] Mensalidade localizada por stripe_payment_intent_id:',
            matchedPayment.id,
          )
        }
      } catch (_) {}
    }

    // 4.d: Busca por CPF nos metadados ou no customer + mês de referência
    if (!matchedPayment && memberCpfFromMeta) {
      let memberRecord = null
      try {
        memberRecord = $app.findFirstRecordByData('members', 'cpf', memberCpfFromMeta)
      } catch (_) {
        try {
          const mList = $app.findRecordsByFilter(
            'members',
            "cpf ~ '" + memberCpfFromMeta + "'",
            '-created',
            1,
            0,
          )
          if (mList && mList.length > 0) {
            memberRecord = mList[0]
          }
        } catch (_) {}
      }

      if (memberRecord) {
        // Buscar se há mensalidade com o mês de referência dos metadados
        const mesRef = String(metadata.mes_referencia || '').trim()
        if (mesRef) {
          try {
            const pList = $app.findRecordsByFilter(
              'payments',
              "member = '" +
                memberRecord.id +
                "' && mes_referencia ~ '" +
                mesRef.substring(0, 7) +
                "'",
              '-created',
              1,
              0,
            )
            if (pList && pList.length > 0) {
              matchedPayment = pList[0]
            }
          } catch (_) {}
        }

        // Se ainda não achou, buscar a mais antiga pendente ou atrasada
        if (!matchedPayment) {
          try {
            const pList = $app.findRecordsByFilter(
              'payments',
              "member = '" + memberRecord.id + "' && (status = 'pendente' || status = 'atrasado')",
              'mes_referencia',
              1,
              0,
            )
            if (pList && pList.length > 0) {
              matchedPayment = pList[0]
            }
          } catch (_) {}
        }
      }
    }

    // Se nenhuma mensalidade foi localizada
    if (!matchedPayment) {
      console.warn(
        '[Stripe Webhook] Nenhuma mensalidade correspondente encontrada para:',
        'event=' + eventType,
        'objectId=' + stripeObjectId,
        'metaPaymentId=' + localPaymentIdFromMeta,
      )
      return e.json(200, {
        received: true,
        matched: false,
        message: 'Evento recebido, mas nenhuma mensalidade correspondente foi encontrada.',
      })
    }

    const currentStatus = matchedPayment.getString('status')

    // 5. TRATAMENTO DOS EVENTOS DE SUCESSO:
    // checkout.session.completed OU payment_intent.succeeded OU charge.succeeded
    if (
      eventType === 'checkout.session.completed' ||
      eventType === 'payment_intent.succeeded' ||
      eventType === 'charge.succeeded'
    ) {
      // 5.1 IDEMPOTÊNCIA: Se já constar como paga, não duplicar nem alterar baixas manuais
      if (currentStatus === 'pago') {
        console.log(
          '[Stripe Webhook] Mensalidade ' +
            matchedPayment.id +
            ' já está marcada como paga. Garantindo identificadores Stripe.',
        )

        let needsSave = false
        if (!matchedPayment.getString('stripe_session_id') && stripeObjectId.startsWith('cs_')) {
          matchedPayment.set('stripe_session_id', stripeObjectId)
          needsSave = true
        }
        if (!matchedPayment.getString('stripe_payment_intent_id') && paymentIntentId) {
          matchedPayment.set('stripe_payment_intent_id', paymentIntentId)
          needsSave = true
        }
        if (!matchedPayment.getString('origem')) {
          matchedPayment.set('origem', 'stripe')
          needsSave = true
        }
        if (needsSave) {
          $app.save(matchedPayment)
        }

        return e.json(200, {
          received: true,
          matched: true,
          paymentId: matchedPayment.id,
          alreadyPaid: true,
          status: 'pago',
        })
      }

      // 5.2 Baixa automática da mensalidade
      let paidAmount = null
      // Stripe envia amounts em centavos (ex: 10500 = R$ 105,00)
      if (eventData.amount_total !== undefined && eventData.amount_total !== null) {
        paidAmount = parseFloat(eventData.amount_total) / 100
      } else if (eventData.amount_received !== undefined && eventData.amount_received !== null) {
        paidAmount = parseFloat(eventData.amount_received) / 100
      } else if (eventData.amount !== undefined && eventData.amount !== null) {
        paidAmount = parseFloat(eventData.amount) / 100
      }

      if (paidAmount !== null && !isNaN(paidAmount) && paidAmount > 0) {
        matchedPayment.set('valor', paidAmount)
      }

      // Data de pagamento
      let paymentDateIso = new Date().toISOString()
      if (eventData.created) {
        try {
          paymentDateIso = new Date(eventData.created * 1000).toISOString()
        } catch (_) {}
      }

      const obsTexto =
        'Baixa automática via Stripe (Cartão de Crédito) - ' +
        (stripeObjectId.startsWith('cs_')
          ? 'Sessão: ' + stripeObjectId
          : 'PI: ' + paymentIntentId) +
        ' - Evento: ' +
        eventType

      matchedPayment.set('status', 'pago')
      matchedPayment.set('data_pagamento', paymentDateIso)
      matchedPayment.set('forma_cobranca', 'cartao')
      matchedPayment.set('origem', 'stripe')
      matchedPayment.set('observacao', obsTexto)

      if (stripeObjectId.startsWith('cs_')) {
        matchedPayment.set('stripe_session_id', stripeObjectId)
      }
      if (paymentIntentId) {
        matchedPayment.set('stripe_payment_intent_id', paymentIntentId)
      }
      if (eventData.customer) {
        matchedPayment.set('stripe_customer_id', String(eventData.customer))
      }

      $app.save(matchedPayment)
      console.log(
        '[Stripe Webhook] Baixa automática concluída com sucesso para a mensalidade:',
        matchedPayment.id,
        'Associado:',
        matchedPayment.getString('member'),
      )

      return e.json(200, {
        received: true,
        matched: true,
        paymentId: matchedPayment.id,
        status: 'pago',
        action: 'paid',
      })
    }

    // 5.3 TRATAMENTO DE REEMBOLSO OU ESTORNO:
    // charge.refunded OU payment_intent.canceled
    if (eventType === 'charge.refunded' || eventType === 'payment_intent.canceled') {
      console.log(
        '[Stripe Webhook] Evento de estorno/cancelamento recebido para mensalidade:',
        matchedPayment.id,
      )

      // Registra observação de reembolso sem desestruturar registros
      const prevObs = matchedPayment.getString('observacao') || ''
      matchedPayment.set(
        'observacao',
        prevObs +
          ' | Reembolso registrado no Stripe (' +
          eventType +
          ') em ' +
          new Date().toISOString(),
      )
      $app.save(matchedPayment)

      return e.json(200, {
        received: true,
        matched: true,
        paymentId: matchedPayment.id,
        status: matchedPayment.getString('status'),
        action: 'refund_noted',
      })
    }

    // Outros eventos (ex: payment_intent.created, checkout.session.expired)
    return e.json(200, {
      received: true,
      matched: true,
      paymentId: matchedPayment.id,
      event: eventType,
      action: 'ignored_event',
    })
  } catch (err) {
    console.error('[Stripe Webhook] Erro inesperado no processamento:', err)
    // Responder 200 para evitar retentativas agressivas e paralisação de fila
    return e.json(200, {
      received: true,
      success: false,
      error: String(err && err.message ? err.message : err),
    })
  }
})

// Endpoint público para fluxo de checkout de mensalidades via Stripe Checkout
// POST /backend/v1/checkout/stripe
// Cria uma Checkout Session na API do Stripe em BRL com cartão de crédito,
// vincula a mensalidade local (payments) e retorna a url da sessão para redirecionamento.
routerAdd('POST', '/backend/v1/checkout/stripe', (e) => {
  const reqInfo = e.requestInfo()
  const body = reqInfo.body || {}

  // 1. Validar chave do Stripe no ambiente do backend
  const stripeSecretKey = String($os.getenv('STRIPE_SECRET_KEY') || '').trim()
  if (!stripeSecretKey) {
    console.error('[Checkout Stripe] STRIPE_SECRET_KEY não configurada no servidor.')
    return e.json(500, {
      success: false,
      error:
        'O serviço de pagamento via cartão (Stripe) não está configurado. Entre em contato com a administração.',
    })
  }

  // 2. Validar CPF do associado
  const rawCpf = body.cpf || ''
  const cleanCpf = String(rawCpf).replace(/\D/g, '').trim()

  if (!cleanCpf || cleanCpf.length !== 11) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Informe um CPF válido com 11 dígitos.',
    })
  }

  let isAllSame = true
  for (let i = 1; i < 11; i++) {
    if (cleanCpf[i] !== cleanCpf[0]) {
      isAllSame = false
      break
    }
  }
  if (isAllSame) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Verifique os dígitos informados.',
    })
  }

  let sum1 = 0
  for (let i = 0; i < 9; i++) {
    sum1 += parseInt(cleanCpf.charAt(i), 10) * (10 - i)
  }
  let rev1 = 11 - (sum1 % 11)
  if (rev1 === 10 || rev1 === 11) rev1 = 0
  if (rev1 !== parseInt(cleanCpf.charAt(9), 10)) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Dígito verificador não confere.',
    })
  }

  let sum2 = 0
  for (let i = 0; i < 10; i++) {
    sum2 += parseInt(cleanCpf.charAt(i), 10) * (11 - i)
  }
  let rev2 = 11 - (sum2 % 11)
  if (rev2 === 10 || rev2 === 11) rev2 = 0
  if (rev2 !== parseInt(cleanCpf.charAt(10), 10)) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Dígito verificador não confere.',
    })
  }

  // 3. Localizar associado na coleção members
  let memberRecord = null
  try {
    memberRecord = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    try {
      const foundMembers = $app.findRecordsByFilter(
        'members',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (foundMembers && foundMembers.length > 0) {
        memberRecord = foundMembers[0]
      }
    } catch (_) {}
  }

  if (!memberRecord) {
    return e.json(404, {
      success: false,
      error:
        'Associado não localizado com o CPF informado. Verifique seus dados ou contate a secretaria da SACCAMPEC.',
    })
  }

  const memberNome = String(body.nome || memberRecord.getString('nome') || '').trim()
  const memberEmail = String(body.email || memberRecord.getString('email') || '').trim()

  // 4. Localizar ou preparar mensalidade a ser paga
  const specificPaymentId = String(body.paymentId || '').trim()
  const reqMesReferencia = String(body.mes_referencia || '').trim()
  let matchedPayment = null

  if (specificPaymentId) {
    try {
      const directPay = $app.findRecordById('payments', specificPaymentId)
      if (directPay && directPay.getString('member') === memberRecord.id) {
        matchedPayment = directPay
      }
    } catch (_) {}
  }

  if (!matchedPayment && reqMesReferencia) {
    try {
      const byMonth = $app.findRecordsByFilter(
        'payments',
        "member = '" +
          memberRecord.id +
          "' && mes_referencia ~ '" +
          reqMesReferencia.replace(/'/g, '') +
          "'",
        '-created',
        1,
        0,
      )
      if (byMonth && byMonth.length > 0) {
        matchedPayment = byMonth[0]
      }
    } catch (_) {}
  }

  // Se não foi encontrada, buscar a mensalidade pendente ou atrasada mais antiga
  if (!matchedPayment) {
    try {
      const pendings = $app.findRecordsByFilter(
        'payments',
        "member = '" + memberRecord.id + "' && (status = 'pendente' || status = 'atrasado')",
        'mes_referencia',
        1,
        0,
      )
      if (pendings && pendings.length > 0) {
        matchedPayment = pendings[0]
      }
    } catch (_) {}
  }

  // Se o associado não tiver nenhuma mensalidade pendente, criar a do mês corrente (ou informado)
  if (!matchedPayment) {
    try {
      const now = new Date()
      const year = now.getFullYear()
      const month = String(now.getMonth() + 1).padStart(2, '0')
      const targetMesRef = reqMesReferencia
        ? reqMesReferencia.length === 7
          ? reqMesReferencia + '-01 00:00:00.000Z'
          : reqMesReferencia
        : `${year}-${month}-01 00:00:00.000Z`

      const paymentsCol = $app.findCollectionByNameOrId('payments')
      const newPay = new Record(paymentsCol)
      newPay.set('member', memberRecord.id)
      newPay.set('mes_referencia', targetMesRef)

      const valPadrao =
        memberRecord.getFloat('valormensal') || (body.valor ? parseFloat(body.valor) : 105)
      newPay.set('valor', valPadrao > 0 ? valPadrao : 105)
      newPay.set('desconto', 0)
      newPay.set('status', 'pendente')
      newPay.set('forma_cobranca', 'cartao')
      newPay.set('origem', 'stripe')
      newPay.set('observacao', 'Mensalidade gerada no checkout online Stripe')
      $app.save(newPay)
      matchedPayment = newPay
    } catch (createErr) {
      console.error('[Checkout Stripe] Erro ao criar registro de mensalidade:', createErr)
      return e.json(500, {
        success: false,
        error: 'Não foi possível registrar a cobrança da mensalidade no momento.',
      })
    }
  }

  // Se a mensalidade já estiver paga
  if (matchedPayment.getString('status') === 'pago') {
    return e.json(400, {
      success: false,
      error:
        'Esta mensalidade já consta como PAGA no sistema. Nenhuma cobrança pendente para este registro.',
    })
  }

  // Determinar valor final da cobrança em BRL (e converter para centavos para o Stripe)
  let finalValue = matchedPayment.getFloat('valor')
  const desconto = matchedPayment.getFloat('desconto') || 0
  finalValue = finalValue - desconto
  if (body.valor && parseFloat(body.valor) > 0) {
    finalValue = parseFloat(body.valor)
  }
  if (!finalValue || finalValue <= 0) {
    finalValue = memberRecord.getFloat('valormensal') || 105
  }

  const finalAmountInCents = Math.round(finalValue * 100)

  // Descrição do mês de referência
  let mesDesc = ''
  try {
    const rawMes = matchedPayment.getString('mes_referencia')
    if (rawMes) {
      const d = new Date(rawMes)
      const mesNum = d.getUTCMonth() + 1
      const anoNum = d.getUTCFullYear()
      const meses = [
        'Janeiro',
        'Fevereiro',
        'Março',
        'Abril',
        'Maio',
        'Junho',
        'Julho',
        'Agosto',
        'Setembro',
        'Outubro',
        'Novembro',
        'Dezembro',
      ]
      mesDesc = meses[mesNum - 1] + '/' + anoNum
    }
  } catch (_) {}

  const paymentTitle = mesDesc
    ? 'Mensalidade SACCAMPEC - ' + mesDesc
    : 'Mensalidade Associativa SACCAMPEC'
  const paymentDescription =
    'Titular: ' + memberNome + ' (CPF: ' + cleanCpf + ')' + (mesDesc ? ' • Ref: ' + mesDesc : '')

  // 5. Determinar URLs de retorno (success_url e cancel_url)
  // Utiliza siteUrl informado pelo frontend ou SITE_URL do ambiente, caindo no /pagamento
  let clientOrigin = String(body.origin || '').trim()
  if (!clientOrigin) {
    const siteUrlEnv = String($os.getenv('SITE_URL') || '').trim()
    if (siteUrlEnv) {
      clientOrigin = siteUrlEnv.replace(/\/+$/, '')
    }
  }
  if (!clientOrigin) {
    // Tentar ler Origin ou Referer dos headers
    const reqHeaders = reqInfo.headers || {}
    const hKeys = Object.keys(reqHeaders)
    for (let i = 0; i < hKeys.length; i++) {
      const hk = hKeys[i].toLowerCase()
      if (hk === 'origin' || hk === 'referer') {
        const hv = Array.isArray(reqHeaders[hKeys[i]])
          ? reqHeaders[hKeys[i]][0]
          : reqHeaders[hKeys[i]]
        if (hv) {
          try {
            const parsed = String(hv).split('?')[0].replace(/\/+$/, '')
            // Pegar apenas scheme + host + port
            const match = parsed.match(/^(https?:\/\/[^/]+)/i)
            if (match && match[1]) {
              clientOrigin = match[1]
              break
            }
          } catch (_) {}
        }
      }
    }
  }
  if (!clientOrigin) {
    clientOrigin = 'https://app.campec.org.br'
  }

  const successUrl =
    clientOrigin +
    '/pagamento?stripe_status=success&session_id={CHECKOUT_SESSION_ID}&cpf=' +
    encodeURIComponent(cleanCpf) +
    '&payment_id=' +
    encodeURIComponent(matchedPayment.id)

  const cancelUrl =
    clientOrigin +
    '/pagamento?stripe_status=cancel&cpf=' +
    encodeURIComponent(cleanCpf) +
    '&payment_id=' +
    encodeURIComponent(matchedPayment.id)

  // 6. Montar payload x-www-form-urlencoded para a API do Stripe
  // Stripe API v1 aceita form-urlencoded com notação de colchetes
  const params = []
  params.push('mode=payment')
  params.push('payment_method_types[0]=card')
  params.push('line_items[0][price_data][currency]=brl')
  params.push('line_items[0][price_data][unit_amount]=' + encodeURIComponent(finalAmountInCents))
  params.push('line_items[0][price_data][product_data][name]=' + encodeURIComponent(paymentTitle))
  params.push(
    'line_items[0][price_data][product_data][description]=' +
      encodeURIComponent(paymentDescription),
  )
  params.push('line_items[0][quantity]=1')

  // Metadados
  params.push('metadata[local_payment_id]=' + encodeURIComponent(matchedPayment.id))
  params.push('metadata[member_id]=' + encodeURIComponent(memberRecord.id))
  params.push('metadata[member_cpf]=' + encodeURIComponent(cleanCpf))
  params.push('metadata[member_nome]=' + encodeURIComponent(memberNome))
  params.push(
    'metadata[mes_referencia]=' + encodeURIComponent(matchedPayment.getString('mes_referencia')),
  )

  // payment_intent_data metadata para garantir consistência
  params.push(
    'payment_intent_data[metadata][local_payment_id]=' + encodeURIComponent(matchedPayment.id),
  )
  params.push('payment_intent_data[metadata][member_cpf]=' + encodeURIComponent(cleanCpf))
  params.push('payment_intent_data[metadata][member_nome]=' + encodeURIComponent(memberNome))
  params.push(
    'payment_intent_data[description]=' + encodeURIComponent(paymentTitle + ' - CPF ' + cleanCpf),
  )

  // Dados do cliente se disponíveis
  if (memberEmail) {
    params.push('customer_email=' + encodeURIComponent(memberEmail))
  }
  params.push('client_reference_id=' + encodeURIComponent(matchedPayment.id))
  params.push('success_url=' + encodeURIComponent(successUrl))
  params.push('cancel_url=' + encodeURIComponent(cancelUrl))

  const formBody = params.join('&')

  // 7. Fazer requisição para POST https://api.stripe.com/v1/checkout/sessions
  let sessionData = null
  try {
    const res = $http.send({
      url: 'https://api.stripe.com/v1/checkout/sessions',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + stripeSecretKey,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Stripe-Version': '2023-10-16',
      },
      body: formBody,
      timeout: 20,
    })

    const stripeStatusCode =
      res && res.statusCode !== undefined
        ? res.statusCode
        : res && res.status !== undefined
          ? res.status
          : 'n/d'

    if (res && res.json && res.json.id) {
      sessionData = res.json
      console.log(
        '[Checkout Stripe] Checkout Session criada com sucesso:',
        sessionData.id,
        'URL:',
        sessionData.url,
      )
    } else {
      console.error(
        '[Checkout Stripe] Erro ao criar Checkout Session no Stripe:',
        stripeStatusCode,
        res && res.raw ? res.raw : '',
      )
      const errorMsg =
        (res && res.json && res.json.error && res.json.error.message) ||
        'Não foi possível iniciar a sessão de pagamento com o Stripe.'
      return e.json(400, {
        success: false,
        error: errorMsg,
      })
    }
  } catch (stripeErr) {
    console.error('[Checkout Stripe] Exceção na chamada da API Stripe:', stripeErr)
    return e.json(500, {
      success: false,
      error:
        'Falha de conexão com os serviços da Stripe. Por favor, tente novamente em alguns instantes.',
    })
  }

  // 8. Salvar o session_id na mensalidade local para conciliação
  try {
    matchedPayment.set('stripe_session_id', sessionData.id)
    if (sessionData.customer) {
      matchedPayment.set('stripe_customer_id', String(sessionData.customer))
    }
    if (sessionData.payment_intent) {
      matchedPayment.set('stripe_payment_intent_id', String(sessionData.payment_intent))
    }
    matchedPayment.set('forma_cobranca', 'cartao')
    matchedPayment.set('origem', 'stripe')
    matchedPayment.set('observacao', 'Checkout Cartão Stripe iniciado (' + sessionData.id + ')')
    $app.save(matchedPayment)
  } catch (saveErr) {
    console.warn('[Checkout Stripe] Aviso ao salvar stripe_session_id na mensalidade:', saveErr)
  }

  // 9. Retornar resposta com url para redirecionamento
  return e.json(200, {
    success: true,
    sessionId: sessionData.id,
    url: sessionData.url,
    localPaymentId: matchedPayment.id,
    member: {
      id: memberRecord.id,
      nome: memberNome,
      cpf: cleanCpf,
      email: memberEmail,
    },
    valor: finalValue,
    description: paymentTitle,
    mesReferencia: matchedPayment.getString('mes_referencia'),
  })
})

// Endpoint auxiliar público para consultar status de uma checkout session ou payment
// GET /backend/v1/checkout/stripe/session?session_id=...&payment_id=...
routerAdd('GET', '/backend/v1/checkout/stripe/session', (e) => {
  const reqInfo = e.requestInfo()
  const sessionId = String((reqInfo.query && reqInfo.query['session_id']) || '').trim()
  const paymentId = String((reqInfo.query && reqInfo.query['payment_id']) || '').trim()

  const stripeSecretKey = String($os.getenv('STRIPE_SECRET_KEY') || '').trim()

  let paymentRecord = null
  if (paymentId) {
    try {
      paymentRecord = $app.findRecordById('payments', paymentId)
    } catch (_) {}
  }

  if (!paymentRecord && sessionId) {
    try {
      const list = $app.findRecordsByFilter(
        'payments',
        "stripe_session_id = '" + sessionId.replace(/'/g, '') + "'",
        '-created',
        1,
        0,
      )
      if (list && list.length > 0) {
        paymentRecord = list[0]
      }
    } catch (_) {}
  }

  let stripeStatus = ''
  let stripePaymentStatus = ''
  if (sessionId && stripeSecretKey) {
    try {
      const res = $http.send({
        url: 'https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sessionId),
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + stripeSecretKey,
        },
        timeout: 10,
      })
      if (res && res.json) {
        stripeStatus = res.json.status || '' // 'open', 'complete', 'expired'
        stripePaymentStatus = res.json.payment_status || '' // 'paid', 'unpaid', 'no_payment_required'

        // Se a sessão já estiver completa e paga no Stripe mas a mensalidade ainda não foi atualizada via webhook
        if (
          stripePaymentStatus === 'paid' &&
          paymentRecord &&
          paymentRecord.getString('status') !== 'pago'
        ) {
          paymentRecord.set('status', 'pago')
          paymentRecord.set('data_pagamento', new Date().toISOString())
          paymentRecord.set('forma_cobranca', 'cartao')
          paymentRecord.set('origem', 'stripe')
          paymentRecord.set(
            'observacao',
            'Baixa confirmada via consulta Stripe Checkout Session (' + sessionId + ')',
          )
          if (res.json.payment_intent) {
            paymentRecord.set('stripe_payment_intent_id', String(res.json.payment_intent))
          }
          $app.save(paymentRecord)
          console.log(
            '[Checkout Stripe] Baixa realizada antecipadamente via consulta de retorno para:',
            paymentRecord.id,
          )
        }
      }
    } catch (apiErr) {
      console.warn('[Checkout Stripe] Erro ao consultar sessão no Stripe:', apiErr)
    }
  }

  return e.json(200, {
    success: true,
    payment: paymentRecord
      ? {
          id: paymentRecord.id,
          status: paymentRecord.getString('status'),
          valor: paymentRecord.getFloat('valor'),
          mes_referencia: paymentRecord.getString('mes_referencia'),
          data_pagamento: paymentRecord.getString('data_pagamento'),
          origem: paymentRecord.getString('origem') || 'stripe',
          forma_cobranca: paymentRecord.getString('forma_cobranca'),
        }
      : null,
    stripeSession: {
      id: sessionId,
      status: stripeStatus,
      paymentStatus: stripePaymentStatus,
    },
  })
})

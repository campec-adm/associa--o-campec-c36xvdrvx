// Webhook público para baixa automática de mensalidades via Asaas
routerAdd('POST', '/backend/v1/webhooks/asaas', (e) => {
  // 1. Obter e validar token de autenticação enviado pelo Asaas no header "asaas-access-token"
  // Aceita "asaas-access-token", "asaas_access_token", "access_token", "asaas-token", "asaas_token", "token", "authorization", etc.
  const headers = e.requestInfo().headers || {}

  let receivedToken = ''
  let matchedHeaderName = ''

  const headerKeys = Object.keys(headers)

  // Função auxiliar interna para normalizar chaves de header:
  // Converte para minúsculas e remove hífens e underscores para correspondência ultra tolerante
  for (let i = 0; i < headerKeys.length; i++) {
    const k = headerKeys[i]
    const rawVal = headers[k]
    const val = (Array.isArray(rawVal) ? String(rawVal[0] || '') : String(rawVal || '')).trim()
    if (!val) {
      continue
    }

    const lower = k.toLowerCase().trim()
    const canon = lower.replace(/[-_]/g, '') // ex: asaasaccesstoken, accesstoken, asaastoken

    if (
      canon === 'asaasaccesstoken' ||
      canon === 'xasaasaccesstoken' ||
      canon === 'accesstoken' ||
      canon === 'asaastoken' ||
      canon === 'token'
    ) {
      receivedToken = val
      matchedHeaderName = k
      break
    }
  }

  // Fallback: tentar obter do header Authorization se ainda não achou
  if (!receivedToken) {
    for (let i = 0; i < headerKeys.length; i++) {
      const k = headerKeys[i]
      if (k.toLowerCase().trim() === 'authorization') {
        const rawVal = headers[k]
        const authHeader = (
          Array.isArray(rawVal) ? String(rawVal[0] || '') : String(rawVal || '')
        ).trim()
        if (authHeader) {
          if (authHeader.toLowerCase().startsWith('bearer ')) {
            receivedToken = authHeader.substring(7).trim()
          } else {
            receivedToken = authHeader
          }
          matchedHeaderName = k
          break
        }
      }
    }
  }

  // Tokens configurados no ambiente (tolerante a espaços em branco)
  // Suporta ASAAS_SECRET_KEY (segredo principal atual), além de fallbacks ASAAS_WEBHOOK_TOKEN, ASAAS_API_KEY e ASAAS
  const secretKey = String($os.getenv('ASAAS_SECRET_KEY') || '').trim()
  const webhookToken = String($os.getenv('ASAAS_WEBHOOK_TOKEN') || '').trim()
  const apiKey = String($os.getenv('ASAAS_API_KEY') || '').trim()
  const envAsaas = String($os.getenv('ASAAS') || '').trim()

  const isValidAuth =
    (secretKey !== '' && receivedToken === secretKey) ||
    (webhookToken !== '' && receivedToken === webhookToken) ||
    (apiKey !== '' && receivedToken === apiKey) ||
    (envAsaas !== '' && receivedToken === envAsaas)

  if (!isValidAuth) {
    let refusalReason = ''
    if (!receivedToken) {
      refusalReason = 'header ausente ou vazio (headers recebidos: ' + headerKeys.join(', ') + ')'
    } else if (!secretKey && !webhookToken && !apiKey && !envAsaas) {
      refusalReason =
        'nenhum token configurado no ambiente (ASAAS_SECRET_KEY, ASAAS_WEBHOOK_TOKEN, ASAAS_API_KEY e ASAAS ausentes)'
    } else {
      refusalReason =
        'token nao correspondente (via header "' +
        matchedHeaderName +
        '", comprimento do token recebido: ' +
        receivedToken.length +
        ')'
    }

    console.warn('[Asaas Webhook] Acesso negado: ' + refusalReason)
    return e.json(401, { error: 'Unauthorized: invalid or missing asaas-access-token header' })
  }

  // 2. Extrair payload
  const body = e.requestInfo().body || {}
  const event = body.event || ''
  const paymentData = body.payment || {}

  console.log('[Asaas Webhook] Evento recebido:', event, 'Payment ID:', paymentData.id)

  // Se não for evento de pagamento, responde 200 para liberar a fila do Asaas
  if (!event || !paymentData.id) {
    return e.json(200, { received: true, ignored: true, reason: 'missing event or payment.id' })
  }

  // 3. Determinar o token de acesso à API e a URL base da API Asaas para eventuais consultas de enriquecimento
  // Chave de acesso à API Asaas: prioriza ASAAS_SECRET_KEY com fallback em ASAAS_API_KEY
  const apiAccessToken = secretKey || apiKey
  const rawBaseUrl = $os.getenv('ASAAS_BASE_URL') || ''
  let asaasBaseUrl = 'https://api.asaas.com'
  if (rawBaseUrl) {
    asaasBaseUrl = rawBaseUrl.replace(/\/+$/, '')
  }

  try {
    // 4. Localizar a mensalidade correspondente no PocketBase
    // Critérios em ordem de prioridade:
    // a) asaas_payment_id já gravado no PocketBase
    // b) externalReference (ID da mensalidade ou outro identificador)
    // c) CPF do cliente (via customer Asaas) + mês de referência

    let matchedPayment = null
    const asaasPaymentId = String(paymentData.id).trim()
    const externalRef = String(paymentData.externalReference || '').trim()
    const asaasCustomerId = String(paymentData.customer || '').trim()

    // 4.a: Busca por asaas_payment_id
    if (asaasPaymentId) {
      try {
        const found = $app.findRecordsByFilter(
          'payments',
          "asaas_payment_id = '" + asaasPaymentId.replace(/'/g, '') + "'",
          '-created',
          1,
          0,
        )
        if (found && found.length > 0) {
          matchedPayment = found[0]
          console.log(
            '[Asaas Webhook] Mensalidade localizada por asaas_payment_id:',
            matchedPayment.id,
          )
        }
      } catch (err) {
        console.error('[Asaas Webhook] Erro ao buscar por asaas_payment_id:', err)
      }
    }

    // 4.b: Busca por externalReference (se for o ID do registro na tabela payments)
    if (!matchedPayment && externalRef) {
      try {
        const byId = $app.findRecordById('payments', externalRef)
        if (byId) {
          matchedPayment = byId
          console.log(
            '[Asaas Webhook] Mensalidade localizada por externalReference (ID direto):',
            matchedPayment.id,
          )
        }
      } catch (_) {
        // Se não for ID direto, tenta filtro
        try {
          const found = $app.findRecordsByFilter(
            'payments',
            "id = '" + externalRef.replace(/'/g, '') + "'",
            '-created',
            1,
            0,
          )
          if (found && found.length > 0) {
            matchedPayment = found[0]
            console.log(
              '[Asaas Webhook] Mensalidade localizada por externalReference (filtro):',
              matchedPayment.id,
            )
          }
        } catch (_) {}
      }
    }

    // 4.c: Busca por cliente (CPF) + mês de referência
    // Se ainda não achou e temos o customerId do Asaas e uma chave de API configurada
    if (!matchedPayment && asaasCustomerId && apiAccessToken) {
      let customerCpf = ''
      try {
        const customerRes = $http.send({
          url: asaasBaseUrl + '/v3/customers/' + encodeURIComponent(asaasCustomerId),
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            access_token: apiAccessToken,
            'User-Agent': 'SACCAMPEC-App/1.0',
          },
          timeout: 10,
        })

        if (customerRes && customerRes.json && customerRes.json.cpfCnpj) {
          customerCpf = String(customerRes.json.cpfCnpj).replace(/\D/g, '').trim()
          console.log('[Asaas Webhook] CPF do cliente obtido do Asaas:', customerCpf)
        }
      } catch (custErr) {
        console.error('[Asaas Webhook] Erro ao consultar cliente no Asaas:', custErr)
      }

      // Se temos o CPF, localizar o membro na collection 'members'
      if (customerCpf) {
        let memberRecord = null
        try {
          memberRecord = $app.findFirstRecordByData('members', 'cpf', customerCpf)
        } catch (_) {
          try {
            const mList = $app.findRecordsByFilter(
              'members',
              "cpf ~ '" + customerCpf + "'",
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
          console.log(
            '[Asaas Webhook] Associado identificado no sistema:',
            memberRecord.id,
            memberRecord.getString('nome'),
          )

          // Extrair ano-mês de referência a partir de paymentData.dueDate ou paymentData.paymentDate ou data do evento
          const dateForRef =
            paymentData.dueDate ||
            paymentData.originalDueDate ||
            paymentData.paymentDate ||
            paymentData.clientPaymentDate ||
            body.dateCreated ||
            new Date().toISOString()

          let refYearMonth = ''
          try {
            const d = new Date(dateForRef)
            const y = d.getUTCFullYear()
            const m = String(d.getUTCMonth() + 1).padStart(2, '0')
            refYearMonth = y + '-' + m
          } catch (_) {}

          // Tentar buscar mensalidade do associado para aquele mês
          if (refYearMonth) {
            try {
              const pList = $app.findRecordsByFilter(
                'payments',
                "member = '" + memberRecord.id + "' && mes_referencia ~ '" + refYearMonth + "'",
                '-created',
                1,
                0,
              )
              if (pList && pList.length > 0) {
                matchedPayment = pList[0]
                console.log(
                  '[Asaas Webhook] Mensalidade localizada por CPF + mês (' + refYearMonth + '):',
                  matchedPayment.id,
                )
              }
            } catch (err) {
              console.error('[Asaas Webhook] Erro ao buscar mensalidade por CPF + mês:', err)
            }
          }

          // Se não achou pelo mês exato, tentar pegar a mensalidade pendente ou atrasada mais antiga deste associado
          if (!matchedPayment) {
            try {
              const pendingList = $app.findRecordsByFilter(
                'payments',
                "member = '" +
                  memberRecord.id +
                  "' && (status = 'pendente' || status = 'atrasado')",
                'mes_referencia',
                1,
                0,
              )
              if (pendingList && pendingList.length > 0) {
                matchedPayment = pendingList[0]
                console.log(
                  '[Asaas Webhook] Mensalidade pendente mais antiga localizada para o associado:',
                  matchedPayment.id,
                )
              }
            } catch (err) {
              console.error('[Asaas Webhook] Erro ao buscar mensalidade pendente por CPF:', err)
            }
          }
        }
      }
    }

    // Se nenhuma mensalidade foi encontrada no sistema
    if (!matchedPayment) {
      console.warn(
        '[Asaas Webhook] Nenhuma mensalidade correspondente encontrada para:',
        'paymentId=' + asaasPaymentId,
        'externalReference=' + externalRef,
        'customer=' + asaasCustomerId,
      )
      return e.json(200, {
        received: true,
        matched: false,
        message:
          'Evento recebido, mas nenhuma mensalidade correspondente foi encontrada no sistema.',
      })
    }

    // 5. Tratar eventos de pagamento
    const currentStatus = matchedPayment.getString('status')

    if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') {
      // 5.1 IDEMPOTÊNCIA: Se já estiver com status "pago", responder 200 e não sobrescrever pagamentos prévios
      if (currentStatus === 'pago') {
        console.log(
          '[Asaas Webhook] Mensalidade ' +
            matchedPayment.id +
            ' já está marcada como paga. Ignorando evento duplicado.',
        )

        // Atualizar campos de vínculo Asaas caso ainda não estivessem preenchidos
        let needsSave = false
        if (!matchedPayment.getString('asaas_payment_id') && asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
          needsSave = true
        }
        if (!matchedPayment.getString('asaas_customer_id') && asaasCustomerId) {
          matchedPayment.set('asaas_customer_id', asaasCustomerId)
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

      // 5.2 Baixa da mensalidade
      // Determinar data do pagamento
      let rawPaymentDate =
        paymentData.paymentDate ||
        paymentData.clientPaymentDate ||
        paymentData.confirmedDate ||
        body.dateCreated ||
        new Date().toISOString()

      // Formatar para string compatível com campo date do PocketBase (YYYY-MM-DD HH:mm:ss.sssZ)
      let finalPaymentDate = new Date().toISOString()
      try {
        finalPaymentDate = new Date(rawPaymentDate).toISOString()
      } catch (_) {}

      // Mapear billingType para forma_cobranca existente (holerite | boleto | debito)
      const rawBillingType = String(paymentData.billingType || '').toUpperCase()
      let formaCobranca = matchedPayment.getString('forma_cobranca') || 'boleto'
      if (rawBillingType === 'BOLETO') {
        formaCobranca = 'boleto'
      } else if (rawBillingType === 'DEBIT_CARD' || rawBillingType === 'DEPOSIT') {
        formaCobranca = 'debito'
      }

      // Detalhes para observação
      const billingLabel =
        rawBillingType === 'PIX'
          ? 'Pix'
          : rawBillingType === 'BOLETO'
            ? 'Boleto'
            : rawBillingType === 'CREDIT_CARD'
              ? 'Cartão de Crédito'
              : rawBillingType === 'DEBIT_CARD'
                ? 'Cartão de Débito'
                : rawBillingType || 'Asaas'

      // Atualizar valor se o Asaas enviou valor real pago / líquido
      const paidValue =
        paymentData.value !== undefined && paymentData.value !== null
          ? parseFloat(paymentData.value)
          : null
      if (paidValue !== null && !isNaN(paidValue) && paidValue > 0) {
        matchedPayment.set('valor', paidValue)
      }

      const obsTexto =
        'Baixa automatica via Asaas (' +
        billingLabel +
        ') - Cobranca: ' +
        asaasPaymentId +
        ' - Evento: ' +
        event

      matchedPayment.set('status', 'pago')
      matchedPayment.set('data_pagamento', finalPaymentDate)
      matchedPayment.set('forma_cobranca', formaCobranca)
      matchedPayment.set('observacao', obsTexto)

      if (asaasPaymentId) {
        matchedPayment.set('asaas_payment_id', asaasPaymentId)
      }
      if (asaasCustomerId) {
        matchedPayment.set('asaas_customer_id', asaasCustomerId)
      }

      $app.save(matchedPayment)
      console.log(
        '[Asaas Webhook] Baixa automática realizada com sucesso para a mensalidade:',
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

    // 5.3 Evento PAYMENT_OVERDUE: marcar como atrasado se ainda estiver pendente
    if (event === 'PAYMENT_OVERDUE') {
      if (currentStatus === 'pendente') {
        matchedPayment.set('status', 'atrasado')
        matchedPayment.set(
          'observacao',
          'Cobrança vencida informada pelo Asaas (' + asaasPaymentId + ')',
        )
        if (asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
        }
        if (asaasCustomerId) {
          matchedPayment.set('asaas_customer_id', asaasCustomerId)
        }
        $app.save(matchedPayment)
        console.log('[Asaas Webhook] Mensalidade marcada como atrasada:', matchedPayment.id)
      }

      return e.json(200, {
        received: true,
        matched: true,
        paymentId: matchedPayment.id,
        status: matchedPayment.getString('status'),
        action: 'marked_overdue',
      })
    }

    // Outros eventos do Asaas (ex.: PAYMENT_CREATED, PAYMENT_RESTORED, PAYMENT_REFUNDED, etc.)
    return e.json(200, {
      received: true,
      matched: true,
      paymentId: matchedPayment.id,
      event: event,
      action: 'ignored_event',
    })
  } catch (procErr) {
    console.error('[Asaas Webhook] Erro inesperado durante o processamento:', procErr)
    // Responder 200 com flag de erro para evitar que o Asaas pause a fila após 15 erros HTTP 500
    return e.json(200, {
      received: true,
      success: false,
      error: String(procErr && procErr.message ? procErr.message : procErr),
    })
  }
})

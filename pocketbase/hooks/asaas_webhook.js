// Webhook público para baixa automática de mensalidades via Asaas
// POST /backend/v1/webhooks/asaas
routerAdd('POST', '/backend/v1/webhooks/asaas', (e) => {
  // 1. Obter e validar token de autenticação enviado pelo Asaas no header "asaas-access-token"
  // Aceita "asaas-access-token", "asaas_access_token", "access_token", "asaas-token", "asaas_token", "token", "authorization", etc.
  const reqInfo = e.requestInfo()
  const headers = reqInfo.headers || {}

  let receivedToken = ''
  let matchedHeaderName = ''

  const headerKeys = Object.keys(headers)

  // Normalização tolerante de cabeçalhos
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

  // Tokens configurados no ambiente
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
  const body = reqInfo.body || {}
  const event = String(body.event || '').trim()
  const paymentData = body.payment || {}

  console.log('[Asaas Webhook] Evento recebido:', event, 'Payment ID:', paymentData.id)

  // Se não for evento de pagamento, responde 200 para liberar a fila do Asaas
  if (!event || !paymentData.id) {
    return e.json(200, { received: true, ignored: true, reason: 'missing event or payment.id' })
  }

  // 3. Determinar o token de acesso à API e a URL base da API Asaas
  const apiAccessToken = secretKey || apiKey
  const rawBaseUrl = String($os.getenv('ASAAS_BASE_URL') || '').trim()
  let asaasBaseUrl = 'https://api.asaas.com'
  if (rawBaseUrl) {
    asaasBaseUrl = rawBaseUrl.replace(/\/+$/, '')
  }

  const asaasPaymentId = String(paymentData.id || '').trim()
  const externalRef = String(paymentData.externalReference || '').trim()
  let asaasCustomerId = String(paymentData.customer || '').trim()

  // Valores financeiros do payload do Asaas
  const rawPaidValue =
    paymentData.value !== undefined && paymentData.value !== null
      ? parseFloat(paymentData.value)
      : paymentData.netValue !== undefined && paymentData.netValue !== null
        ? parseFloat(paymentData.netValue)
        : null
  const paidValue = rawPaidValue !== null && !isNaN(rawPaidValue) ? rawPaidValue : null

  const billingType = String(paymentData.billingType || '').toUpperCase()

  // Data do pagamento
  const rawPaymentDate =
    paymentData.paymentDate ||
    paymentData.clientPaymentDate ||
    paymentData.confirmedDate ||
    body.dateCreated ||
    new Date().toISOString()
  let finalPaymentDate = new Date().toISOString()
  try {
    finalPaymentDate = new Date(rawPaymentDate).toISOString()
  } catch (_) {}

  const rawDueDate = paymentData.dueDate || paymentData.originalDueDate || ''
  let finalDueDate = ''
  if (rawDueDate) {
    try {
      finalDueDate = new Date(rawDueDate).toISOString()
    } catch (_) {}
  }

  try {
    // 4. Localizar a mensalidade correspondente no PocketBase
    // Critérios em ordem de prioridade:
    // a) asaas_payment_id já gravado na coleção payments
    // b) externalReference (ID da mensalidade ou outro identificador)
    // c) Consulta à API Asaas para obter customer (CPF, nome, email) + Casamento Inteligente

    let matchedPayment = null
    let customerCpf = ''
    let customerName = ''
    let customerEmail = ''
    let candidateMember = null
    let ambiguityReason = ''

    // 4.a: Busca direta por asaas_payment_id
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

    // 4.b: Busca por externalReference (ID da mensalidade)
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

    // 4.c: Se ainda não casou, consultar o cliente na API do Asaas para obter CPF
    if (!matchedPayment && (asaasCustomerId || asaasPaymentId)) {
      // Se não veio customerId direto no payload, ou para garantir dados completos:
      if (!asaasCustomerId && apiAccessToken && asaasPaymentId) {
        try {
          const getPayRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPaymentId),
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              access_token: apiAccessToken,
              'User-Agent': 'SACCAMPEC-Webhook/1.0',
            },
            timeout: 10,
          })
          if (getPayRes && getPayRes.json && getPayRes.json.customer) {
            asaasCustomerId = String(getPayRes.json.customer).trim()
          }
        } catch (fetchPayErr) {
          console.warn(
            '[Asaas Webhook] Não foi possível consultar detalhes da cobrança:',
            fetchPayErr,
          )
        }
      }

      // Agora consulta GET /v3/customers/{id}
      if (asaasCustomerId && apiAccessToken) {
        try {
          const customerRes = $http.send({
            url: asaasBaseUrl + '/v3/customers/' + encodeURIComponent(asaasCustomerId),
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              access_token: apiAccessToken,
              'User-Agent': 'SACCAMPEC-Webhook/1.0',
            },
            timeout: 10,
          })

          if (customerRes && customerRes.json) {
            const cJson = customerRes.json
            if (cJson.cpfCnpj) {
              customerCpf = String(cJson.cpfCnpj).replace(/\D/g, '').trim()
            }
            if (cJson.name) {
              customerName = String(cJson.name).trim()
            }
            if (cJson.email) {
              customerEmail = String(cJson.email).trim()
            }
            console.log(
              '[Asaas Webhook] Dados do cliente obtidos na API do Asaas:',
              'CPF=' + (customerCpf ? '***' + customerCpf.slice(-4) : 'ausente'),
              'Nome=' + customerName,
            )
          } else {
            const custCode =
              customerRes && customerRes.statusCode !== undefined
                ? customerRes.statusCode
                : customerRes && customerRes.status !== undefined
                  ? customerRes.status
                  : 'sem resposta'
            console.warn(
              '[Asaas Webhook] Consulta de cliente no Asaas sem JSON válido. Status: ' + custCode,
            )
          }
        } catch (custErr) {
          console.error('[Asaas Webhook] Erro ao consultar cliente no Asaas:', custErr)
        }
      }

      // 4.d: Se temos o CPF normalizado, localizar associado na coleção members
      if (customerCpf) {
        try {
          candidateMember = $app.findFirstRecordByData('members', 'cpf', customerCpf)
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
              candidateMember = mList[0]
            }
          } catch (_) {}
        }
      }

      // Fallback de busca de membro por email ou nome exato se CPF não veio no cadastro do Asaas
      if (!candidateMember && customerEmail) {
        try {
          const mByEmail = $app.findRecordsByFilter(
            'members',
            "email = '" + customerEmail.replace(/'/g, '') + "'",
            '-created',
            1,
            0,
          )
          if (mByEmail && mByEmail.length > 0) {
            candidateMember = mByEmail[0]
            console.log(
              '[Asaas Webhook] Associado identificado por email de fallback:',
              candidateMember.id,
            )
          }
        } catch (_) {}
      }

      // Se identificamos o associado, executar a regra de casamento inteligente com valor individual do associado
      if (candidateMember) {
        const rawMemberVal = candidateMember.getFloat('valormensal')
        const memberValorMensal =
          rawMemberVal !== null &&
          rawMemberVal !== undefined &&
          !isNaN(rawMemberVal) &&
          rawMemberVal > 0
            ? rawMemberVal
            : 105.0

        console.log(
          '[Asaas Webhook] Associado identificado no sistema:',
          candidateMember.id,
          candidateMember.getString('nome'),
          'Valor mensalidade associado: R$',
          memberValorMensal,
          'Vínculo:',
          candidateMember.getString('vinculo') || 'associado',
        )

        // Extrair ano-mês de referência a partir de vencimento ou data de pagamento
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

        // Regra de Casamento Inteligente:
        // (a) mês de referência (referente_ao / mes_referencia) exato primeiro
        let exactMonthPayment = null
        if (refYearMonth) {
          try {
            const pList = $app.findRecordsByFilter(
              'payments',
              "member = '" + candidateMember.id + "' && mes_referencia ~ '" + refYearMonth + "'",
              '-created',
              10,
              0,
            )
            if (pList && pList.length > 0) {
              // Preferir o que ainda está pendente ou atrasado
              for (let i = 0; i < pList.length; i++) {
                const st = pList[i].getString('status')
                if (st === 'pendente' || st === 'atrasado') {
                  exactMonthPayment = pList[i]
                  break
                }
              }
              if (!exactMonthPayment) {
                exactMonthPayment = pList[0]
              }
            }
          } catch (err) {
            console.error('[Asaas Webhook] Erro ao buscar mensalidade por mês exato:', err)
          }
        }

        // Buscar todas as mensalidades em aberto (pendente ou atrasado) do associado ordenadas da mais antiga para a mais nova
        let openPayments = []
        try {
          openPayments = $app.findRecordsByFilter(
            'payments',
            "member = '" + candidateMember.id + "' && (status = 'pendente' || status = 'atrasado')",
            'mes_referencia',
            50,
            0,
          )
        } catch (err) {
          console.error('[Asaas Webhook] Erro ao buscar mensalidades abertas do associado:', err)
        }

        let chosenCandidate = null
        let multiMatchedPayments = null
        const TOLERANCE_UNIT = 5.0

        const isPaymentMatchSingle = (paid, expected) => {
          if (paid === null || paid === undefined || expected <= 0) return false
          return Math.abs(paid - expected) <= TOLERANCE_UNIT
        }

        const isExactOpen =
          exactMonthPayment &&
          (exactMonthPayment.getString('status') === 'pendente' ||
            exactMonthPayment.getString('status') === 'atrasado')

        const baseExpectedVal = memberValorMensal

        if (paidValue !== null && paidValue > 0) {
          // REGRA 1: Casamento direto com 1 mensalidade
          if (isExactOpen) {
            const payVal = exactMonthPayment.getFloat('valor') || baseExpectedVal
            const payDesc = exactMonthPayment.getFloat('desconto') || 0
            const exactExpected = Math.max(0, payVal - payDesc)

            if (
              isPaymentMatchSingle(paidValue, exactExpected) ||
              isPaymentMatchSingle(paidValue, baseExpectedVal)
            ) {
              chosenCandidate = exactMonthPayment
              console.log(
                '[Asaas Webhook] Casamento pelo mês exato de referência (' + refYearMonth + '):',
                chosenCandidate.id,
              )
            }
          }

          // Se ainda não casou com o mês exato, verificar se casa com alguma pendente individual (ou a mais antiga)
          if (!chosenCandidate && openPayments.length > 0) {
            // 1.a) Tentar match exato de valor com alguma aberta
            for (let i = 0; i < openPayments.length; i++) {
              const pVal = openPayments[i].getFloat('valor') || baseExpectedVal
              const pDesc = openPayments[i].getFloat('desconto') || 0
              const exp = Math.max(0, pVal - pDesc)
              if (Math.abs(paidValue - exp) <= 0.05) {
                chosenCandidate = openPayments[i]
                console.log(
                  '[Asaas Webhook] Mensalidade escolhida por correspondência exata de valor:',
                  chosenCandidate.id,
                )
                break
              }
            }

            // 1.b) Se o valor pago é compatível com o valormensal do associado (+/- tolerância) e ainda não casou,
            // baixar da mais antiga em aberto
            if (!chosenCandidate && isPaymentMatchSingle(paidValue, baseExpectedVal)) {
              chosenCandidate = openPayments[0]
              console.log(
                '[Asaas Webhook] Casamento com a mensalidade pendente mais antiga do associado pelo valormensal:',
                chosenCandidate.id,
              )
            }

            // REGRA 2: Casamento com múltiplos (n × valormensal do associado)
            if (
              !chosenCandidate &&
              baseExpectedVal > 0 &&
              paidValue > baseExpectedVal + TOLERANCE_UNIT
            ) {
              const ratio = paidValue / baseExpectedVal
              const roundedN = Math.round(ratio)
              if (
                roundedN >= 2 &&
                Math.abs(paidValue - roundedN * baseExpectedVal) <= roundedN * TOLERANCE_UNIT
              ) {
                const availableN = Math.min(roundedN, openPayments.length)
                if (availableN >= 2) {
                  multiMatchedPayments = openPayments.slice(0, availableN)
                  chosenCandidate = multiMatchedPayments[0]
                  console.log(
                    '[Asaas Webhook] Casamento múltiplo detectado: ' +
                      availableN +
                      ' parcelas para associado (total pago R$ ' +
                      paidValue.toFixed(2) +
                      ')',
                  )
                }
              }
            }
          }

          // Se o mês exato já estava pago e não encontramos outra pendente aberta:
          if (!chosenCandidate && exactMonthPayment && !isExactOpen) {
            if (openPayments.length === 0) {
              // Idempotência
              if (
                exactMonthPayment.getString('asaas_payment_id') === asaasPaymentId ||
                !exactMonthPayment.getString('asaas_payment_id')
              ) {
                chosenCandidate = exactMonthPayment
              } else {
                ambiguityReason =
                  'Mensalidade do mês ' +
                  refYearMonth +
                  ' já está paga e o associado não possui outras pendências.'
              }
            } else {
              ambiguityReason =
                'Pagou R$ ' +
                paidValue.toFixed(2) +
                ', mas a mensalidade do associado é R$ ' +
                memberValorMensal.toFixed(2) +
                ' (divergência contra ' +
                openPayments.length +
                ' pendência(s) em aberto).'
            }
          }

          // Se ainda não houve candidato e não temos motivo registrado:
          if (!chosenCandidate && !ambiguityReason) {
            if (openPayments.length === 0) {
              ambiguityReason =
                'Associado identificado (' +
                candidateMember.getString('nome') +
                '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
            } else {
              ambiguityReason =
                'Pagou R$ ' +
                paidValue.toFixed(2) +
                ', mas a mensalidade do associado é R$ ' +
                memberValorMensal.toFixed(2) +
                ' (valor não confere com a mensalidade nem com múltiplos das pendências em aberto).'
            }
          }
        } else {
          // paidValue ausente ou zero: fallback para mês exato ou mais antiga
          if (isExactOpen) {
            chosenCandidate = exactMonthPayment
          } else if (openPayments.length > 0) {
            chosenCandidate = openPayments[0]
          } else if (exactMonthPayment) {
            chosenCandidate = exactMonthPayment
          } else {
            ambiguityReason =
              'Associado identificado (' +
              candidateMember.getString('nome') +
              '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
          }
        }

        if (chosenCandidate && !ambiguityReason) {
          matchedPayment = chosenCandidate
          if (multiMatchedPayments && multiMatchedPayments.length > 1) {
            matchedPayment._multiPayments = multiMatchedPayments
          }
        }
      } else {
        ambiguityReason =
          customerCpf || customerEmail
            ? 'Cliente Asaas com CPF ' +
              (customerCpf || customerEmail) +
              ' não foi encontrado na base de membros da SACCAMPEC.'
            : 'Não foi possível descobrir o CPF/CNPJ do cliente através da API do Asaas (customer ' +
              asaasCustomerId +
              ').'
      }
    }

    // 5. SE NÃO HOUVE CASAMENTO CONFIÁVEL: Registrar na fila `unmatched_asaas_payments`
    if (!matchedPayment) {
      console.warn(
        '[Asaas Webhook] Nenhuma mensalidade correspondente encontrada. Registrando na fila de não conciliados:',
        'paymentId=' + asaasPaymentId,
        'customer=' + asaasCustomerId,
        'motivo=' + (ambiguityReason || 'Sem referência cruzada e sem correspondência'),
      )

      try {
        const unmatchedCol = $app.findCollectionByNameOrId('unmatched_asaas_payments')
        let record = null

        try {
          record = $app.findFirstRecordByData(
            'unmatched_asaas_payments',
            'asaas_payment_id',
            asaasPaymentId,
          )
        } catch (_) {
          record = new Record(unmatchedCol)
          record.set('asaas_payment_id', asaasPaymentId)
        }

        if (asaasCustomerId) record.set('asaas_customer_id', asaasCustomerId)
        if (customerName) record.set('customer_name', customerName)
        if (customerCpf) record.set('customer_cpf', customerCpf)
        if (customerEmail) record.set('customer_email', customerEmail)
        if (paidValue !== null) record.set('valor', paidValue)
        if (billingType) record.set('billing_type', billingType)
        if (finalPaymentDate) record.set('payment_date', finalPaymentDate)
        if (finalDueDate) record.set('due_date', finalDueDate)
        if (event) record.set('event', event)

        // Se o registro não estava já 'conciliado' manualmente, mantém 'pendente'
        if (record.getString('status') !== 'conciliado') {
          record.set('status', 'pendente')
        }

        record.set(
          'motivo',
          ambiguityReason ||
            'Boleto/Pix recebido sem referência direta ou associado não localizado automaticamente.',
        )
        record.set('raw_payload', body)

        if (candidateMember) {
          record.set('member_candidato', candidateMember.id)
        }

        $app.save(record)
        console.log(
          '[Asaas Webhook] Pagamento não conciliado registrado na fila unmatched_asaas_payments com sucesso (ID: ' +
            record.id +
            ')',
        )
      } catch (saveQueueErr) {
        console.error(
          '[Asaas Webhook] Erro ao gravar pagamento na fila de não conciliados:',
          saveQueueErr,
        )
      }

      // Manter resposta HTTP 200 ao Asaas para não travar a fila
      return e.json(200, {
        received: true,
        matched: false,
        paymentId: asaasPaymentId,
        status: 'unmatched_recorded',
        message:
          ambiguityReason ||
          'Evento recebido e registrado na fila de não conciliados para conferência e baixa manual.',
      })
    }

    // 6. PROCESSAR BAIXA DA MENSALIDADE CASADA
    const currentStatus = matchedPayment.getString('status')
    const currentOrigem = (matchedPayment.getString('origem') || '').toLowerCase().trim()

    if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') {
      // 6.1 IDEMPOTÊNCIA E PROTEÇÃO DE BAIXA MANUAL / LOTE
      // Se já estiver com status "pago", responder 200 e NÃO desfazer baixa manual existente
      if (currentStatus === 'pago') {
        console.log(
          '[Asaas Webhook] Mensalidade ' +
            matchedPayment.id +
            ' já está marcada como paga (origem atual: ' +
            (currentOrigem || 'manual') +
            '). Preservando idempotência.',
        )

        let needsSave = false
        if (!matchedPayment.getString('asaas_payment_id') && asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
          needsSave = true
        }
        if (!matchedPayment.getString('asaas_customer_id') && asaasCustomerId) {
          matchedPayment.set('asaas_customer_id', asaasCustomerId)
          needsSave = true
        }
        if (!matchedPayment.getString('origem')) {
          matchedPayment.set('origem', 'asaas')
          needsSave = true
        }
        if (needsSave) {
          $app.save(matchedPayment)
        }

        // Se havia registro na fila de não conciliados para esta cobrança, atualizar para conciliado
        try {
          const queueRec = $app.findFirstRecordByData(
            'unmatched_asaas_payments',
            'asaas_payment_id',
            asaasPaymentId,
          )
          if (queueRec && queueRec.getString('status') !== 'conciliado') {
            queueRec.set('status', 'conciliado')
            queueRec.set('payment_conciliado', matchedPayment.id)
            queueRec.set('conciliado_por', 'Webhook Asaas (Idempotente)')
            queueRec.set('data_conciliacao', new Date().toISOString())
            $app.save(queueRec)
          }
        } catch (_) {}

        return e.json(200, {
          received: true,
          matched: true,
          paymentId: matchedPayment.id,
          alreadyPaid: true,
          status: 'pago',
        })
      }

      // 6.2 Baixa da mensalidade
      // Mapear billingType para forma_cobranca existente
      let formaCobranca = matchedPayment.getString('forma_cobranca') || 'boleto'
      if (billingType === 'BOLETO') {
        formaCobranca = 'boleto'
      } else if (billingType === 'DEBIT_CARD' || billingType === 'DEPOSIT') {
        formaCobranca = 'debito'
      } else if (billingType === 'PIX') {
        formaCobranca = 'boleto'
      }

      const billingLabel =
        billingType === 'PIX'
          ? 'Pix'
          : billingType === 'BOLETO'
            ? 'Boleto'
            : billingType === 'CREDIT_CARD'
              ? 'Cartão de Crédito'
              : billingType === 'DEBIT_CARD'
                ? 'Cartão de Débito'
                : billingType || 'Asaas'

      const multiList = matchedPayment._multiPayments || [matchedPayment]
      const totalMulti = multiList.length

      for (let mIdx = 0; mIdx < multiList.length; mIdx++) {
        const pRecord = multiList[mIdx]
        const obsTexto =
          'Baixa automática via Asaas (' +
          billingLabel +
          ') - Cobrança: ' +
          asaasPaymentId +
          ' - Evento: ' +
          event +
          (totalMulti > 1 ? ' [' + (mIdx + 1) + '/' + totalMulti + ' parcelas]' : '')

        pRecord.set('status', 'pago')
        pRecord.set('data_pagamento', finalPaymentDate)
        pRecord.set('forma_cobranca', formaCobranca)
        pRecord.set('origem', 'asaas')
        pRecord.set('observacao', obsTexto)

        if (totalMulti === 1 && paidValue !== null && paidValue > 0) {
          pRecord.set('valor', paidValue)
        }

        if (asaasPaymentId) {
          pRecord.set('asaas_payment_id', asaasPaymentId)
        }
        if (asaasCustomerId) {
          pRecord.set('asaas_customer_id', asaasCustomerId)
        }

        $app.save(pRecord)
        console.log(
          '[Asaas Webhook] Baixa automática realizada com sucesso para mensalidade:',
          pRecord.id,
          'Associado:',
          pRecord.getString('member'),
        )
      }

      // Atualizar fila de não conciliados se existia
      try {
        const queueRec = $app.findFirstRecordByData(
          'unmatched_asaas_payments',
          'asaas_payment_id',
          asaasPaymentId,
        )
        if (queueRec) {
          queueRec.set('status', 'conciliado')
          queueRec.set('payment_conciliado', matchedPayment.id)
          queueRec.set(
            'conciliado_por',
            'Webhook Asaas (Baixa Automática' +
              (totalMulti > 1 ? ' - ' + totalMulti + ' mensalidades' : '') +
              ')',
          )
          queueRec.set('data_conciliacao', new Date().toISOString())
          $app.save(queueRec)
        }
      } catch (_) {}

      return e.json(200, {
        received: true,
        matched: true,
        paymentId: matchedPayment.id,
        status: 'pago',
        action: 'paid',
      })
    }

    // 6.3 Evento PAYMENT_OVERDUE: marcar como atrasado se ainda estiver pendente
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

    // Outros eventos
    return e.json(200, {
      received: true,
      matched: true,
      paymentId: matchedPayment.id,
      event: event,
      action: 'ignored_event',
    })
  } catch (procErr) {
    console.error('[Asaas Webhook] Erro inesperado durante o processamento:', procErr)
    return e.json(200, {
      received: true,
      success: false,
      error: String(procErr && procErr.message ? procErr.message : procErr),
    })
  }
})

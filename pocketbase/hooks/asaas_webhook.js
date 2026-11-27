// Webhook público para baixa automática de mensalidades via Asaas
// POST /backend/v1/webhooks/asaas
// HEADER OFICIAL: "asaas-security" — o painel do Asaas gera um secret por webhook
// e o envia nesse header; validamos contra ASAAS_WEBHOOK_SECRET (ou fallbacks já
// usados por outras integrações deste projeto) e rejeitamos com 401 se não bater.
routerAdd('POST', '/backend/v1/webhooks/asaas', (e) => {
  // 1. Obter e validar token de autenticação enviado pelo Asaas no header "asaas-security"
  // Aceita "asaas-security", "asaas-access-token", "asaas_access_token", "access_token", "asaas-token", "asaas_token", "token", "authorization", etc.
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
    const canon = lower.replace(/[-_]/g, '') // ex: asaassecurity, asaasaccesstoken, accesstoken, asaastoken

    if (
      canon === 'asaassecurity' ||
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
  // Precedência: secret dedicado do webhook > token dedicado > chave da API
  const secretKey = String($os.getenv('ASAAS_SECRET_KEY') || '').trim()
  const webhookSecret = String($os.getenv('ASAAS_WEBHOOK_SECRET') || '').trim()
  const webhookToken = String($os.getenv('ASAAS_WEBHOOK_TOKEN') || '').trim()
  const apiKey = String($os.getenv('ASAAS_API_KEY') || '').trim()
  const envAsaas = String($os.getenv('ASAAS') || '').trim()

  // Constant-time-ish: comparação simples é aceitável aqui porque o token
  // expira/rotaciona no painel do Asaas; o importante é NÃO ter fallback aberto.
  const tokensValidos = [webhookSecret, webhookToken, secretKey, apiKey, envAsaas]
  let isValidAuth = false
  for (let t = 0; t < tokensValidos.length; t++) {
    if (tokensValidos[t] !== '' && receivedToken === tokensValidos[t]) {
      isValidAuth = true
      break
    }
  }

  if (!isValidAuth) {
    let refusalReason = ''
    if (!receivedToken) {
      refusalReason = 'header ausente ou vazio (headers recebidos: ' + headerKeys.join(', ') + ')'
    } else if (
      webhookSecret === '' &&
      webhookToken === '' &&
      secretKey === '' &&
      apiKey === '' &&
      envAsaas === ''
    ) {
      refusalReason =
        'nenhum token configurado no ambiente (ASAAS_WEBHOOK_SECRET, ASAAS_WEBHOOK_TOKEN, ASAAS_SECRET_KEY, ASAAS_API_KEY e ASAAS ausentes)'
    } else {
      refusalReason = 'token nao correspondente (via header "' + matchedHeaderName + '")'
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
  const rawDescription = String(paymentData.description || body.description || '').trim()
  let asaasCustomerId = String(paymentData.customer || '').trim()

  // Valores financeiros do payload do Asaas
  const rawPaidValue =
    paymentData.value !== undefined && paymentData.value !== null
      ? parseFloat(paymentData.value)
      : paymentData.netValue !== undefined && paymentData.netValue !== null
        ? parseFloat(paymentData.netValue)
        : null
  const paidValue = rawPaidValue !== null && !isNaN(rawPaidValue) ? rawPaidValue : null

  // Desmembramento de principal e juros/multa (encargos)
  const rawOriginalValue =
    paymentData.originalValue !== undefined && paymentData.originalValue !== null
      ? parseFloat(paymentData.originalValue)
      : null
  const parsedOriginalValue =
    rawOriginalValue !== null && !isNaN(rawOriginalValue) ? rawOriginalValue : null

  const rawInterestValue =
    paymentData.interestValue !== undefined && paymentData.interestValue !== null
      ? parseFloat(paymentData.interestValue)
      : null
  const parsedInterestValue =
    rawInterestValue !== null && !isNaN(rawInterestValue) ? rawInterestValue : null

  // Regra 1: principal = originalValue ?? value
  const principalValue =
    parsedOriginalValue !== null && parsedOriginalValue > 0
      ? parsedOriginalValue
      : paidValue !== null
        ? paidValue
        : null

  // Regra 1: encargos = interestValue ?? (value - principal) com clamp >= 0
  let encargosValue = 0
  if (parsedInterestValue !== null && parsedInterestValue >= 0) {
    encargosValue = parsedInterestValue
  } else if (paidValue !== null && principalValue !== null) {
    encargosValue = Math.max(0, Math.round((paidValue - principalValue) * 100) / 100)
  }

  // Formatador monetário brasileiro no padrão do app (ex: 12,40)
  const formatMoedaPtBr = (num) => {
    if (num === null || num === undefined || isNaN(num)) return '0,00'
    return Number(num).toFixed(2).replace('.', ',')
  }

  // Helper para extrair competência da descrição Asaas (ex: "Mensalidade Associativa referente ao mês X")
  const MESES_MAP_PT = {
    janeiro: 1,
    jan: 1,
    fevereiro: 2,
    fev: 2,
    marco: 3,
    marco: 3,
    mar: 3,
    abril: 4,
    abr: 4,
    maio: 5,
    mai: 5,
    junho: 6,
    jun: 6,
    julho: 7,
    jul: 7,
    agosto: 8,
    ago: 8,
    setembro: 9,
    set: 9,
    outubro: 10,
    out: 10,
    novembro: 11,
    nov: 11,
    dezembro: 12,
    dez: 12,
  }

  const normalizeAscii = (str) => {
    if (!str) return ''
    return String(str)
      .toLowerCase()
      .replace(/[áàâãä]/g, 'a')
      .replace(/[éèêë]/g, 'e')
      .replace(/[íìîï]/g, 'i')
      .replace(/[óòôõö]/g, 'o')
      .replace(/[úùûü]/g, 'u')
      .replace(/[ç]/g, 'c')
      .trim()
  }

  const parseCompetenciasFromDesc = (desc, fallbackDateStr) => {
    const res = {
      isEmAtrasoSemMes: false,
      competencias: [],
      primaryCompetencia: null,
    }
    if (!desc) return res
    let defaultYear = new Date().getFullYear()
    if (fallbackDateStr) {
      try {
        const d = new Date(fallbackDateStr)
        if (!isNaN(d.getTime())) {
          defaultYear = d.getUTCFullYear()
        }
      } catch (_) {}
    }

    const norm = normalizeAscii(desc)

    // 1. Suporte a LISTA de competências: "referente aos meses MM/AAAA, MM/AAAA..." ou "referente as competencias MM/AAAA..."
    const listMatch = norm.match(
      /(?:referente\s+(?:ao?s\s+)?(?:meses|competencias)(?:\s+de)?)\s+([0-9a-z/.,\s-]+)/i,
    )
    if (listMatch && listMatch[1]) {
      const listPart = listMatch[1]
      const mmYyyyRegex = /(\d{1,2})[/-](\d{2,4})/g
      let m = null
      const seenYm = {}
      while ((m = mmYyyyRegex.exec(listPart)) !== null) {
        const mes = parseInt(m[1], 10)
        let ano = parseInt(m[2], 10)
        if (ano < 100) ano += 2000
        if (mes >= 1 && mes <= 12 && ano >= 2000 && ano <= 2100) {
          const ym = ano + '-' + String(mes).padStart(2, '0')
          if (!seenYm[ym]) {
            seenYm[ym] = true
            res.competencias.push({
              year: ano,
              month: mes,
              yearMonth: ym,
            })
          }
        }
      }
      if (res.competencias.length > 0) {
        res.primaryCompetencia = res.competencias[0]
        return res
      }
    }

    // 2. Extração de competência única clássica
    const patterns = [
      /(?:referente\s+(?:ao?\s+)?(?:mes|competencia)(?:\s+de)?)\s+([a-z0-9/.\s-]+)/i,
      /(?:mensalidade(?:\s+associativa)?(?:\s+de)?)\s+([a-z0-9/.\s-]+)/i,
    ]

    for (let p = 0; p < patterns.length; p++) {
      const match = norm.match(patterns[p])
      if (match && match[1]) {
        const targetStr = match[1].trim()

        const mNumYear = targetStr.match(/^(\d{1,2})[/-](\d{2,4})/)
        if (mNumYear) {
          const mVal = parseInt(mNumYear[1], 10)
          let yVal = parseInt(mNumYear[2], 10)
          if (yVal < 100) yVal += 2000
          if (mVal >= 1 && mVal <= 12 && yVal >= 2000 && yVal <= 2100) {
            const singleComp = {
              year: yVal,
              month: mVal,
              yearMonth: yVal + '-' + String(mVal).padStart(2, '0'),
            }
            res.competencias.push(singleComp)
            res.primaryCompetencia = singleComp
            return res
          }
        }

        const mNumOnly = targetStr.match(/^(\d{1,2})(?:\b|[^\d])/)
        if (mNumOnly && mNumOnly[1]) {
          const mVal = parseInt(mNumOnly[1], 10)
          if (mVal >= 1 && mVal <= 12) {
            const singleComp = {
              year: defaultYear,
              month: mVal,
              yearMonth: defaultYear + '-' + String(mVal).padStart(2, '0'),
            }
            res.competencias.push(singleComp)
            res.primaryCompetencia = singleComp
            return res
          }
        }

        const mNamed = targetStr.match(/^([a-z]+)(?:(?:\s+de\s+|[/-])(\d{2,4}))?/)
        if (mNamed) {
          const mNum = MESES_MAP_PT[mNamed[1]]
          if (mNum) {
            let yVal = defaultYear
            if (mNamed[2]) {
              let parsedY = parseInt(mNamed[2], 10)
              if (parsedY < 100) parsedY += 2000
              if (parsedY >= 2000 && parsedY <= 2100) yVal = parsedY
            }
            const singleComp = {
              year: yVal,
              month: mNum,
              yearMonth: yVal + '-' + String(mNum).padStart(2, '0'),
            }
            res.competencias.push(singleComp)
            res.primaryCompetencia = singleComp
            return res
          }
        }
      }
    }

    const monthKeys = Object.keys(MESES_MAP_PT)
    for (let i = 0; i < monthKeys.length; i++) {
      const mKey = monthKeys[i]
      const wordRegex = new RegExp('\\b' + mKey + '\\b(?:\\s+(?:de\\s+)?(\\d{2,4}))?', 'i')
      const wMatch = norm.match(wordRegex)
      if (wMatch) {
        let yVal = defaultYear
        if (wMatch[1]) {
          let parsedY = parseInt(wMatch[1], 10)
          if (parsedY < 100) parsedY += 2000
          if (parsedY >= 2000 && parsedY <= 2100) yVal = parsedY
        }
        const mNum = MESES_MAP_PT[mKey]
        const singleComp = {
          year: yVal,
          month: mNum,
          yearMonth: yVal + '-' + String(mNum).padStart(2, '0'),
        }
        res.competencias.push(singleComp)
        res.primaryCompetencia = singleComp
        return res
      }
    }

    // 3. Detecção de "em atraso" sem mês explícito (ex.: "Mensalidade associativa em atraso")
    const atrasoRegex = /\b(?:em\s+atraso|atrasada?s?|atraso|debito\s+pendente|inadimplente)\b/i
    if (atrasoRegex.test(norm)) {
      res.isEmAtrasoSemMes = true
    }

    return res
  }

  // Montador descritivo do valor e desmembramento para motivos de fila
  const formatDescricaoValores = (total, princ, enc) => {
    if (total === null) return 'Valor não informado'
    if (enc > 0.009) {
      return (
        'Pagou R$ ' +
        formatMoedaPtBr(total) +
        ' (principal R$ ' +
        formatMoedaPtBr(princ) +
        ' + juros R$ ' +
        formatMoedaPtBr(enc) +
        ')'
      )
    }
    return 'Pagou R$ ' + formatMoedaPtBr(total)
  }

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
    const multiPaymentsMap = new Map()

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

      // REGRA DE EXCLUÍDOS: se o CPF NÃO foi encontrado em members mas existir em excluidos,
      // IGNORAR a cobrança pois a mesma foi emitida antes da exclusão.
      let excluidoRecord = null
      if (!candidateMember && customerCpf) {
        try {
          excluidoRecord = $app.findFirstRecordByData('excluidos', 'cpf', customerCpf)
        } catch (_) {
          try {
            const exList = $app.findRecordsByFilter(
              'excluidos',
              "cpf ~ '" + customerCpf + "'",
              '-created',
              1,
              0,
            )
            if (exList && exList.length > 0) {
              excluidoRecord = exList[0]
            }
          } catch (_) {}
        }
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

        // Buscar todas as mensalidades em aberto (pendente ou atrasado) do associado ordenadas da mais antiga para a mais nova (FIFO)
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

        // Determinar competência alvo com prioridades:
        // Prioridade 1: externalReference (já testado no passo 4.b)
        // Prioridade 2: Competências explícitas da descrição (suporta lista MM/AAAA, MM/AAAA ou único mês)
        // Prioridade 3: "em atraso" sem mês explícito -> FIFO: competência mais antiga EM ABERTO (NUNCA o mês corrente)
        // Prioridade 4: Fallback adivinhação por vencimento ou data de pagamento
        const dateForRef =
          paymentData.dueDate ||
          paymentData.originalDueDate ||
          paymentData.paymentDate ||
          paymentData.clientPaymentDate ||
          body.dateCreated ||
          new Date().toISOString()

        const descInfo = parseCompetenciasFromDesc(rawDescription, dateForRef)
        const isFromListDescription = descInfo.competencias && descInfo.competencias.length > 1
        const isSingleFromDescription = descInfo.competencias && descInfo.competencias.length === 1
        const isEmAtrasoSemMes = descInfo.isEmAtrasoSemMes

        let chosenCandidate = null
        let multiMatchedPayments = null

        // Se a descrição traz uma LISTA explícita de competências (ex: agrupada "referente aos meses 08/2026, 09/2026")
        if (isFromListDescription) {
          const listToMatch = []
          for (let cIdx = 0; cIdx < descInfo.competencias.length; cIdx++) {
            const compObj = descInfo.competencias[cIdx]
            const targetYm = compObj.yearMonth
            let foundPay = null
            // Tenta localizar nas openPayments primeiro
            for (let opIdx = 0; opIdx < openPayments.length; opIdx++) {
              if (openPayments[opIdx].getString('mes_referencia').indexOf(targetYm) >= 0) {
                foundPay = openPayments[opIdx]
                break
              }
            }
            // Se não estiver em openPayments, buscar no banco
            if (!foundPay) {
              try {
                const dbList = $app.findRecordsByFilter(
                  'payments',
                  "member = '" + candidateMember.id + "' && mes_referencia ~ '" + targetYm + "'",
                  '-created',
                  1,
                  0,
                )
                if (dbList && dbList.length > 0) {
                  foundPay = dbList[0]
                }
              } catch (_) {}
            }
            // Se ainda não existir no banco, criar registro para conciliação
            if (!foundPay) {
              try {
                const paymentsCol = $app.findCollectionByNameOrId('payments')
                const newPayment = new Record(paymentsCol)
                newPayment.set('member', candidateMember.id)
                newPayment.set('mes_referencia', targetYm + '-01 00:00:00.000Z')
                newPayment.set('valor', memberValorMensal)
                newPayment.set('desconto', 0)
                newPayment.set('status', 'pendente')
                newPayment.set('forma_cobranca', 'boleto')
                newPayment.set('origem', 'asaas')
                newPayment.set('cpf', candidateMember.getString('cpf') || customerCpf)
                newPayment.set('nome', candidateMember.getString('nome') || customerName)
                newPayment.set(
                  'observacao',
                  'Gerada automaticamente pelo webhook Asaas via lista da descrição: ' +
                    rawDescription,
                )
                $app.save(newPayment)
                foundPay = newPayment
              } catch (crErr) {
                console.error(
                  '[Asaas Webhook] Erro ao criar mensalidade da lista de descrição:',
                  crErr,
                )
              }
            }

            if (foundPay) {
              listToMatch.push(foundPay)
            }
          }

          if (listToMatch.length > 0) {
            multiMatchedPayments = listToMatch
            chosenCandidate = listToMatch[0]
            console.log(
              '[Asaas Webhook] Casamento agrupado por lista de competências da descrição:',
              listToMatch.length,
              'mensalidade(s). IDs:',
              listToMatch
                .map(function (it) {
                  return it.id
                })
                .join(', '),
            )
          }
        }

        // Se a descrição é "em atraso" SEM mês especificado: PRIORIDADE FIFO
        // Casa diretamente com a competência mais antiga EM ABERTO (NUNCA o mês corrente)
        if (!chosenCandidate && isEmAtrasoSemMes && openPayments.length > 0) {
          chosenCandidate = openPayments[0]
          console.log(
            '[Asaas Webhook] Casamento FIFO (em atraso sem mês) com a mensalidade mais antiga em aberto:',
            chosenCandidate.id,
            'Competência:',
            chosenCandidate.getString('mes_referencia'),
          )
        }

        let refYearMonth = ''
        let isFromDescription = false
        if (!chosenCandidate) {
          if (isSingleFromDescription && descInfo.primaryCompetencia) {
            refYearMonth = descInfo.primaryCompetencia.yearMonth
            isFromDescription = true
            console.log(
              '[Asaas Webhook] Competência extraída com sucesso da descrição:',
              refYearMonth,
              'Texto:',
              rawDescription,
            )
          } else {
            try {
              const d = new Date(dateForRef)
              const y = d.getUTCFullYear()
              const m = String(d.getUTCMonth() + 1).padStart(2, '0')
              refYearMonth = y + '-' + m
            } catch (_) {}
            console.log('[Asaas Webhook] Competência calculada por data (fallback):', refYearMonth)
          }
        }

        // Regra de Casamento Inteligente:
        // Buscar lançamento existente para o associado na competência refYearMonth se ainda não escolheu candidato
        let exactMonthPayment = null
        if (!chosenCandidate && refYearMonth) {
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
        const TOLERANCE_UNIT = 5.0

        // Regra 2: Conciliação usa o PRINCIPAL (não o total pago com juros)
        const isPaymentMatchSingle = (val, expected) => {
          if (val === null || val === undefined || expected <= 0) return false
          return Math.abs(val - expected) <= TOLERANCE_UNIT
        }

        const isExactOpen =
          exactMonthPayment &&
          (exactMonthPayment.getString('status') === 'pendente' ||
            exactMonthPayment.getString('status') === 'atrasado')

        const baseExpectedVal = memberValorMensal

        // Se a competência veio da descrição e NÃO existe lançamento prévio no banco
        // (competência futura ou ainda não gerada), criar lançamento para baixar diretamente
        if (isFromDescription && !exactMonthPayment && refYearMonth) {
          try {
            const paymentsCol = $app.findCollectionByNameOrId('payments')
            const newPayment = new Record(paymentsCol)
            newPayment.set('member', candidateMember.id)
            newPayment.set('mes_referencia', refYearMonth + '-01 00:00:00.000Z')
            newPayment.set(
              'valor',
              principalValue !== null && principalValue > 0 ? principalValue : memberValorMensal,
            )
            newPayment.set('desconto', 0)
            newPayment.set('status', 'pendente')
            newPayment.set('forma_cobranca', 'boleto')
            newPayment.set('origem', 'asaas')
            newPayment.set('cpf', candidateMember.getString('cpf') || customerCpf)
            newPayment.set('nome', candidateMember.getString('nome') || customerName)
            newPayment.set(
              'observacao',
              'Gerada automaticamente pelo webhook Asaas via descrição: ' + rawDescription,
            )
            $app.save(newPayment)
            exactMonthPayment = newPayment
            console.log(
              '[Asaas Webhook] Lançamento criado para competência indicada na descrição:',
              refYearMonth,
              'ID:',
              newPayment.id,
            )
          } catch (crErr) {
            console.error(
              '[Asaas Webhook] Erro ao criar mensalidade para competência da descrição:',
              crErr,
            )
          }
        }

        const isExactOpenNow =
          exactMonthPayment &&
          (exactMonthPayment.getString('status') === 'pendente' ||
            exactMonthPayment.getString('status') === 'atrasado')

        if (principalValue !== null && principalValue > 0) {
          // REGRA 1: Casamento direto com 1 mensalidade usando PRINCIPAL
          if (isExactOpenNow) {
            const payVal = exactMonthPayment.getFloat('valor') || baseExpectedVal
            const payDesc = exactMonthPayment.getFloat('desconto') || 0
            const exactExpected = Math.max(0, payVal - payDesc)

            // Se veio da descrição, aceitar diretamente a competência solicitada
            if (isFromDescription) {
              chosenCandidate = exactMonthPayment
              console.log(
                '[Asaas Webhook] Casamento DIRETO por competência da descrição (' +
                  refYearMonth +
                  '):',
                chosenCandidate.id,
              )
            } else if (
              isPaymentMatchSingle(principalValue, exactExpected) ||
              isPaymentMatchSingle(principalValue, baseExpectedVal)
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
            // 1.a) Tentar match exato de valor (tolerância de centavos <= 0.05) com o PRINCIPAL
            for (let i = 0; i < openPayments.length; i++) {
              const pVal = openPayments[i].getFloat('valor') || baseExpectedVal
              const pDesc = openPayments[i].getFloat('desconto') || 0
              const exp = Math.max(0, pVal - pDesc)
              if (Math.abs(principalValue - exp) <= 0.05) {
                chosenCandidate = openPayments[i]
                console.log(
                  '[Asaas Webhook] Mensalidade escolhida por correspondência exata de valor (principal):',
                  chosenCandidate.id,
                )
                break
              }
            }

            // 1.b) Se o PRINCIPAL é compatível com o valormensal do associado (+/- tolerância R$ 5,00) e ainda não casou,
            // baixar da mais antiga em aberto
            if (!chosenCandidate && isPaymentMatchSingle(principalValue, baseExpectedVal)) {
              chosenCandidate = openPayments[0]
              console.log(
                '[Asaas Webhook] Casamento com a mensalidade pendente mais antiga do associado pelo valormensal (principal):',
                chosenCandidate.id,
              )
            }

            // REGRA 2: FRENTE 2 — RATEIO FIFO NA CONCILIAÇÃO
            // Quando um pagamento Asaas confirmado for múltiplo da mensalidade ou bem maior que a competência
            // (boleto de recuperação acumulada cobrindo vários meses):
            // - Ratear por FIFO nas competências EM ABERTO mais antigas do associado (mes_referencia crescente);
            // - Criar lançamentos das competências inexistentes que o valor cobre marcando-as pagas;
            // - Anotar na observação: valor total, data, rateio por competência e excedente sobre N×mensalidade como juros/multa;
            // - Se o associado tem agrupada em aberto e pagamento maior chega, baixar todas as competências da descrição da agrupada e liberá-la.
            if (
              !chosenCandidate &&
              baseExpectedVal > 0 &&
              principalValue >= baseExpectedVal * 1.5
            ) {
              const qtdCompetencias = Math.max(1, Math.round(principalValue / baseExpectedVal))
              if (qtdCompetencias >= 2) {
                console.log(
                  '[Asaas Webhook FIFO] Pagamento múltiplo/acumulado detectado (R$ ' +
                    principalValue +
                    ' cobre ' +
                    qtdCompetencias +
                    ' competências de R$ ' +
                    baseExpectedVal +
                    ') para ' +
                    candidateMember.getString('nome'),
                )

                // 1. Coletar competências já pagas do associado para evitar duplicatas
                const allMemberPayments = $app.findRecordsByFilter(
                  'payments',
                  "member = '" + candidateMember.id + "'",
                  'mes_referencia',
                  500,
                  0,
                )
                const paidMonthsMap = {}
                const openMonthsMap = {}
                for (let pi = 0; pi < allMemberPayments.length; pi++) {
                  const pr = allMemberPayments[pi]
                  const ym = (pr.getString('mes_referencia') || '').substring(0, 7)
                  if (!ym) continue
                  if (pr.getString('status') === 'pago') {
                    paidMonthsMap[ym] = true
                  } else {
                    if (!openMonthsMap[ym]) openMonthsMap[ym] = pr
                  }
                }

                // Função auxiliar para somar meses no formato YYYY-MM
                const addMonthsHelper = (yyyyMm, count) => {
                  const parts = yyyyMm.split('-')
                  let y = parseInt(parts[0], 10)
                  let m = parseInt(parts[1], 10) - 1 + count
                  const dt = new Date(Date.UTC(y, m, 1))
                  return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0')
                }

                // Determinar o mês inicial não pago mais antigo:
                let startYm = ''
                if (openPayments.length > 0) {
                  startYm = (openPayments[0].getString('mes_referencia') || '').substring(0, 7)
                }

                if (!startYm) {
                  const paidKeys = Object.keys(paidMonthsMap).sort()
                  if (paidKeys.length > 0) {
                    startYm = addMonthsHelper(paidKeys[paidKeys.length - 1], 1)
                  } else {
                    const rawAd =
                      candidateMember.getString('adesao') ||
                      candidateMember.getString('data_inclusao') ||
                      ''
                    if (rawAd) {
                      startYm = rawAd.substring(0, 7)
                    } else {
                      const nowD = new Date()
                      startYm =
                        nowD.getFullYear() + '-' + String(nowD.getMonth() + 1).padStart(2, '0')
                    }
                  }
                }

                // Montar lista de competências a baixar (FIFO)
                const fifoMatchedList = []
                let currYm = startYm
                const paymentsCol = $app.findCollectionByNameOrId('payments')

                for (let c = 0; c < qtdCompetencias; c++) {
                  let safety = 0
                  while (paidMonthsMap[currYm] && safety < 120) {
                    currYm = addMonthsHelper(currYm, 1)
                    safety++
                  }

                  let pToUse = openMonthsMap[currYm] || null
                  if (!pToUse) {
                    // Criar lançamento da competência inexistente que o valor cobre
                    try {
                      pToUse = new Record(paymentsCol)
                      pToUse.set('member', candidateMember.id)
                      pToUse.set('mes_referencia', currYm + '-01 00:00:00.000Z')
                      pToUse.set('valor', baseExpectedVal)
                      pToUse.set('desconto', 0)
                      pToUse.set('status', 'pendente')
                      pToUse.set('forma_cobranca', 'boleto')
                      pToUse.set('origem', 'asaas')
                      pToUse.set('cpf', candidateMember.getString('cpf') || customerCpf)
                      pToUse.set('nome', candidateMember.getString('nome') || customerName)
                      pToUse.set(
                        'observacao',
                        'Lançamento criado via rateio FIFO de pagamento Asaas acumulado',
                      )
                      $app.save(pToUse)
                      console.log(
                        '[Asaas Webhook FIFO] Lançamento criado para competência faltante:',
                        currYm,
                        'ID:',
                        pToUse.id,
                      )
                    } catch (crErr) {
                      console.error(
                        '[Asaas Webhook FIFO] Erro ao criar competência faltante:',
                        crErr,
                      )
                    }
                  }

                  if (pToUse) {
                    fifoMatchedList.push(pToUse)
                    paidMonthsMap[currYm] = true
                  }

                  currYm = addMonthsHelper(currYm, 1)
                }

                if (fifoMatchedList.length > 0) {
                  multiMatchedPayments = fifoMatchedList
                  chosenCandidate = fifoMatchedList[0]
                }
              }
            }
          }

          // AUTO-BAIXA CASO CLARO: Se o associado foi identificado pelo CPF e NÃO tem pendências em aberto
          if (!chosenCandidate && openPayments.length === 0) {
            const rawCustUpper = (customerName || '').toUpperCase()
            const isManualException =
              rawCustUpper.indexOf('JERONIMO') >= 0 ||
              rawCustUpper.indexOf('CLARA LUCIA') >= 0 ||
              customerCpf === '74181092887' ||
              customerCpf === '95473890849'

            // Tolerância monetária R$ 5,00 para valor individual ou múltiplos
            const isCompatibleSingle =
              principalValue !== null && Math.abs(principalValue - memberValorMensal) <= 5.0
            const isCompatibleMulti =
              principalValue !== null &&
              memberValorMensal > 0 &&
              principalValue >= memberValorMensal * 1.5 &&
              Math.abs(
                principalValue - Math.round(principalValue / memberValorMensal) * memberValorMensal,
              ) <= 5.0
            const isValorCompativel = isCompatibleSingle || isCompatibleMulti

            const isPaidStatus =
              event === 'PAYMENT_RECEIVED' ||
              event === 'PAYMENT_CONFIRMED' ||
              paymentData.status === 'RECEIVED' ||
              paymentData.status === 'CONFIRMED' ||
              paymentData.status === 'RECEIVED_IN_CASH'

            // Determinar a competência do mês da due_date do boleto
            let dueYearMonth = ''
            if (finalDueDate) {
              const dMatch = String(finalDueDate).match(/^(\d{4})-(\d{2})/)
              if (dMatch) dueYearMonth = dMatch[1] + '-' + dMatch[2]
            }

            // Checar se já existe a competência da due_date no sistema para este associado
            let dueCompPayment = null
            if (dueYearMonth) {
              try {
                const dueList = $app.findRecordsByFilter(
                  'payments',
                  "member = '" +
                    candidateMember.id +
                    "' && mes_referencia ~ '" +
                    dueYearMonth +
                    "'",
                  '-created',
                  1,
                  0,
                )
                if (dueList && dueList.length > 0) {
                  dueCompPayment = dueList[0]
                }
              } catch (_) {}
            }

            // NOVO CASO: Pagamento antecipado de competência da due_date que ainda NÃO existe
            if (
              !isManualException &&
              isValorCompativel &&
              isPaidStatus &&
              dueYearMonth &&
              !dueCompPayment &&
              isCompatibleSingle
            ) {
              try {
                const paymentsCol = $app.findCollectionByNameOrId('payments')
                const newPaidPay = new Record(paymentsCol)
                newPaidPay.set('member', candidateMember.id)
                newPaidPay.set('mes_referencia', dueYearMonth + '-01 00:00:00.000Z')
                newPaidPay.set('valor', memberValorMensal)
                newPaidPay.set('desconto', 0)
                newPaidPay.set('status', 'pago')
                newPaidPay.set('forma_cobranca', 'boleto')
                newPaidPay.set('origem', 'asaas')
                newPaidPay.set('data_pagamento', finalPaymentDate)
                newPaidPay.set('cpf', candidateMember.getString('cpf') || customerCpf)
                newPaidPay.set('nome', candidateMember.getString('nome') || customerName)
                newPaidPay.set('juros_multa', encargosValue || 0)
                newPaidPay.set(
                  'valor_total_pago',
                  paidValue !== null ? paidValue : memberValorMensal + (encargosValue || 0),
                )
                newPaidPay.set(
                  'observacao',
                  'boleto pago antecipadamente — competência criada pela conciliação',
                )
                if (asaasPaymentId) newPaidPay.set('asaas_payment_id', asaasPaymentId)
                if (asaasCustomerId) newPaidPay.set('asaas_customer_id', asaasCustomerId)
                $app.save(newPaidPay)

                console.log(
                  '[Asaas Webhook Auto-Baixa Antecipada] Lançamento criado como pago para ' +
                    candidateMember.getString('nome') +
                    ' competência ' +
                    dueYearMonth +
                    ' ID ' +
                    newPaidPay.id,
                )

                // Atualizar/gravar fila unmatched como 'conciliado'
                try {
                  const unmatchedCol = $app.findCollectionByNameOrId('unmatched_asaas_payments')
                  let qRec = null
                  try {
                    qRec = $app.findFirstRecordByData(
                      'unmatched_asaas_payments',
                      'asaas_payment_id',
                      asaasPaymentId,
                    )
                  } catch (_) {
                    qRec = new Record(unmatchedCol)
                    qRec.set('asaas_payment_id', asaasPaymentId)
                  }
                  if (asaasCustomerId) qRec.set('asaas_customer_id', asaasCustomerId)
                  if (customerName) qRec.set('customer_name', customerName)
                  if (customerCpf) qRec.set('customer_cpf', customerCpf)
                  if (customerEmail) qRec.set('customer_email', customerEmail)
                  if (paidValue !== null) qRec.set('valor', paidValue)
                  if (billingType) qRec.set('billing_type', billingType)
                  if (finalPaymentDate) qRec.set('payment_date', finalPaymentDate)
                  if (finalDueDate) qRec.set('due_date', finalDueDate)
                  if (event) qRec.set('event', event)
                  if (rawDescription) qRec.set('description', rawDescription)
                  qRec.set('status', 'conciliado')
                  qRec.set(
                    'motivo',
                    'boleto pago antecipadamente — competência criada pela conciliação',
                  )
                  qRec.set('payment_conciliado', newPaidPay.id)
                  qRec.set('member_candidato', candidateMember.id)
                  qRec.set('conciliado_por', 'Webhook Asaas (Auto: competência antecipada criada)')
                  qRec.set('data_conciliacao', new Date().toISOString())
                  qRec.set('raw_payload', body)
                  $app.save(qRec)
                } catch (qErr) {
                  console.warn('[Asaas Webhook Auto-Baixa Antecipada] Erro ao gravar fila:', qErr)
                }

                return e.json(200, {
                  received: true,
                  matched: true,
                  paymentId: asaasPaymentId,
                  createdPaymentId: newPaidPay.id,
                  status: 'pago',
                  message: 'boleto pago antecipadamente — competência criada pela conciliação',
                })
              } catch (crAntecipErr) {
                console.error(
                  '[Asaas Webhook Auto-Baixa Antecipada] Erro ao criar competência antecipada:',
                  crAntecipErr,
                )
              }
            }

            // CASO CLARO EXISTENTE: Se a competência da due_date já existe ou não temos due_date futura
            if (!isManualException && isValorCompativel && isPaidStatus) {
              // Localizar o lançamento pago correspondente (mês exato, da due_date ou mais recente pago)
              let targetPaid =
                dueCompPayment && dueCompPayment.getString('status') === 'pago'
                  ? dueCompPayment
                  : exactMonthPayment && exactMonthPayment.getString('status') === 'pago'
                    ? exactMonthPayment
                    : null
              if (!targetPaid) {
                try {
                  const recentPaidList = $app.findRecordsByFilter(
                    'payments',
                    "member = '" + candidateMember.id + "' && status = 'pago'",
                    '-mes_referencia',
                    1,
                    0,
                  )
                  if (recentPaidList && recentPaidList.length > 0) {
                    targetPaid = recentPaidList[0]
                  }
                } catch (_) {}
              }

              if (targetPaid) {
                // Registrar anotação no lançamento pago SEM alterar valores e SEM criar novo lançamento
                let dtPagtoFmt = ''
                if (finalPaymentDate) {
                  const dMatch = String(finalPaymentDate).match(/^(\d{4})-(\d{2})-(\d{2})/)
                  if (dMatch) dtPagtoFmt = dMatch[3] + '/' + dMatch[2] + '/' + dMatch[1]
                }
                const anotacaoTexto =
                  'Conciliado — sem débito em aberto: recebido Asaas ' +
                  asaasPaymentId +
                  ' (' +
                  (billingType || 'Asaas') +
                  ') R$ ' +
                  formatMoedaPtBr(paidValue !== null ? paidValue : principalValue) +
                  (dtPagtoFmt ? ' em ' + dtPagtoFmt : '')
                const obsAtual = targetPaid.getString('observacao') || ''
                if (obsAtual.indexOf(asaasPaymentId) === -1) {
                  targetPaid.set(
                    'observacao',
                    obsAtual ? obsAtual + ' | ' + anotacaoTexto : anotacaoTexto,
                  )
                }
                if (!targetPaid.getString('asaas_payment_id')) {
                  targetPaid.set('asaas_payment_id', asaasPaymentId)
                }
                if (!targetPaid.getString('asaas_customer_id') && asaasCustomerId) {
                  targetPaid.set('asaas_customer_id', asaasCustomerId)
                }
                try {
                  $app.save(targetPaid)
                } catch (savePaidErr) {
                  console.warn(
                    '[Asaas Webhook Auto-Baixa] Erro ao anotar lançamento pago:',
                    savePaidErr,
                  )
                }

                // Gravar/atualizar fila como 'conciliado — sem débito em aberto'
                try {
                  const unmatchedCol = $app.findCollectionByNameOrId('unmatched_asaas_payments')
                  let qRec = null
                  try {
                    qRec = $app.findFirstRecordByData(
                      'unmatched_asaas_payments',
                      'asaas_payment_id',
                      asaasPaymentId,
                    )
                  } catch (_) {
                    qRec = new Record(unmatchedCol)
                    qRec.set('asaas_payment_id', asaasPaymentId)
                  }
                  if (asaasCustomerId) qRec.set('asaas_customer_id', asaasCustomerId)
                  if (customerName) qRec.set('customer_name', customerName)
                  if (customerCpf) qRec.set('customer_cpf', customerCpf)
                  if (customerEmail) qRec.set('customer_email', customerEmail)
                  if (paidValue !== null) qRec.set('valor', paidValue)
                  if (billingType) qRec.set('billing_type', billingType)
                  if (finalPaymentDate) qRec.set('payment_date', finalPaymentDate)
                  if (finalDueDate) qRec.set('due_date', finalDueDate)
                  if (event) qRec.set('event', event)
                  if (rawDescription) qRec.set('description', rawDescription)
                  qRec.set('status', 'conciliado')
                  qRec.set('motivo', 'conciliado — sem débito em aberto')
                  qRec.set('payment_conciliado', targetPaid.id)
                  qRec.set('member_candidato', candidateMember.id)
                  qRec.set('conciliado_por', 'Webhook Asaas (Auto: sem débito em aberto)')
                  qRec.set('data_conciliacao', new Date().toISOString())
                  qRec.set('raw_payload', body)
                  $app.save(qRec)
                } catch (qErr) {
                  console.warn('[Asaas Webhook Auto-Baixa] Erro ao gravar registro na fila:', qErr)
                }

                return e.json(200, {
                  received: true,
                  matched: true,
                  paymentId: asaasPaymentId,
                  status: 'conciliado_sem_debito',
                  message: 'conciliado — sem débito em aberto',
                })
              }
            }

            // Se for exceção manual ou valor divergente, continua para a fila manual
            if (isManualException) {
              ambiguityReason =
                'Pagamento requer conferência manual de cadastro / conciliação para ' +
                (customerName || customerCpf) +
                '.'
            } else if (!isValorCompativel) {
              ambiguityReason =
                formatDescricaoValores(paidValue, principalValue, encargosValue) +
                ' diverge da mensalidade cadastrada (R$ ' +
                formatMoedaPtBr(memberValorMensal) +
                ') e não possui pendências em aberto.'
            } else {
              ambiguityReason =
                'Associado identificado (' +
                candidateMember.getString('nome') +
                '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
            }
          }

          // Se o mês exato já estava pago e não encontramos outra pendente aberta:
          if (!chosenCandidate && exactMonthPayment && !isExactOpen && !ambiguityReason) {
            if (openPayments.length > 0) {
              const firstOpen = openPayments[0]
              const openVal = firstOpen ? firstOpen.getFloat('valor') : memberValorMensal
              ambiguityReason =
                formatDescricaoValores(paidValue, principalValue, encargosValue) +
                ', mas a mensalidade em aberto é R$ ' +
                formatMoedaPtBr(openVal) +
                ' (' +
                openPayments.length +
                ' pendência(s) em aberto).'
            }
          }

          // Se ainda não houve candidato e não temos motivo registrado:
          if (!chosenCandidate && !ambiguityReason) {
            if (openPayments.length > 0) {
              const firstOpen = openPayments[0]
              const openVal = firstOpen ? firstOpen.getFloat('valor') : memberValorMensal
              ambiguityReason =
                formatDescricaoValores(paidValue, principalValue, encargosValue) +
                ', mas a mensalidade em aberto é R$ ' +
                formatMoedaPtBr(openVal) +
                ' (não confere com a mensalidade nem com múltiplos das pendências).'
            } else {
              ambiguityReason =
                'Associado identificado (' +
                candidateMember.getString('nome') +
                '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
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
            multiPaymentsMap.set(matchedPayment.id, multiMatchedPayments)
          }
        }
      } else if (excluidoRecord) {
        // Associado localizado na coleção excluidos
        const rawDtExclusao = excluidoRecord.getString('data_exclusao') || ''
        let dtExclusaoFormatada = ''
        if (rawDtExclusao) {
          const match = String(rawDtExclusao).match(/^(\d{4})-(\d{2})-(\d{2})/)
          if (match) {
            dtExclusaoFormatada = match[3] + '/' + match[2] + '/' + match[1]
          }
        }
        if (!dtExclusaoFormatada) {
          dtExclusaoFormatada = rawDtExclusao || 'data não informada'
        }

        const motivoIgnorado =
          'Associado excluído em ' + dtExclusaoFormatada + ' — cobrança emitida antes da exclusão'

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
          if (rawDescription) record.set('description', rawDescription)

          record.set('status', 'ignorado')
          record.set('motivo', motivoIgnorado)
          record.set('raw_payload', body)
          $app.save(record)

          console.log(
            '[Asaas Webhook] Pagamento IGNORADO (associado excluído):',
            asaasPaymentId,
            'CPF:',
            customerCpf,
            'Nome:',
            customerName,
            'Motivo:',
            motivoIgnorado,
          )
        } catch (ignErr) {
          console.warn('[Asaas Webhook] Erro ao gravar pagamento ignorado na fila:', ignErr)
        }

        return e.json(200, {
          received: true,
          matched: false,
          ignored: true,
          paymentId: asaasPaymentId,
          status: 'ignorado',
          message: motivoIgnorado,
        })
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
        if (rawDescription) record.set('description', rawDescription)

        // Se o registro não estava já 'conciliado' ou 'ignorado', mantém 'pendente'
        if (
          record.getString('status') !== 'conciliado' &&
          record.getString('status') !== 'ignorado'
        ) {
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
        if (encargosValue > 0 && !matchedPayment.getFloat('juros_multa')) {
          matchedPayment.set('juros_multa', encargosValue)
          needsSave = true
        }
        if (paidValue !== null && !matchedPayment.getFloat('valor_total_pago')) {
          matchedPayment.set('valor_total_pago', paidValue)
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

      // Função auxiliar para agrupamento de atrasos do associado ao final do webhook
      // Regra (Atualizada):
      // - SOMAR atrasos + mês corrente em um único boleto (ex.: 09, 10 e 11/2026 na descrição).
      // - Cancela no Asaas os boletos antigos em aberto E o recorrente do mês corrente.
      // - Lançamentos locais de TODOS esses meses vinculados à agrupada.
      // - Válido SOMENTE para associados de BOLETO.
      // - Ignora competências anteriores à adesão.
      // - Reavalia agrupada antiga se o mês corrente ficou pendente.
      const triggerMemberOverdueGrouping = (memberIdTarget) => {
        if (!memberIdTarget || !apiAccessToken) return
        try {
          const nowRef = new Date()
          const currentYear = nowRef.getFullYear()
          const currentMonth = nowRef.getMonth() + 1

          const openRecs = $app.findRecordsByFilter(
            'payments',
            "member = '" + memberIdTarget + "' && (status = 'pendente' || status = 'atrasado')",
            'mes_referencia',
            100,
            0,
          )

          let memberRec = null
          try {
            memberRec = $app.findRecordById('members', memberIdTarget)
          } catch (_) {}
          if (!memberRec) return

          // Determinar data/mês de adesão do associado
          const rawAdesao =
            memberRec.getString('adesao') || memberRec.getString('data_inclusao') || ''
          let adesaoYm = ''
          let adesaoYmd = ''
          let adesaoDia = 1
          if (rawAdesao) {
            const adMatch = rawAdesao.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/)
            if (adMatch) {
              const adAno = parseInt(adMatch[1], 10)
              const adMes = parseInt(adMatch[2], 10)
              adesaoDia = adMatch[3] ? parseInt(adMatch[3], 10) : 1
              adesaoYm = adAno + '-' + String(adMes).padStart(2, '0')
              adesaoYmd =
                adAno +
                '-' +
                String(adMes).padStart(2, '0') +
                '-' +
                String(adesaoDia).padStart(2, '0')
            }
          }

          // Separar competências em atraso (anteriores ao mês corrente) e mês corrente em aberto
          const overduePayments = []
          let currentMonthPayment = null

          for (let j = 0; j < openRecs.length; j++) {
            const rec = openRecs[j]
            const rawMes = rec.getString('mes_referencia') || ''
            const mMatch = rawMes.match(/^(\d{4})[-/](\d{1,2})/)
            if (mMatch) {
              const pYear = parseInt(mMatch[1], 10)
              const pMonth = parseInt(mMatch[2], 10)
              const compYm = pYear + '-' + String(pMonth).padStart(2, '0')

              // Regra de adesão: ignorar competências anteriores à adesão
              if (adesaoYm && compYm < adesaoYm) {
                continue
              }

              // FRENTE 1: Se adesão >= 01/11/2026 e dia > 15, ignorar lançamento do mês de adesão no agrupamento
              if (adesaoYmd >= '2026-11-01' && adesaoDia > 15 && compYm === adesaoYm) {
                continue
              }

              const isPrior =
                pYear < currentYear || (pYear === currentYear && pMonth < currentMonth)
              const isCurrent = pYear === currentYear && pMonth === currentMonth

              if (isPrior) {
                overduePayments.push(rec)
              } else if (isCurrent) {
                currentMonthPayment = rec
              }
            }
          }

          // Se não houver competências anteriores ao mês corrente em atraso, encerra
          if (overduePayments.length < 1) return

          // REGRA DE FORMA DE COBRANÇA:
          // Cobrança agrupada no Asaas gera APENAS para quem paga por "boleto"
          const memberFormaDesconto = memberRec.getInt('formadesconto')
          const isBoletoMember =
            memberFormaDesconto === 3 ||
            (!memberFormaDesconto &&
              openRecs.some(
                (p) => (p.getString('forma_cobranca') || '').toLowerCase().trim() === 'boleto',
              ))

          if (!isBoletoMember) {
            // Pular silenciosamente associados de holerite ou débito em conta
            return
          }

          const mCpf = (memberRec.getString('cpf') || '').replace(/\D/g, '').trim()
          const mNome = memberRec.getString('nome') || ''
          const mEmail = memberRec.getString('email') || ''
          const mTel = (memberRec.getString('telefone') || '').replace(/\D/g, '').trim()

          // REGRA DE EXCLUÍDOS
          if (mCpf) {
            let isExcluido = false
            try {
              const exChk = $app.findFirstRecordByData('excluidos', 'cpf', mCpf)
              if (exChk) isExcluido = true
            } catch (_) {
              try {
                const exChkList = $app.findRecordsByFilter(
                  'excluidos',
                  "cpf = '" + mCpf + "' || cpf ~ '" + mCpf + "'",
                  '-created',
                  1,
                  0,
                )
                if (exChkList && exChkList.length > 0) isExcluido = true
              } catch (_) {}
            }

            if (isExcluido) {
              console.log(
                '[Asaas Webhook Group] Associado ' +
                  mNome +
                  ' (CPF ' +
                  mCpf +
                  ') consta na coleção de excluídos. Pulando geração de cobrança agrupada.',
              )
              return
            }
          }

          // Montar lista de pagamentos a incluir no boleto agrupado:
          // Atrasos + Mês Corrente (se o mês corrente estiver em aberto)
          const targetPaymentsForGroup = overduePayments.slice()
          if (currentMonthPayment) {
            targetPaymentsForGroup.push(currentMonthPayment)
          }

          // Montar lista de competências MM/AAAA esperadas neste agrupamento
          const targetMonthsList = []
          for (let j = 0; j < targetPaymentsForGroup.length; j++) {
            const rec = targetPaymentsForGroup[j]
            const rawMes = rec.getString('mes_referencia') || ''
            const mMatch = rawMes.match(/^(\d{4})[-/](\d{1,2})/)
            if (mMatch) {
              const formattedMmYyyy = String(mMatch[2]).padStart(2, '0') + '/' + mMatch[1]
              if (targetMonthsList.indexOf(formattedMmYyyy) === -1) {
                targetMonthsList.push(formattedMmYyyy)
              }
            }
          }

          // IDEMPOTÊNCIA E REAVALIAÇÃO DE AGRUPADAS ANTIGAS
          let existingGroupedId = ''
          for (let j = 0; j < overduePayments.length; j++) {
            const gid = overduePayments[j].getString('asaas_grouped_payment_id')
            if (gid) {
              existingGroupedId = gid
              break
            }
          }

          if (existingGroupedId) {
            let existingAsaasStatus = ''
            let existingDescription = ''
            try {
              const chkRes = $http.send({
                url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(existingGroupedId),
                method: 'GET',
                headers: {
                  'Content-Type': 'application/json',
                  access_token: apiAccessToken,
                  'User-Agent': 'SACCAMPEC-Webhook/1.0',
                },
                timeout: 10,
              })
              if (chkRes && chkRes.json && chkRes.json.status) {
                existingAsaasStatus = chkRes.json.status
                existingDescription = chkRes.json.description || ''
              }
            } catch (_) {}

            if (existingAsaasStatus === 'PENDING' || existingAsaasStatus === 'OVERDUE') {
              const currentMonthFormatted =
                String(currentMonth).padStart(2, '0') + '/' + currentYear
              const existingHasCurrentMonth =
                existingDescription.indexOf(currentMonthFormatted) >= 0

              // Se o mês corrente está em aberto e a agrupada antiga não incluía o mês corrente:
              if (currentMonthPayment && !existingHasCurrentMonth) {
                console.log(
                  '[Asaas Webhook Group] Reavaliando agrupada antiga ' +
                    existingGroupedId +
                    ' de ' +
                    mNome +
                    ': cancelando no Asaas para reemitir somando mês corrente.',
                )
                try {
                  $http.send({
                    url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(existingGroupedId),
                    method: 'DELETE',
                    headers: {
                      'Content-Type': 'application/json',
                      access_token: apiAccessToken,
                      'User-Agent': 'SACCAMPEC-Webhook/1.0',
                    },
                    timeout: 10,
                  })
                } catch (_) {}
              } else {
                console.log(
                  '[Asaas Webhook Group] Cobrança agrupada já existente e compatível no Asaas para associado ' +
                    mNome +
                    ' (' +
                    existingGroupedId +
                    '). Pulando criação.',
                )
                return
              }
            }
          }

          let asaasCustId = ''
          for (let j = 0; j < targetPaymentsForGroup.length; j++) {
            const cid = targetPaymentsForGroup[j].getString('asaas_customer_id')
            if (cid) {
              asaasCustId = cid
              break
            }
          }

          if (!asaasCustId && mCpf) {
            try {
              const scRes = $http.send({
                url: asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(mCpf),
                method: 'GET',
                headers: {
                  'Content-Type': 'application/json',
                  access_token: apiAccessToken,
                  'User-Agent': 'SACCAMPEC-Webhook/1.0',
                },
                timeout: 10,
              })
              if (scRes && scRes.json && scRes.json.data && scRes.json.data.length > 0) {
                asaasCustId = scRes.json.data[0].id
              }
            } catch (_) {}
          }

          if (!asaasCustId) {
            try {
              const custPayload = {
                name: mNome,
                cpfCnpj: mCpf,
                email: mEmail || undefined,
                phone: mTel || undefined,
                mobilePhone: mTel || undefined,
                address: memberRec.getString('endereco') || undefined,
                addressNumber: memberRec.getString('numero') || undefined,
                complement: memberRec.getString('compl') || undefined,
                province: memberRec.getString('bairro') || undefined,
                postalCode: (memberRec.getString('cep') || '').replace(/\D/g, '') || undefined,
                externalReference: memberRec.id,
                notificationDisabled: false,
              }
              const ccRes = $http.send({
                url: asaasBaseUrl + '/v3/customers',
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  access_token: apiAccessToken,
                  'User-Agent': 'SACCAMPEC-Webhook/1.0',
                },
                body: JSON.stringify(custPayload),
                timeout: 15,
              })
              if (ccRes && ccRes.json && ccRes.json.id) {
                asaasCustId = ccRes.json.id
              }
            } catch (_) {}
          }

          if (!asaasCustId) return

          // Calcular total (atrasos + mês corrente se em aberto)
          let totalGroupedValue = 0
          const oldIdsToCancel = []

          for (let j = 0; j < targetPaymentsForGroup.length; j++) {
            const rec = targetPaymentsForGroup[j]
            const v = rec.getFloat('valor') || memberRec.getFloat('valormensal') || 105.0
            const d = rec.getFloat('desconto') || 0
            totalGroupedValue += Math.max(0, v - d)

            const exAsaasId = rec.getString('asaas_payment_id')
            if (exAsaasId && oldIdsToCancel.indexOf(exAsaasId) === -1) {
              oldIdsToCancel.push(exAsaasId)
            }
          }

          totalGroupedValue = Math.round(totalGroupedValue * 100) / 100
          if (totalGroupedValue <= 0) return

          const groupedDesc =
            'Mensalidade Associativa referente aos meses ' + targetMonthsList.join(', ')
          // Regra de vencimento: cobrança agrupada vence dia 10 do mês.
          // Se o dia 10 do mês corrente já passou (ou é hoje), vence dia 10 do mês seguinte.
          const curY = nowRef.getFullYear()
          const curM = nowRef.getMonth() // 0-based
          const curD = nowRef.getDate()
          let dueY = curY
          let dueM = curM + 1 // 1-based (1..12)
          if (curD >= 10) {
            dueM += 1
            if (dueM > 12) {
              dueM = 1
              dueY += 1
            }
          }
          const dueStr = dueY + '-' + (dueM < 10 ? '0' + dueM : String(dueM)) + '-10'

          let createdGId = ''
          try {
            const cpRes = $http.send({
              url: asaasBaseUrl + '/v3/payments',
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                access_token: apiAccessToken,
                'User-Agent': 'SACCAMPEC-Webhook/1.0',
              },
              body: JSON.stringify({
                customer: asaasCustId,
                billingType: 'BOLETO',
                value: totalGroupedValue,
                dueDate: dueStr,
                description: groupedDesc,
                externalReference: 'GROUPED_' + memberRec.id + '_' + targetMonthsList.join('_'),
              }),
              timeout: 15,
            })
            if (cpRes && cpRes.json && cpRes.json.id) {
              createdGId = cpRes.json.id
              console.log(
                '[Asaas Webhook Group] Cobrança agrupada criada com sucesso no Asaas:',
                createdGId,
                'Associado:',
                mNome,
                'Valor:',
                totalGroupedValue,
                'Meses:',
                targetMonthsList.join(', '),
              )
            }
          } catch (cpErr) {
            console.error('[Asaas Webhook Group] Erro ao criar agrupada:', cpErr)
            return
          }

          if (!createdGId) return

          // Cancelar boletos antigos em aberto E o do mês corrente no Asaas
          for (let cIdx = 0; cIdx < oldIdsToCancel.length; cIdx++) {
            const oldPayId = oldIdsToCancel[cIdx]
            if (oldPayId === createdGId) continue
            try {
              $http.send({
                url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(oldPayId),
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  access_token: apiAccessToken,
                  'User-Agent': 'SACCAMPEC-Webhook/1.0',
                },
                timeout: 10,
              })
              console.log(
                '[Asaas Webhook Group] Boleto individual/recorrente cancelado no Asaas:',
                oldPayId,
              )
            } catch (_) {}
          }

          // Atualizar mensalidades locais de TODOS os meses do agrupamento
          for (let j = 0; j < targetPaymentsForGroup.length; j++) {
            const rec = targetPaymentsForGroup[j]
            const oldAsaasId = rec.getString('asaas_payment_id')
            rec.set('asaas_grouped_payment_id', createdGId)
            if (oldAsaasId && oldAsaasId !== createdGId) {
              rec.set('asaas_canceled_payment_id', oldAsaasId)
            }
            if (asaasCustId && !rec.getString('asaas_customer_id')) {
              rec.set('asaas_customer_id', asaasCustId)
            }
            let currentObs = rec.getString('observacao') || ''
            const groupObs =
              'Incluída na cobrança agrupada Asaas ' +
              createdGId +
              (oldAsaasId ? ' (boleto individual/recorrente ' + oldAsaasId + ' cancelado)' : '')
            if (currentObs.indexOf(createdGId) === -1) {
              rec.set('observacao', currentObs ? currentObs + ' | ' + groupObs : groupObs)
            }
            try {
              $app.save(rec)
            } catch (_) {}
          }
        } catch (err) {
          console.error('[Asaas Webhook Group] Erro ao disparar agrupamento de atrasos:', err)
        }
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

      const multiList = multiPaymentsMap.get(matchedPayment.id) || [matchedPayment]
      const totalMulti = multiList.length

      // Montar texto detalhado de rateio para múltiplos (FRENTE 2)
      let rateioTextoCompleto = ''
      if (totalMulti > 1) {
        const partsRateio = []
        for (let rIdx = 0; rIdx < totalMulti; rIdx++) {
          const pr = multiList[rIdx]
          const rawM = pr.getString('mes_referencia') || ''
          const mMatch = rawM.match(/^(\d{4})[-/](\d{1,2})/)
          const mmYyyy = mMatch ? String(mMatch[2]).padStart(2, '0') + '/' + mMatch[1] : rawM
          const valParcela =
            pr.getFloat('valor') || candidateMember.getFloat('valormensal') || 105.0
          partsRateio.push(mmYyyy + ' R$ ' + formatMoedaPtBr(valParcela))
        }

        let dtPagtoFmt = finalPaymentDate
        if (finalPaymentDate) {
          const dMatch = String(finalPaymentDate).match(/^(\d{4})-(\d{2})-(\d{2})/)
          if (dMatch) dtPagtoFmt = dMatch[3] + '/' + dMatch[2] + '/' + dMatch[1]
        }

        rateioTextoCompleto =
          'Pagamento Asaas R$ ' +
          formatMoedaPtBr(paidValue !== null ? paidValue : principalValue) +
          ' em ' +
          dtPagtoFmt +
          ' — rateio: ' +
          partsRateio.join('; ')

        if (encargosValue > 0.009) {
          rateioTextoCompleto += '; juros/multa R$ ' + formatMoedaPtBr(encargosValue)
        }
      }

      for (let mIdx = 0; mIdx < multiList.length; mIdx++) {
        const pRecord = multiList[mIdx]

        // Regra 3: NÃO sobrescrever o valor da mensalidade com o total pago.
        // O valor original da mensalidade permanece como principal.
        // Se a mensalidade não tinha valor gravado (ex: 0 ou nulo), preenche com principalValue.
        const currentMensalidadeVal = pRecord.getFloat('valor')
        if (
          (!currentMensalidadeVal || currentMensalidadeVal <= 0) &&
          principalValue !== null &&
          principalValue > 0
        ) {
          pRecord.set('valor', principalValue)
        }

        // Encargos divididos ou atribuídos integralmente na primeira parcela
        let encargosDaParcela = 0
        let totalPagoDaParcela = pRecord.getFloat('valor')
        if (totalMulti === 1) {
          encargosDaParcela = encargosValue
          totalPagoDaParcela =
            paidValue !== null ? paidValue : pRecord.getFloat('valor') + encargosDaParcela
        } else {
          // Em baixas múltiplas, encargos são alocados na primeira parcela
          encargosDaParcela = mIdx === 0 ? encargosValue : 0
          totalPagoDaParcela = pRecord.getFloat('valor') + encargosDaParcela
        }

        let obsTexto = ''
        if (rateioTextoCompleto) {
          obsTexto = rateioTextoCompleto
        } else {
          obsTexto =
            'Baixa automática via Asaas (' +
            billingLabel +
            ') - Cobrança: ' +
            asaasPaymentId +
            ' - Evento: ' +
            event +
            (totalMulti > 1 ? ' [' + (mIdx + 1) + '/' + totalMulti + ' parcelas]' : '')
          if (encargosDaParcela > 0.009) {
            obsTexto += ' (juros/multa R$ ' + formatMoedaPtBr(encargosDaParcela) + ')'
          }
        }

        pRecord.set('status', 'pago')
        pRecord.set('data_pagamento', finalPaymentDate)
        pRecord.set('forma_cobranca', formaCobranca)
        pRecord.set('origem', 'asaas')
        pRecord.set('observacao', obsTexto)
        pRecord.set('juros_multa', encargosDaParcela)
        if (totalPagoDaParcela !== null) {
          pRecord.set('valor_total_pago', totalPagoDaParcela)
        }

        // Se o lançamento estava atrelado a uma cobrança agrupada, desvincula para liberá-la
        const oldGroupedId = pRecord.getString('asaas_grouped_payment_id')
        if (oldGroupedId && oldGroupedId !== asaasPaymentId) {
          pRecord.set('asaas_canceled_payment_id', oldGroupedId)
          pRecord.set('asaas_grouped_payment_id', '')
        }

        if (asaasPaymentId) {
          pRecord.set('asaas_payment_id', asaasPaymentId)
        }
        if (asaasCustomerId) {
          pRecord.set('asaas_customer_id', asaasCustomerId)
        }

        // Regra (0.0.257): conciliação automática copia cpf/nome do associado
        // vinculado quando os campos vierem vazios no registro de mensalidade
        if (!pRecord.getString('cpf') || !pRecord.getString('nome')) {
          try {
            const payMemberId =
              pRecord.getString('member') || (candidateMember ? candidateMember.id : '')
            if (payMemberId) {
              let memberForCpfNome = candidateMember
              if (!memberForCpfNome || memberForCpfNome.id !== payMemberId) {
                try {
                  memberForCpfNome = $app.findRecordById('members', payMemberId)
                } catch (_) {}
              }
              if (memberForCpfNome) {
                if (!pRecord.getString('cpf') && memberForCpfNome.getString('cpf')) {
                  pRecord.set('cpf', memberForCpfNome.getString('cpf'))
                }
                if (!pRecord.getString('nome') && memberForCpfNome.getString('nome')) {
                  pRecord.set('nome', memberForCpfNome.getString('nome'))
                }
              }
            }
          } catch (_) {}
        }

        $app.save(pRecord)
        console.log(
          '[Asaas Webhook] Baixa automática realizada com sucesso para mensalidade:',
          pRecord.id,
          'Associado:',
          pRecord.getString('member'),
          'Principal: R$',
          pRecord.getFloat('valor'),
          'Juros/Multa: R$',
          pRecord.getFloat('juros_multa'),
        )
      }

      // Se o associado possuía cobrança agrupada em aberto no Asaas que cobria estas competências, cancelá-la para liberar
      if (candidateMember && apiAccessToken) {
        try {
          const memOpenGrouped = $app.findRecordsByFilter(
            'payments',
            "member = '" + candidateMember.id + "' && asaas_grouped_payment_id != ''",
            '-created',
            5,
            0,
          )
          const checkedGroupIds = {}
          for (let ogi = 0; ogi < memOpenGrouped.length; ogi++) {
            const gId = memOpenGrouped[ogi].getString('asaas_grouped_payment_id')
            if (gId && gId !== asaasPaymentId && !checkedGroupIds[gId]) {
              checkedGroupIds[gId] = true
              try {
                $http.send({
                  url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(gId),
                  method: 'DELETE',
                  headers: {
                    'Content-Type': 'application/json',
                    access_token: apiAccessToken,
                    'User-Agent': 'SACCAMPEC-Webhook/1.0',
                  },
                  timeout: 10,
                })
                console.log(
                  '[Asaas Webhook FIFO] Agrupada antiga ' +
                    gId +
                    ' cancelada no Asaas após pagamento acumulado.',
                )
              } catch (_) {}
            }
          }
        } catch (_) {}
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

      // Executar rotina de cobrança agrupada automática ao final do processamento do webhook para o associado
      const targetMemberId = matchedPayment.getString('member')
      if (targetMemberId) {
        triggerMemberOverdueGrouping(targetMemberId)
      }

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

      // Executar agrupamento de atrasos se o associado tem competências anteriores acumuladas
      const targetMemberId = matchedPayment.getString('member')
      if (targetMemberId) {
        triggerMemberOverdueGrouping(targetMemberId)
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

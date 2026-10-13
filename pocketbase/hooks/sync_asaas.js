// Endpoint autenticado para sincronização ativa de pagamentos com a API do Asaas
// POST /backend/v1/asaas/sync
// Consulta GET /v3/payments no Asaas (status=RECEIVED e CONFIRMED), busca CPF do cliente,
// executa a mesma lógica de conciliação do webhook e dá baixa nas mensalidades.

routerAdd(
  'POST',
  '/backend/v1/asaas/sync',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, error: 'Acesso não autorizado. Faça login.' })
    }

    // Validação de perfil (admin ou analista)
    const userPerfil = (authRecord.getString('perfil') || '').toLowerCase().trim()
    if (userPerfil && userPerfil !== 'admin' && userPerfil !== 'analista') {
      return e.json(403, {
        success: false,
        error: 'Apenas administradores e analistas podem sincronizar cobranças com o Asaas.',
      })
    }

    // 1. Obter credenciais do Asaas
    const secretKey = String($os.getenv('ASAAS_SECRET_KEY') || '').trim()
    const apiKey = String($os.getenv('ASAAS_API_KEY') || '').trim()
    const apiAccessToken = secretKey || apiKey

    if (!apiAccessToken) {
      return e.json(500, {
        success: false,
        error:
          'Chave de API do Asaas não configurada no servidor (ASAAS_SECRET_KEY / ASAAS_API_KEY).',
      })
    }

    const rawBaseUrl = String($os.getenv('ASAAS_BASE_URL') || '').trim()
    let asaasBaseUrl = 'https://api.asaas.com'
    if (rawBaseUrl) {
      asaasBaseUrl = rawBaseUrl.replace(/\/+$/, '')
    }

    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiAccessToken,
      'User-Agent': 'SACCAMPEC-Sync/1.0',
    }

    // 2. Parâmetros da sincronização (dias para trás configurável no body, padrão 60 dias)
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const daysBack = parseInt(body.days || 60, 10) || 60

    const now = new Date()
    const startDate = new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000)
    const startDateStr = startDate.toISOString().split('T')[0] // YYYY-MM-DD

    console.log(
      '[Asaas Sync] Iniciando sincronização ativa pelo usuário:',
      authRecord.getString('name') || authRecord.email,
      'Período a partir de:',
      startDateStr,
    )

    // Função auxiliar inline para extrair JSON de qualquer formato de resposta $http.send
    const parseHttpResponse = (res, contextLabel) => {
      if (!res) {
        console.warn('[Asaas Sync] Resposta nula de $http.send em ' + contextLabel)
        return { parsed: null, statusCode: 'n/d', rawText: '' }
      }

      // Log diagnóstico das chaves recebidas do objeto de resposta (Object.keys)
      let resKeys = []
      try {
        resKeys = Object.keys(res)
      } catch (_) {}

      // Extrair status code de statusCode ou status ou fallback
      let statusCode = 'n/d'
      if (res.statusCode !== undefined && res.statusCode !== null) {
        statusCode = res.statusCode
      } else if (res.status !== undefined && res.status !== null) {
        statusCode = res.status
      }

      let parsed = null
      let rawText = ''

      // 1) Se já tem res.json (objeto ou array já desserializado pelo PocketBase)
      if (res.json !== undefined && res.json !== null) {
        parsed = res.json
      }
      // 2) Se o próprio res já tem data[] diretamente (ex: res.data)
      else if (res.data !== undefined && res.data !== null) {
        parsed = res
      }
      // 3) Se tem res.raw (string JSON ou bytes)
      if (!parsed && res.raw !== undefined && res.raw !== null) {
        try {
          rawText = String(res.raw)
          parsed = JSON.parse(rawText)
        } catch (err) {
          // pode ser bytes ou string parcial
        }
      }
      // 4) Se tem res.body (string JSON ou bytes)
      if (!parsed && res.body !== undefined && res.body !== null) {
        try {
          rawText = String(res.body)
          parsed = JSON.parse(rawText)
        } catch (_) {}
      }

      return { parsed, statusCode, rawText, resKeys }
    }

    // Cache local de clientes em memória para evitar chamadas repetidas a GET /v3/customers/{id}
    const customerCache = {}

    // Função auxiliar inline para buscar cliente no Asaas
    const fetchAsaasCustomer = (customerId) => {
      if (!customerId) return null
      if (customerCache[customerId]) {
        return customerCache[customerId]
      }
      try {
        const custRes = $http.send({
          url: asaasBaseUrl + '/v3/customers/' + encodeURIComponent(customerId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 10,
        })
        const parsedRes = parseHttpResponse(custRes, 'fetchAsaasCustomer(' + customerId + ')')
        if (
          parsedRes.parsed &&
          (parsedRes.parsed.id || parsedRes.parsed.cpfCnpj || parsedRes.parsed.name)
        ) {
          customerCache[customerId] = parsedRes.parsed
          return parsedRes.parsed
        } else {
          console.warn(
            '[Asaas Sync] Consulta cliente ' +
              customerId +
              ' sem dados válidos. Status: ' +
              parsedRes.statusCode +
              ' Chaves: ' +
              JSON.stringify(parsedRes.resKeys),
          )
        }
      } catch (custErr) {
        console.warn('[Asaas Sync] Erro ao consultar cliente Asaas ' + customerId + ':', custErr)
      }
      return null
    }

    // 3. Buscar pagamentos no Asaas (paginação por offset e limit)
    // Buscamos status RECEIVED e CONFIRMED com paymentDate[ge]=startDateStr
    const statusesToFetch = ['RECEIVED', 'CONFIRMED']
    const allPayments = []
    const seenPaymentIds = {}
    let loggedDiagnosticKeys = false

    for (let s = 0; s < statusesToFetch.length; s++) {
      const currentStatus = statusesToFetch[s]
      let offset = 0
      const limit = 50
      let hasMore = true
      let pageCount = 0

      while (hasMore && pageCount < 10) {
        // Trava de segurança: max 10 páginas por status (500 itens)
        pageCount++
        const queryUrl =
          asaasBaseUrl +
          '/v3/payments?status=' +
          encodeURIComponent(currentStatus) +
          '&paymentDate[ge]=' +
          encodeURIComponent(startDateStr) +
          '&offset=' +
          offset +
          '&limit=' +
          limit

        try {
          const res = $http.send({
            url: queryUrl,
            method: 'GET',
            headers: asaasHeaders,
            timeout: 15,
          })

          const parsedObj = parseHttpResponse(
            res,
            'listPayments(status=' + currentStatus + ', offset=' + offset + ')',
          )

          // Diagnóstico: logar as chaves do objeto retornado pelo $http.send uma vez
          if (!loggedDiagnosticKeys) {
            console.log(
              '[Asaas Sync] Diagnóstico $http.send keys:',
              JSON.stringify(parsedObj.resKeys),
              'statusCode:',
              parsedObj.statusCode,
              'parsedType:',
              typeof parsedObj.parsed,
              'hasDataArray:',
              Boolean(parsedObj.parsed && Array.isArray(parsedObj.parsed.data)),
            )
            loggedDiagnosticKeys = true
          }

          const parsedData = parsedObj.parsed
          // Localizar o array de cobranças (data[]) dentro do resultado parseado
          let dataList = null
          if (parsedData) {
            if (Array.isArray(parsedData.data)) {
              dataList = parsedData.data
            } else if (Array.isArray(parsedData)) {
              dataList = parsedData
            }
          }

          if (!dataList) {
            console.error(
              '[Asaas Sync] Resposta inesperada da API Asaas (sem array data):',
              'status=' + parsedObj.statusCode,
              'keys=' + JSON.stringify(parsedObj.resKeys),
              parsedObj.rawText ? parsedObj.rawText.substring(0, 200) : '',
            )
            hasMore = false
            break
          }

          for (let i = 0; i < dataList.length; i++) {
            const item = dataList[i]
            if (item && item.id && !seenPaymentIds[item.id]) {
              seenPaymentIds[item.id] = true
              allPayments.push(item)
            }
          }

          const responseHasMore =
            parsedData && (parsedData.hasMore === true || parsedData.hasMore === 'true')
          if (responseHasMore && dataList.length === limit) {
            offset += limit
          } else {
            hasMore = false
          }
        } catch (fetchErr) {
          console.error(
            '[Asaas Sync] Erro de rede ao consultar pagamentos status ' + currentStatus + ':',
            fetchErr,
          )
          hasMore = false
        }
      }
    }

    console.log(
      '[Asaas Sync] Total de cobranças obtidas do Asaas para processar:',
      allPayments.length,
    )

    // 4. Processar e conciliar cada cobrança
    let totalProcessed = 0
    let baixasAplicadas = 0
    let jaEstavamPagos = 0
    let naFilaNaoConciliados = 0
    const details = []
    const operatorName = authRecord.getString('name') || authRecord.email || 'Sincronizador Asaas'

    for (let pIdx = 0; pIdx < allPayments.length; pIdx++) {
      const paymentData = allPayments[pIdx]
      const asaasPaymentId = String(paymentData.id || '').trim()
      const externalRef = String(paymentData.externalReference || '').trim()
      let asaasCustomerId = String(paymentData.customer || '').trim()
      const billingType = String(paymentData.billingType || '').toUpperCase()

      totalProcessed++

      const rawPaidValue =
        paymentData.value !== undefined && paymentData.value !== null
          ? parseFloat(paymentData.value)
          : paymentData.netValue !== undefined && paymentData.netValue !== null
            ? parseFloat(paymentData.netValue)
            : null
      const paidValue = rawPaidValue !== null && !isNaN(rawPaidValue) ? rawPaidValue : null

      const rawPaymentDate =
        paymentData.paymentDate ||
        paymentData.clientPaymentDate ||
        paymentData.confirmedDate ||
        paymentData.dateCreated ||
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

      // Variáveis de conciliação
      let matchedPayment = null
      let customerCpf = ''
      let customerName = ''
      let customerEmail = ''
      let candidateMember = null
      let ambiguityReason = ''

      // A) Busca direta por asaas_payment_id salvo no PocketBase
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
          }
        } catch (err) {
          console.warn('[Asaas Sync] Erro ao buscar por asaas_payment_id:', err)
        }
      }

      // B) Busca por externalReference (ID da mensalidade ou outro identificador)
      if (!matchedPayment && externalRef) {
        try {
          const byId = $app.findRecordById('payments', externalRef)
          if (byId) {
            matchedPayment = byId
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
            }
          } catch (_) {}
        }
      }

      // C) Se não casou por ID direto, buscar customer na API Asaas para obter CPF e casar com members
      if (!matchedPayment && asaasCustomerId) {
        const custData = fetchAsaasCustomer(asaasCustomerId)
        if (custData) {
          if (custData.cpfCnpj) {
            customerCpf = String(custData.cpfCnpj).replace(/\D/g, '').trim()
          }
          if (custData.name) {
            customerName = String(custData.name).trim()
          }
          if (custData.email) {
            customerEmail = String(custData.email).trim()
          }
        }

        // Buscar membro pelo CPF do cliente Asaas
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

        // Fallback de membro por email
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
            }
          } catch (_) {}
        }

        // Se encontramos o associado, aplicar a mesma regra de Casamento Inteligente do Webhook
        if (candidateMember) {
          const dateForRef =
            paymentData.dueDate ||
            paymentData.originalDueDate ||
            paymentData.paymentDate ||
            paymentData.clientPaymentDate ||
            paymentData.dateCreated ||
            new Date().toISOString()

          let refYearMonth = ''
          try {
            const d = new Date(dateForRef)
            const y = d.getUTCFullYear()
            const m = String(d.getUTCMonth() + 1).padStart(2, '0')
            refYearMonth = y + '-' + m
          } catch (_) {}

          // Buscar mensalidade do mês exato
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
              console.warn('[Asaas Sync] Erro ao buscar mês exato:', err)
            }
          }

          // Buscar todas as mensalidades abertas do associado (da mais antiga para a mais nova)
          let openPayments = []
          try {
            openPayments = $app.findRecordsByFilter(
              'payments',
              "member = '" +
                candidateMember.id +
                "' && (status = 'pendente' || status = 'atrasado')",
              'mes_referencia',
              20,
              0,
            )
          } catch (err) {
            console.warn('[Asaas Sync] Erro ao buscar mensalidades abertas:', err)
          }

          let chosenCandidate = null

          if (exactMonthPayment) {
            const payVal = exactMonthPayment.getFloat('valor')
            const payDesc = exactMonthPayment.getFloat('desconto') || 0
            const expectedVal = Math.max(0, payVal - payDesc)
            const isExactOpen =
              exactMonthPayment.getString('status') === 'pendente' ||
              exactMonthPayment.getString('status') === 'atrasado'

            if (isExactOpen) {
              if (
                paidValue !== null &&
                expectedVal > 0 &&
                Math.abs(paidValue - expectedVal) > 5.0
              ) {
                let valueMatchedPayment = null
                for (let i = 0; i < openPayments.length; i++) {
                  const v = Math.max(
                    0,
                    openPayments[i].getFloat('valor') - (openPayments[i].getFloat('desconto') || 0),
                  )
                  if (Math.abs(paidValue - v) <= 0.05) {
                    valueMatchedPayment = openPayments[i]
                    break
                  }
                }
                if (valueMatchedPayment) {
                  chosenCandidate = valueMatchedPayment
                } else {
                  ambiguityReason =
                    'Valor pago (R$ ' +
                    paidValue.toFixed(2) +
                    ') diverge do esperado da mensalidade do mês ' +
                    refYearMonth +
                    ' (R$ ' +
                    expectedVal.toFixed(2) +
                    ') e não confere com nenhuma outra pendente.'
                }
              } else {
                chosenCandidate = exactMonthPayment
              }
            } else {
              // Mês exato já está pago: se houver meses em atraso, baixa da MAIS ANTIGA
              if (openPayments && openPayments.length > 0) {
                chosenCandidate = openPayments[0]
              } else {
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
              }
            }
          } else {
            // Se não achou mês exato mas houver pendentes, baixar da mais antiga
            if (openPayments && openPayments.length > 0) {
              const oldest = openPayments[0]
              const expectedVal = Math.max(
                0,
                oldest.getFloat('valor') - (oldest.getFloat('desconto') || 0),
              )
              if (
                paidValue !== null &&
                expectedVal > 0 &&
                Math.abs(paidValue - expectedVal) > 5.0
              ) {
                let valueMatchedPayment = null
                for (let i = 0; i < openPayments.length; i++) {
                  const v = Math.max(
                    0,
                    openPayments[i].getFloat('valor') - (openPayments[i].getFloat('desconto') || 0),
                  )
                  if (Math.abs(paidValue - v) <= 0.05) {
                    valueMatchedPayment = openPayments[i]
                    break
                  }
                }
                if (valueMatchedPayment) {
                  chosenCandidate = valueMatchedPayment
                } else {
                  ambiguityReason =
                    'Valor pago (R$ ' +
                    paidValue.toFixed(2) +
                    ') diverge do valor das pendências abertas do associado.'
                }
              } else {
                chosenCandidate = oldest
              }
            } else {
              ambiguityReason =
                'Associado identificado (' +
                candidateMember.getString('nome') +
                '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
            }
          }

          if (chosenCandidate && !ambiguityReason) {
            matchedPayment = chosenCandidate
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

      // D) SE NÃO HOUVE CASAMENTO: registrar na fila unmatched_asaas_payments se ainda não existir
      if (!matchedPayment) {
        naFilaNaoConciliados++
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
          record.set('event', paymentData.status || 'RECEIVED')

          if (record.getString('status') !== 'conciliado') {
            record.set('status', 'pendente')
          }
          record.set(
            'motivo',
            ambiguityReason ||
              'Cobrança recebida do Asaas sem referência direta ou associado não localizado.',
          )
          record.set('raw_payload', paymentData)
          if (candidateMember) {
            record.set('member_candidato', candidateMember.id)
          }
          $app.save(record)
        } catch (unmatchedErr) {
          console.warn('[Asaas Sync] Erro ao gravar fila unmatched:', unmatchedErr)
        }

        details.push({
          asaasPaymentId: asaasPaymentId,
          status: 'unmatched',
          motivo: ambiguityReason,
          cliente: customerName || customerCpf,
        })
        continue
      }

      // E) SE HOUVE CASAMENTO: verificar se já está paga (idempotência) ou aplicar baixa
      const currentStatus = matchedPayment.getString('status')
      const currentOrigem = (matchedPayment.getString('origem') || '').toLowerCase().trim()

      if (currentStatus === 'pago') {
        jaEstavamPagos++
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
          try {
            $app.save(matchedPayment)
          } catch (_) {}
        }

        // Se havia registro na fila de não conciliados, marca como conciliado
        try {
          const queueRec = $app.findFirstRecordByData(
            'unmatched_asaas_payments',
            'asaas_payment_id',
            asaasPaymentId,
          )
          if (queueRec && queueRec.getString('status') !== 'conciliado') {
            queueRec.set('status', 'conciliado')
            queueRec.set('payment_conciliado', matchedPayment.id)
            queueRec.set('conciliado_por', 'Sincronizador Asaas (Idempotente)')
            queueRec.set('data_conciliacao', new Date().toISOString())
            $app.save(queueRec)
          }
        } catch (_) {}

        details.push({
          asaasPaymentId: asaasPaymentId,
          paymentId: matchedPayment.id,
          status: 'already_paid',
          memberId: matchedPayment.getString('member'),
          mesReferencia: matchedPayment.getString('mes_referencia'),
        })
        continue
      }

      // Aplicar baixa da mensalidade casada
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
              : billingType || 'Asaas'

      if (paidValue !== null && paidValue > 0) {
        matchedPayment.set('valor', paidValue)
      }

      const obsTexto =
        'Baixa automática via Asaas Sync (' +
        billingLabel +
        ') - Cobrança: ' +
        asaasPaymentId +
        ' por ' +
        operatorName

      matchedPayment.set('status', 'pago')
      matchedPayment.set('data_pagamento', finalPaymentDate)
      matchedPayment.set('forma_cobranca', formaCobranca)
      matchedPayment.set('origem', 'asaas')
      matchedPayment.set('observacao', obsTexto)
      if (asaasPaymentId) matchedPayment.set('asaas_payment_id', asaasPaymentId)
      if (asaasCustomerId) matchedPayment.set('asaas_customer_id', asaasCustomerId)

      $app.save(matchedPayment)
      baixasAplicadas++

      // Obter nome do associado para o resumo
      let memberNomeLog = ''
      try {
        const memRec = $app.findRecordById('members', matchedPayment.getString('member'))
        if (memRec) memberNomeLog = memRec.getString('nome')
      } catch (_) {}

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
          queueRec.set('conciliado_por', 'Sincronizador Asaas (' + operatorName + ')')
          queueRec.set('data_conciliacao', new Date().toISOString())
          $app.save(queueRec)
        }
      } catch (_) {}

      details.push({
        asaasPaymentId: asaasPaymentId,
        paymentId: matchedPayment.id,
        status: 'baixado',
        memberId: matchedPayment.getString('member'),
        memberNome: memberNomeLog,
        mesReferencia: matchedPayment.getString('mes_referencia'),
        valor: paidValue || matchedPayment.getFloat('valor'),
      })
    }

    console.log(
      '[Asaas Sync] Sincronização concluída.',
      'Total consultado:',
      totalProcessed,
      'Baixas aplicadas:',
      baixasAplicadas,
      'Já estavam pagos:',
      jaEstavamPagos,
      'Fila de não conciliados:',
      naFilaNaoConciliados,
    )

    return e.json(200, {
      success: true,
      total_consultados: totalProcessed,
      baixas_aplicadas: baixasAplicadas,
      ja_estavam_pagos: jaEstavamPagos,
      na_fila_nao_conciliados: naFilaNaoConciliados,
      detalhes: details,
    })
  },
  $apis.requireAuth(),
)

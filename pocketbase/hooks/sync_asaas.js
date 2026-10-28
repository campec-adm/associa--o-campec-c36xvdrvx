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
    const multiPaymentsMap = new Map()

    for (let pIdx = 0; pIdx < allPayments.length; pIdx++) {
      const paymentData = allPayments[pIdx]
      const asaasPaymentId = String(paymentData.id || '').trim()
      const externalRef = String(paymentData.externalReference || '').trim()
      const rawDescription = String(paymentData.description || '').trim()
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

      const parseCompetenciaFromDesc = (desc, fallbackDateStr) => {
        if (!desc) return null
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
              const m = parseInt(mNumYear[1], 10)
              let y = parseInt(mNumYear[2], 10)
              if (y < 100) y += 2000
              if (m >= 1 && m <= 12 && y >= 2000 && y <= 2100) {
                return {
                  year: y,
                  month: m,
                  yearMonth: y + '-' + String(m).padStart(2, '0'),
                }
              }
            }

            const mNumOnly = targetStr.match(/^(\d{1,2})(?:\b|[^\d])/)
            if (mNumOnly && mNumOnly[1]) {
              const m = parseInt(mNumOnly[1], 10)
              if (m >= 1 && m <= 12) {
                return {
                  year: defaultYear,
                  month: m,
                  yearMonth: defaultYear + '-' + String(m).padStart(2, '0'),
                }
              }
            }

            const mNamed = targetStr.match(/^([a-z]+)(?:(?:\s+de\s+|[/-])(\d{2,4}))?/)
            if (mNamed) {
              const mNum = MESES_MAP_PT[mNamed[1]]
              if (mNum) {
                let y = defaultYear
                if (mNamed[2]) {
                  let parsedY = parseInt(mNamed[2], 10)
                  if (parsedY < 100) parsedY += 2000
                  if (parsedY >= 2000 && parsedY <= 2100) y = parsedY
                }
                return {
                  year: y,
                  month: mNum,
                  yearMonth: y + '-' + String(mNum).padStart(2, '0'),
                }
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
            let y = defaultYear
            if (wMatch[1]) {
              let parsedY = parseInt(wMatch[1], 10)
              if (parsedY < 100) parsedY += 2000
              if (parsedY >= 2000 && parsedY <= 2100) y = parsedY
            }
            const mNum = MESES_MAP_PT[mKey]
            return {
              year: y,
              month: mNum,
              yearMonth: y + '-' + String(mNum).padStart(2, '0'),
            }
          }
        }

        return null
      }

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

        // Se encontramos o associado, aplicar a regra de Casamento Inteligente com valor individual do associado
        if (candidateMember) {
          const rawMemberVal = candidateMember.getFloat('valormensal')
          const memberValorMensal =
            rawMemberVal !== null &&
            rawMemberVal !== undefined &&
            !isNaN(rawMemberVal) &&
            rawMemberVal > 0
              ? rawMemberVal
              : 105.0

          // Determinar competência alvo com prioridades:
          // Prioridade 1: externalReference (já testado no passo B)
          // Prioridade 2: Competência extraída do campo description ("Mensalidade Associativa referente ao mês X")
          // Prioridade 3: Fallback adivinhação por vencimento ou data de pagamento
          const dateForRef =
            paymentData.dueDate ||
            paymentData.originalDueDate ||
            paymentData.paymentDate ||
            paymentData.clientPaymentDate ||
            paymentData.dateCreated ||
            new Date().toISOString()

          const parsedDescComp = parseCompetenciaFromDesc(rawDescription, dateForRef)

          let refYearMonth = ''
          let isFromDescription = false
          if (parsedDescComp && parsedDescComp.yearMonth) {
            refYearMonth = parsedDescComp.yearMonth
            isFromDescription = true
            console.log(
              '[Asaas Sync] Competência extraída com sucesso da descrição:',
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
            console.log('[Asaas Sync] Competência calculada por data (fallback):', refYearMonth)
          }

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
              50,
              0,
            )
          } catch (err) {
            console.warn('[Asaas Sync] Erro ao buscar mensalidades abertas:', err)
          }

          let chosenCandidate = null
          let multiMatchedPayments = null

          // Tolerância monetária para variações residuais do principal (R$ 5,00)
          const TOLERANCE_UNIT = 5.0

          // Regra 2: Conciliação usa o PRINCIPAL (não o total pago com juros)
          const isPaymentMatchSingle = (val, expected) => {
            if (val === null || val === undefined || expected <= 0) return false
            return Math.abs(val - expected) <= TOLERANCE_UNIT
          }

          // Verificar se a do mês exato está aberta
          const isExactOpen =
            exactMonthPayment &&
            (exactMonthPayment.getString('status') === 'pendente' ||
              exactMonthPayment.getString('status') === 'atrasado')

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
                'Gerada automaticamente pelo sync Asaas via descrição: ' + rawDescription,
              )
              $app.save(newPayment)
              exactMonthPayment = newPayment
              console.log(
                '[Asaas Sync] Lançamento criado para competência indicada na descrição:',
                refYearMonth,
                'ID:',
                newPayment.id,
              )
            } catch (crErr) {
              console.error(
                '[Asaas Sync] Erro ao criar mensalidade para competência da descrição:',
                crErr,
              )
            }
          }

          const isExactOpenNow =
            exactMonthPayment &&
            (exactMonthPayment.getString('status') === 'pendente' ||
              exactMonthPayment.getString('status') === 'atrasado')

          // Valor esperado padrão do associado para uma mensalidade
          const baseExpectedVal = memberValorMensal

          if (principalValue !== null && principalValue > 0) {
            // REGRA 1: Casamento direto com 1 mensalidade usando PRINCIPAL
            if (isExactOpenNow) {
              const payVal = exactMonthPayment.getFloat('valor') || baseExpectedVal
              const payDesc = exactMonthPayment.getFloat('desconto') || 0
              const exactExpected = Math.max(0, payVal - payDesc)

              if (isFromDescription) {
                chosenCandidate = exactMonthPayment
                console.log(
                  '[Asaas Sync] Casamento DIRETO por competência da descrição (' +
                    refYearMonth +
                    '):',
                  chosenCandidate.id,
                )
              } else if (
                isPaymentMatchSingle(principalValue, exactExpected) ||
                isPaymentMatchSingle(principalValue, baseExpectedVal)
              ) {
                chosenCandidate = exactMonthPayment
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
                  break
                }
              }

              // 1.b) Se o PRINCIPAL é compatível com o valormensal do associado (+/- tolerância R$ 5,00) e ainda não casou,
              // baixar da mais antiga em aberto
              if (!chosenCandidate && isPaymentMatchSingle(principalValue, baseExpectedVal)) {
                chosenCandidate = openPayments[0]
              }

              // REGRA 2: Casamento com múltiplos (n × valormensal do associado) usando o PRINCIPAL
              if (
                !chosenCandidate &&
                baseExpectedVal > 0 &&
                principalValue > baseExpectedVal + TOLERANCE_UNIT
              ) {
                const ratio = principalValue / baseExpectedVal
                const roundedN = Math.round(ratio)
                if (
                  roundedN >= 2 &&
                  Math.abs(principalValue - roundedN * baseExpectedVal) <= roundedN * TOLERANCE_UNIT
                ) {
                  const availableN = Math.min(roundedN, openPayments.length)
                  if (availableN >= 2) {
                    multiMatchedPayments = openPayments.slice(0, availableN)
                    chosenCandidate = multiMatchedPayments[0]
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
              if (openPayments.length === 0) {
                ambiguityReason =
                  'Associado identificado (' +
                  candidateMember.getString('nome') +
                  '), porém não possui nenhuma mensalidade cadastrada para o mês ou pendente.'
              } else {
                const firstOpen = openPayments[0]
                const openVal = firstOpen ? firstOpen.getFloat('valor') : memberValorMensal
                ambiguityReason =
                  formatDescricaoValores(paidValue, principalValue, encargosValue) +
                  ', mas a mensalidade em aberto é R$ ' +
                  formatMoedaPtBr(openVal) +
                  ' (não confere com a mensalidade nem com múltiplos das pendências).'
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
            // Armazenar lista múltipla no mapa externo para baixa conjunta no passo E
            // (evita gravar propriedade custom num Record do PocketBase/goja)
            if (multiMatchedPayments && multiMatchedPayments.length > 1) {
              multiPaymentsMap.set(matchedPayment.id, multiMatchedPayments)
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
          if (rawDescription) record.set('description', rawDescription)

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
        if (encargosValue > 0 && !matchedPayment.getFloat('juros_multa')) {
          matchedPayment.set('juros_multa', encargosValue)
          needsSave = true
        }
        if (paidValue !== null && !matchedPayment.getFloat('valor_total_pago')) {
          matchedPayment.set('valor_total_pago', paidValue)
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

      // Aplicar baixa da mensalidade casada (ou baixas múltiplas caso seja pacote de n mensalidades)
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

      const multiList = multiPaymentsMap.get(matchedPayment.id) || [matchedPayment]
      const totalMulti = multiList.length

      // Obter nome do associado para o resumo
      let memberNomeLog = ''
      try {
        const memRec = $app.findRecordById('members', matchedPayment.getString('member'))
        if (memRec) memberNomeLog = memRec.getString('nome')
      } catch (_) {}

      for (let mIdx = 0; mIdx < multiList.length; mIdx++) {
        const pRecord = multiList[mIdx]

        // Regra 3: NÃO sobrescrever o valor da mensalidade com o total pago.
        // O valor original da mensalidade permanece como principal.
        const currentMensalidadeVal = pRecord.getFloat('valor')
        if (
          (!currentMensalidadeVal || currentMensalidadeVal <= 0) &&
          principalValue !== null &&
          principalValue > 0
        ) {
          pRecord.set('valor', principalValue)
        }

        let encargosDaParcela = 0
        let totalPagoDaParcela = pRecord.getFloat('valor')
        if (totalMulti === 1) {
          encargosDaParcela = encargosValue
          totalPagoDaParcela =
            paidValue !== null ? paidValue : pRecord.getFloat('valor') + encargosDaParcela
        } else {
          encargosDaParcela = mIdx === 0 ? encargosValue : 0
          totalPagoDaParcela = pRecord.getFloat('valor') + encargosDaParcela
        }

        let obsTexto =
          'Baixa automática via Asaas Sync (' +
          billingLabel +
          ') - Cobrança: ' +
          asaasPaymentId +
          (totalMulti > 1 ? ' [' + (mIdx + 1) + '/' + totalMulti + ' parcelas]' : '')

        if (encargosDaParcela > 0.009) {
          obsTexto += ' (juros/multa R$ ' + formatMoedaPtBr(encargosDaParcela) + ')'
        }
        obsTexto += ' por ' + operatorName

        pRecord.set('status', 'pago')
        pRecord.set('data_pagamento', finalPaymentDate)
        pRecord.set('forma_cobranca', formaCobranca)
        pRecord.set('origem', 'asaas')
        pRecord.set('observacao', obsTexto)
        pRecord.set('juros_multa', encargosDaParcela)
        if (totalPagoDaParcela !== null) {
          pRecord.set('valor_total_pago', totalPagoDaParcela)
        }

        if (asaasPaymentId) pRecord.set('asaas_payment_id', asaasPaymentId)
        if (asaasCustomerId) pRecord.set('asaas_customer_id', asaasCustomerId)

        $app.save(pRecord)
        baixasAplicadas++

        details.push({
          asaasPaymentId: asaasPaymentId,
          paymentId: pRecord.id,
          status: 'baixado',
          memberId: pRecord.getString('member'),
          memberNome: memberNomeLog,
          mesReferencia: pRecord.getString('mes_referencia'),
          valor: pRecord.getFloat('valor'),
        })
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
            'Sincronizador Asaas (' +
              operatorName +
              (totalMulti > 1 ? ' - ' + totalMulti + ' mensalidades' : '') +
              ')',
          )
          queueRec.set('data_conciliacao', new Date().toISOString())
          $app.save(queueRec)
        }
      } catch (_) {}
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

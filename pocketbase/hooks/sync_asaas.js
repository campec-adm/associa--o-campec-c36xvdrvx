// Endpoint autenticado para sincronização ativa de pagamentos com a API do Asaas
// POST /backend/v1/asaas/sync
// Consulta GET /v3/payments no Asaas (status=RECEIVED e CONFIRMED), busca CPF do cliente,
// executa a mesma lógica de conciliação do webhook e dá baixa nas mensalidades.

routerAdd('POST', '/backend/v1/asaas/sync', (e) => {
  // Envoltório de segurança: qualquer exceção não tratada vira log completo + resposta JSON.
  const runAsaasSync = (e) => {
    const reqInfo = e.requestInfo()
    const headers = reqInfo.headers || {}

    // Aceita autenticação por sessão PocketBase (e.auth) OU header X-Internal-Token / Authorization com superuser token
    let authRecord = e.auth
    const internalSecret = $os.getenv('PB_SUPERUSER_TOKEN') || ''
    const receivedInternalToken = String(
      headers['x-internal-token'] || headers['x_internal_token'] || '',
    ).trim()

    if (!authRecord && internalSecret && receivedInternalToken === internalSecret) {
      try {
        authRecord = $app.findFirstRecordByData('users', 'perfil', 'admin')
      } catch (_) {}
    }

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
    let casosDescartados = 0
    // Registry de asaas_payment_id já usados por algum registro payments nesta execução.
    // Um mesmo id nunca pode baixar (marcar como pago) mais de um registro.
    // Erros por cobrança (uma cobrança com erro não derruba o sync inteiro)
    const errosProcessamento = []
    const usedAsaasIdMap = {}
    const descartesDetalhes = []
    // Registra um descarte (id duplicado / já baixado / fora da janela) no resumo e no log.
    // Assinatura usada pelos caminhos de endurecimento: (motivo, cpf, nome, valor, asaasId)
    const registrarDescarte = (motivo, cpf, nome, valor, asaasId) => {
      try {
        descartesDetalhes.push({
          asaasPaymentId: String(asaasId || ''),
          status: 'descartado',
          motivo: String(motivo || ''),
          cliente: String(nome || ''),
          valor: valor === null || valor === undefined || isNaN(valor) ? undefined : Number(valor),
        })
        console.log(
          '[Asaas Sync] DESCARTE cobrança ' + String(asaasId || '') + ': ' + String(motivo || ''),
          'CPF:',
          String(cpf || ''),
          'Nome:',
          String(nome || ''),
          'Valor: R$',
          valor,
        )
      } catch (regErr) {
        console.error(
          '[Asaas Sync] Falha ao registrar descarte ' +
            String(asaasId || '') +
            ': ' +
            (regErr && regErr.message ? regErr.message : String(regErr)),
          regErr,
        )
      }
    }

    // REGRA 2 (endurecimento): busca no banco se este asaas_payment_id JÁ baixou
    // (status = 'pago') algum registro de mensalidade. Um id que já baixou uma
    // competência nunca pode baixar outra — caso real: Pix de 05/09/2026 de RITA DE
    // CACIA DA SILVA casado 2x pelo mesmo pay_gzmtnilzdiz71b5u (ago e nov/2026).
    const findDbUsedRecord = (idStr) => {
      if (!idStr) return null
      try {
        const usados = $app.findRecordsByFilter(
          'payments',
          "asaas_payment_id = '" + String(idStr).replace(/'/g, '') + "' && status = 'pago'",
          'created',
          1,
          0,
        )
        if (usados && usados.length > 0) return usados[0]
      } catch (_) {}
      return null
    }
    const details = []
    const operatorName = authRecord.getString('name') || authRecord.email || 'Sincronizador Asaas'
    const multiPaymentsMap = new Map()

    for (let pIdx = 0; pIdx < allPayments.length; pIdx++) {
      const paymentData = allPayments[pIdx]
      try {
        const asaasPaymentId = String(paymentData.id || '').trim()
        const externalRef = String(paymentData.externalReference || '').trim()
        const rawDescription = String(paymentData.description || '').trim()
        let asaasCustomerId = String(paymentData.customer || '').trim()
        const billingType = String(paymentData.billingType || '').toUpperCase()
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
          const atrasoRegex =
            /\b(?:em\s+atraso|atrasada?s?|atraso|debito\s+pendente|inadimplente)\b/i
          if (atrasoRegex.test(norm)) {
            res.isEmAtrasoSemMes = true
          }

          return res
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

        // A) Busca direta por asaas_payment_id salvo no PocketBase (ou se já conciliado na fila)
        if (asaasPaymentId) {
          try {
            const found = $app.findRecordsByFilter(
              'payments',
              "asaas_payment_id = '" + asaasPaymentId.replace(/'/g, '') + "'",
              '-created',
              1,
              0,
            )
            // Só retomar o MESMO registro se ele ainda estiver em aberto (pendente/atrasado).
            // Registro já pago ou estornado NÃO é retomado: cairia no ramo already_paid
            // como se fosse baixa nova e remendaria uma baixa que o operador já estornou.
            if (
              found &&
              found.length > 0 &&
              found[0].getString('status') !== 'pago' &&
              found[0].getString('status') !== 'estornado'
            ) {
              matchedPayment = found[0]
            }
          } catch (err) {
            console.warn('[Asaas Sync] Erro ao buscar por asaas_payment_id:', err)
          }

          if (!matchedPayment) {
            try {
              const qChk = $app.findRecordsByFilter(
                'unmatched_asaas_payments',
                "asaas_payment_id = '" +
                  asaasPaymentId.replace(/'/g, '') +
                  "' && status = 'conciliado' && payment_conciliado != ''",
                '-created',
                1,
                0,
              )
              if (qChk && qChk.length > 0 && qChk[0].getString('payment_conciliado')) {
                try {
                  matchedPayment = $app.findRecordById(
                    'payments',
                    qChk[0].getString('payment_conciliado'),
                  )
                } catch (_) {}
              }
            } catch (_) {}
          }
        }

        // B) Busca por externalReference (ID da mensalidade ou outro identificador)
        // REGRA 2 (endurecimento): um asaas_payment_id que JÁ baixou outro registro
        // (status = 'pago') de mensalidade nunca baixa este também.
        if (matchedPayment && asaasPaymentId) {
          const donoAtual = findDbUsedRecord(asaasPaymentId)
          if (donoAtual && donoAtual.id !== matchedPayment.id) {
            const donoComp = (donoAtual.getString('mes_referencia') || '').substring(0, 7)
            const candComp = (matchedPayment.getString('mes_referencia') || '').substring(0, 7)
            const motivo =
              'DESCARTADO: asaas_payment_id ' +
              asaasPaymentId +
              ' já baixou o registro ' +
              donoAtual.id +
              ' (competência ' +
              donoComp +
              '); não pode baixar também ' +
              matchedPayment.id +
              ' (competência ' +
              candComp +
              ').'
            registrarDescarte(
              motivo,
              candidateMember ? candidateMember.getString('cpf') : customerCpf,
              candidateMember ? candidateMember.getString('nome') : customerName,
              paidValue,
              asaasPaymentId,
            )
            // Marca o id como usado para o passo C (casamento por valor) não
            // reaproveitar este pagamento em outra pendência em aberto.
            if (asaasPaymentId) usedAsaasIdMap[asaasPaymentId] = true
            matchedPayment = null
            ambiguityReason = motivo
          }
        }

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

        // REGRA 2: um asaas_payment_id que já baixou OUTRO registro não pode baixar este também.
        // Se o casamento atual é um registro DIFERENTE do que já foi pago com esse id, descartar.
        if (matchedPayment && asaasPaymentId) {
          let donoAtual = null
          try {
            const usados = $app.findRecordsByFilter(
              'payments',
              "asaas_payment_id = '" + asaasPaymentId.replace(/'/g, '') + "' && status = 'pago'",
              'created',
              5,
              0,
            )
            if (usados && usados.length > 0) {
              donoAtual = usados[0]
            }
          } catch (_) {}
          if (donoAtual && donoAtual.id !== matchedPayment.id) {
            const donoComp = (donoAtual.getString('mes_referencia') || '').substring(0, 7)
            const candidatoComp = (matchedPayment.getString('mes_referencia') || '').substring(0, 7)
            const motivoDescarte =
              'DESCARTADO: asaas_payment_id ' +
              asaasPaymentId +
              ' já baixou o registro ' +
              donoAtual.id +
              ' (competência ' +
              donoComp +
              '); não pode baixar também ' +
              matchedPayment.id +
              ' (competência ' +
              candidatoComp +
              ').'
            console.log(
              '[Asaas Sync] DESCARTE (id duplicado):',
              motivoDescarte,
              'CPF:',
              candidateMember ? candidateMember.getString('cpf') : customerCpf,
              'Nome:',
              candidateMember ? candidateMember.getString('nome') : customerName,
              'Valor: R$',
              paidValue,
            )
            casosDescartados++
            // Marca o id como usado para o passo C (casamento por valor) não
            // reaproveitar este pagamento em outra pendência em aberto.
            if (asaasPaymentId) usedAsaasIdMap[asaasPaymentId] = true
            matchedPayment = null
            ambiguityReason = motivoDescarte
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

          // Helper: marca o id como usado e descarta um candidato que já tenha sido
          // baixado por outro asaas_payment_id (ou por este). Retorna true se DESCARTOU.
          const discardIdIfAlreadyUsed = (cand, idStr) => {
            if (!idStr) return false
            if (usedAsaasIdMap[idStr]) return true
            if (!cand) {
              // Caminho de AUTO-BAIXA (sem candidato): consultar o banco — um id
              // que já baixou um registro pago nunca pode baixar/criar outro.
              const dbUsed = findDbUsedRecord(idStr)
              if (dbUsed) {
                registrarDescarte(
                  'DESCARTADO: asaas_payment_id ' +
                    idStr +
                    ' já baixou o registro ' +
                    dbUsed.id +
                    ' (competência ' +
                    (dbUsed.getString('mes_referencia') || '').substring(0, 7) +
                    '); auto-baixa não reaproveita o mesmo pagamento.',
                  candidateMember ? candidateMember.getString('cpf') : customerCpf,
                  candidateMember ? candidateMember.getString('nome') : customerName,
                  paidValue,
                  idStr,
                )
                return true
              }
              return false
            }
            if (cand.getString('status') === 'pago') {
              usedAsaasIdMap[idStr] = true
              return true
            }
            if (usedAsaasIdMap[idStr]) return true
            return false
          }

          // ===== AUDITORIA BAIXA ASAAS — helpers de rateio e conciliação =====
          // Soma o valor total já creditado com um dado asaas_payment_id
          // (cobrança agrupada/parcelada pode baixar várias competências com o
          // mesmo id — o crédito é a soma das parcelas já aplicadas).
          const valorJaCreditadoComId = (idStr) => {
            let total = 0
            if (!idStr) return 0
            try {
              const usados = $app.findRecordsByFilter(
                'payments',
                "asaas_payment_id = '" + idStr.replace(/'/g, '') + "' && status = 'pago'",
                'created',
                10,
                0,
              )
              for (let ui = 0; ui < usados.length; ui++) {
                let vUsado = usados[ui].getFloat('valor_total_pago')
                if (!vUsado || vUsado <= 0) vUsado = usados[ui].getFloat('valor')
                total += vUsado || 0
              }
            } catch (_) {}
            return total
          }

          // Verifica se o pagamento recebido ainda tem saldo não creditado
          // (valor real recebido menos o que já foi aplicado com o mesmo id).
          const temSaldoRestante = (idStr) => {
            const valorRef = paidValue !== null && paidValue > 0 ? paidValue : principalValue || 0
            if (valorRef <= 0) return false
            return valorRef - valorJaCreditadoComId(idStr) > 0.05
          }

          // Localiza um lançamento já PAGO do associado (importação mensal) que
          // ainda não esteja vinculado a outro asaas_payment_id — alvo da
          // conciliação automática do dinheiro real (juros/multa) vindo do Asaas.
          const localizarPagoRecente = () => {
            let res = null
            try {
              const lst = $app.findRecordsByFilter(
                'payments',
                "member = '" + candidateMember.id + "' && status = 'pago'",
                '-mes_referencia',
                5,
                0,
              )
              for (let li = 0; li < lst.length; li++) {
                const exId = (lst[li].getString('asaas_payment_id') || '').trim()
                if (exId && exId !== asaasPaymentId) continue
                res = lst[li]
                break
              }
            } catch (_) {}
            if (!res && customerCpf) {
              // Importação mensal pode ter gravado o lançamento só com cpf/nome
              try {
                const lst2 = $app.findRecordsByFilter(
                  'payments',
                  "cpf = '" + customerCpf + "' && status = 'pago'",
                  '-mes_referencia',
                  5,
                  0,
                )
                for (let li2 = 0; li2 < lst2.length; li2++) {
                  const exId2 = (lst2[li2].getString('asaas_payment_id') || '').trim()
                  if (exId2 && exId2 !== asaasPaymentId) continue
                  res = lst2[li2]
                  break
                }
              } catch (_) {}
            }
            return res
          }

          // Concilia automaticamente o pagamento Asaas a um lançamento já pago
          // (pela importação mensal): vincula o id, preserva o valor real pago
          // (juros/multa) em valor_total_pago e fecha a fila de não conciliados.
          const conciliarComPagoExistente = (targetPaid, motivoFila, conciliadoPor) => {
            if (!targetPaid) return false
            try {
              let dtPagtoFmt = ''
              if (finalPaymentDate) {
                const dMatch = String(finalPaymentDate).match(/^(\d{4})-(\d{2})-(\d{2})/)
                if (dMatch) dtPagtoFmt = dMatch[3] + '/' + dMatch[2] + '/' + dMatch[1]
              }
              const anotacaoTexto =
                'Conciliado automaticamente — recebido Asaas ' +
                asaasPaymentId +
                ' (' +
                billingLabel +
                ') R$ ' +
                formatMoedaPtBr(paidValue !== null ? paidValue : 0) +
                (dtPagtoFmt ? ' em ' + dtPagtoFmt : '') +
                '; competência já estava paga pela importação mensal.'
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
              if (encargosValue > 0 && !targetPaid.getFloat('juros_multa')) {
                targetPaid.set('juros_multa', encargosValue)
              }
              if (paidValue !== null && paidValue > 0) {
                const curTotal = targetPaid.getFloat('valor_total_pago') || 0
                const valorPapel = targetPaid.getFloat('valor') || 0
                // Preserva o valor REAL recebido (substitui valor de papel da
                // importação quando ainda não há valor_total_pago real).
                if (!curTotal || curTotal <= 0 || Math.abs(curTotal - valorPapel) < 0.005) {
                  targetPaid.set('valor_total_pago', paidValue)
                }
              }
              if (!targetPaid.getString('origem')) {
                targetPaid.set('origem', 'asaas')
              }
              $app.save(targetPaid)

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
                qRec.set('event', paymentData.status || 'RECEIVED')
                if (rawDescription) qRec.set('description', rawDescription)
                qRec.set('status', 'conciliado')
                qRec.set('motivo', motivoFila)
                qRec.set('payment_conciliado', targetPaid.id)
                qRec.set('member_candidato', candidateMember.id)
                qRec.set('conciliado_por', conciliadoPor)
                qRec.set('data_conciliacao', new Date().toISOString())
                qRec.set('raw_payload', paymentData)
                $app.save(qRec)
              } catch (qErr2) {
                console.warn('[Asaas Sync Auto-Conciliação] Erro ao gravar fila:', qErr2)
              }

              details.push({
                asaasPaymentId: asaasPaymentId,
                paymentId: targetPaid.id,
                status: 'conciliado_com_importacao',
                motivo: motivoFila,
                cliente: customerName || customerCpf,
              })
            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }
          /* TRECHO CORROMPIDO (marcadores de patch residuais) NEUTRALIZADO EM v0.0.312
=======
          })
=======
              } catch (qErr2) {
                console.warn(
                  '[Asaas Sync Auto-Conciliação] Erro ao gravar fila:',
                  qErr2,
                )
              }

              details.push({
                asaasPaymentId: asaasPaymentId,
                paymentId: targetPaid.id,
                status: 'conciliado_com_importacao',
                motivo: motivoFila,
                cliente: customerName || customerCpf,
              })
            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

=======
          })
=======
          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.

=======
          if (usedAsaasIdMap[asaasPaymentId]) {
==============
FIM DO TRECHO CORROMPIDO */

          /* TRECHO CORROMPIDO 2 (marcadores de patch residuais) neutralizado em v0.0.314

==============
==============
=======
=======
              } catch (qErr2) {
                console.warn(
                  '[Asaas Sync Auto-Conciliação] Erro ao gravar fila:',
                  qErr2,
                )
              }

==============
==============
=======
              details.push({
                asaasPaymentId: asaasPaymentId,
                paymentId: targetPaid.id,
                status: 'conciliado_com_importacao',
                motivo: motivoFila,
                cliente: customerName || customerCpf,
              })
            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
==============
=======
          })

            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
==============
==============
==============
==============
=======
              details.push({
                asaasPaymentId: asaasPaymentId,
                paymentId: targetPaid.id,
                status: 'conciliado_com_importacao',
                motivo: motivoFila,
                cliente: customerName || customerCpf,
              })
            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
==============
=======
          })

            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
==============
==============
=======
            } catch (concErr) {
              console.warn(
                '[Asaas Sync Auto-Conciliação] Erro ao conciliar com lançamento pago existente:',
                concErr,
              )
              return false
            }
          }

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
==============

FIM DO TRECHO CORROMPIDO 2 */

          // REGRA 2 aplicada ao FIFO: se este id Asaas já baixou um registro, não baixar mais nenhum.
          if (usedAsaasIdMap[asaasPaymentId]) {
            ambiguityReason =
              'DESCARTADO: asaas_payment_id ' +
              asaasPaymentId +
              ' já foi aplicado a um registro nesta sincronização (um pagamento não pode baixar duas competências).'
            console.log(
              '[Asaas Sync] DESCARTE (id duplicado nesta execução):',
              'CPF:',
              candidateMember.getString('cpf'),
              'Nome:',
              candidateMember.getString('nome'),
              'Valor: R$',
              paidValue,
            )
            casosDescartados++
          }

          // Se encontramos o associado, aplicar a regra de Casamento Inteligente com valor individual do associado
          if (candidateMember && !ambiguityReason) {
            const rawMemberVal = candidateMember.getFloat('valormensal')
            const memberValorMensal =
              rawMemberVal !== null &&
              rawMemberVal !== undefined &&
              !isNaN(rawMemberVal) &&
              rawMemberVal > 0
                ? rawMemberVal
                : 105.0

            // Buscar todas as mensalidades abertas do associado (da mais antiga para a mais nova - FIFO)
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

            // Determinar competência alvo com prioridades:
            // Prioridade 1: externalReference (já testado no passo B)
            // Prioridade 2: Competências explícitas da descrição (suporta lista MM/AAAA, MM/AAAA ou único mês)
            // Prioridade 3: "em atraso" sem mês explícito -> FIFO: competência mais antiga EM ABERTO (NUNCA o mês corrente)
            // Prioridade 4: Fallback adivinhação por vencimento ou data de pagamento
            const dateForRef =
              paymentData.dueDate ||
              paymentData.originalDueDate ||
              paymentData.paymentDate ||
              paymentData.clientPaymentDate ||
              paymentData.dateCreated ||
              new Date().toISOString()

            const descInfo = parseCompetenciasFromDesc(rawDescription, dateForRef)
            const isFromListDescription = descInfo.competencias && descInfo.competencias.length > 1
            const isSingleFromDescription =
              descInfo.competencias && descInfo.competencias.length === 1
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
                      "member = '" +
                        candidateMember.id +
                        "' && mes_referencia ~ '" +
                        targetYm +
                        "'",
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
                      'Gerada automaticamente pelo sync Asaas via lista da descrição: ' +
                        rawDescription,
                    )
                    $app.save(newPayment)
                    foundPay = newPayment
                  } catch (crErr) {
                    console.error(
                      '[Asaas Sync] Erro ao criar mensalidade da lista de descrição:',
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
                  '[Asaas Sync] Casamento agrupado por lista de competências da descrição:',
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
                '[Asaas Sync] Casamento FIFO (em atraso sem mês) com a mensalidade mais antiga em aberto:',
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
            }

            // Buscar mensalidade do mês exato se ainda não escolheu candidato
            let exactMonthPayment = null
            if (!chosenCandidate && refYearMonth) {
              try {
                const pList = $app.findRecordsByFilter(
                  'payments',
                  "member = '" +
                    candidateMember.id +
                    "' && mes_referencia ~ '" +
                    refYearMonth +
                    "'",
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
                  principalValue !== null && principalValue > 0
                    ? principalValue
                    : memberValorMensal,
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
                      '[Asaas Sync FIFO] Pagamento múltiplo/acumulado detectado (R$ ' +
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
                      return (
                        dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0')
                      )
                    }

                    // Determinar o mês inicial não pago mais antigo:
                    // Prioridade 1: a mais antiga em aberto já existente
                    let startYm = ''
                    if (openPayments.length > 0) {
                      startYm = (openPayments[0].getString('mes_referencia') || '').substring(0, 7)
                    }

                    // Se não tem em aberto, pegar após o último mês pago ou da data de adesão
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
                            '[Asaas Sync FIFO] Lançamento criado para competência faltante:',
                            currYm,
                            'ID:',
                            pToUse.id,
                          )
                        } catch (crErr) {
                          console.error(
                            '[Asaas Sync FIFO] Erro ao criar competência faltante:',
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
                      // REGRA 2: se o id Asaas já baixou um registro (ou já foi usado),
                      // não aplicar a baixa múltipla.
                      if (discardIdIfAlreadyUsed(fifoMatchedList[0], asaasPaymentId)) {
                        console.log(
                          '[Asaas Sync FIFO] DESCARTE: id ' +
                            asaasPaymentId +
                            ' já baixou um registro — rateio FIFO não aplicado.',
                        )
                        casosDescartados++
                        ambiguityReason =
                          'DESCARTADO: asaas_payment_id ' +
                          asaasPaymentId +
                          ' já baixou outro registro; rateio FIFO não reaproveita o mesmo pagamento.'
                        multiMatchedPayments = null
                        chosenCandidate = null
                      } else {
                        multiMatchedPayments = fifoMatchedList
                        chosenCandidate = fifoMatchedList[0]
                      }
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
                    principalValue -
                      Math.round(principalValue / memberValorMensal) * memberValorMensal,
                  ) <= 5.0
                const isValorCompativel = isCompatibleSingle || isCompatibleMulti

                const isPaidStatus =
                  paymentData.status === 'RECEIVED' ||
                  paymentData.status === 'CONFIRMED' ||
                  paymentData.status === 'RECEIVED_IN_CASH'

                // Determinar a competência do mês da due_date do boleto
                let dueYearMonth = ''
                if (finalDueDate) {
                  const dMatch = String(finalDueDate).match(/^(\d{4})-(\d{2})/)
                  if (dMatch) dueYearMonth = dMatch[1] + '-' + dMatch[2]
                } else if (rawDueDate) {
                  const dMatch = String(rawDueDate).match(/^(\d{4})-(\d{2})/)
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
                // Se o boleto pago é de um associado identificado por CPF, sem pendências em aberto,
                // com valor igual à mensalidade, e a competência da due_date ainda NÃO existe:
                // -> CRIAR o lançamento dessa competência como pago e conciliar a fila!
                if (
                  !isManualException &&
                  isValorCompativel &&
                  isPaidStatus &&
                  dueYearMonth &&
                  !dueCompPayment &&
                  isCompatibleSingle &&
                  !discardIdIfAlreadyUsed(null, asaasPaymentId)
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
                      '[Asaas Sync Auto-Baixa Antecipada] Lançamento criado como pago para ' +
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
                      qRec.set('event', paymentData.status || 'RECEIVED')
                      if (rawDescription) qRec.set('description', rawDescription)
                      qRec.set('status', 'conciliado')
                      qRec.set(
                        'motivo',
                        'boleto pago antecipadamente — competência criada pela conciliação',
                      )
                      qRec.set('payment_conciliado', newPaidPay.id)
                      qRec.set('member_candidato', candidateMember.id)
                      qRec.set(
                        'conciliado_por',
                        'Sincronizador Asaas (Auto: competência antecipada criada)',
                      )
                      qRec.set('data_conciliacao', new Date().toISOString())
                      qRec.set('raw_payload', paymentData)
                      $app.save(qRec)
                    } catch (qErr) {
                      console.warn('[Asaas Sync Auto-Baixa Antecipada] Erro ao gravar fila:', qErr)
                    }

                    baixasAplicadas++
                    details.push({
                      asaasPaymentId: asaasPaymentId,
                      paymentId: newPaidPay.id,
                      status: 'baixado_antecipado',
                      motivo: 'boleto pago antecipadamente — competência criada pela conciliação',
                      cliente: customerName || customerCpf,
                    })
                    continue
                  } catch (crAntecipErr) {
                    console.error(
                      '[Asaas Sync Auto-Baixa Antecipada] Erro ao criar competência antecipada:',
                      crAntecipErr,
                    )
                  }
                }

                // CASO CLARO EXISTENTE: Se a competência da due_date já existe ou não temos due_date futura
                if (
                  !isManualException &&
                  isValorCompativel &&
                  isPaidStatus &&
                  !discardIdIfAlreadyUsed(null, asaasPaymentId)
                ) {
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
                      billingLabel +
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
                        '[Asaas Sync Auto-Baixa] Erro ao anotar lançamento pago:',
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
                      qRec.set('event', paymentData.status || 'RECEIVED')
                      if (rawDescription) qRec.set('description', rawDescription)
                      qRec.set('status', 'conciliado')
                      qRec.set('motivo', 'conciliado — sem débito em aberto')
                      qRec.set('payment_conciliado', targetPaid.id)
                      qRec.set('member_candidato', candidateMember.id)
                      qRec.set('conciliado_por', 'Sincronizador Asaas (Auto: sem débito em aberto)')
                      qRec.set('data_conciliacao', new Date().toISOString())
                      qRec.set('raw_payload', paymentData)
                      $app.save(qRec)
                    } catch (qErr) {
                      console.warn('[Asaas Sync Auto-Baixa] Erro ao gravar registro na fila:', qErr)
                    }

                    details.push({
                      asaasPaymentId: asaasPaymentId,
                      paymentId: targetPaid.id,
                      status: 'conciliado_sem_debito',
                      motivo: 'conciliado — sem débito em aberto',
                      cliente: customerName || customerCpf,
                    })
                    continue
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

            // REGRA 1: a data de pagamento precisa fazer sentido para a competência candidata.
            // Janela: início do mês de referência - 2 meses até o fim do mês seguinte
            // (mensalidade paga adiantadamente credita M em M+1 — nunca uma competência distante).
            const compWindowStart = (ymStr) => {
              if (!ymStr) return null
              const p = ymStr.split('-')
              if (p.length < 2) return null
              const dt = new Date(Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 3, 1))
              return isNaN(dt.getTime()) ? null : dt
            }
            const compWindowEnd = (ymStr) => {
              if (!ymStr) return null
              const p = ymStr.split('-')
              if (p.length < 2) return null
              // mês seguinte, último milissegundo
              const dt = new Date(
                Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) + 1, 1, 0, 0, 0, -1),
              )
              return isNaN(dt.getTime()) ? null : dt
            }
            if (chosenCandidate && !ambiguityReason && finalPaymentDate) {
              try {
                const payDt = new Date(finalPaymentDate)
                const compYm = (chosenCandidate.getString('mes_referencia') || '').substring(0, 7)
                const wStart = compWindowStart(compYm)
                const wEnd = compWindowEnd(compYm)
                if (wStart && wEnd && (payDt < wStart || payDt > wEnd)) {
                  const motivoDescarte =
                    'DESCARTADO: data de pagamento ' +
                    finalPaymentDate.substring(0, 10) +
                    ' fora da janela da competência ' +
                    compYm +
                    ' (janela: ' +
                    wStart.toISOString().substring(0, 10) +
                    ' a ' +
                    wEnd.toISOString().substring(0, 10) +
                    ').'
                  console.log(
                    '[Asaas Sync] DESCARTE (data x competência):',
                    motivoDescarte,
                    'CPF:',
                    candidateMember.getString('cpf'),
                    'Nome:',
                    candidateMember.getString('nome'),
                    'Valor: R$',
                    paidValue,
                  )
                  casosDescartados++
                  ambiguityReason = motivoDescarte
                  chosenCandidate = null
                  multiMatchedPayments = null
                }
              } catch (_) {}
            }

            // REGRA 3 (endurecimento): ANTES de aplicar qualquer baixa vinda do
            // casamento por VALOR (1.a exato / 1.b tolerância R$ 5) verificar:
            // (a) REUSO — o asaas_payment_id já baixou outro registro pago?
            // (b) JANELA DE VENCIMENTO — o vencimento da cobrança pertence à
            //     competência do registro alvo (ou a descrição cita essa competência)?
            // Caso contrário: descartar a baixa e mandar para unmatched (conferência
            // manual) — nunca baixar "a pendência mais antiga em aberto".
            if (chosenCandidate && !ambiguityReason && asaasPaymentId) {
              const dbDono = findDbUsedRecord(asaasPaymentId)
              if (
                (usedAsaasIdMap[asaasPaymentId] || dbDono) &&
                (!dbDono || !chosenCandidate || dbDono.id !== chosenCandidate.id)
              ) {
                const motivoReuso =
                  'DESCARTADO: asaas_payment_id ' +
                  asaasPaymentId +
                  ' já baixou o registro ' +
                  (dbDono
                    ? dbDono.id +
                      ' (competência ' +
                      (dbDono.getString('mes_referencia') || '').substring(0, 7) +
                      ')'
                    : 'de outra execução') +
                  '; não baixa nova competência.'
                registrarDescarte(
                  motivoReuso,
                  candidateMember.getString('cpf'),
                  candidateMember.getString('nome'),
                  paidValue,
                  asaasPaymentId,
                )
                casosDescartados++
                usedAsaasIdMap[asaasPaymentId] = true
                chosenCandidate = null
                multiMatchedPayments = null
                ambiguityReason = motivoReuso
              }
            }
            if (
              chosenCandidate &&
              !ambiguityReason &&
              !isFromDescription &&
              !isFromListDescription &&
              !isEmAtrasoSemMes
            ) {
              const compYmAlvo = (chosenCandidate.getString('mes_referencia') || '').substring(0, 7)
              const dueSrc = String(
                paymentData.dueDate || paymentData.originalDueDate || rawDueDate || '',
              )
              const dM = dueSrc.match(/^(\d{4})-(\d{2})/)
              const dueYm = dM ? dM[1] + '-' + dM[2] : ''
              let descCitaAlvo = false
              if (compYmAlvo && descInfo.competencias) {
                for (let dc = 0; dc < descInfo.competencias.length; dc++) {
                  if (descInfo.competencias[dc].yearMonth === compYmAlvo) {
                    descCitaAlvo = true
                    break
                  }
                }
              }
              if (compYmAlvo && dueYm && dueYm !== compYmAlvo && !descCitaAlvo) {
                const motivoJanela =
                  'DESCARTADO: vencimento da cobrança (' +
                  dueYm +
                  ') não pertence à competência ' +
                  compYmAlvo +
                  ' e a descrição não cita essa competência — segue para conferência manual.'
                registrarDescarte(
                  motivoJanela,
                  candidateMember.getString('cpf'),
                  candidateMember.getString('nome'),
                  paidValue,
                  asaasPaymentId,
                )
                casosDescartados++
                chosenCandidate = null
                multiMatchedPayments = null
                ambiguityReason = motivoJanela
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
              'Associado excluído em ' +
              dtExclusaoFormatada +
              ' — cobrança emitida antes da exclusão'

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

              record.set('status', 'ignorado')
              record.set('motivo', motivoIgnorado)
              record.set('raw_payload', paymentData)
              $app.save(record)

              console.log(
                '[Asaas Sync] Pagamento IGNORADO (associado excluído):',
                asaasPaymentId,
                'CPF:',
                customerCpf,
                'Nome:',
                customerName,
                'Motivo:',
                motivoIgnorado,
              )
            } catch (ignErr) {
              console.warn('[Asaas Sync] Erro ao gravar pagamento ignorado na fila:', ignErr)
            }

            details.push({
              asaasPaymentId: asaasPaymentId,
              status: 'ignorado',
              motivo: motivoIgnorado,
              cliente: customerName || customerCpf,
            })
            continue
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

            // Reabre na fila registros que antes foram conciliados por engano e
            // agora voltaram como DESCARTADO (reuso de id / vencimento de outra
            // competência): precisam aparecer na conferência manual.
            if (
              record.getString('status') !== 'ignorado' &&
              (record.getString('status') !== 'conciliado' ||
                String(ambiguityReason || '').indexOf('DESCARTADO') === 0)
            ) {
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

        // REGRA 2 no ramo already_paid: se o registro já está pago mas com OUTRO asaas_payment_id,
        // este pagamento já foi usado em outro lugar — não reaproveitar.
        if (currentStatus === 'pago' && asaasPaymentId) {
          const existenteId = (matchedPayment.getString('asaas_payment_id') || '').trim()
          if (existenteId && existenteId !== asaasPaymentId) {
            jaEstavamPagos++
            casosDescartados++
            console.log(
              '[Asaas Sync] DESCARTE (id duplicado / already_paid): registro',
              matchedPayment.id,
              'já pago com outro asaas_payment_id',
              existenteId,
              '— id atual',
              asaasPaymentId,
              'não reaproveitado. Competência:',
              (matchedPayment.getString('mes_referencia') || '').substring(0, 7),
              'Nome:',
              customerName || customerCpf,
            )
            details.push({
              asaasPaymentId: asaasPaymentId,
              paymentId: matchedPayment.id,
              status: 'descartado',
              motivo:
                'Registro já pago com outro asaas_payment_id (' +
                existenteId +
                '); id não reaproveitado.',
              cliente: customerName || customerCpf,
            })
            continue
          }
        }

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

        const multiList = multiPaymentsMap.get(matchedPayment.id) || [matchedPayment]
        const totalMulti = multiList.length

        // Obter nome do associado para o resumo
        let memberNomeLog = ''
        try {
          const memRec = $app.findRecordById('members', matchedPayment.getString('member'))
          if (memRec) memberNomeLog = memRec.getString('nome')
        } catch (_) {}

        // Montar texto detalhado de rateio para múltiplos (FRENTE 2)
        // Ex.: "Pagamento Asaas R$ 318,00 em 07/10/2026 — rateio: 08/2026 R$ 105,00; 09/2026 R$ 105,00; 10/2026 R$ 105,00; juros/multa R$ 3,00"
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

          let obsTexto = ''
          if (rateioTextoCompleto) {
            obsTexto = rateioTextoCompleto
          } else {
            obsTexto =
              'Baixa automática via Asaas Sync (' +
              billingLabel +
              ') - Cobrança: ' +
              asaasPaymentId +
              ' por ' +
              operatorName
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

          if (asaasPaymentId) pRecord.set('asaas_payment_id', asaasPaymentId)
          if (asaasCustomerId) pRecord.set('asaas_customer_id', asaasCustomerId)

          // Regra (0.0.257): sincronização copia cpf/nome do associado vinculado
          // quando os campos vierem vazios no registro de mensalidade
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

          // REGRA 2 (endurecimento): id já baixou outro registro nesta execução → descartar
          if (asaasPaymentId && usedAsaasIdMap[asaasPaymentId]) {
            console.log(
              '[Asaas Sync] DESCARTE (id duplicado nesta execução):',
              asaasPaymentId,
              'já baixou um registro; competência',
              (pRecord.getString('mes_referencia') || '').substring(0, 7),
              'não baixada. CPF:',
              pRecord.getString('cpf'),
              'Nome:',
              pRecord.getString('nome') || memberNomeLog,
            )
            casosDescartados++
            ambiguityReason =
              'DESCARTADO: asaas_payment_id ' +
              asaasPaymentId +
              ' já foi aplicado a um registro nesta sincronização (um pagamento não pode baixar duas competências).'
            matchedPayment = null
            multiPaymentsMap.delete(pRecord.id)
            continue
          }
          if (asaasPaymentId) usedAsaasIdMap[asaasPaymentId] = true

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

        // Se o associado possuía cobrança agrupada em aberto no Asaas que cobria estas competências, cancelá-la para liberar
        if (candidateMember && apiKey) {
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
                    headers: asaasHeaders,
                    timeout: 10,
                  })
                  console.log(
                    '[Asaas Sync FIFO] Agrupada antiga ' +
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
              'Sincronizador Asaas (' +
                operatorName +
                (totalMulti > 1 ? ' - ' + totalMulti + ' mensalidades' : '') +
                ')',
            )
            queueRec.set('data_conciliacao', new Date().toISOString())
            $app.save(queueRec)
          }
        } catch (_) {}
      } catch (perPaymentErr) {
        const msgErro =
          perPaymentErr && perPaymentErr.message ? perPaymentErr.message : String(perPaymentErr)
        const stackErro = perPaymentErr && perPaymentErr.stack ? perPaymentErr.stack : '(sem stack)'
        const idErro = String(paymentData.id || '')
        console.error(
          '[Asaas Sync] ERRO ao processar cobrança ' + idErro + ': ' + msgErro + '\n' + stackErro,
          perPaymentErr,
        )
        errosProcessamento.push({ asaasPaymentId: idErro, erro: msgErro })
      }
    }

    // 5. ROTINA AUTOMÁTICA DE COBRANÇA AGRUPADA DE MENSALIDADES NO ASAAS
    // Regra (Atualizada):
    // - A cobrança agrupada deve SOMAR atrasos + mês corrente em um único boleto (ex.: 09, 10 e 11/2026 na descrição).
    // - Cancela no Asaas os boletos antigos em aberto E o recorrente do mês corrente (sem pagamento em dobro; o associado fica com UM único boleto pagável).
    // - Lançamentos locais de TODOS esses meses vinculados à agrupada (asaas_grouped_payment_id / asaas_canceled_payment_id).
    // - Ao pagar, baixa todas de uma vez através do parser de lista de meses na conciliação.
    // - Válido SOMENTE para associados de BOLETO (holerite e débito em conta NUNCA recebem cobrança no Asaas).
    // - Excluídos (coleção excluidos) NUNCA recebem cobrança.
    // - Competências anteriores à data de adesão do associado são ignoradas.
    // - Se o associado possui agrupada antiga que cobria APENAS os atrasos e o mês corrente ainda está em aberto,
    //   cancela a agrupada antiga no Asaas e reemite a agrupada completa somando atrasos + mês corrente.
    // - Idempotência: se já existe agrupada cobrindo exatamente todas as competências em aberto (atrasos + mês corrente se aberto), não duplica.
    let agrupadasCriadas = 0
    let boletosAntigosCancelados = 0
    const agrupadasDetalhes = []

    try {
      const nowRef = new Date()
      const currentYear = nowRef.getFullYear()
      const currentMonth = nowRef.getMonth() + 1
      const currentYearMonth = currentYear + '-' + String(currentMonth).padStart(2, '0')

      // Identificar todas as mensalidades abertas (pendente ou atrasado)
      const allOpenRecords = $app.findRecordsByFilter(
        'payments',
        "status = 'pendente' || status = 'atrasado'",
        'mes_referencia',
        500,
        0,
      )

      // Agrupar por membro
      const memberOpenMap = {}
      for (let i = 0; i < allOpenRecords.length; i++) {
        const pRec = allOpenRecords[i]
        const mId = pRec.getString('member')
        if (!mId) continue
        if (!memberOpenMap[mId]) {
          memberOpenMap[mId] = []
        }
        memberOpenMap[mId].push(pRec)
      }

      const memberIdsWithOpen = Object.keys(memberOpenMap)
      for (let mIdx = 0; mIdx < memberIdsWithOpen.length; mIdx++) {
        const memberId = memberIdsWithOpen[mIdx]
        const pRecords = memberOpenMap[memberId]

        // Carregar registro do membro
        let memberRecord = null
        try {
          memberRecord = $app.findRecordById('members', memberId)
        } catch (_) {}
        if (!memberRecord) continue

        // Determinar data/mês de adesão do associado
        const rawAdesao =
          memberRecord.getString('adesao') || memberRecord.getString('data_inclusao') || ''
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

        for (let j = 0; j < pRecords.length; j++) {
          const rec = pRecords[j]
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

            const isPrior = pYear < currentYear || (pYear === currentYear && pMonth < currentMonth)
            const isCurrent = pYear === currentYear && pMonth === currentMonth

            if (isPrior) {
              overduePayments.push(rec)
            } else if (isCurrent) {
              currentMonthPayment = rec
            }
          }
        }

        // O agrupamento deve ocorrer quando houver pelo menos 1 mês em atraso!
        // Se não houver nenhum atraso anterior ao mês corrente, não há necessidade de cobrança agrupada
        if (overduePayments.length < 1) {
          continue
        }

        // REGRA DE FORMA DE COBRANÇA:
        // Cobrança agrupada no Asaas gera APENAS para quem paga por "boleto" (formadesconto = 3 ou pagamentos com forma_cobranca = 'boleto').
        // Holerite (formadesconto = 1) e Débito em conta (formadesconto = 2) NUNCA recebem cobrança no Asaas
        const memberFormaDesconto = memberRecord.getInt('formadesconto')
        const isBoletoMember =
          memberFormaDesconto === 3 ||
          (!memberFormaDesconto &&
            pRecords.some(
              (p) => (p.getString('forma_cobranca') || '').toLowerCase().trim() === 'boleto',
            ))

        if (!isBoletoMember) {
          // Pular silenciosamente associados de holerite ou débito em conta
          continue
        }

        const memberCpf = (memberRecord.getString('cpf') || '').replace(/\D/g, '').trim()
        const memberNome = memberRecord.getString('nome') || ''
        const memberEmail = memberRecord.getString('email') || ''
        const memberTelefone = (memberRecord.getString('telefone') || '').replace(/\D/g, '').trim()

        // REGRA DE EXCLUÍDOS: PULAR associados cujo CPF conste em excluidos
        if (memberCpf) {
          let isExcluido = false
          try {
            const exChk = $app.findFirstRecordByData('excluidos', 'cpf', memberCpf)
            if (exChk) isExcluido = true
          } catch (_) {
            try {
              const exChkList = $app.findRecordsByFilter(
                'excluidos',
                "cpf = '" + memberCpf + "' || cpf ~ '" + memberCpf + "'",
                '-created',
                1,
                0,
              )
              if (exChkList && exChkList.length > 0) isExcluido = true
            } catch (_) {}
          }

          if (isExcluido) {
            console.log(
              '[Asaas Sync Group] Associado ' +
                memberNome +
                ' (CPF ' +
                memberCpf +
                ') consta na coleção de excluídos. Pulando geração de cobrança agrupada.',
            )
            continue
          }
        }

        // Montar a lista de pagamentos a incluir no boleto agrupado:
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

        // IDEMPOTÊNCIA E REAVALIAÇÃO DE AGRUPADAS ANTIGAS:
        // Verificar se já existe uma cobrança agrupada registrada para este associado
        let existingGroupedId = ''
        for (let j = 0; j < overduePayments.length; j++) {
          const gId = overduePayments[j].getString('asaas_grouped_payment_id')
          if (gId) {
            existingGroupedId = gId
            break
          }
        }

        if (existingGroupedId) {
          // Consultar a cobrança existente no Asaas
          let existingAsaasStatus = ''
          let existingDescription = ''
          try {
            const chkRes = $http.send({
              url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(existingGroupedId),
              method: 'GET',
              headers: asaasHeaders,
              timeout: 10,
            })
            const parsedChk = parseHttpResponse(chkRes, 'checkGrouped(' + existingGroupedId + ')')
            if (parsedChk.parsed && parsedChk.parsed.status) {
              existingAsaasStatus = parsedChk.parsed.status
              existingDescription = parsedChk.parsed.description || ''
            }
          } catch (chkErr) {
            console.warn('[Asaas Sync Group] Erro ao verificar agrupada existente:', chkErr)
          }

          // Se a cobrança no Asaas ainda está aberta (PENDING ou OVERDUE):
          if (existingAsaasStatus === 'PENDING' || existingAsaasStatus === 'OVERDUE') {
            // Verificar se a agrupada existente já inclui o mês corrente
            const currentMonthFormatted = String(currentMonth).padStart(2, '0') + '/' + currentYear
            const existingHasCurrentMonth = existingDescription.indexOf(currentMonthFormatted) >= 0

            // Caso 1: O associado TEM o mês corrente em aberto, mas a agrupada antiga NÃO inclui o mês corrente
            // -> CANCELAR a agrupada antiga no Asaas e reemitir incluindo o mês corrente!
            if (currentMonthPayment && !existingHasCurrentMonth) {
              console.log(
                '[Asaas Sync Group] Reavaliando agrupada antiga ' +
                  existingGroupedId +
                  ' de ' +
                  memberNome +
                  ': cancelando no Asaas para reemitir somando o mês corrente (' +
                  currentMonthFormatted +
                  ').',
              )
              try {
                $http.send({
                  url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(existingGroupedId),
                  method: 'DELETE',
                  headers: asaasHeaders,
                  timeout: 10,
                })
                boletosAntigosCancelados++
              } catch (delOldErr) {
                console.warn(
                  '[Asaas Sync Group] Erro ao cancelar agrupada antiga incompleta:',
                  delOldErr,
                )
              }
            }
            // Caso 2: A agrupada existente já está perfeita (ou já cobre o mês corrente, ou o mês corrente não está em aberto)
            // -> IDEMPOTÊNCIA: não recriar!
            else {
              console.log(
                '[Asaas Sync Group] Cobrança agrupada já existente e perfeitamente compatível no Asaas para ' +
                  memberNome +
                  ' (' +
                  existingGroupedId +
                  '). Pulando criação.',
              )
              continue
            }
          }
        }

        // Obter ou criar customer no Asaas para o associado
        let asaasCustomerId = ''
        for (let j = 0; j < targetPaymentsForGroup.length; j++) {
          const cId = targetPaymentsForGroup[j].getString('asaas_customer_id')
          if (cId) {
            asaasCustomerId = cId
            break
          }
        }

        if (!asaasCustomerId && memberCpf) {
          try {
            const searchCustRes = $http.send({
              url: asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(memberCpf),
              method: 'GET',
              headers: asaasHeaders,
              timeout: 10,
            })
            const parsedCustSearch = parseHttpResponse(searchCustRes, 'searchCustomerByCpf')
            if (
              parsedCustSearch.parsed &&
              parsedCustSearch.parsed.data &&
              parsedCustSearch.parsed.data.length > 0
            ) {
              asaasCustomerId = parsedCustSearch.parsed.data[0].id
            }
          } catch (_) {}
        }

        if (!asaasCustomerId) {
          // Criar customer no Asaas
          try {
            const custPayload = {
              name: memberNome,
              cpfCnpj: memberCpf,
              email: memberEmail || undefined,
              phone: memberTelefone || undefined,
              mobilePhone: memberTelefone || undefined,
              address: memberRecord.getString('endereco') || undefined,
              addressNumber: memberRecord.getString('numero') || undefined,
              complement: memberRecord.getString('compl') || undefined,
              province: memberRecord.getString('bairro') || undefined,
              postalCode: (memberRecord.getString('cep') || '').replace(/\D/g, '') || undefined,
              externalReference: memberRecord.id,
              notificationDisabled: false,
            }
            const createCustRes = $http.send({
              url: asaasBaseUrl + '/v3/customers',
              method: 'POST',
              headers: asaasHeaders,
              body: JSON.stringify(custPayload),
              timeout: 15,
            })
            const parsedNewCust = parseHttpResponse(createCustRes, 'createCustomer')
            if (parsedNewCust.parsed && parsedNewCust.parsed.id) {
              asaasCustomerId = parsedNewCust.parsed.id
            }
          } catch (cErr) {
            console.error('[Asaas Sync Group] Erro ao criar customer no Asaas para agrupada:', cErr)
          }
        }

        if (!asaasCustomerId) {
          console.warn(
            '[Asaas Sync Group] Não foi possível obter asaas_customer_id para o membro:',
            memberNome,
          )
          continue
        }

        // Calcular valor total (soma de atrasos + mês corrente se em aberto) e coletar boletos individuais para cancelar
        let totalGroupedValue = 0
        const oldPaymentIdsToCancel = []

        for (let j = 0; j < targetPaymentsForGroup.length; j++) {
          const rec = targetPaymentsForGroup[j]
          const v = rec.getFloat('valor') || memberRecord.getFloat('valormensal') || 105.0
          const d = rec.getFloat('desconto') || 0
          const net = Math.max(0, v - d)
          totalGroupedValue += net

          const existingAsaasId = rec.getString('asaas_payment_id')
          if (existingAsaasId && oldPaymentIdsToCancel.indexOf(existingAsaasId) === -1) {
            oldPaymentIdsToCancel.push(existingAsaasId)
          }
        }

        totalGroupedValue = Math.round(totalGroupedValue * 100) / 100
        if (totalGroupedValue <= 0) continue

        // Descrição padrão: "Mensalidade Associativa referente aos meses MM/AAAA, MM/AAAA"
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

        // Criar cobrança única agrupada no Asaas
        let createdGroupedAsaasId = ''
        try {
          const payPayload = {
            customer: asaasCustomerId,
            billingType: 'BOLETO',
            value: totalGroupedValue,
            dueDate: dueStr,
            description: groupedDesc,
            externalReference: 'GROUPED_' + memberRecord.id + '_' + targetMonthsList.join('_'),
          }

          const createPayRes = $http.send({
            url: asaasBaseUrl + '/v3/payments',
            method: 'POST',
            headers: asaasHeaders,
            body: JSON.stringify(payPayload),
            timeout: 15,
          })

          const parsedPay = parseHttpResponse(createPayRes, 'createGroupedPayment')
          if (parsedPay.parsed && parsedPay.parsed.id) {
            createdGroupedAsaasId = parsedPay.parsed.id
            agrupadasCriadas++
            console.log(
              '[Asaas Sync Group] Cobrança agrupada criada com sucesso no Asaas:',
              createdGroupedAsaasId,
              'Associado:',
              memberNome,
              'Valor R$:',
              totalGroupedValue,
              'Meses:',
              targetMonthsList.join(', '),
            )
          } else {
            console.error(
              '[Asaas Sync Group] Falha ao criar cobrança agrupada no Asaas:',
              parsedPay.statusCode,
              parsedPay.rawText,
            )
            continue
          }
        } catch (createPayErr) {
          console.error(
            '[Asaas Sync Group] Exceção ao criar cobrança agrupada no Asaas:',
            createPayErr,
          )
          continue
        }

        // CANCELAR no Asaas os boletos antigos em aberto E o recorrente do mês corrente
        // Nenhum pagamento em dobro; o associado fica com UM único boleto pagável.
        const canceledList = []
        for (let cIdx = 0; cIdx < oldPaymentIdsToCancel.length; cIdx++) {
          const oldPayId = oldPaymentIdsToCancel[cIdx]
          if (oldPayId === createdGroupedAsaasId) continue
          try {
            const cancelRes = $http.send({
              url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(oldPayId),
              method: 'DELETE',
              headers: asaasHeaders,
              timeout: 10,
            })
            const parsedCancel = parseHttpResponse(cancelRes, 'cancelOldPayment(' + oldPayId + ')')
            console.log(
              '[Asaas Sync Group] Cancelamento de boleto individual/recorrente no Asaas (' +
                oldPayId +
                '): status ' +
                parsedCancel.statusCode,
            )
            canceledList.push(oldPayId)
            boletosAntigosCancelados++
          } catch (cancelErr) {
            console.warn(
              '[Asaas Sync Group] Erro ao cancelar boleto ' + oldPayId + ' no Asaas:',
              cancelErr,
            )
          }
        }

        // Gravar nos registros locais de mensalidade de TODOS esses meses (atrasos + mês corrente):
        // - asaas_grouped_payment_id = ID da cobrança agrupada criada
        // - asaas_canceled_payment_id = ID do boleto cancelado (se houver)
        for (let j = 0; j < targetPaymentsForGroup.length; j++) {
          const rec = targetPaymentsForGroup[j]
          const oldAsaasId = rec.getString('asaas_payment_id')
          rec.set('asaas_grouped_payment_id', createdGroupedAsaasId)
          if (oldAsaasId && oldAsaasId !== createdGroupedAsaasId) {
            rec.set('asaas_canceled_payment_id', oldAsaasId)
          }
          if (asaasCustomerId && !rec.getString('asaas_customer_id')) {
            rec.set('asaas_customer_id', asaasCustomerId)
          }
          let currentObs = rec.getString('observacao') || ''
          const groupObs =
            'Incluída na cobrança agrupada Asaas ' +
            createdGroupedAsaasId +
            (oldAsaasId ? ' (boleto individual/recorrente ' + oldAsaasId + ' cancelado)' : '')
          if (currentObs.indexOf(createdGroupedAsaasId) === -1) {
            rec.set('observacao', currentObs ? currentObs + ' | ' + groupObs : groupObs)
          }
          try {
            $app.save(rec)
          } catch (saveRecErr) {
            console.error('[Asaas Sync Group] Erro ao atualizar mensalidade agrupada:', saveRecErr)
          }
        }

        agrupadasDetalhes.push({
          memberId: memberRecord.id,
          memberNome: memberNome,
          asaasGroupedPaymentId: createdGroupedAsaasId,
          valorTotal: totalGroupedValue,
          meses: targetMonthsList,
          boletosCancelados: canceledList,
        })
      }
    } catch (groupingRoutineErr) {
      console.error(
        '[Asaas Sync Group] Erro inesperado na rotina de cobrança agrupada:',
        groupingRoutineErr,
      )
    }

    console.log(
      '[Asaas Sync] Sincronização e agrupamento concluídos.',
      'Total consultado:',
      totalProcessed,
      'Baixas aplicadas:',
      baixasAplicadas,
      'Já estavam pagos:',
      jaEstavamPagos,
      'Fila de não conciliados:',
      naFilaNaoConciliados,
      'Casos descartados (id duplicado / data fora da janela):',
      casosDescartados,
      'Cobranças agrupadas criadas:',
      agrupadasCriadas,
      'Boletos antigos cancelados:',
      boletosAntigosCancelados,
    )

    return e.json(200, {
      success: true,
      total_consultados: totalProcessed,
      baixas_aplicadas: baixasAplicadas,
      ja_estavam_pagos: jaEstavamPagos,
      na_fila_nao_conciliados: naFilaNaoConciliados,
      casos_descartados: casosDescartados,
      avisos_descartes: descartesDetalhes,
      agrupadas_criadas: agrupadasCriadas,
      boletos_cancelados: boletosAntigosCancelados,
      agrupadas_detalhes: agrupadasDetalhes,
      erros_processamento: errosProcessamento,
      total_erros: errosProcessamento.length,
      detalhes: details,
    })
  }

  try {
    return runAsaasSync(e)
  } catch (syncErr) {
    const msgSync = syncErr && syncErr.message ? syncErr.message : String(syncErr)
    const stackSync = syncErr && syncErr.stack ? syncErr.stack : '(sem stack)'
    console.error(
      '[Asaas Sync] ERRO FATAL na sincronização: ' + msgSync + '\n' + stackSync,
      syncErr,
    )
    // Sempre responde JSON com o resumo (zerado), para o frontend nunca mostrar erro genérico.
    return e.json(200, {
      success: false,
      error: 'Falha na sincronização Asaas: ' + msgSync,
      total_consultados: 0,
      baixas_aplicadas: 0,
      ja_estavam_pagos: 0,
      na_fila_nao_conciliados: 0,
      casos_descartados: 0,
      avisos_descartes: [],
      agrupadas_criadas: 0,
      boletos_cancelados: 0,
      erros_processamento: [{ asaasPaymentId: '', erro: 'Falha geral: ' + msgSync }],
      total_erros: 1,
      detalhes: [],
    })
  }
})

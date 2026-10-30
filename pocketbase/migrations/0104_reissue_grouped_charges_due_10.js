// pocketbase/migrations/0104_reissue_grouped_charges_due_10.js
// Migration que corrige o vencimento das cobranças agrupadas criadas no lote de 29/10/2026,
// que estão no Asaas com dueDate 2026-11-03 (regra antiga de +3 dias) e devem passar a vencer
// dia 10/11/2026 (regra vigente: cobrança agrupada vence dia 10 do mês corrente — se o dia 10 já passou, dia 10 do mês seguinte).
//
// Regras e requisitos:
// 1. Identificar no Asaas cobranças do lote de 29/10 (dateCreated 2026-10-29, status PENDING, dueDate 2026-11-03),
//    com descrição "Mensalidade Associativa referente aos meses ...".
// 2. Para cada uma: se status PENDING -> CANCELAR no Asaas (DELETE /v3/payments/{id}) e CRIAR nova cobrança
//    para o mesmo customer com o MESMO valor, descrição e vencimento dueDate 2026-11-10 (billingType igual à original);
//    depois ATUALIZAR nos lançamentos locais da coleção payments o campo asaas_grouped_payment_id
//    (e asaas_payment_id se houvesse) para apontar à nova cobrança, além do histórico em observacao.
//    Se a cobrança foi PAGA (RECEIVED/CONFIRMED) ou já cancelada, NÃO mexer — apenas registrar no log.
// 3. Idempotente: se rodar de novo não duplica (checar dueDate/status antes de agir; se a cobrança local
//    já aponta para cobrança com dueDate 10/11, pular).
// 4. Log claro por associado: nome/CPF, ID antigo cancelado, ID novo criado, ou "pago — ignorado".
// 5. NÃO mexer em cobranças de nova adesão (vencimento em 3 dias é correto para elas) nem em mensalidades mensais não agrupadas.

migrate(
  (app) => {
    console.log(
      '[Migration 0104] Iniciando correção de vencimento das cobranças agrupadas do lote de 29/10/2026...',
    )

    const apiKey =
      $os.getenv('ASAAS_API_KEY') ||
      $os.getenv('ASAAS_ACCESS_TOKEN') ||
      $os.getenv('ASAAS_TOKEN') ||
      ''
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'

    if (!apiKey) {
      console.warn(
        '[Migration 0104] Chave ASAAS_API_KEY não configurada. Encerrando sem chamadas externas.',
      )
      return
    }

    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-Migration-0104/1.0',
    }

    // Helper inline para envio seguro HTTP
    const getPaymentAsaas = (payId) => {
      try {
        const res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 15,
        })
        if (res && res.json) return res.json
        if (res && res.body) {
          try {
            return JSON.parse(res.body)
          } catch (_) {}
        }
      } catch (e) {
        console.error('[Migration 0104] Erro ao consultar pagamento ' + payId + ':', e)
      }
      return null
    }

    const cancelPaymentAsaas = (payId) => {
      try {
        const res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 15,
        })
        return res ? res.statusCode : 0
      } catch (e) {
        console.error('[Migration 0104] Erro ao cancelar pagamento ' + payId + ':', e)
        return 0
      }
    }

    const createPaymentAsaas = (payload) => {
      try {
        const res = $http.send({
          url: asaasBaseUrl + '/v3/payments',
          method: 'POST',
          headers: asaasHeaders,
          body: JSON.stringify(payload),
          timeout: 20,
        })
        if (res && res.json) return res.json
        if (res && res.body) {
          try {
            return JSON.parse(res.body)
          } catch (_) {}
        }
      } catch (e) {
        console.error('[Migration 0104] Erro ao criar pagamento agrupado:', e)
      }
      return null
    }

    // 1. Identificar no Asaas cobranças agrupadas geradas em 2026-10-29.
    // Primeiro, checamos via listagem de pagamentos com dateCreated=2026-10-29
    // E também checamos explicitamente os pagamentos vinculados localmente em payments.asaas_grouped_payment_id.
    const candidateGroupedIds = []

    // 1.1 Coletar a partir da API do Asaas (dateCreated=2026-10-29)
    try {
      let offset = 0
      const limit = 50
      let hasMore = true
      let pages = 0

      while (hasMore && pages < 5) {
        pages++
        const listUrl =
          asaasBaseUrl + '/v3/payments?dateCreated=2026-10-29&offset=' + offset + '&limit=' + limit

        const listRes = $http.send({
          url: listUrl,
          method: 'GET',
          headers: asaasHeaders,
          timeout: 15,
        })

        let listData = null
        if (listRes && listRes.json && Array.isArray(listRes.json.data)) {
          listData = listRes.json.data
        } else if (listRes && listRes.body) {
          try {
            const parsed = JSON.parse(listRes.body)
            if (parsed && Array.isArray(parsed.data)) listData = parsed.data
          } catch (_) {}
        }

        if (listData && listData.length > 0) {
          for (let i = 0; i < listData.length; i++) {
            const item = listData[i]
            if (!item || !item.id) continue
            const desc = item.description || ''
            // Filtrar apenas cobranças agrupadas: descrição "Mensalidade Associativa referente aos meses ..."
            if (desc.indexOf('Mensalidade Associativa referente aos meses') !== -1) {
              if (candidateGroupedIds.indexOf(item.id) === -1) {
                candidateGroupedIds.push(item.id)
              }
            }
          }
          if (listData.length === limit) {
            offset += limit
          } else {
            hasMore = false
          }
        } else {
          hasMore = false
        }
      }
    } catch (listErr) {
      console.warn(
        '[Migration 0104] Erro na listagem de pagamentos por dateCreated no Asaas:',
        listErr,
      )
    }

    // 1.2 Coletar também dos registros locais em payments com asaas_grouped_payment_id
    try {
      const localGrouped = app.findRecordsByFilter(
        'payments',
        "asaas_grouped_payment_id != ''",
        '-created',
        100,
        0,
      )
      for (let lg = 0; lg < localGrouped.length; lg++) {
        const gid = localGrouped[lg].getString('asaas_grouped_payment_id')
        if (gid && candidateGroupedIds.indexOf(gid) === -1) {
          candidateGroupedIds.push(gid)
        }
      }
    } catch (localErr) {
      console.warn(
        '[Migration 0104] Erro ao consultar payments locais com asaas_grouped_payment_id:',
        localErr,
      )
    }

    console.log(
      '[Migration 0104] Total de IDs candidatos a cobrança agrupada para verificação:',
      candidateGroupedIds.length,
      JSON.stringify(candidateGroupedIds),
    )

    let totalCanceledAndReissued = 0
    let totalIgnoredPaidOrCanceled = 0
    let totalAlreadyCorrect = 0

    for (let c = 0; c < candidateGroupedIds.length; c++) {
      const oldAsaasId = candidateGroupedIds[c]
      const payData = getPaymentAsaas(oldAsaasId)

      if (!payData || !payData.id) {
        console.warn('[Migration 0104] Cobrança Asaas ' + oldAsaasId + ' não retornou dados.')
        continue
      }

      const status = String(payData.status || '')
        .toUpperCase()
        .trim()
      const dueDate = String(payData.dueDate || '').trim()
      const dateCreated = String(payData.dateCreated || '').trim()
      const desc = String(payData.description || '').trim()
      const customerId = String(payData.customer || '').trim()
      const billingType = String(payData.billingType || 'BOLETO')
        .toUpperCase()
        .trim()
      const value =
        payData.value !== undefined && payData.value !== null ? parseFloat(payData.value) : 0
      const extRef = String(payData.externalReference || '').trim()

      // Buscar associado local vinculado a essa cobrança agrupada para log detalhado
      let memberNome = 'NÃO IDENTIFICADO'
      let memberCpf = 'N/D'
      try {
        const relatedRecords = app.findRecordsByFilter(
          'payments',
          "asaas_grouped_payment_id = '" + oldAsaasId + "'",
          '-created',
          5,
          0,
        )
        if (relatedRecords && relatedRecords.length > 0) {
          memberNome = relatedRecords[0].getString('nome') || memberNome
          memberCpf = relatedRecords[0].getString('cpf') || memberCpf
        }
      } catch (_) {}

      // Se não for cobrança agrupada (descrição "Mensalidade Associativa referente aos meses ..."), pular!
      // NÃO mexer em cobranças de nova adesão nem em mensalidades mensais não agrupadas.
      if (desc.indexOf('Mensalidade Associativa referente aos meses') === -1) {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): ignorado — não é cobrança agrupada (descrição: "' +
            desc +
            '").',
        )
        continue
      }

      // Se dueDate já for 2026-11-10, está correta (idempotência!)
      if (dueDate === '2026-11-10') {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): já vence em 2026-11-10 (dueDate correto). Nenhuma ação necessária.',
        )
        totalAlreadyCorrect++
        continue
      }

      // Se status foi pago (RECEIVED / CONFIRMED / RECEIVED_IN_CASH), NÃO mexer!
      if (status === 'RECEIVED' || status === 'CONFIRMED' || status === 'RECEIVED_IN_CASH') {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): pago — ignorado (status: ' +
            status +
            ').',
        )
        totalIgnoredPaidOrCanceled++
        continue
      }

      // Se status já está cancelado, ignorar
      if (status === 'CANCELED' || status === 'CANCELLED') {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): já cancelado no Asaas — ignorado.',
        )
        totalIgnoredPaidOrCanceled++
        continue
      }

      // Verificar se é do lote de 29/10 ou com dueDate 2026-11-03
      // A instrução especifica: "identificar no Asaas as cobranças do lote de 29/10 (dateCreated 2026-10-29, status PENDING, dueDate 2026-11-03)"
      if (status !== 'PENDING') {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): status não é PENDING (' +
            status +
            ') — ignorado.',
        )
        continue
      }

      // Deve ser dueDate 2026-11-03 (regra antiga de +3 dias do dia 29/10/2026)
      if (dueDate !== '2026-11-03') {
        console.log(
          '[Migration 0104] ' +
            oldAsaasId +
            ' (' +
            memberNome +
            ' / CPF ' +
            memberCpf +
            '): dueDate é ' +
            dueDate +
            ' (diferente de 2026-11-03) — ignorado.',
        )
        continue
      }

      console.log(
        '[Migration 0104] AÇÃO: Cobrança agrupada detectada para reemissão:',
        'ID Antigo:',
        oldAsaasId,
        'Associado:',
        memberNome,
        'CPF:',
        memberCpf,
        'Valor R$:',
        value,
        'Vencimento atual:',
        dueDate,
        'dateCreated:',
        dateCreated,
      )

      // 2. Ação:
      // a) Cancelar no Asaas a cobrança antiga com dueDate 03/11
      const cancelStatus = cancelPaymentAsaas(oldAsaasId)
      console.log(
        '[Migration 0104] Cancelamento no Asaas de ' + oldAsaasId + ': HTTP status ' + cancelStatus,
      )

      // b) Criar nova cobrança no Asaas com MESMO customer, MESMO valor, MESMA descrição, billingType e dueDate 2026-11-10
      const newPayload = {
        customer: customerId,
        billingType: billingType || 'BOLETO',
        value: value,
        dueDate: '2026-11-10',
        description: desc,
        externalReference: extRef || undefined,
      }

      const createdRes = createPaymentAsaas(newPayload)
      if (!createdRes || !createdRes.id) {
        console.error(
          '[Migration 0104] FALHA ao criar nova cobrança agrupada para ' +
            memberNome +
            ' (CPF ' +
            memberCpf +
            ') no Asaas!',
          JSON.stringify(createdRes),
        )
        continue
      }

      const newAsaasId = createdRes.id
      console.log(
        '[Migration 0104] SUCESSO: Nova cobrança agrupada criada:',
        'ID Novo:',
        newAsaasId,
        'ID Antigo cancelado:',
        oldAsaasId,
        'Associado:',
        memberNome,
        'CPF:',
        memberCpf,
        'Novo vencimento: 2026-11-10',
        'Valor R$:',
        value,
      )

      // c) Atualizar nos lançamentos locais da coleção payments
      try {
        const localMatches = app.findRecordsByFilter(
          'payments',
          "asaas_grouped_payment_id = '" + oldAsaasId + "'",
          '-created',
          50,
          0,
        )

        for (let lm = 0; lm < localMatches.length; lm++) {
          const rec = localMatches[lm]
          rec.set('asaas_grouped_payment_id', newAsaasId)
          rec.set('asaas_canceled_payment_id', oldAsaasId)

          let currentObs = rec.getString('observacao') || ''
          const fixObs =
            'Cobrança agrupada reemitida para vencimento 10/11/2026: ' +
            newAsaasId +
            ' (anterior ' +
            oldAsaasId +
            ' com vencimento 03/11/2026 cancelada)'

          if (currentObs.indexOf(newAsaasId) === -1) {
            rec.set('observacao', currentObs ? currentObs + ' | ' + fixObs : fixObs)
          }

          app.save(rec)
          console.log(
            '[Migration 0104] Lançamento local payments (' +
              rec.id +
              ', ' +
              rec.getString('mes_referencia') +
              ') atualizado para agrupada ' +
              newAsaasId,
          )
        }
      } catch (dbErr) {
        console.error(
          '[Migration 0104] Erro ao atualizar lançamentos locais para ' + memberNome + ':',
          dbErr,
        )
      }

      totalCanceledAndReissued++
    }

    console.log(
      '[Migration 0104] Resumo da execução:',
      'Total reemitidas (vencimento 10/11/2026):',
      totalCanceledAndReissued,
      'Total já corretas:',
      totalAlreadyCorrect,
      'Total pagas/já canceladas ignoradas:',
      totalIgnoredPaidOrCanceled,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

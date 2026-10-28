migrate(
  (app) => {
    // 0069_reprocessar_unmatched_asaas_com_descricao.js
    // Executa one-shot o reprocessamento da fila de pagamentos não conciliados do Asaas (unmatched_asaas_payments)
    // gerados a partir de 26/10/2026 com a nova regra de extração de competência por descrição e fallback.
    //
    // Casos esperados:
    // - Ronaldo Quadrado CPF 10942954858: sai da fila, concilia competência correta
    // - Fabiano Rapini CPF 29088173818: 2 cobranças (2026-09 e 2026-10), saem da fila conciliadas
    // - Elaine dos Santos Vellei CPF 01160624879: sai da fila, concilia competência correta
    // - Odette Pereira Barreto CPF 01160627894: sai da fila, concilia
    // - Lesite de Mota Daros CPF 00357675886: sai da fila, concilia
    // - CPFs sem cadastro na base: PERMANECEM pendentes por motivo de cadastro:
    //   * Nathalia Passos de Sousa (41978888805)
    //   * Marina Guedes Brazelino (06019407845)
    //   * Jaqueline Missio Martins (45674771898)

    console.log('[Migration 0069] Iniciando reprocessamento da fila unmatched_asaas_payments...')

    const MESES_MAP_PT = {
      janeiro: 1,
      jan: 1,
      fevereiro: 2,
      fev: 2,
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

    // Buscar registros pendentes gerados a partir de 26/10/2026
    const queueRecords = app.findRecordsByFilter(
      'unmatched_asaas_payments',
      "status = 'pendente' && created >= '2026-10-26 00:00:00.000Z'",
      '-created',
      500,
      0,
    )

    console.log(
      '[Migration 0069] Total de registros pendentes encontrados na fila recente: ' +
        queueRecords.length,
    )

    let totalPendentes = queueRecords.length
    let conciliadosCount = 0
    let mantidosPendentes = 0

    for (let i = 0; i < queueRecords.length; i++) {
      const qRec = queueRecords[i]
      const rawPayloadStr = qRec.getString('raw_payload')
      let rawPayload = null
      try {
        rawPayload = rawPayloadStr ? JSON.parse(rawPayloadStr) : {}
      } catch (_) {
        rawPayload = {}
      }

      // Extrair ou preencher description se ausente
      let desc = qRec.getString('description') || ''
      if (!desc && rawPayload) {
        desc =
          rawPayload.description || (rawPayload.payment && rawPayload.payment.description) || ''
        if (desc) {
          qRec.set('description', String(desc).trim())
        }
      }

      const cpf = (qRec.getString('customer_cpf') || '').replace(/\D/g, '').trim()
      const asaasPaymentId = qRec.getString('asaas_payment_id') || ''
      const paidValue = qRec.getFloat('valor') || 0
      const paymentDate = qRec.getString('payment_date') || new Date().toISOString()
      const dueDate = qRec.getString('due_date') || ''

      // Localizar associado por CPF
      let memberRec = null
      if (cpf) {
        try {
          memberRec = app.findFirstRecordByData('members', 'cpf', cpf)
        } catch (_) {
          try {
            const mList = app.findRecordsByFilter(
              'members',
              "cpf = '" + cpf + "' || cpf ~ '" + cpf + "'",
              '-created',
              1,
              0,
            )
            if (mList && mList.length > 0) memberRec = mList[0]
          } catch (_) {}
        }
      }

      // Se não possui associado cadastrado, manter pendente por motivo de cadastro
      if (!memberRec) {
        mantidosPendentes++
        qRec.set(
          'motivo',
          'Cliente Asaas com CPF ' +
            (cpf || 'não informado') +
            ' não foi encontrado na base de membros da SACCAMPEC (cadastro pendente).',
        )
        app.save(qRec)
        console.log(
          '[Migration 0069] Registro ' +
            qRec.id +
            ' mantido pendente (sem membro): CPF=' +
            cpf +
            ' Nome=' +
            qRec.getString('customer_name'),
        )
        continue
      }

      // Se temos o associado, atualizar member_candidato
      qRec.set('member_candidato', memberRec.id)

      // Extrair competência da descrição ou por fallback da data de vencimento/pagamento
      const dateForFallback = dueDate || paymentDate || new Date().toISOString()
      const parsedDesc = parseCompetenciaFromDesc(desc, dateForFallback)

      let targetYearMonth = ''
      let isFromDescription = false

      if (parsedDesc && parsedDesc.yearMonth) {
        targetYearMonth = parsedDesc.yearMonth
        isFromDescription = true
      } else {
        try {
          const d = new Date(dateForFallback)
          const y = d.getUTCFullYear()
          const m = String(d.getUTCMonth() + 1).padStart(2, '0')
          targetYearMonth = y + '-' + m
        } catch (_) {}
      }

      if (!targetYearMonth) {
        mantidosPendentes++
        app.save(qRec)
        console.log(
          '[Migration 0069] Registro ' +
            qRec.id +
            ' mantido pendente: sem competência identificável',
        )
        continue
      }

      // Buscar mensalidade existente para esta competência
      let matchedPayment = null
      try {
        const payFilter =
          "(member = '" +
          memberRec.id +
          "'" +
          (cpf ? " || cpf = '" + cpf + "'" : '') +
          ") && mes_referencia ~ '" +
          targetYearMonth +
          "'"
        const pList = app.findRecordsByFilter('payments', payFilter, '-created', 5, 0)
        if (pList && pList.length > 0) {
          for (let pIdx = 0; pIdx < pList.length; pIdx++) {
            const st = pList[pIdx].getString('status')
            if (st === 'pendente' || st === 'atrasado') {
              matchedPayment = pList[pIdx]
              break
            }
          }
          if (!matchedPayment) {
            matchedPayment = pList[0]
          }
        }
      } catch (err) {
        console.warn('[Migration 0069] Erro ao buscar mensalidade existente:', err)
      }

      // Se não existe mensalidade e temos competência, criar lançamento
      if (!matchedPayment) {
        try {
          const paymentsCol = app.findCollectionByNameOrId('payments')
          matchedPayment = new Record(paymentsCol)
          matchedPayment.set('member', memberRec.id)
          matchedPayment.set('mes_referencia', targetYearMonth + '-01 00:00:00.000Z')
          const memVal = memberRec.getFloat('valormensal') || 105.0
          matchedPayment.set('valor', paidValue > 0 ? paidValue : memVal)
          matchedPayment.set('desconto', 0)
          matchedPayment.set('status', 'pendente')
          matchedPayment.set('forma_cobranca', 'boleto')
          matchedPayment.set('origem', 'asaas')
          matchedPayment.set('cpf', memberRec.getString('cpf') || cpf)
          matchedPayment.set('nome', memberRec.getString('nome'))
          matchedPayment.set(
            'observacao',
            'Gerada automaticamente pelo reprocessamento da fila Asaas (descrição: ' +
              (desc || 'competência ' + targetYearMonth) +
              ')',
          )
          app.save(matchedPayment)
          console.log(
            '[Migration 0069] Mensalidade criada: ' +
              matchedPayment.id +
              ' para ' +
              memberRec.getString('nome') +
              ' comp=' +
              targetYearMonth,
          )
        } catch (crErr) {
          console.error('[Migration 0069] Erro ao criar mensalidade:', crErr)
        }
      }

      if (!matchedPayment) {
        mantidosPendentes++
        app.save(qRec)
        continue
      }

      // Baixa da mensalidade (ou preservação de idempotência se já paga)
      if (matchedPayment.getString('status') === 'pago') {
        if (!matchedPayment.getString('asaas_payment_id') && asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
          try {
            app.save(matchedPayment)
          } catch (_) {}
        }
      } else {
        matchedPayment.set('status', 'pago')
        matchedPayment.set('data_pagamento', paymentDate)
        matchedPayment.set('forma_cobranca', 'boleto')
        matchedPayment.set('origem', 'asaas')
        matchedPayment.set('valor_total_pago', paidValue)
        if (asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
        }
        matchedPayment.set(
          'observacao',
          'Baixa automática via reprocessamento Asaas (descrição: ' +
            (desc || 'competência ' + targetYearMonth) +
            ') por Sistema (Migração 0069)',
        )
        try {
          app.save(matchedPayment)
        } catch (savePayErr) {
          console.error('[Migration 0069] Erro ao salvar baixa:', savePayErr)
        }
      }

      // Atualizar o registro da fila para 'conciliado'
      qRec.set('status', 'conciliado')
      qRec.set('payment_conciliado', matchedPayment.id)
      qRec.set(
        'conciliado_por',
        'Reprocessador Asaas (Competência ' +
          targetYearMonth +
          (isFromDescription ? ' via descrição' : ' via data') +
          ')',
      )
      qRec.set('data_conciliacao', new Date().toISOString())
      app.save(qRec)
      conciliadosCount++

      console.log(
        '[Migration 0069] Conciliado com sucesso! ' +
          memberRec.getString('nome') +
          ' (CPF: ' +
          cpf +
          ') -> Comp: ' +
          targetYearMonth +
          ' (Payment ID: ' +
          matchedPayment.id +
          ')',
      )
    }

    console.log(
      '[Migration 0069] Reprocessamento finalizado: Total processados=' +
        totalPendentes +
        ' Conciliados=' +
        conciliadosCount +
        ' Mantidos pendentes=' +
        mantidosPendentes,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

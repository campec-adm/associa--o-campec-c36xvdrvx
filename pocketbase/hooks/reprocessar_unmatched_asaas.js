// pocketbase/hooks/reprocessar_unmatched_asaas.js
// Endpoint administrativo para reprocessar a fila unmatched_asaas_payments com as novas regras
// de extração de competência por descrição e criação automática de competência não lançada.

routerAdd(
  'POST',
  '/backend/v1/asaas/unmatched/reprocessar',
  (e) => {
    let operatorName = 'Sistema (Reprocessamento)'
    try {
      const authRec = e.auth
      if (authRec) {
        operatorName = authRec.getString('name') || authRec.getString('email') || operatorName
      }
    } catch (_) {}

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

    // Buscar todos os registros pendentes na fila
    const queueRecords = $app.findRecordsByFilter(
      'unmatched_asaas_payments',
      "status = 'pendente' && created >= '2026-10-26 00:00:00.000Z'",
      '-created',
      500,
      0,
    )

    let totalPendentes = queueRecords.length
    let conciliadosAuto = 0
    let continuamPendentes = 0
    const detalhes = []

    for (let i = 0; i < queueRecords.length; i++) {
      const qRec = queueRecords[i]
      const rawPayloadStr = qRec.getString('raw_payload')
      let rawPayload = null
      try {
        rawPayload = rawPayloadStr ? JSON.parse(rawPayloadStr) : {}
      } catch (_) {
        rawPayload = {}
      }

      // Extrair ou atualizar description no qRec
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
          memberRec = $app.findFirstRecordByData('members', 'cpf', cpf)
        } catch (_) {
          try {
            const mList = $app.findRecordsByFilter(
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
        continuamPendentes++
        qRec.set(
          'motivo',
          'Cliente Asaas com CPF ' +
            (cpf || 'não informado') +
            ' não foi encontrado na base de membros da SACCAMPEC (cadastro pendente).',
        )
        $app.save(qRec)
        detalhes.push({
          id: qRec.id,
          cpf: cpf,
          cliente: qRec.getString('customer_name'),
          status: 'pendente_sem_membro',
        })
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
        continuamPendentes++
        $app.save(qRec)
        detalhes.push({
          id: qRec.id,
          cpf: cpf,
          cliente: memberRec.getString('nome'),
          status: 'pendente_sem_competencia',
        })
        continue
      }

      // Buscar mensalidade existente para esta competência (por member ID ou CPF)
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
        const pList = $app.findRecordsByFilter('payments', payFilter, '-created', 5, 0)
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
        console.warn('[Reprocessar] Erro ao buscar mensalidade existente:', err)
      }

      // Se não existe mensalidade e temos competência (especialmente da descrição),
      // criar lançamento da competência com o valor do associado
      if (!matchedPayment) {
        try {
          const paymentsCol = $app.findCollectionByNameOrId('payments')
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
          $app.save(matchedPayment)
        } catch (crErr) {
          console.error('[Reprocessar] Erro ao criar mensalidade:', crErr)
        }
      }

      if (!matchedPayment) {
        continuamPendentes++
        $app.save(qRec)
        continue
      }

      // Se a mensalidade já estava com status 'pago', apenas amarrar a conciliação (idempotência)
      if (matchedPayment.getString('status') === 'pago') {
        if (!matchedPayment.getString('asaas_payment_id') && asaasPaymentId) {
          matchedPayment.set('asaas_payment_id', asaasPaymentId)
          try {
            $app.save(matchedPayment)
          } catch (_) {}
        }
      } else {
        // Baixar a mensalidade com os dados do pagamento Asaas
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
            ') por ' +
            operatorName,
        )
        try {
          $app.save(matchedPayment)
        } catch (savePayErr) {
          console.error('[Reprocessar] Erro ao salvar baixa:', savePayErr)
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
      $app.save(qRec)
      conciliadosAuto++

      detalhes.push({
        id: qRec.id,
        cpf: cpf,
        associado: memberRec.getString('nome'),
        competencia: targetYearMonth,
        metodo: isFromDescription ? 'descricao' : 'data',
        descricao: desc,
        status: 'conciliado',
      })
    }

    return e.json(200, {
      success: true,
      total_processados: totalPendentes,
      conciliados_automaticamente: conciliadosAuto,
      continuam_pendentes: continuamPendentes,
      detalhes: detalhes,
    })
  },
  $apis.requireAuth(),
)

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
      "status = 'pendente'",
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
      const customerName = qRec.getString('customer_name') || ''
      const asaasPaymentId = qRec.getString('asaas_payment_id') || ''
      const paidValue = qRec.getFloat('valor') || 0
      const paymentDate = qRec.getString('payment_date') || new Date().toISOString()
      const dueDate = qRec.getString('due_date') || ''
      const billingType = qRec.getString('billing_type') || 'Boleto'
      const rawEvent = (
        qRec.getString('event') ||
        (rawPayload && rawPayload.event) ||
        'RECEIVED'
      ).toUpperCase()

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

      // Se não possui associado cadastrado, manter pendente por motivo de cadastro (CASO 2: Jeronimo, Clara Lucia, etc)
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
          cliente: customerName,
          status: 'pendente_sem_membro',
        })
        continue
      }

      // Se temos o associado, atualizar member_candidato
      qRec.set('member_candidato', memberRec.id)

      // Verificar exceções manuais específicas (Jeronimo, Clara Lucia)
      const rawCustUpper = (customerName || '').toUpperCase()
      const isManualException =
        rawCustUpper.indexOf('JERONIMO') >= 0 ||
        rawCustUpper.indexOf('CLARA LUCIA') >= 0 ||
        cpf === '74181092887' ||
        cpf === '95473890849'

      const memberValorMensal = memberRec.getFloat('valormensal') || 105.0

      // Buscar mensalidades em aberto do associado
      let openPayments = []
      try {
        openPayments = $app.findRecordsByFilter(
          'payments',
          "member = '" + memberRec.id + "' && (status = 'pendente' || status = 'atrasado')",
          'mes_referencia',
          50,
          0,
        )
      } catch (_) {}

      // AUTO-BAIXA CASO CLARO (Regra 1): associado identificado pelo CPF, SEM nenhuma pendência em aberto,
      // pagamento confirmado/recebido e valor compatível (com tolerância R$ 5,00)
      if (openPayments.length === 0) {
        const isPaidStatus =
          rawEvent.indexOf('RECEIVED') >= 0 ||
          rawEvent.indexOf('CONFIRMED') >= 0 ||
          qRec.getString('status') === 'pendente'

        const isCompatibleSingle = paidValue > 0 && Math.abs(paidValue - memberValorMensal) <= 5.0
        const isCompatibleMulti =
          paidValue > 0 &&
          memberValorMensal > 0 &&
          paidValue >= memberValorMensal * 1.5 &&
          Math.abs(paidValue - Math.round(paidValue / memberValorMensal) * memberValorMensal) <= 5.0
        const isValorCompativel = isCompatibleSingle || isCompatibleMulti

        // Determinar a competência do mês da due_date do boleto
        let dueYearMonth = ''
        if (dueDate) {
          const dMatch = String(dueDate).match(/^(\d{4})-(\d{2})/)
          if (dMatch) dueYearMonth = dMatch[1] + '-' + dMatch[2]
        }

        // Checar se já existe a competência da due_date no sistema para este associado
        let dueCompPayment = null
        if (dueYearMonth) {
          try {
            const dueList = $app.findRecordsByFilter(
              'payments',
              "member = '" + memberRec.id + "' && mes_referencia ~ '" + dueYearMonth + "'",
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
            newPaidPay.set('member', memberRec.id)
            newPaidPay.set('mes_referencia', dueYearMonth + '-01 00:00:00.000Z')
            newPaidPay.set('valor', memberValorMensal)
            newPaidPay.set('desconto', 0)
            newPaidPay.set('status', 'pago')
            newPaidPay.set('forma_cobranca', 'boleto')
            newPaidPay.set('origem', 'asaas')
            newPaidPay.set('data_pagamento', paymentDate)
            newPaidPay.set('cpf', memberRec.getString('cpf') || cpf)
            newPaidPay.set('nome', memberRec.getString('nome') || customerName)
            newPaidPay.set('juros_multa', 0)
            newPaidPay.set('valor_total_pago', paidValue)
            newPaidPay.set(
              'observacao',
              'boleto pago antecipadamente — competência criada pela conciliação',
            )
            if (asaasPaymentId) newPaidPay.set('asaas_payment_id', asaasPaymentId)
            $app.save(newPaidPay)

            qRec.set('status', 'conciliado')
            qRec.set('motivo', 'boleto pago antecipadamente — competência criada pela conciliação')
            qRec.set('payment_conciliado', newPaidPay.id)
            qRec.set('conciliado_por', 'Reprocessador Asaas (Auto: competência antecipada criada)')
            qRec.set('data_conciliacao', new Date().toISOString())
            $app.save(qRec)
            conciliadosAuto++

            detalhes.push({
              id: qRec.id,
              cpf: cpf,
              associado: memberRec.getString('nome'),
              competencia: dueYearMonth,
              status: 'conciliado_antecipado',
              paymentId: newPaidPay.id,
            })
            continue
          } catch (crAntecipErr) {
            console.error('[Reprocessar] Erro ao criar competência antecipada:', crAntecipErr)
          }
        }

        // CASO CLARO EXISTENTE: Se a competência já existe ou não temos due_date futura
        if (!isManualException && isValorCompativel && isPaidStatus) {
          // Localizar o lançamento pago correspondente (da due_date ou mais recente)
          let targetPaid =
            dueCompPayment && dueCompPayment.getString('status') === 'pago' ? dueCompPayment : null
          if (!targetPaid) {
            try {
              const recentPaidList = $app.findRecordsByFilter(
                'payments',
                "member = '" + memberRec.id + "' && status = 'pago'",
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
            // Anotar no lançamento pago SEM alterar valor e SEM criar novo lançamento
            let dtPagtoFmt = ''
            if (paymentDate) {
              const dMatch = String(paymentDate).match(/^(\d{4})-(\d{2})-(\d{2})/)
              if (dMatch) dtPagtoFmt = dMatch[3] + '/' + dMatch[2] + '/' + dMatch[1]
            }
            const anotacaoTexto =
              'Conciliado — sem débito em aberto: recebido Asaas ' +
              asaasPaymentId +
              ' (' +
              billingType +
              ') R$ ' +
              paidValue.toFixed(2).replace('.', ',') +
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
            try {
              $app.save(targetPaid)
            } catch (_) {}

            qRec.set('status', 'conciliado')
            qRec.set('motivo', 'conciliado — sem débito em aberto')
            qRec.set('payment_conciliado', targetPaid.id)
            qRec.set('conciliado_por', 'Reprocessador Asaas (Auto: sem débito em aberto)')
            qRec.set('data_conciliacao', new Date().toISOString())
            $app.save(qRec)
            conciliadosAuto++

            detalhes.push({
              id: qRec.id,
              cpf: cpf,
              associado: memberRec.getString('nome'),
              status: 'conciliado_sem_debito',
              motivo: 'conciliado — sem débito em aberto',
            })
            continue
          }
        }

        // Se for exceção manual (Jeronimo, Clara Lucia) ou valor divergente, mantém manual
        continuamPendentes++
        if (isManualException) {
          qRec.set(
            'motivo',
            'Pagamento requer conferência manual de cadastro / conciliação para ' +
              (customerName || cpf) +
              '.',
          )
        } else if (!isValorCompativel) {
          qRec.set(
            'motivo',
            'Valor pago R$ ' +
              paidValue.toFixed(2).replace('.', ',') +
              ' diverge da mensalidade cadastrada (R$ ' +
              memberValorMensal.toFixed(2).replace('.', ',') +
              ') e não possui pendências em aberto.',
          )
        }
        $app.save(qRec)
        detalhes.push({
          id: qRec.id,
          cpf: cpf,
          cliente: customerName,
          status: 'pendente_manual',
        })
        continue
      }

      // Se chegou aqui, o associado TEM pendências em aberto (openPayments.length > 0)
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

      // Buscar mensalidade em aberto para a competência indicada ou pegar a mais antiga
      let matchedPayment = null
      if (targetYearMonth) {
        for (let opI = 0; opI < openPayments.length; opI++) {
          if (openPayments[opI].getString('mes_referencia').indexOf(targetYearMonth) >= 0) {
            matchedPayment = openPayments[opI]
            break
          }
        }
      }
      if (!matchedPayment && openPayments.length > 0) {
        matchedPayment = openPayments[0]
      }

      if (!matchedPayment) {
        continuamPendentes++
        $app.save(qRec)
        continue
      }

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
        'Baixa automática via reprocessamento Asaas por ' + operatorName,
      )
      try {
        $app.save(matchedPayment)
      } catch (savePayErr) {
        console.error('[Reprocessar] Erro ao salvar baixa:', savePayErr)
      }

      // Atualizar o registro da fila para 'conciliado'
      qRec.set('status', 'conciliado')
      qRec.set('payment_conciliado', matchedPayment.id)
      qRec.set(
        'conciliado_por',
        'Reprocessador Asaas (' +
          matchedPayment.getString('mes_referencia').substring(0, 7) +
          (isFromDescription ? ' via descrição' : '') +
          ')',
      )
      qRec.set('data_conciliacao', new Date().toISOString())
      $app.save(qRec)
      conciliadosAuto++

      detalhes.push({
        id: qRec.id,
        cpf: cpf,
        associado: memberRec.getString('nome'),
        competencia: matchedPayment.getString('mes_referencia').substring(0, 7),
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

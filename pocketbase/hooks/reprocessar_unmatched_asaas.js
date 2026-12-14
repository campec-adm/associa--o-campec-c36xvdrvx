/// <reference path="../pb_data/types.d.ts" />

/**
 * Endpoint de reprocessamento da fila unmatched_asaas_payments.
 *
 * Regra de escopo PocketBase JSVM (goja): declarações de nível-topo NÃO são visíveis
 * dentro de callbacks do pool de VM separado, e require() de módulo local DENTRO de
 * rota lança GoError "Invalid module" (comprovado em runtime — chamadas de 14/12/2026
 * 01:09, 01:12 e 01:14 nos logs; limitação já documentada no projeto e respeitada
 * pelo padrão do asaas_reprocessamento_boot.js). Portanto TODA a lógica fica INLINE
 * no corpo do callback: reprocessarFilaUnmatched + asaasLimpezaEstoquePre0314 +
 * autoConciliaSemMensalidade + parse da competência, todos como funções declaradas
 * dentro do callback (nenhum require, nenhum símbolo externo, zero mudança de regras).
 *
 * POST /backend/v1/asaas/unmatched/reprocessar
 *   body: { operator: "nome" }   (opcional)
 *   → { success, total_processados, conciliados_automaticamente, continuam_pendentes, detalhes }
 */
routerAdd(
  'POST',
  '/backend/v1/asaas/unmatched/reprocessar',
  (e) => {
    const operator = (() => {
      try {
        const info = e.requestInfo()
        const b = info && info.body
        return (b && b.operator) || null
      } catch (_) {
        return null
      }
    })()

    // ===== Helpers INLINE (escopo do callback — pool de VM separado) =====

    function asaasLimpezaEstoquePre0314(appLoc, qRec, memberRec, ctx) {
      const resVazio = { acao: 'skip', paymentId: '', competencia: '', motivo: '' }
      try {
        const paidValue = ctx.paidValue || 0
        const asaasPaymentId = ctx.asaasPaymentId || ''
        const paymentDate = ctx.paymentDate || new Date().toISOString()
        const dueDate = ctx.dueDate || ''
        const operatorName = ctx.operatorName || 'Sistema'

        let compLocal = ''
        if (dueDate) {
          const mLocal = String(dueDate).match(/^(\d{4})-(\d{2})/)
          if (mLocal) compLocal = mLocal[1] + '-' + mLocal[2]
        }

        // Quanto deste asaas_payment_id já foi creditado em lançamentos pagos do associado
        let soma = 0
        let primeiro = null
        if (asaasPaymentId) {
          const jaPagos = appLoc.findRecordsByFilter(
            'payments',
            "member = '" +
              memberRec.id +
              "' && asaas_payment_id = '" +
              asaasPaymentId +
              "' && status = 'pago'",
            'mes_referencia',
            20,
            0,
          )
          for (let j = 0; j < jaPagos.length; j++) {
            const vt = jaPagos[j].getFloat('valor_total_pago') || jaPagos[j].getFloat('valor') || 0
            if (vt > 0) {
              soma += vt
              if (!primeiro) primeiro = jaPagos[j]
            }
          }
        }
        soma = Math.round(soma * 100) / 100
        const remanescente = Math.round((paidValue - soma) * 100) / 100

        // Regra 1: nada sobrou — conciliar com o lançamento que já recebeu o crédito
        if (remanescente <= 0.01 && primeiro) {
          qRec.set('status', 'conciliado')
          qRec.set(
            'motivo',
            'Conciliado automático (limpeza pré-0.0.314): valor já creditado no lançamento ' +
              primeiro.id +
              ' (competência ' +
              (primeiro.getString('mes_referencia') || '').substring(0, 7) +
              '); sem saldo remanescente.',
          )
          qRec.set('payment_conciliado', primeiro.id)
          qRec.set('conciliado_por', 'Limpeza automática estoque pré-0.0.314')
          qRec.set('data_conciliacao', new Date().toISOString())
          appLoc.save(qRec)
          return {
            acao: 'conciliado',
            paymentId: primeiro.id,
            competencia: (primeiro.getString('mes_referencia') || '').substring(0, 7),
            motivo: 'valor já creditado anteriormente',
          }
        }

        if (!compLocal || remanescente <= 0.01) return resVazio

        const compList = appLoc.findRecordsByFilter(
          'payments',
          "member = '" + memberRec.id + "' && mes_referencia ~ '" + compLocal + "'",
          '-created',
          5,
          0,
        )
        let compAberta = null
        let compPago = null
        for (let c = 0; c < compList.length; c++) {
          const st = compList[c].getString('status')
          if (!compAberta && (st === 'pendente' || st === 'atrasado')) compAberta = compList[c]
          if (!compPago && st === 'pago') compPago = compList[c]
        }

        // Regra 2: competência da due_date em aberto — baixar com o saldo remanescente
        if (compAberta) {
          compAberta.set('status', 'pago')
          compAberta.set('data_pagamento', paymentDate)
          compAberta.set('forma_cobranca', 'boleto')
          compAberta.set('origem', 'asaas')
          compAberta.set('valor_total_pago', compAberta.getFloat('valor') || remanescente)
          if (asaasPaymentId && !compAberta.getString('asaas_payment_id')) {
            compAberta.set('asaas_payment_id', asaasPaymentId)
          }
          compAberta.set(
            'observacao',
            'Baixa da fila de não conciliados (limpeza pré-0.0.314) por ' + operatorName,
          )
          appLoc.save(compAberta)

          // Recalcular o crédito após a baixa para saber se sobrou algo
          let somaDepois = 0
          if (asaasPaymentId) {
            const jaPagosDepois = appLoc.findRecordsByFilter(
              'payments',
              "member = '" +
                memberRec.id +
                "' && asaas_payment_id = '" +
                asaasPaymentId +
                "' && status = 'pago'",
              'mes_referencia',
              20,
              0,
            )
            for (let k = 0; k < jaPagosDepois.length; k++) {
              const vt2 =
                jaPagosDepois[k].getFloat('valor_total_pago') ||
                jaPagosDepois[k].getFloat('valor') ||
                0
              if (vt2 > 0) somaDepois += vt2
            }
          }
          somaDepois = Math.round(somaDepois * 100) / 100
          const remDepois = Math.round((paidValue - somaDepois) * 100) / 100

          if (remDepois <= 0.01 || primeiro) {
            qRec.set('status', 'conciliado')
            qRec.set(
              'motivo',
              'Conciliado automático (limpeza pré-0.0.314): saldo remanescente baixado na competência ' +
                compLocal +
                '.',
            )
            qRec.set('payment_conciliado', compAberta.id)
            qRec.set('conciliado_por', 'Limpeza automática estoque pré-0.0.314')
            qRec.set('data_conciliacao', new Date().toISOString())
            appLoc.save(qRec)
            return {
              acao: 'baixado',
              paymentId: compAberta.id,
              competencia: compLocal,
              motivo: 'saldo remanescente baixado na competência devida',
            }
          }

          // Sobra após a baixa — decisão humana (provável rateio)
          qRec.set(
            'motivo',
            'Saldo remanescente R$ ' +
              remDepois.toFixed(2).replace('.', ',') +
              ' após baixa da competência ' +
              compLocal +
              ' — requer decisão humana (rateio).',
          )
          appLoc.save(qRec)
          return {
            acao: 'manual',
            paymentId: compAberta.id,
            competencia: compLocal,
            motivo: 'saldo remanescente após baixa',
          }
        }

        // Regra 3: competência da due_date já paga e valor casa (tolerância R$ 5,00)
        if (compPago) {
          const valorComp = compPago.getFloat('valor') || 0
          if (valorComp > 0 && Math.abs(remanescente - valorComp) <= 5.0) {
            qRec.set('status', 'conciliado')
            qRec.set(
              'motivo',
              'Conciliado automático (limpeza pré-0.0.314): valor casou com a mensalidade da competência ' +
                compLocal +
                ' (já paga).',
            )
            qRec.set('payment_conciliado', compPago.id)
            qRec.set('conciliado_por', 'Limpeza automática estoque pré-0.0.314')
            qRec.set('data_conciliacao', new Date().toISOString())
            appLoc.save(qRec)
            return {
              acao: 'conciliado',
              paymentId: compPago.id,
              competencia: compLocal,
              motivo: 'valor casou com competência já paga',
            }
          }
        }

        return resVazio
      } catch (err) {
        try {
          console.error('[limpeza-pre0314] erro na regra para registro ' + qRec.id + ':', err)
        } catch (_) {}
        return resVazio
      }
    }

    function autoConciliaSemMensalidade(appLoc, qRec, memberRec, ctx) {
      const resVazio = { acao: 'skip', paymentId: '', competencia: '', motivo: '' }
      try {
        const paidValue = ctx.paidValue || 0
        const asaasPaymentId = ctx.asaasPaymentId || ''
        const paymentDate = ctx.paymentDate || new Date().toISOString()
        const dueDate = ctx.dueDate || ''
        const operatorName = ctx.operatorName || 'Sistema'

        if (paidValue <= 0) return resVazio

        const memberValorMensal = memberRec.getFloat('valormensal') || 0
        if (memberValorMensal <= 0) return resVazio

        // Valor tem de casar com a mensalidade cadastrada (ou múltiplo, p/ cobrança agrupada)
        const isCompatibleSingle = Math.abs(paidValue - memberValorMensal) <= 5.0
        const isCompatibleMulti =
          paidValue >= memberValorMensal * 1.5 &&
          Math.abs(paidValue - Math.round(paidValue / memberValorMensal) * memberValorMensal) <= 5.0
        if (!isCompatibleSingle && !isCompatibleMulti) {
          return { acao: 'manual', paymentId: '', competencia: '', motivo: 'valor_diverge' }
        }

        // Segurança extra: se este asaas_payment_id já foi creditado em algum lançamento
        // pago, é trabalho da limpeza pré-0.0.314 (regra 1) — não cria nada aqui.
        if (asaasPaymentId) {
          try {
            const jaPagos = appLoc.findRecordsByFilter(
              'payments',
              "member = '" +
                memberRec.id +
                "' && asaas_payment_id = '" +
                asaasPaymentId +
                "' && status = 'pago'",
              'mes_referencia',
              1,
              0,
            )
            if (jaPagos && jaPagos.length > 0) return resVazio
          } catch (_) {}
        }

        let compLocal = ''
        if (dueDate) {
          const mLocal = String(dueDate).match(/^(\d{4})-(\d{2})/)
          if (mLocal) compLocal = mLocal[1] + '-' + mLocal[2]
        }
        if (!compLocal) return resVazio

        // Só cria se a competência da due_date NÃO existe (nenhum lançamento) p/ o associado
        const compList = appLoc.findRecordsByFilter(
          'payments',
          "member = '" + memberRec.id + "' && mes_referencia ~ '" + compLocal + "'",
          '-created',
          1,
          0,
        )
        if (compList && compList.length > 0) return resVazio

        const paymentsCol = appLoc.findCollectionByNameOrId('payments')
        const newPaidPay = new Record(paymentsCol)
        newPaidPay.set('member', memberRec.id)
        newPaidPay.set('mes_referencia', compLocal + '-01 00:00:00.000Z')
        newPaidPay.set('valor', memberValorMensal)
        newPaidPay.set('desconto', 0)
        newPaidPay.set('status', 'pago')
        newPaidPay.set('forma_cobranca', 'boleto')
        newPaidPay.set('origem', 'asaas')
        newPaidPay.set('data_pagamento', paymentDate)
        newPaidPay.set('cpf', memberRec.getString('cpf') || ctx.cpf || '')
        newPaidPay.set('nome', memberRec.getString('nome') || ctx.customerName || '')
        newPaidPay.set('juros_multa', 0)
        newPaidPay.set('valor_total_pago', paidValue)
        newPaidPay.set(
          'observacao',
          'Mensalidade criada pela conciliação automática da fila Asaas (sem mensalidade p/ o mês) por ' +
            operatorName,
        )
        if (asaasPaymentId) newPaidPay.set('asaas_payment_id', asaasPaymentId)
        appLoc.save(newPaidPay)

        qRec.set('status', 'conciliado')
        qRec.set(
          'motivo',
          'Conciliado automático: mensalidade da competência ' +
            compLocal +
            ' não existia e foi criada com o valor recebido (R$ ' +
            paidValue.toFixed(2).replace('.', ',') +
            ').',
        )
        qRec.set('payment_conciliado', newPaidPay.id)
        qRec.set('conciliado_por', 'Reprocessador Asaas (Auto: sem mensalidade p/ o mês)')
        qRec.set('data_conciliacao', new Date().toISOString())
        appLoc.save(qRec)

        return {
          acao: 'conciliado',
          paymentId: newPaidPay.id,
          competencia: compLocal,
          motivo: 'competência criada com o valor recebido',
        }
      } catch (err) {
        try {
          console.error('[sem-mensalidade] erro para registro ' + qRec.id + ':', err)
        } catch (_) {}
        return resVazio
      }
    }

    function reprocessarFilaUnmatched(appLoc, operatorName) {
      if (!operatorName) operatorName = 'Sistema (Reprocessamento)'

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
            if (!isNaN(d.getTime())) defaultYear = d.getUTCFullYear()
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
                return { year: y, month: m, yearMonth: y + '-' + String(m).padStart(2, '0') }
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
                return { year: y, month: mNum, yearMonth: y + '-' + String(mNum).padStart(2, '0') }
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
            return { year: y, month: mNum, yearMonth: y + '-' + String(mNum).padStart(2, '0') }
          }
        }

        return null
      }

      // Buscar todos os registros pendentes na fila
      const queueRecords = appLoc.findRecordsByFilter(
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
          if (desc) qRec.set('description', String(desc).trim())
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
            memberRec = appLoc.findFirstRecordByData('members', 'cpf', cpf)
          } catch (_) {
            try {
              const mList = appLoc.findRecordsByFilter(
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
          appLoc.save(qRec)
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

        // LIMPEZA PRÉ-0.0.314: valor já creditado → conciliar sem duplicar baixas.
        const resLimpeza = asaasLimpezaEstoquePre0314(appLoc, qRec, memberRec, {
          paidValue: paidValue,
          asaasPaymentId: asaasPaymentId,
          paymentDate: paymentDate,
          dueDate: dueDate,
          operatorName: operatorName,
        })
        if (resLimpeza.acao === 'conciliado' || resLimpeza.acao === 'baixado') {
          conciliadosAuto++
          detalhes.push({
            id: qRec.id,
            cpf: cpf,
            associado: memberRec.getString('nome'),
            status: resLimpeza.acao === 'baixado' ? 'conciliado_com_baixa' : 'conciliado_creditado',
            competencia: resLimpeza.competencia || '',
            motivo: resLimpeza.motivo || '',
          })
          continue
        }
        if (resLimpeza.acao === 'manual') {
          continuamPendentes++
          detalhes.push({
            id: qRec.id,
            cpf: cpf,
            cliente: customerName,
            status: 'pendente_manual',
            motivo: resLimpeza.motivo || '',
          })
          continue
        }
        // resLimpeza.acao === 'skip' → segue o fluxo abaixo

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
          openPayments = appLoc.findRecordsByFilter(
            'payments',
            "member = '" + memberRec.id + "' && (status = 'pendente' || status = 'atrasado')",
            'mes_referencia',
            50,
            0,
          )
        } catch (_) {}

        // AUTO-CONCILIAÇÃO 'SEM MENSALIDADE P/ O MÊS': associado identificado, SEM pendências
        // em aberto, competência da due_date inexistente e valor compatível → cria o lançamento
        // e concilia (exceto exceções manuais).
        if (!isManualException && openPayments.length === 0) {
          const resSemMens = autoConciliaSemMensalidade(appLoc, qRec, memberRec, {
            paidValue: paidValue,
            asaasPaymentId: asaasPaymentId,
            paymentDate: paymentDate,
            dueDate: dueDate,
            operatorName: operatorName,
            cpf: cpf,
            customerName: customerName,
          })
          if (resSemMens.acao === 'conciliado') {
            conciliadosAuto++
            detalhes.push({
              id: qRec.id,
              cpf: cpf,
              associado: memberRec.getString('nome'),
              competencia: resSemMens.competencia || '',
              status: 'conciliado_sem_mensalidade',
              motivo: resSemMens.motivo || '',
              paymentId: resSemMens.paymentId || '',
            })
            continue
          }
          if (resSemMens.acao === 'manual') {
            // valor divergente da mensalidade — decisão humana
            continuamPendentes++
            qRec.set(
              'motivo',
              'Valor pago R$ ' +
                paidValue.toFixed(2).replace('.', ',') +
                ' diverge da mensalidade cadastrada (R$ ' +
                memberValorMensal.toFixed(2).replace('.', ',') +
                ') e não há lançamento do mês — requer decisão humana.',
            )
            appLoc.save(qRec)
            detalhes.push({
              id: qRec.id,
              cpf: cpf,
              cliente: customerName,
              status: 'pendente_manual',
              motivo: 'valor diverge da mensalidade cadastrada',
            })
            continue
          }
          // 'skip' → segue o fluxo clássico
        }

        // Regras clássicas — sem pendências em aberto:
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
            Math.abs(paidValue - Math.round(paidValue / memberValorMensal) * memberValorMensal) <=
              5.0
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
              const dueList = appLoc.findRecordsByFilter(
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

          // CASO CLARO EXISTENTE: Se a competência já existe ou não temos due_date futura
          if (!isManualException && isValorCompativel && isPaidStatus) {
            // Localizar o lançamento pago correspondente (da due_date ou mais recente)
            let targetPaid =
              dueCompPayment && dueCompPayment.getString('status') === 'pago'
                ? dueCompPayment
                : null
            if (!targetPaid) {
              try {
                const recentPaidList = appLoc.findRecordsByFilter(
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
                appLoc.save(targetPaid)
              } catch (_) {}

              qRec.set('status', 'conciliado')
              qRec.set('motivo', 'conciliado — sem débito em aberto')
              qRec.set('payment_conciliado', targetPaid.id)
              qRec.set('conciliado_por', 'Reprocessador Asaas (Auto: sem débito em aberto)')
              qRec.set('data_conciliacao', new Date().toISOString())
              appLoc.save(qRec)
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
          appLoc.save(qRec)
          detalhes.push({
            id: qRec.id,
            cpf: cpf,
            cliente: customerName,
            status: 'pendente_manual',
          })
          continue
        }

        // Com pendências em aberto: extrair competência da descrição ou fallback da data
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
            targetYearMonth =
              d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')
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
          appLoc.save(qRec)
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
          appLoc.save(matchedPayment)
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
        appLoc.save(qRec)
        conciliadosAuto++

        detalhes.push({
          id: qRec.id,
          cpf: cpf,
          associado: memberRec.getString('nome'),
          competencia: matchedPayment.getString('mes_referencia').substring(0, 7),
          status: 'conciliado',
        })
      }

      return {
        total_processados: totalPendentes,
        conciliados_automaticamente: conciliadosAuto,
        continuam_pendentes: continuamPendentes,
        detalhes: detalhes,
      }
    }

    // ===== Execução =====
    let resExec = null
    let erroExec = null
    try {
      resExec = reprocessarFilaUnmatched($app, operator || 'Sistema (endpoint)')
    } catch (err) {
      erroExec = err && err.message ? err.message : String(err)
      console.error('[Reprocessar Unmatched] erro: ' + erroExec)
    }

    // Trilha no sino (system_notifications) — campo tipo obrigatório
    try {
      const colN = $app.findCollectionByNameOrId('system_notifications')
      const n = new Record(colN)
      n.set('tipo', 'migracao')
      n.set(
        'titulo',
        erroExec
          ? 'Reprocessamento da fila Asaas FALHOU (' + new Date().toISOString() + ')'
          : 'Reprocessamento da fila Asaas executado (' + new Date().toISOString() + ')',
      )
      n.set(
        'mensagem',
        erroExec
          ? 'Erro: ' + erroExec
          : 'Total processados: ' +
              resExec.total_processados +
              ', conciliados: ' +
              resExec.conciliados_automaticamente +
              ', continuam pendentes: ' +
              resExec.continuam_pendentes,
      )
      n.set('lida', false)
      n.set('link', '/financeiro')
      n.set('destinatario_perfil', 'admin')
      n.set(
        'dados_json',
        erroExec
          ? { erro: erroExec }
          : {
              total_processados: resExec.total_processados,
              conciliados_automaticamente: resExec.conciliados_automaticamente,
              continuam_pendentes: resExec.continuam_pendentes,
              detalhes: resExec.detalhes,
            },
      )
      $app.save(n)
    } catch (errN) {
      console.warn('[Reprocessar Unmatched] falha ao gravar trilha no sino: ' + errN)
    }

    if (erroExec) {
      return e.json(500, { success: false, error: erroExec })
    }
    console.log(
      '[Reprocessar Unmatched] total=' +
        resExec.total_processados +
        ' conciliados=' +
        resExec.conciliados_automaticamente +
        ' pendentes=' +
        resExec.continuam_pendentes,
    )
    return e.json(200, {
      success: true,
      total_processados: resExec.total_processados,
      conciliados_automaticamente: resExec.conciliados_automaticamente,
      continuam_pendentes: resExec.continuam_pendentes,
      detalhes: resExec.detalhes,
    })
  },
  $apis.requireAuth(),
)

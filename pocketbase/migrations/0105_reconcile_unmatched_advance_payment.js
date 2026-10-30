// pocketbase/migrations/0105_reconcile_unmatched_advance_payment.js
// Auto-conciliação na fila unmatched_asaas_payments para pagamentos antecipados:
// Associado identificado por CPF, sem pendências em aberto, com valor igual à mensalidade
// e competência do mês da due_date do boleto ainda não existente no sistema.
// Cria a competência como paga e marca o registro da fila como conciliado (idempotente).

migrate(
  (app) => {
    try {
      const queueCol = app.findCollectionByNameOrId('unmatched_asaas_payments')
      const paymentsCol = app.findCollectionByNameOrId('payments')

      // Buscar registros pendentes na fila unmatched
      let pendingRecords = []
      try {
        pendingRecords = app.findRecordsByFilter(
          'unmatched_asaas_payments',
          "status = 'pendente'",
          '-created',
          100,
          0,
        )
      } catch (err) {
        console.warn('[Migration 0105] Erro ao buscar registros pendentes:', err)
        return
      }

      if (!pendingRecords || pendingRecords.length === 0) {
        console.log('[Migration 0105] Nenhum registro pendente na fila unmatched.')
        return
      }

      console.log(
        '[Migration 0105] Analisando ' + pendingRecords.length + ' registro(s) pendente(s)...',
      )

      for (let i = 0; i < pendingRecords.length; i++) {
        const qRec = pendingRecords[i]
        const rawCpf = qRec.getString('customer_cpf') || ''
        const cpfClean = rawCpf.replace(/\D/g, '').trim()
        const customerName = qRec.getString('customer_name') || ''
        const asaasPaymentId = qRec.getString('asaas_payment_id') || ''
        const paidValue = qRec.getFloat('valor') || 0
        const paymentDate = qRec.getString('payment_date') || ''
        const dueDate = qRec.getString('due_date') || ''

        // Preservar exceções manuais específicas (Jeronimo, Clara Lucia)
        const rawCustUpper = customerName.toUpperCase()
        const isManualException =
          rawCustUpper.indexOf('JERONIMO') >= 0 ||
          rawCustUpper.indexOf('CLARA LUCIA') >= 0 ||
          cpfClean === '74181092887' ||
          cpfClean === '95473890849'

        if (isManualException) {
          continue
        }

        if (!cpfClean) {
          continue
        }

        // Localizar associado pelo CPF
        let memberRec = null
        try {
          memberRec = app.findFirstRecordByData('members', 'cpf', cpfClean)
        } catch (_) {
          try {
            const mList = app.findRecordsByFilter(
              'members',
              "cpf = '" + cpfClean + "' || cpf ~ '" + cpfClean + "'",
              '-created',
              1,
              0,
            )
            if (mList && mList.length > 0) memberRec = mList[0]
          } catch (_) {}
        }

        if (!memberRec) {
          continue
        }

        const memberValorMensal = memberRec.getFloat('valormensal') || 105.0

        // Checar se o associado tem pendências em aberto
        let openPayments = []
        try {
          openPayments = app.findRecordsByFilter(
            'payments',
            "member = '" + memberRec.id + "' && (status = 'pendente' || status = 'atrasado')",
            '-created',
            10,
            0,
          )
        } catch (_) {}

        if (openPayments.length > 0) {
          // Possui pendências em aberto, não entra no caso de auto-baixa antecipada sem pendências
          continue
        }

        // Verificar compatibilidade de valor individual (tolerância R$ 5,00)
        const isCompatibleSingle = paidValue > 0 && Math.abs(paidValue - memberValorMensal) <= 5.0
        if (!isCompatibleSingle) {
          continue
        }

        // Determinar competência da due_date
        let dueYearMonth = ''
        if (dueDate) {
          const dMatch = String(dueDate).match(/^(\d{4})-(\d{2})/)
          if (dMatch) dueYearMonth = dMatch[1] + '-' + dMatch[2]
        }

        if (!dueYearMonth) {
          continue
        }

        // Checar se já existe a competência no sistema (idempotência)
        let dueCompPayment = null
        try {
          const dueList = app.findRecordsByFilter(
            'payments',
            "(member = '" +
              memberRec.id +
              "' || cpf = '" +
              cpfClean +
              "') && mes_referencia ~ '" +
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

        // Se a competência da due_date já existe (por exemplo em uma execução repetida):
        if (dueCompPayment) {
          // Garantir que a fila unmatched esteja marcada como conciliada
          qRec.set('status', 'conciliado')
          qRec.set('motivo', 'boleto pago antecipadamente — competência criada pela conciliação')
          qRec.set('payment_conciliado', dueCompPayment.id)
          qRec.set('member_candidato', memberRec.id)
          qRec.set('conciliado_por', 'Migration 0105 (Idempotente)')
          qRec.set('data_conciliacao', new Date().toISOString())
          app.save(qRec)
          console.log(
            '[Migration 0105] Registro ' +
              qRec.id +
              ' já possuía lançamento ' +
              dueCompPayment.id +
              ', fila marcada como conciliada.',
          )
          continue
        }

        // Checar também se já existe lançamento com este asaas_payment_id
        if (asaasPaymentId) {
          try {
            const byAsaas = app.findRecordsByFilter(
              'payments',
              "asaas_payment_id = '" + asaasPaymentId.replace(/'/g, '') + "'",
              '-created',
              1,
              0,
            )
            if (byAsaas && byAsaas.length > 0) {
              dueCompPayment = byAsaas[0]
              qRec.set('status', 'conciliado')
              qRec.set(
                'motivo',
                'boleto pago antecipadamente — competência criada pela conciliação',
              )
              qRec.set('payment_conciliado', dueCompPayment.id)
              qRec.set('member_candidato', memberRec.id)
              qRec.set('conciliado_por', 'Migration 0105 (Idempotente via asaas_payment_id)')
              qRec.set('data_conciliacao', new Date().toISOString())
              app.save(qRec)
              continue
            }
          } catch (_) {}
        }

        // CRIAR o lançamento da competência da due_date como PAGO
        const refDateStr = dueYearMonth + '-01 00:00:00.000Z'
        const newPay = new Record(paymentsCol)
        newPay.set('member', memberRec.id)
        newPay.set('mes_referencia', refDateStr)
        newPay.set('valor', memberValorMensal)
        newPay.set('desconto', 0)
        newPay.set('status', 'pago')
        newPay.set('forma_cobranca', 'boleto')
        newPay.set('origem', 'asaas')
        newPay.set('data_pagamento', paymentDate || new Date().toISOString())
        newPay.set('cpf', memberRec.getString('cpf') || cpfClean)
        newPay.set('nome', memberRec.getString('nome') || customerName)
        newPay.set('juros_multa', 0)
        newPay.set('valor_total_pago', paidValue)
        newPay.set(
          'observacao',
          'boleto pago antecipadamente — competência criada pela conciliação',
        )
        if (asaasPaymentId) newPay.set('asaas_payment_id', asaasPaymentId)
        const asaasCustomerId = qRec.getString('asaas_customer_id')
        if (asaasCustomerId) newPay.set('asaas_customer_id', asaasCustomerId)

        app.save(newPay)
        console.log(
          '[Migration 0105] Lançamento criado como pago para ' +
            memberRec.getString('nome') +
            ' (' +
            dueYearMonth +
            ') ID: ' +
            newPay.id,
        )

        // Atualizar registro na fila unmatched
        qRec.set('status', 'conciliado')
        qRec.set('motivo', 'boleto pago antecipadamente — competência criada pela conciliação')
        qRec.set('payment_conciliado', newPay.id)
        qRec.set('member_candidato', memberRec.id)
        qRec.set('conciliado_por', 'Migration 0105 (Auto: competência antecipada criada)')
        qRec.set('data_conciliacao', new Date().toISOString())
        app.save(qRec)

        console.log('[Migration 0105] Registro da fila ' + qRec.id + ' marcado como conciliado.')
      }
    } catch (globalErr) {
      console.error('[Migration 0105] Erro durante a migration:', globalErr)
    }
  },
  (app) => {
    // Revert: não há reversão destrutiva necessária
  },
)

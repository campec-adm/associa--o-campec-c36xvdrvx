migrate(
  (app) => {
    // 0071_fechar_fila_unmatched_asaas_restante.js
    // Continuação do fechamento da fila unmatched_asaas_payments:
    // Para CADA registro com status='pendente' na fila:
    // 1) Pular registros sem CPF ou CPFs protegidos de não cadastrados (Nathalia 41978888805, Marina 06019407845, Jaqueline 45674771898)
    //    e o caso especial Josue Venancio 36002003800 (R$ 321,30, decisão manual).
    // 2) Se o CPF não estiver cadastrado em members, NÃO marcar e manter pendente com motivo de cadastro.
    // 3) Se o associado estiver cadastrado em members:
    //    Determinar a competência a partir do due_date (ano/mês no fuso UTC/ISO: AAAA-MM).
    //    Verificar se em payments existe mensalidade daquela competência com status='pago' para esse CPF/member.
    //    - Se SIM: marcar unmatched_asaas_payments como status='conciliado',
    //      motivo='pagamento duplicado: competência já quitada pelo arquivo mensal',
    //      conciliado_por='Sistema (fechamento pagamentos duplicados competência quitada)',
    //      data_conciliacao=now, payment_conciliado=mensalidade.id, member_candidato=member.id (se vazio).
    //      SEM criar lançamento novo e SEM alterar a coleção payments.
    //    - Se NÃO: NÃO marcar como conciliado, manter status='pendente' e atualizar o motivo
    //      para explicar a situação real com competência legível (ex.: "associado identificado, competência MM/AAAA não quitada — decidir baixa manual").

    console.log('[Migration 0071] Iniciando fechamento do restante da fila Asaas...')

    const PROTECTED_CPFS = [
      '41978888805', // Nathalia Passos de Sousa (não cadastrado)
      '06019407845', // Marina Guedes Brazelino (não cadastrado)
      '45674771898', // Jaqueline Missio Martins (não cadastrado)
      '36002003800', // Josue Venancio (R$ 321,30 decisão manual)
    ]

    let pendingRecords = []
    try {
      pendingRecords = app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "status = 'pendente'",
        'customer_name',
        500,
        0,
      )
    } catch (err) {
      console.warn('[Migration 0071] Erro ao carregar registros pendentes:', err)
      return
    }

    console.log(
      '[Migration 0071] Total de registros pendentes encontrados na fila: ' + pendingRecords.length,
    )

    let conciliadosCount = 0
    let pendentesMantidosCount = 0
    let protegidosCount = 0

    for (let i = 0; i < pendingRecords.length; i++) {
      const rec = pendingRecords[i]
      const rawCpf = rec.getString('customer_cpf') || ''
      const cleanCpf = rawCpf.replace(/\D/g, '').trim()
      const customerName = rec.getString('customer_name') || 'Sem Nome'

      // 1. CPFs protegidos de não cadastrados ou Josue Venancio
      if (PROTECTED_CPFS.indexOf(cleanCpf) !== -1) {
        protegidosCount++
        console.log(
          '[Migration 0071] CPF protegido mantido inalterado: ' +
            cleanCpf +
            ' (' +
            customerName +
            ', ID ' +
            rec.id +
            ')',
        )
        continue
      }

      // Se não tem CPF válido (11 dígitos)
      if (cleanCpf.length !== 11) {
        pendentesMantidosCount++
        console.log(
          '[Migration 0071] Registro sem CPF completo válido mantido pendente: ID ' +
            rec.id +
            ' (' +
            customerName +
            ')',
        )
        continue
      }

      // 2. Verificar se o CPF está cadastrado na coleção members
      let memberRec = null
      try {
        memberRec = app.findFirstRecordByData('members', 'cpf', cleanCpf)
      } catch (_) {
        try {
          const mList = app.findRecordsByFilter(
            'members',
            "cpf = '" + cleanCpf + "' || cpf ~ '" + cleanCpf + "'",
            '-created',
            1,
            0,
          )
          if (mList && mList.length > 0) memberRec = mList[0]
        } catch (_) {}
      }

      if (!memberRec) {
        // CPF não cadastrado em members: não tocar / deixar pendente
        pendentesMantidosCount++
        console.log(
          '[Migration 0071] CPF não cadastrado em members mantido pendente: ' +
            cleanCpf +
            ' (' +
            customerName +
            ')',
        )
        continue
      }

      // 3. Associado cadastrado em members.
      // Extrair ano e mês da competência indicada pelo due_date (ex.: 2026-09-10 -> 2026-09)
      const dueDateStr = rec.getString('due_date') || ''
      let compAnoMes = ''
      let compMesAnoFormatado = ''

      if (dueDateStr && dueDateStr.length >= 7) {
        compAnoMes = dueDateStr.substring(0, 7) // "2026-09"
        const parts = compAnoMes.split('-')
        if (parts.length === 2) {
          compMesAnoFormatado = parts[1] + '/' + parts[0] // "09/2026"
        }
      }

      if (!compAnoMes) {
        // Sem due_date para inferir competência
        rec.set(
          'motivo',
          'Associado identificado (' +
            customerName +
            '), porém sem data de vencimento (due_date) para identificar competência — decisão manual.',
        )
        if (!rec.getString('member_candidato')) {
          rec.set('member_candidato', memberRec.id)
        }
        app.save(rec)
        pendentesMantidosCount++
        continue
      }

      // 4. Verificar se a mensalidade da competência compAnoMes está com status='pago'
      let mensalidadePaga = null
      let mensalidadeAbertaOuOutra = null

      try {
        const filter =
          "mes_referencia ~ '" +
          compAnoMes +
          "' && (member = '" +
          memberRec.id +
          "' || cpf = '" +
          cleanCpf +
          "')"
        const payList = app.findRecordsByFilter('payments', filter, '-created', 10, 0)

        for (let p = 0; p < payList.length; p++) {
          const pRec = payList[p]
          if (pRec.getString('status') === 'pago') {
            mensalidadePaga = pRec
            break
          } else {
            mensalidadeAbertaOuOutra = pRec
          }
        }
      } catch (pErr) {
        console.warn(
          '[Migration 0071] Erro ao consultar payments para CPF ' +
            cleanCpf +
            ' comp ' +
            compAnoMes +
            ':',
          pErr,
        )
      }

      if (mensalidadePaga) {
        // CASO SIM: Marcar como conciliado (duplicado)
        rec.set('status', 'conciliado')
        rec.set('motivo', 'pagamento duplicado: competência já quitada pelo arquivo mensal')
        rec.set('conciliado_por', 'Sistema (fechamento pagamentos duplicados competência quitada)')
        rec.set('data_conciliacao', new Date().toISOString())
        rec.set('payment_conciliado', mensalidadePaga.id)
        if (!rec.getString('member_candidato')) {
          rec.set('member_candidato', memberRec.id)
        }
        app.save(rec)
        conciliadosCount++
        console.log(
          '[Migration 0071] CONCILIADO (duplicado): ' +
            customerName +
            ' (CPF ' +
            cleanCpf +
            ', comp ' +
            (compMesAnoFormatado || compAnoMes) +
            ', payment ' +
            mensalidadePaga.id +
            ')',
        )
      } else {
        // CASO NÃO: Deixar pendente e ajustar o motivo explicando a situação real
        const labelComp = compMesAnoFormatado || compAnoMes
        let novoMotivo = ''
        if (mensalidadeAbertaOuOutra) {
          novoMotivo =
            'associado identificado, competência ' +
            labelComp +
            ' não quitada (status: ' +
            mensalidadeAbertaOuOutra.getString('status') +
            ') — decidir baixa manual'
        } else {
          novoMotivo =
            'associado identificado, competência ' +
            labelComp +
            ' não possui mensalidade cadastrada — decidir baixa manual'
        }
        rec.set('motivo', novoMotivo)
        if (!rec.getString('member_candidato')) {
          rec.set('member_candidato', memberRec.id)
        }
        app.save(rec)
        pendentesMantidosCount++
        console.log(
          '[Migration 0071] MANTIDO PENDENTE (não quitada): ' +
            customerName +
            ' (CPF ' +
            cleanCpf +
            ', comp ' +
            labelComp +
            '): ' +
            novoMotivo,
        )
      }
    }

    console.log(
      '[Migration 0071] Concluído. Conciliados por duplicidade: ' +
        conciliadosCount +
        ', Pendentes mantidos (não quitados/cadastros/protegidos): ' +
        (pendentesMantidosCount + protegidosCount) +
        ' (sendo protegidos: ' +
        protegidosCount +
        ')',
    )
  },
  (app) => {
    // Reversão no-op
  },
)

migrate(
  (app) => {
    // 0076_reprocessar_unmatched_asaas_excluidos.js
    // Regra decidida: "quando o associado não for encontrado e estiver na coleção de excluídos,
    // ignorar a cobrança pois a mesma foi emitida antes da exclusão".
    //
    // Reprocessa registros pendentes na fila `unmatched_asaas_payments`:
    // 1. Somente registros onde o associado não foi encontrado em `members` (sem member_candidato ou CPF não presente em members)
    // 2. Verifica se o CPF consta na coleção `excluidos`.
    // 3. Se constar em `excluidos`: marca status como 'ignorado', com o motivo:
    //    "Associado excluído em [data_exclusao] — cobrança emitida antes da exclusão"
    //    (data_exclusao formatada em DD/MM/AAAA).
    // 4. Sem criar lançamento de mensalidade, sem alerta.
    // 5. Registros com divergência de valor de membros existentes, competência em aberto ou já conciliados NÃO são tocados.
    // 6. Migração 100% idempotente (no-op se nenhum registro pendente elegível existir).

    console.log(
      '[Migration 0076] Iniciando reprocessamento de cobranças de associados excluídos na fila Asaas...',
    )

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
      console.warn('[Migration 0076] Erro ao buscar registros pendentes na fila:', err)
      return
    }

    if (!pendingRecords || pendingRecords.length === 0) {
      console.log(
        '[Migration 0076] Nenhum registro pendente na fila unmatched_asaas_payments. Nada a fazer.',
      )
      return
    }

    let ignoradosCount = 0
    let mantidosCount = 0

    for (let i = 0; i < pendingRecords.length; i++) {
      const rec = pendingRecords[i]
      const rawCpf = rec.getString('customer_cpf') || ''
      const cleanCpf = rawCpf.replace(/\D/g, '').trim()
      const customerName = rec.getString('customer_name') || ''

      if (!cleanCpf) {
        mantidosCount++
        continue
      }

      // 1. Verificar se existe em members (se existir em members, NÃO é caso de associado excluído não cadastrado)
      let memberRecord = null
      try {
        memberRecord = app.findFirstRecordByData('members', 'cpf', cleanCpf)
      } catch (_) {
        try {
          const mList = app.findRecordsByFilter(
            'members',
            "cpf = '" + cleanCpf + "' || cpf ~ '" + cleanCpf + "'",
            '-created',
            1,
            0,
          )
          if (mList && mList.length > 0) memberRecord = mList[0]
        } catch (_) {}
      }

      if (memberRecord) {
        // Associado existe na base ativa members — não tocar nesta regra
        mantidosCount++
        continue
      }

      // 2. Verificar se o CPF existe na coleção excluidos
      let excluidoRecord = null
      try {
        excluidoRecord = app.findFirstRecordByData('excluidos', 'cpf', cleanCpf)
      } catch (_) {
        try {
          const exList = app.findRecordsByFilter(
            'excluidos',
            "cpf = '" + cleanCpf + "' || cpf ~ '" + cleanCpf + "'",
            '-created',
            1,
            0,
          )
          if (exList && exList.length > 0) excluidoRecord = exList[0]
        } catch (_) {}
      }

      if (!excluidoRecord) {
        // CPF não encontrado nem em members nem em excluidos — permanece pendente na fila
        mantidosCount++
        continue
      }

      // 3. Associado consta em excluidos: formatar data_exclusao e marcar como ignorado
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
        'Associado excluído em ' + dtExclusaoFormatada + ' — cobrança emitida antes da exclusão'

      rec.set('status', 'ignorado')
      rec.set('motivo', motivoIgnorado)
      app.save(rec)
      ignoradosCount++

      console.log(
        '[Migration 0076] Registro ignorado: ' +
          customerName +
          ' (CPF: ' +
          cleanCpf +
          ', Asaas ID: ' +
          rec.getString('asaas_payment_id') +
          ') -> ' +
          motivoIgnorado,
      )
    }

    console.log(
      '[Migration 0076] Concluído. Registros marcados como ignorados: ' +
        ignoradosCount +
        ', Registros mantidos pendentes: ' +
        mantidosCount,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

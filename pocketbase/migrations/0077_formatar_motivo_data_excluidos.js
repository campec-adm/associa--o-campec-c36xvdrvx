migrate(
  (app) => {
    // 0077_formatar_motivo_data_excluidos.js
    // Ajusta a formatação da data nos motivos de cobranças de associados excluídos
    // para o padrão estrito DD/MM/AAAA (ex: "21/10/2026", "02/09/2026", etc.).

    console.log(
      '[Migration 0077] Ajustando formato da data nos motivos de registros ignorados de excluídos...',
    )

    const formatarDataIsoPtBr = (isoStr) => {
      if (!isoStr) return ''
      // Formato esperado de entrada pode ser "2026-10-21 00:00:00.000Z", "2026-10-21", etc.
      const match = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (match) {
        return match[3] + '/' + match[2] + '/' + match[1]
      }
      return ''
    }

    let ignoredRecords = []
    try {
      ignoredRecords = app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "status = 'ignorado' && motivo ~ 'Associado excluído em'",
        '-created',
        500,
        0,
      )
    } catch (err) {
      console.warn('[Migration 0077] Erro ao buscar registros ignorados:', err)
      return
    }

    let corrigidosCount = 0

    for (let i = 0; i < ignoredRecords.length; i++) {
      const rec = ignoredRecords[i]
      const cleanCpf = (rec.getString('customer_cpf') || '').replace(/\D/g, '').trim()
      if (!cleanCpf) continue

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

      if (excluidoRecord) {
        const rawDtExclusao = excluidoRecord.getString('data_exclusao') || ''
        const dtFormatada = formatarDataIsoPtBr(rawDtExclusao) || 'data não informada'
        const novoMotivo =
          'Associado excluído em ' + dtFormatada + ' — cobrança emitida antes da exclusão'

        if (rec.getString('motivo') !== novoMotivo) {
          rec.set('motivo', novoMotivo)
          app.save(rec)
          corrigidosCount++
        }
      }
    }

    console.log(
      '[Migration 0077] Total de registros ajustados para formato DD/MM/AAAA: ' + corrigidosCount,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

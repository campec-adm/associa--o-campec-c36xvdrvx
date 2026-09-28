migrate(
  (app) => {
    // 1. Carrega todos os códigos válidos conhecidos da tabela exclusion_reasons para proteção
    const knownCodes = new Set([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '88',
      '89',
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
      'A6',
      'A7',
      'A8',
      'A9',
    ])

    try {
      const reasons = app.findRecordsByFilter('exclusion_reasons', '', 'codigo', 100, 0)
      if (reasons && reasons.length > 0) {
        for (let i = 0; i < reasons.length; i++) {
          const c = reasons[i].getString('codigo')
          if (c) knownCodes.add(c.trim().toUpperCase())
          const desc = reasons[i].getString('descricao')
          if (desc) knownCodes.add(desc.trim().toUpperCase())
        }
      }
    } catch (err) {
      console.log('[Migration 0014] Aviso ao carregar exclusion_reasons:', err)
    }

    // Função de validação de data aaaammdd
    function parseValidYmdDate(raw) {
      if (!raw) return null
      const str = String(raw).trim()
      if (!/^\d{8}$/.test(str)) return null

      // Não pode bater com códigos conhecidos
      if (knownCodes.has(str.toUpperCase())) return null

      const year = parseInt(str.substring(0, 4), 10)
      const month = parseInt(str.substring(4, 6), 10)
      const day = parseInt(str.substring(6, 8), 10)

      if (year < 1900 || year > 2100) return null
      if (month < 1 || month > 12) return null
      if (day < 1 || day > 31) return null

      // Verifica dias válidos por mês considerando anos bissextos
      const daysInMonth = [
        31,
        (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
      ]

      if (day > daysInMonth[month - 1]) return null

      const yyyy = String(year).padStart(4, '0')
      const mm = String(month).padStart(2, '0')
      const dd = String(day).padStart(2, '0')

      // Formato padrão de data do PocketBase SQLite: YYYY-MM-DD 00:00:00.000Z
      return `${yyyy}-${mm}-${dd} 00:00:00.000Z`
    }

    // Busca todos os membros com motivo_exclusao preenchido usando paginação do PocketBase SDK
    const pageSize = 500
    let skippedOffset = 0
    let totalExamined = 0
    let totalFixed = 0

    while (true) {
      // Como limpamos motivo_exclusao dos registros corrigidos, eles saem deste filtro.
      // Os que NÃO são corrigidos (skipped) continuam no filtro, então avançamos skippedOffset por eles.
      const records = app.findRecordsByFilter(
        'members',
        "motivo_exclusao != '' && motivo_exclusao != null",
        'id',
        pageSize,
        skippedOffset,
      )

      if (!records || records.length === 0) {
        break
      }

      totalExamined += records.length
      let fixedInBatch = 0
      let skippedInBatch = 0

      app.runInTransaction((txApp) => {
        for (let i = 0; i < records.length; i++) {
          const rec = records[i]
          const rawMotivo = rec.getString('motivo_exclusao')
          const formattedDate = parseValidYmdDate(rawMotivo)

          if (!formattedDate) {
            skippedInBatch++
            continue
          }

          const currentDataExclusao = rec.getString('data_exclusao')
          const finalDate = currentDataExclusao ? currentDataExclusao : formattedDate

          rec.set('data_exclusao', finalDate)
          rec.set('motivo_exclusao', '')
          txApp.save(rec)
          fixedInBatch++
        }
      })

      totalFixed += fixedInBatch
      skippedOffset += skippedInBatch

      // Se nenhum registro foi corrigido nesta página e todos foram skipped,
      // ou se o total retornado foi menor que pageSize, terminamos
      if (records.length < pageSize) {
        break
      }
    }

    console.log(
      `[Migration 0014] Concluída correção de dados em lote: ${totalFixed} registros corrigidos de ${totalExamined} examinados (skipped preservados: ${skippedOffset}).`,
    )
  },
  (app) => {
    console.log('[Migration 0014] Reversão (no-op para dados corrigidos)')
  },
)

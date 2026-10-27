// pocketbase/migrations/0063_backfill_legacy_legal_dates.js
// Correção em lote dos registros JÁ importados na carga legada do Jurídico.
// 1) Reextrai "Data de origem: AAAAMMDD" da descrição de legal_case_events criados pela importação legada
//    que ficaram com data 2026-10-27 (data da importação) e atualiza a data do evento para a data de origem real.
// 2) Para cada legal_case criado pela importação legada sem data_inclusao_original,
//    redefine data_inclusao_original a partir da data do primeiro evento do caso (mais antigo),
//    sem tocar nos casos criados manualmente pelo sistema.

migrate(
  (app) => {
    console.log('[MIGRATION 0063] Iniciando correção em lote das datas da carga legada...')

    let eventsCol = null
    let casesCol = null
    try {
      eventsCol = app.findCollectionByNameOrId('legal_case_events')
      casesCol = app.findCollectionByNameOrId('legal_cases')
    } catch (err) {
      console.log('[MIGRATION 0063] Coleções não encontradas, pulando:', err)
      return
    }

    // Função utilitária para extrair AAAAMMDD de texto no padrão "Data de origem: AAAAMMDD"
    function extractOriginDate(text) {
      if (!text) return null
      const match = String(text).match(/Data de origem:\s*(\d{4})(\d{2})(\d{2})/i)
      if (!match) return null

      const yyyy = parseInt(match[1], 10)
      const mm = parseInt(match[2], 10)
      const dd = parseInt(match[3], 10)

      if (isNaN(yyyy) || isNaN(mm) || isNaN(dd)) return null
      if (yyyy < 1900 || yyyy > 2099 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null

      const mmStr = String(mm).padStart(2, '0')
      const ddStr = String(dd).padStart(2, '0')
      return `${yyyy}-${mmStr}-${ddStr} 00:00:00.000Z`
    }

    // ----------------------------------------------------
    // PASSO 1: Atualizar legal_case_events com data incorreta
    // ----------------------------------------------------
    let eventosCorrigidosCount = 0

    // Buscar eventos criados pela importação legada que contêm "Data de origem:"
    const eventsBatch = app.findRecordsByFilter(
      'legal_case_events',
      "descricao ~ 'Data de origem:'",
      'created',
      10000,
      0,
    )

    console.log(
      `[MIGRATION 0063] Eventos candidatos encontrados com 'Data de origem:': ${eventsBatch.length}`,
    )

    for (const ev of eventsBatch) {
      const desc = ev.getString('descricao')
      const extractedDate = extractOriginDate(desc)
      if (!extractedDate) continue

      const currentDate = ev.getString('data') // Ex: "2026-10-27 00:00:00.000Z"
      // Se a data atual for da importação (2026-10-27) ou diferente da extraída
      if (currentDate.indexOf('2026-10-27') !== -1 || currentDate.indexOf('2026-10-26') !== -1) {
        ev.set('data', extractedDate)
        app.save(ev)
        eventosCorrigidosCount++
      }
    }

    console.log(
      `[MIGRATION 0063] Total de eventos corrigidos com data de origem: ${eventosCorrigidosCount}`,
    )

    // ----------------------------------------------------
    // PASSO 2: Atualizar data_inclusao_original em legal_cases
    // Somente casos da carga legada (status_origem != '' || criado_a_partir_da_agenda == false)
    // ----------------------------------------------------
    let casosAtualizadosCount = 0

    // Buscar casos onde status_origem preenchido ou registrado_por / legado
    const legacyCases = app.findRecordsByFilter(
      'legal_cases',
      "status_origem != '' || pasta_matriz != ''",
      'created',
      10000,
      0,
    )

    console.log(`[MIGRATION 0063] Casos legados candidatos: ${legacyCases.length}`)

    for (const c of legacyCases) {
      const currentOriginal = c.getString('data_inclusao_original')
      if (currentOriginal && currentOriginal.trim() !== '') {
        // Já possui data_inclusao_original preenchida, não sobrepor
        continue
      }

      // Buscar o evento mais antigo deste caso
      const caseEvents = app.findRecordsByFilter(
        'legal_case_events',
        `case = '${c.id}'`,
        'data,created',
        100,
        0,
      )

      if (caseEvents && caseEvents.length > 0) {
        // O primeiro evento é o mais antigo pela ordenação data,created
        const oldestEvent = caseEvents[0]
        const oldestDate = oldestEvent.getString('data')
        if (oldestDate && oldestDate.trim() !== '') {
          c.set('data_inclusao_original', oldestDate)
          app.save(c)
          casosAtualizadosCount++
        }
      }
    }

    console.log(
      `[MIGRATION 0063] Total de casos legados atualizados com data_inclusao_original: ${casosAtualizadosCount}`,
    )
    console.log('[MIGRATION 0063] Conclusão da migração de backfill com sucesso!')
  },
  (app) => {
    // Reversão não necessária (ajuste de dados idempotente)
  },
)

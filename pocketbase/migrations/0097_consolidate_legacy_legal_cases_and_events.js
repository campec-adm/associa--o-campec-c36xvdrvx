// pocketbase/migrations/0097_consolidate_legacy_legal_cases_and_events.js
// Consolidação da carga duplicada do Módulo Jurídico de 27/10/2026.
//
// Regras estritas e conservadoras:
// 1. Identificar casos duplicados com MESMO associado (member_cpf ou member ou member_nome),
//    MESMO assunto exato (case-insensitive e trimmed), e MESMA data_inclusao_original (dia idêntico).
// 2. Não consolidar casos que tenham data_inclusao_original vazia ou diferente.
// 3. Critério de escolha do caso mantido:
//    - Caso contenha eventos com data >= 2026-10-28 (ex.: atendimento de 30/10/2026), tem prioridade absoluta.
//    - Caso contrário, priorizar o que tiver maior quantidade de eventos.
//    - Caso contrário, priorizar o mais antigo (created menor).
// 4. MOVER atomicamente todos os legal_case_events dos casos duplicados para o caso mantido.
// 5. Contar eventos antes e depois: se a contagem não bater, abortar / lançar erro.
// 6. Excluir os registros duplicados de legal_cases.
// 7. Idempotente: se executada novamente, não encontrará duplicados e não fará nada.

migrate(
  (app) => {
    console.log(
      '[MIGRATION 0097] Iniciando consolidação conservadora de casos jurídicos duplicados...',
    )

    let casesCol
    let eventsCol
    try {
      casesCol = app.findCollectionByNameOrId('legal_cases')
      eventsCol = app.findCollectionByNameOrId('legal_case_events')
    } catch (err) {
      console.log('[MIGRATION 0097] Coleções não encontradas, pulando:', err)
      return
    }

    // 1. Contagem total de eventos ANTES
    const totalEventsBefore = app.countRecords('legal_case_events')
    console.log(`[MIGRATION 0097] Total de eventos ANTES da consolidação: ${totalEventsBefore}`)

    // 2. Buscar todos os casos jurídicos
    const allCases = app.findRecordsByFilter('legal_cases', '', 'created', 10000, 0)
    console.log(`[MIGRATION 0097] Total de casos no banco atualmente: ${allCases.length}`)

    // 3. Normalizador de chave de deduplicação conservadora
    // chave: CPF (ou nome normalizado se sem CPF) + '||' + assunto_normalizado + '||' + data_inclusao_original (YYYY-MM-DD)
    function buildDedupeKey(c) {
      const rawDate = c.getString('data_inclusao_original')
      if (!rawDate || rawDate.trim() === '') {
        // Sem data original não consolidamos automaticamente (critério conservador)
        return null
      }

      // Normalizar apenas a data (YYYY-MM-DD)
      const datePart = rawDate.slice(0, 10)
      if (datePart.length !== 10) return null

      const rawCpf = c.getString('member_cpf')
      const memberRel = c.getString('member')
      const rawNome = c.getString('member_nome')

      let personKey = ''
      if (rawCpf && rawCpf.replace(/\D/g, '').length >= 11) {
        personKey = 'cpf:' + rawCpf.replace(/\D/g, '')
      } else if (memberRel && memberRel.trim() !== '') {
        personKey = 'member:' + memberRel.trim()
      } else if (rawNome && rawNome.trim() !== '') {
        personKey = 'nome:' + rawNome.trim().toUpperCase()
      } else {
        return null
      }

      const rawAssunto = c.getString('assunto') || ''
      const normalizedAssunto = rawAssunto.trim().toUpperCase().replace(/\s+/g, ' ')
      if (!normalizedAssunto) return null

      return `${personKey}##${normalizedAssunto}##${datePart}`
    }

    // Agrupar casos por dedupeKey
    const groups = {}
    for (const c of allCases) {
      const key = buildDedupeKey(c)
      if (!key) continue
      if (!groups[key]) groups[key] = []
      groups[key].push(c)
    }

    let clustersCount = 0
    let duplicatedCasesCount = 0
    let eventsMovedCount = 0

    // Executar consolidação dentro de transação para integridade absoluta
    app.runInTransaction((txApp) => {
      for (const key of Object.keys(groups)) {
        const cluster = groups[key]
        if (cluster.length <= 1) continue // Sem duplicata

        clustersCount++
        console.log(
          `[MIGRATION 0097] Grupo duplicado detectado: ${key} (${cluster.length} ocorrências)`,
        )

        // Para cada caso do grupo, levantar eventos para decidir o mantido
        const clusterStats = cluster.map((c) => {
          const events = txApp.findRecordsByFilter(
            'legal_case_events',
            `case = '${c.id}'`,
            '-created',
            500,
            0,
          )
          // Verificar se tem evento recente (ex: atendimento 30/10)
          let hasRecentEvent = false
          for (const ev of events) {
            const evCreated = ev.getString('created')
            const evData = ev.getString('data')
            if (
              (evCreated && evCreated.slice(0, 10) >= '2026-10-28') ||
              (evData && evData.slice(0, 10) >= '2026-10-28')
            ) {
              hasRecentEvent = true
              break
            }
          }

          return {
            caseRecord: c,
            id: c.id,
            eventsCount: events.length,
            hasRecentEvent,
            created: c.getString('created'),
          }
        })

        // Ordenar candidatos a ser o caso mantido:
        // 1. Quem tem evento recente ganha prioridade absoluta (atendimento do Marco Aurélio de 30/10)
        // 2. Quem tem mais eventos
        // 3. Quem é mais antigo (created asc)
        clusterStats.sort((a, b) => {
          if (a.hasRecentEvent && !b.hasRecentEvent) return -1
          if (!a.hasRecentEvent && b.hasRecentEvent) return 1
          if (b.eventsCount !== a.eventsCount) return b.eventsCount - a.eventsCount
          return a.created.localeCompare(b.created)
        })

        const winner = clusterStats[0]
        const duplicates = clusterStats.slice(1)

        console.log(
          `[MIGRATION 0097] -> Vencedor mantido: ID=${winner.id} (recent=${winner.hasRecentEvent}, events=${winner.eventsCount})`,
        )

        for (const dup of duplicates) {
          console.log(`[MIGRATION 0097] -> Consolidando duplicado: ID=${dup.id}`)
          // Buscar todos os eventos deste caso duplicado
          const dupEvents = txApp.findRecordsByFilter(
            'legal_case_events',
            `case = '${dup.id}'`,
            'created',
            1000,
            0,
          )

          // Mover todos os eventos para o winner
          for (const ev of dupEvents) {
            ev.set('case', winner.id)
            txApp.save(ev)
            eventsMovedCount++
          }

          // Remover o registro do caso duplicado
          txApp.delete(dup.caseRecord)
          duplicatedCasesCount++
        }
      }

      // Verificação pós-consolidação dentro da transação
      const totalEventsAfter = txApp.countRecords('legal_case_events')
      console.log(`[MIGRATION 0097] Total de eventos DEPOIS da consolidação: ${totalEventsAfter}`)

      if (totalEventsAfter !== totalEventsBefore) {
        throw new Error(
          `[MIGRATION 0097] ERRO DE INTEGRIDADE: total de eventos divergiu! Antes=${totalEventsBefore}, Depois=${totalEventsAfter}. Abortando transação!`,
        )
      }
    })

    console.log(
      `[MIGRATION 0097] Concluído com sucesso! Grupos consolidados: ${clustersCount}, Casos duplicados removidos: ${duplicatedCasesCount}, Eventos movidos: ${eventsMovedCount}, Eventos preservados: ${totalEventsBefore}`,
    )
  },
  (app) => {
    // Reversão não aplicável: consolidação permanente de carga corrompida
  },
)

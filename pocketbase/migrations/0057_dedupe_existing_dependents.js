// pocketbase/migrations/0057_dedupe_existing_dependents.js
// Migração idempotente para deduplicação de dependentes/beneficiários vinculados ao mesmo titular.
// Mantém 1 registro por dependente (o mais atualizado/recente) e remove duplicatas com auditoria em console.log.

migrate(
  (app) => {
    console.log('[MIGRATION 0057] Iniciando auditoria e limpeza de dependentes duplicados...')

    const dependentsCol = app.findCollectionByNameOrId('dependents')
    if (!dependentsCol) {
      console.log('[MIGRATION 0057] Coleção dependents não encontrada, pulando.')
      return
    }

    // Função de normalização para agrupar nomes idênticos
    function normalizeComparable(str) {
      if (!str) return ''
      // Normalização NFD para remover acentos
      return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
        .replace(/\s+/g, ' ')
    }

    function cleanDigits(str) {
      if (!str) return ''
      return String(str).replace(/\D/g, '')
    }

    // Buscar todos os dependentes
    const allRecords = app.findRecordsByFilter('dependents', '1=1', '-updated', 10000, 0)
    console.log(
      `[MIGRATION 0057] Total de registros de dependentes consultados: ${allRecords.length}`,
    )

    // Agrupar por titular
    const recordsByTitular = {}
    for (const rec of allRecords) {
      const titularCpf = cleanDigits(rec.get('cpf_titular'))
      if (!titularCpf) continue
      if (!recordsByTitular[titularCpf]) {
        recordsByTitular[titularCpf] = []
      }
      recordsByTitular[titularCpf].push(rec)
    }

    let totalDuplicatesRemoved = 0
    const auditLogs = []

    for (const [titularCpf, depsList] of Object.entries(recordsByTitular)) {
      if (depsList.length <= 1) continue

      // Para cada titular, agrupar registros que correspondem à mesma pessoa dependente
      // Prioridade 1: CPF do dependente (11 dígitos)
      // Prioridade 2: Nome normalizado
      const groups = []

      for (const rec of depsList) {
        const depCpf = cleanDigits(rec.get('cpf_dep'))
        const depName = normalizeComparable(rec.get('nome'))
        const recId = rec.id

        let matchedGroup = null

        if (depCpf && depCpf.length === 11) {
          matchedGroup = groups.find((g) => g.cpf === depCpf)
        }

        if (!matchedGroup && depName) {
          matchedGroup = groups.find((g) => g.name === depName)
        }

        if (matchedGroup) {
          matchedGroup.records.push(rec)
          // Se o grupo não tinha CPF e este registro tem, enriquece
          if (!matchedGroup.cpf && depCpf && depCpf.length === 11) {
            matchedGroup.cpf = depCpf
          }
        } else {
          groups.push({
            cpf: depCpf && depCpf.length === 11 ? depCpf : null,
            name: depName,
            records: [rec],
          })
        }
      }

      // Processar grupos que contêm mais de 1 registro (duplicados)
      for (const grp of groups) {
        if (grp.records.length > 1) {
          // Ordenar por data de atualização (mais recente primeiro)
          grp.records.sort((a, b) => {
            const timeA = new Date(a.get('updated') || a.get('created') || 0).getTime()
            const timeB = new Date(b.get('updated') || b.get('created') || 0).getTime()
            return timeB - timeA
          })

          const keeper = grp.records[0]
          const duplicates = grp.records.slice(1)

          // Se algum registro duplicado tiver dados adicionais (ex: data_nascimento, cpf_dep, email, telefone) que o keeper não tem, mescla no keeper
          let keeperNeedsUpdate = false
          for (const dup of duplicates) {
            if (!keeper.get('cpf_dep') && dup.get('cpf_dep')) {
              keeper.set('cpf_dep', dup.get('cpf_dep'))
              keeperNeedsUpdate = true
            }
            if (!keeper.get('data_nascimento') && dup.get('data_nascimento')) {
              keeper.set('data_nascimento', dup.get('data_nascimento'))
              keeperNeedsUpdate = true
            }
            if (!keeper.get('email') && dup.get('email')) {
              keeper.set('email', dup.get('email'))
              keeperNeedsUpdate = true
            }
            if (!keeper.get('telefone') && dup.get('telefone')) {
              keeper.set('telefone', dup.get('telefone'))
              keeperNeedsUpdate = true
            }
          }

          if (keeperNeedsUpdate) {
            app.save(keeper)
          }

          for (const dup of duplicates) {
            const logEntry = {
              titularCpf,
              dependentName: dup.get('nome'),
              dependentCpf: dup.get('cpf_dep'),
              removedRecordId: dup.id,
              keptRecordId: keeper.id,
              created: dup.get('created'),
              updated: dup.get('updated'),
            }
            auditLogs.push(logEntry)
            console.log(
              `[MIGRATION 0057 DEDUPE] Removendo duplicata ID=${dup.id} (${dup.get('nome')}, CPF=${dup.get('cpf_dep') || 'N/A'}) do titular CPF=${titularCpf}. Mantido ID=${keeper.id}.`,
            )
            app.delete(dup)
            totalDuplicatesRemoved++
          }
        }
      }
    }

    console.log(
      `[MIGRATION 0057] Deduplicação concluída com sucesso! Total de registros duplicados removidos: ${totalDuplicatesRemoved}`,
    )
    console.log(`[MIGRATION 0057 AUDIT_LOGS] ${JSON.stringify(auditLogs)}`)
  },
  (app) => {
    // Reversão não necessária (deleção idempotente de duplicatas mantendo o original)
  },
)

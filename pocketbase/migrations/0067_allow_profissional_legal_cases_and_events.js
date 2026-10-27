/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // 1. Atualizar API rules da coleção legal_cases
    // Permissões:
    // - admin: acesso total (list, view, create, update, delete)
    // - profissional: acesso total (list, view, create, update, delete)
    //
    // Observação técnica sobre membros da diretoria:
    // A coleção 'diretoria' é uma tabela separada (com mandatos por data_inicio e data_fim),
    // e os usuários autenticados da diretoria no sistema (como Gilberto e Celso) já possuem perfil 'admin'.
    // No PocketBase v0.36, as API rules avaliam expressões diretamente no contexto @request.auth.
    // Portanto, a regra liberando admin e profissional (@request.auth.perfil = 'admin' || @request.auth.perfil = 'profissional')
    // atende plenamente e de forma performática tanto os administradores/diretoria quanto os profissionais (advogados).
    try {
      const legalCasesCol = app.findCollectionByNameOrId('legal_cases')
      const ruleExpr =
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'profissional')"

      legalCasesCol.listRule = ruleExpr
      legalCasesCol.viewRule = ruleExpr
      legalCasesCol.createRule = ruleExpr
      legalCasesCol.updateRule = ruleExpr
      legalCasesCol.deleteRule = ruleExpr

      app.save(legalCasesCol)
      console.log('[Migration 0067] Regras da coleção legal_cases atualizadas com sucesso.')
    } catch (err) {
      console.error('[Migration 0067] Erro ao atualizar regras de legal_cases:', err)
      throw err
    }

    // 2. Atualizar API rules da coleção legal_case_events
    try {
      const legalEventsCol = app.findCollectionByNameOrId('legal_case_events')
      const ruleExpr =
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'profissional')"

      legalEventsCol.listRule = ruleExpr
      legalEventsCol.viewRule = ruleExpr
      legalEventsCol.createRule = ruleExpr
      legalEventsCol.updateRule = ruleExpr
      legalEventsCol.deleteRule = ruleExpr

      app.save(legalEventsCol)
      console.log('[Migration 0067] Regras da coleção legal_case_events atualizadas com sucesso.')
    } catch (err) {
      console.error('[Migration 0067] Erro ao atualizar regras de legal_case_events:', err)
      throw err
    }
  },
  (app) => {
    try {
      const legalCasesCol = app.findCollectionByNameOrId('legal_cases')
      const adminOnlyExpr = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

      legalCasesCol.listRule = adminOnlyExpr
      legalCasesCol.viewRule = adminOnlyExpr
      legalCasesCol.createRule = adminOnlyExpr
      legalCasesCol.updateRule = adminOnlyExpr
      legalCasesCol.deleteRule = adminOnlyExpr

      app.save(legalCasesCol)
    } catch (_) {}

    try {
      const legalEventsCol = app.findCollectionByNameOrId('legal_case_events')
      const adminOnlyExpr = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

      legalEventsCol.listRule = adminOnlyExpr
      legalEventsCol.viewRule = adminOnlyExpr
      legalEventsCol.createRule = adminOnlyExpr
      legalEventsCol.updateRule = adminOnlyExpr
      legalEventsCol.deleteRule = adminOnlyExpr

      app.save(legalEventsCol)
    } catch (_) {}
  },
)

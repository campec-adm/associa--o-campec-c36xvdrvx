/// <reference path="../pb_data/types.d.ts" />
/**
 * 0183 — Endurecimento das API rules (segurança).
 *
 * ANTES: praticamente todas as coleções tinham regras abertas ao público
 * (listRule/viewRule = "", i.e. qualquer requisição SEM token listava/ lia
 * CPF, endereço, dados bancários, financeiro, excluídos etc.).
 *
 * DEPOIS:
 *  - Coleções sensíveis: list/view/create/update exigem usuário autenticado
 *    com perfil (admin/analista/atendente/profissional). delete só admin.
 *  - Portal público: continua usando APENAS rotas custom /backend/v1/portal/*
 *    e /backend/v1/checkout/* (hooks com $app, que não passam pelas rules).
 *    services/benefits/professional_schedules mantêm leitura pública mínima
 *    (telas públicas de listagem); appointments/benefit_requests mantêm
 *    create público (portal agendamento/requerimento), com leitura fechada.
 *  - Hooks e crons usam contexto privilegiado ($app) e NÃO dependem destas
 *    rules — nada do backend interno muda de comportamento.
 *
 * Migration idempotente: re-aplicar apenas regrava as mesmas regras.
 */
migrate(
  (app) => {
    var ADMIN = "@request.auth.perfil = 'admin'"
    var STAFF = "@request.auth.perfil != ''"

    // [list, view, create, update, delete]; null = só superuser/admin PocketBase
    var STAFF_CUD_ADMIN_D = [STAFF, STAFF, STAFF, STAFF, ADMIN]
    var STAFF_LIST_ADMIN_REST = [STAFF, STAFF, ADMIN, ADMIN, ADMIN]

    var plan = {
      // Cadastro / dados pessoais sensíveis
      members: STAFF_CUD_ADMIN_D,
      dependents: STAFF_CUD_ADMIN_D,
      excluidos: STAFF_CUD_ADMIN_D,
      non_members: STAFF_CUD_ADMIN_D,
      documents: STAFF_CUD_ADMIN_D,
      adhesion_requests: STAFF_CUD_ADMIN_D,
      // Financeiro
      payments: STAFF_CUD_ADMIN_D,
      banks: STAFF_CUD_ADMIN_D,
      accounts: STAFF_CUD_ADMIN_D,
      finance_transactions: STAFF_CUD_ADMIN_D,
      finance_categories: STAFF_CUD_ADMIN_D,
      finance_subcategories: STAFF_CUD_ADMIN_D,
      finance_extrato_revisao: STAFF_CUD_ADMIN_D,
      finance_recurring_expenses: STAFF_CUD_ADMIN_D,
      unmatched_asaas_payments: STAFF_CUD_ADMIN_D,
      app_counters: [STAFF, STAFF, STAFF, STAFF, ADMIN],
      // Benefícios
      benefits: STAFF_CUD_ADMIN_D,
      member_benefits: STAFF_CUD_ADMIN_D,
      benefit_payments: STAFF_CUD_ADMIN_D,
      // Agenda / pilates
      appointments: [STAFF, STAFF, '', STAFF, ADMIN],
      services: ['', '', ADMIN, STAFF, ADMIN],
      professional_schedules: ['', '', ADMIN, STAFF, ADMIN],
      pilates_matriculas: STAFF_CUD_ADMIN_D,
      pilates_presencas: STAFF_CUD_ADMIN_D,
      pilates_espera: STAFF_CUD_ADMIN_D,
      // Portal: requerimento público cria registro; leitura fechada
      benefit_requests: [STAFF, STAFF, '', STAFF, ADMIN],
      // Jurídico / diretoria / RH
      legal_cases: STAFF_CUD_ADMIN_D,
      legal_case_events: STAFF_CUD_ADMIN_D,
      diretoria: STAFF_CUD_ADMIN_D,
      employees: STAFF_CUD_ADMIN_D,
      member_audit_log: STAFF_LIST_ADMIN_REST,
      // Portaria / acesso
      access_destinations: STAFF_CUD_ADMIN_D,
      access_logs: STAFF_CUD_ADMIN_D,
      // Suporte interno
      system_notifications: [STAFF, STAFF, ADMIN, STAFF, ADMIN],
      import_logs: [STAFF, STAFF, STAFF, ADMIN, ADMIN],
      exclusion_reasons: STAFF_CUD_ADMIN_D,
      profiles: STAFF_CUD_ADMIN_D,
      user_menu_permissions: [STAFF, STAFF, ADMIN, ADMIN, ADMIN],
      solicitacoes_exclusao: STAFF_CUD_ADMIN_D,
    }

    // Em migrations goja o objeto Collection não tem .set(): as regras são
    // propriedades atribuíveis direto (mesmo padrão da migration 0067).
    Object.keys(plan).forEach(function (name) {
      var rules = plan[name]
      var col
      try {
        col = app.findCollectionByNameOrId(name)
      } catch (e) {
        console.warn('0183: coleção ' + name + ' não encontrada, pulando')
        return
      }
      col.listRule = rules[0]
      col.viewRule = rules[1]
      col.createRule = rules[2]
      col.updateRule = rules[3]
      col.deleteRule = rules[4]
      app.save(col)
      console.log('0183: rules endurecidas em ' + name)
    })

    console.log('0183 concluída')
  },
  (app) => {
    // Downgrade seguro não restauraria as regras públicas antigas (eram o problema).
    console.log('0183 revert: nenhuma ação (regras públicas não são restauradas)')
  },
)

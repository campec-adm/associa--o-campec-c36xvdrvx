/// <reference path="../pb_data/types.d.ts" />

/**
 * Endpoint de reprocessamento da fila unmatched_asaas_payments.
 *
 * Regra de escopo PocketBase JSVM (goja): declarações de nível-topo NÃO são visíveis
 * dentro de callbacks do pool de VM separado. TODA a lógica fica inline no corpo do
 * callback; o módulo de regras (asaas_reprocess_logic.js) só é carregado via require()
 * DENTRO do callback (padrão comprovado de smtp_service.js).
 *
 * POST /backend/v1/asaas/unmatched/reprocessar
 *   body: { operator: "nome" }   (opcional)
 *   → { success, total_processados, conciliados_automaticamente, continuam_pendentes, detalhes }
 */
routerAdd(
  'POST',
  '/backend/v1/asaas/unmatched/reprocessar',
  (e) => {
    const operator = (() => {
      try {
        const info = e.requestInfo()
        const b = info && info.body
        return (b && b.operator) || null
      } catch (_) {
        return null
      }
    })()

    // Carrega o módulo de regras DENTRO do callback (regra de escopo do JSVM)
    const logic = require(`${__hooks}/asaas_reprocess_logic.js`)

    const res = logic.reprocessarFilaUnmatched($app, operator || 'Sistema (endpoint)')
    return e.json(200, {
      success: true,
      total_processados: res.total_processados,
      conciliados_automaticamente: res.conciliados_automaticamente,
      continuam_pendentes: res.continuam_pendentes,
      detalhes: res.detalhes,
    })
  },
  $apis.requireAuth(),
)

/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0157 — Campos de auditoria da conferência de duplicados em payments:
 *   - duplicado_conferido_por  (text): nome de quem agiu ("Manter como válido" /
 *     "Confirmar duplicado" na tela /mensalidades/duplicados)
 *   - duplicado_conferido_em   (date): quando agiu
 *
 * Idempotente: só cria os campos se ainda não existirem.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    let needsText = true
    let needsDate = true
    try {
      const raw = JSON.stringify(col.fields)
      needsText = raw.indexOf('"duplicado_conferido_por"') === -1
      needsDate = raw.indexOf('"duplicado_conferido_em"') === -1
    } catch (_) {
      needsText = true
      needsDate = true
    }

    if (needsText) {
      col.fields.add(
        new TextField({
          name: 'duplicado_conferido_por',
        }),
      )
    }
    if (needsDate) {
      col.fields.add(
        new DateField({
          name: 'duplicado_conferido_em',
        }),
      )
    }

    if (needsText || needsDate) {
      app.save(col)
      console.log(
        'Migration 0157: campos de conferência de duplicados criados em payments (por: ' +
          needsText +
          ', em: ' +
          needsDate +
          ')',
      )
    } else {
      console.log('Migration 0157: campos já existiam em payments — nada a fazer')
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('duplicado_conferido_por')
      col.fields.removeByName('duplicado_conferido_em')
      app.save(col)
    } catch (_) {}
  },
)

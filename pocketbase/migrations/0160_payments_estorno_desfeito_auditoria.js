// Migration 0160 — Campos de auditoria do "Desfazer estorno" em payments:
//   - estorno_desfeito_por (text): nome de quem desf fez o estorno
//   - estorno_desfeito_em  (date): quando desf fez
//
// Idempotente: só cria os campos se ainda não existirem.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    let needsText = true
    let needsDate = true
    try {
      const raw = JSON.stringify(col.fields)
      needsText = raw.indexOf('"estorno_desfeito_por"') === -1
      needsDate = raw.indexOf('"estorno_desfeito_em"') === -1
    } catch (_) {
      needsText = true
      needsDate = true
    }

    if (needsText) {
      col.fields.add(new TextField({ name: 'estorno_desfeito_por' }))
    }
    if (needsDate) {
      col.fields.add(new DateField({ name: 'estorno_desfeito_em' }))
    }

    if (needsText || needsDate) {
      app.save(col)
      console.log('Migration 0160: campos de auditoria do desfazer estorno criados em payments')
    } else {
      console.log('Migration 0160: campos já existiam em payments — nada a fazer')
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('estorno_desfeito_por')
      col.fields.removeByName('estorno_desfeito_em')
      app.save(col)
    } catch (_) {}
  },
)

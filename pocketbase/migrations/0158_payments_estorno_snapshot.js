// Migration 0158 — Campo auxiliar estorno_snapshot (JSON) na coleção payments.
// Ao estornar um pagamento, gravamos ANTES de zerar: { status_anterior,
// data_pagamento, valor_total_pago }. O botão "Desfazer estorno" restaura
// data/valor a partir deste snapshot (migration 0159 reconstrói os estornos
// antigos a partir do prefixo [ESTORNADO em ...] da observação).
//
// Idempotente: só cria o campo se ainda não existir.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    let needs = true
    try {
      const raw = JSON.stringify(col.fields)
      needs = raw.indexOf('"estorno_snapshot"') === -1
    } catch (_) {
      needs = true
    }

    if (needs) {
      col.fields.add(
        new JSONField({
          name: 'estorno_snapshot',
          maxSize: 2000000,
        }),
      )
      app.save(col)
      console.log('Migration 0158: campo estorno_snapshot (json) criado em payments')
    } else {
      console.log('Migration 0158: campo estorno_snapshot já existia em payments — nada a fazer')
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('estorno_snapshot')
      app.save(col)
    } catch (_) {}
  },
)

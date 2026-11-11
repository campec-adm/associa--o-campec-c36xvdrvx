/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0137 — Garantir campo booleano `duplicado` na coleção payments.
 *
 * A migration 0136 aplicou a marcação dos registros duplicados, mas o campo
 * booleano não chegou a ser criado na coleção (a detecção via fields.getByName
 * engoliu o erro e o campo ficou de fora). Aqui o campo é criado de forma
 * robusta, verificando a serialização JSON dos fields antes e depois do save.
 *
 * Idempotente: rodar de novo não muda nada.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    let hasField = false
    try {
      const raw = JSON.stringify(col.fields)
      hasField = raw.indexOf('"duplicado"') !== -1
    } catch (_) {
      hasField = false
    }

    if (!hasField) {
      const field = new BoolField({
        name: 'duplicado',
      })
      col.fields.add(field)

      // Valida: após o add, o field PRECISA estar na serialização da coleção
      let added = false
      try {
        added = JSON.stringify(col.fields).indexOf('"duplicado"') !== -1
      } catch (_) {
        added = false
      }
      if (!added) {
        throw new BadRequestError(
          'Migration 0137: falha ao adicionar campo duplicado à coleção payments',
        )
      }

      app.save(col)

      // Confirmação pós-save na coleção persistida
      let persisted = false
      try {
        const saved = app.findCollectionByNameOrId('payments')
        persisted = JSON.stringify(saved.fields).indexOf('"duplicado"') !== -1
      } catch (_) {
        persisted = false
      }
      if (!persisted) {
        throw new BadRequestError(
          'Migration 0137: campo duplicado não persistiu na coleção payments',
        )
      }

      console.log('Migration 0137: campo duplicado criado em payments')
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('duplicado')
      app.save(col)
    } catch (_) {}
  },
)

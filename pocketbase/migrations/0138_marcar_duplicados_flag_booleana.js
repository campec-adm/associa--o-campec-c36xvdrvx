/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0138 — Remarcar pagamentos duplicados da Jaqueline Missio Martins.
 *
 * A migration 0136 gravou o texto "REGISTRO DUPLICADO - não contar" na
 * observação, mas o campo booleano `duplicado` só passou a existir de fato na
 * migration 0137 (o save da 0136 não persistiu o campo, e `set('duplicado')`
 * em campo inexistente foi descartado). Aqui a flag booleana é aplicada nos
 * registros conhecidos, tomando o texto da observação como fonte — cobre
 * também qualquer outro registro que já contenha o marcador.
 *
 * Idempotente: rodar de novo não muda nada.
 */

migrate(
  (app) => {
    // 1. Registros conhecidos, por ID (caso concreto da Jaqueline).
    const duplicadosIds = ['ybwx6o7sj9agmru', '1s9zoi0cm40vkn0']
    for (let i = 0; i < duplicadosIds.length; i++) {
      let rec = null
      try {
        rec = app.findRecordById('payments', duplicadosIds[i])
      } catch (_) {
        continue
      }
      rec.set('duplicado', true)
      const obs = rec.getString('observacao') || ''
      if (obs.indexOf('REGISTRO DUPLICADO') === -1) {
        rec.set('observacao', (obs ? obs + ' | ' : '') + 'REGISTRO DUPLICADO - não contar')
      }
      app.save(rec)
    }

    // 2. Rede de segurança: qualquer outro registro com o texto na observação
    //    e flag ainda não marcada.
    const records = app.findRecordsByFilter(
      'payments',
      "observacao ~ 'REGISTRO DUPLICADO' && duplicado != true",
      '',
      0,
      0,
    )
    for (let i = 0; i < records.length; i++) {
      records[i].set('duplicado', true)
      app.save(records[i])
    }

    console.log('Migration 0138: duplicados remarcados com flag booleana')
  },
  (app) => {
    // Rollback: desmarca apenas os registros conhecidos.
    const duplicadosIds = ['ybwx6o7sj9agmru', '1s9zoi0cm40vkn0']
    for (let i = 0; i < duplicadosIds.length; i++) {
      let rec = null
      try {
        rec = app.findRecordById('payments', duplicadosIds[i])
      } catch (_) {
        continue
      }
      rec.set('duplicado', false)
      app.save(rec)
    }
  },
)

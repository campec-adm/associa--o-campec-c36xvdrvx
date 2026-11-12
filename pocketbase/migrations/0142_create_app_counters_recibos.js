/// <reference path="../pb_data/types.d.ts" />
/**
 * Cria a coleção `app_counters` (contadores numéricos persistentes, p.ex. o
 * contador de recibos de pagamento RC-0001). Contadores são estruturais:
 * cada cópia/restauração do projeto recomeça do zero.
 *
 * Regras: leitura apenas para usuários autenticados; escrita (incremento)
 * também autenticada — o incremento é controlado pelo app (le + save).
 */
migrate(
  (app) => {
    const exists = (() => {
      try {
        app.findCollectionByNameOrId('app_counters')
        return true
      } catch (e) {
        return false
      }
    })()
    if (exists) {
      console.log('app_counters já existe — migrando sem recriar')
      return
    }

    const collection = new Collection({
      name: 'app_counters',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: null,
      fields: [
        { name: 'chave', type: 'text', required: true, min: 1, max: 100 },
        { name: 'valor', type: 'number', onlyInt: true, min: 0 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_app_counters_chave ON app_counters (chave)'],
    })
    app.save(collection)

    // Semente: contador de recibos começa em 0 (próximo recibo = RC-0001)
    const recibo = new Record(collection)
    recibo.set('chave', 'recibo_pagamento')
    recibo.set('valor', 0)
    app.save(recibo)

    console.log('coleção app_counters criada com contador recibo_pagamento=0')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('app_counters')
      app.delete(col)
    } catch (e) {
      // já removida
    }
  },
)

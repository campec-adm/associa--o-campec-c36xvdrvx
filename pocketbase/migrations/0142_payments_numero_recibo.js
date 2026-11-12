/// <reference path="../pb_data/types.d.ts" />
// 0142: campo numero_recibo (texto) em payments — guarda o número sequencial
// RC-0001 do recibo emitido na baixa manual, para reimpressão com o mesmo número.
migrate(
  (app) => {
    const payments = app.findCollectionByNameOrId('payments')
    if (!payments.fields.getByName('numero_recibo')) {
      payments.fields.add(
        new Field({
          name: 'numero_recibo',
          type: 'text',
          required: false,
          presentable: false,
        }),
      )
      app.save(payments)
    }
  },
  (app) => {
    const payments = app.findCollectionByNameOrId('payments')
    const f = payments.fields.getByName('numero_recibo')
    if (f) {
      payments.fields.removeByName('numero_recibo')
      app.save(payments)
    }
  },
)

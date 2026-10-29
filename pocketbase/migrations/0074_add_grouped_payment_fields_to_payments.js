migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    if (!col.fields.getByName('asaas_grouped_payment_id')) {
      col.fields.add(
        new TextField({
          name: 'asaas_grouped_payment_id',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('asaas_canceled_payment_id')) {
      col.fields.add(
        new TextField({
          name: 'asaas_canceled_payment_id',
          required: false,
        }),
      )
    }

    app.save(col)
    col.addIndex('idx_payments_asaas_grouped', false, 'asaas_grouped_payment_id', '')
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    col.removeIndex('idx_payments_asaas_grouped')
    col.fields.removeByName('asaas_grouped_payment_id')
    col.fields.removeByName('asaas_canceled_payment_id')
    app.save(col)
  },
)

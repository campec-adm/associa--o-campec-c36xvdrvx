migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    if (!col.fields.getByName('asaas_payment_id')) {
      col.fields.add(
        new TextField({
          name: 'asaas_payment_id',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('asaas_customer_id')) {
      col.fields.add(
        new TextField({
          name: 'asaas_customer_id',
          required: false,
        }),
      )
    }

    // Adiciona índice não-único em asaas_payment_id para buscas rápidas e seguras
    try {
      col.addIndex('idx_payments_asaas_payment_id', false, 'asaas_payment_id', '')
    } catch (_) {}

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.removeIndex('idx_payments_asaas_payment_id')
    } catch (_) {}
    try {
      col.fields.removeByName('asaas_payment_id')
    } catch (_) {}
    try {
      col.fields.removeByName('asaas_customer_id')
    } catch (_) {}
    app.save(col)
  },
)

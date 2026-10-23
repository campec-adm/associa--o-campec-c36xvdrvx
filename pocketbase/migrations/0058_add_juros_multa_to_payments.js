migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    if (!col.fields.getByName('juros_multa')) {
      col.fields.add(
        new NumberField({
          name: 'juros_multa',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('valor_total_pago')) {
      col.fields.add(
        new NumberField({
          name: 'valor_total_pago',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('juros_multa')
    } catch (_) {}
    try {
      col.fields.removeByName('valor_total_pago')
    } catch (_) {}
    app.save(col)
  },
)

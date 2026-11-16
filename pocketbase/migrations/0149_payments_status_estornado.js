migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    const field = col.fields.getByName('status')
    if (field) {
      field.values = ['pago', 'pendente', 'atrasado', 'estornado']
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    const field = col.fields.getByName('status')
    if (field) {
      field.values = ['pago', 'pendente', 'atrasado']
    }
    app.save(col)
  },
)

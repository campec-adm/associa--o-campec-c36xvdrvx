migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('accounts')
    const field = col.fields.getByName('tipo')
    if (field) {
      field.values = ['corrente', 'virtual', 'caixa', 'investimento']
      col.fields.add(field)
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('accounts')
    const field = col.fields.getByName('tipo')
    if (field) {
      field.values = ['corrente', 'virtual', 'caixa']
      col.fields.add(field)
    }
    app.save(col)
  },
)

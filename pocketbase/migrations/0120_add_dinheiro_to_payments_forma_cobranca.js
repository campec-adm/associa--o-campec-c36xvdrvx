migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    const field = col.fields.getByName('forma_cobranca')
    if (field) {
      field.values = ['holerite', 'boleto', 'debito', 'cartao', 'dinheiro']
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    const field = col.fields.getByName('forma_cobranca')
    if (field) {
      field.values = ['holerite', 'boleto', 'debito', 'cartao']
    }
    app.save(col)
  },
)

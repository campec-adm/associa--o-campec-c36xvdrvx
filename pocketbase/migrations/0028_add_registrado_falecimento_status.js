migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')
    const statusField = col.fields.getByName('status')
    if (statusField) {
      statusField.values = ['pendente', 'aprovada', 'rejeitada', 'registrado_falecimento']
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')
    const statusField = col.fields.getByName('status')
    if (statusField) {
      statusField.values = ['pendente', 'aprovada', 'rejeitada']
    }
    app.save(col)
  },
)

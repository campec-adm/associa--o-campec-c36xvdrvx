migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('diretoria')
    const cargoField = col.fields.getByName('cargo')
    if (cargoField) {
      cargoField.values = [
        'presidente',
        'vice-presidente',
        'secretario',
        'tesoureiro',
        'conselho-deliberativo',
        'conselho-fiscal',
      ]
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('diretoria')
    const cargoField = col.fields.getByName('cargo')
    if (cargoField) {
      cargoField.values = ['presidente', 'vice-presidente', 'secretario', 'tesoureiro']
      app.save(col)
    }
  },
)

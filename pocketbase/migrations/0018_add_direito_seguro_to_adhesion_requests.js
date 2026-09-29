migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('adhesion_requests')
    if (!col.fields.getByName('direito_seguro')) {
      col.fields.add(new TextField({ name: 'direito_seguro', required: false }))
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('adhesion_requests')
      col.fields.removeByName('direito_seguro')
      app.save(col)
    } catch (_) {}
  },
)

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')

    if (!col.fields.getByName('origem')) {
      col.fields.add(
        new SelectField({
          name: 'origem',
          values: ['portal', 'balcao'],
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('registrado_por')) {
      col.fields.add(
        new TextField({
          name: 'registrado_por',
          required: false,
        }),
      )
    }

    app.save(col)

    // Backfill idempotente: requerimentos existentes vieram do portal online do associado
    try {
      const records = app.findRecordsByFilter('benefit_requests', "origem = ''", '-created', 0, 0)
      for (const rec of records) {
        rec.set('origem', 'portal')
        app.save(rec)
      }
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('benefit_requests')
      col.fields.removeByName('origem')
      col.fields.removeByName('registrado_por')
      app.save(col)
    } catch (_) {}
  },
)

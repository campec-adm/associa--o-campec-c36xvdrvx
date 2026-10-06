migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('dependents')
    if (!col.fields.getByName('data_nascimento')) {
      col.fields.add(
        new DateField({
          name: 'data_nascimento',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('dependents')
      col.fields.removeByName('data_nascimento')
      app.save(col)
    } catch (_) {}
  },
)

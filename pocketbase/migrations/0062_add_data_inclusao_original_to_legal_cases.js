// pocketbase/migrations/0062_add_data_inclusao_original_to_legal_cases.js
// Adiciona o campo data_inclusao_original (date, opcional) na coleção legal_cases

migrate(
  (app) => {
    const legalCasesCol = app.findCollectionByNameOrId('legal_cases')
    if (!legalCasesCol.fields.getByName('data_inclusao_original')) {
      legalCasesCol.fields.add(
        new DateField({
          name: 'data_inclusao_original',
          required: false,
        }),
      )
      app.save(legalCasesCol)
    }
  },
  (app) => {
    try {
      const legalCasesCol = app.findCollectionByNameOrId('legal_cases')
      legalCasesCol.fields.removeByName('data_inclusao_original')
      app.save(legalCasesCol)
    } catch (_) {}
  },
)

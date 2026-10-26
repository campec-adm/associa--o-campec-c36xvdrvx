migrate(
  (app) => {
    // 1. Acrescentar novos campos em legal_cases
    const legalCasesCol = app.findCollectionByNameOrId('legal_cases')

    const caseFieldsToAdd = [
      'adverso',
      'adv_adverso',
      'comarca',
      'forum',
      'vara',
      'tribunal',
      'instancia',
      'pasta_matriz',
      'status_origem',
    ]

    for (const fieldName of caseFieldsToAdd) {
      if (!legalCasesCol.fields.getByName(fieldName)) {
        legalCasesCol.fields.add(
          new TextField({
            name: fieldName,
            required: false,
          }),
        )
      }
    }
    app.save(legalCasesCol)

    // 2. Acrescentar campo 'categoria' em legal_case_events
    const legalCaseEventsCol = app.findCollectionByNameOrId('legal_case_events')
    if (!legalCaseEventsCol.fields.getByName('categoria')) {
      legalCaseEventsCol.fields.add(
        new TextField({
          name: 'categoria',
          required: false,
        }),
      )
      app.save(legalCaseEventsCol)
    }
  },
  (app) => {
    try {
      const legalCasesCol = app.findCollectionByNameOrId('legal_cases')
      const caseFieldsToRemove = [
        'adverso',
        'adv_adverso',
        'comarca',
        'forum',
        'vara',
        'tribunal',
        'instancia',
        'pasta_matriz',
        'status_origem',
      ]
      for (const fieldName of caseFieldsToRemove) {
        legalCasesCol.fields.removeByName(fieldName)
      }
      app.save(legalCasesCol)
    } catch (_) {}

    try {
      const legalCaseEventsCol = app.findCollectionByNameOrId('legal_case_events')
      legalCaseEventsCol.fields.removeByName('categoria')
      app.save(legalCaseEventsCol)
    } catch (_) {}
  },
)

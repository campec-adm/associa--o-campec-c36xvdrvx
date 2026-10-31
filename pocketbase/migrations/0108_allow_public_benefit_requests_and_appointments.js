migrate(
  (app) => {
    // 1. Tornar benefit_requests.createRule pública para aceitar requerimentos do Portal do Associado
    const benefitReqCol = app.findCollectionByNameOrId('benefit_requests')
    benefitReqCol.createRule = '' // pública
    app.save(benefitReqCol)

    // 2. Tornar appointments.createRule pública para agendamentos do Portal do Associado
    const appCol = app.findCollectionByNameOrId('appointments')
    appCol.createRule = '' // pública
    app.save(appCol)
  },
  (app) => {
    try {
      const benefitReqCol = app.findCollectionByNameOrId('benefit_requests')
      benefitReqCol.createRule = "@request.auth.id != ''"
      app.save(benefitReqCol)

      const appCol = app.findCollectionByNameOrId('appointments')
      appCol.createRule = "@request.auth.id != ''"
      app.save(appCol)
    } catch (_) {}
  },
)

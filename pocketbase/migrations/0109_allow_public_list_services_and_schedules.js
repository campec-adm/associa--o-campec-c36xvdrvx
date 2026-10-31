// pocketbase/migrations/0109_allow_public_list_services_and_schedules.js
migrate(
  (app) => {
    // 1. Permitir leitura pública de services (apenas consulta para agendamento no Portal)
    const servicesCol = app.findCollectionByNameOrId('services')
    servicesCol.listRule = ''
    servicesCol.viewRule = ''
    app.save(servicesCol)

    // 2. Permitir leitura pública de professional_schedules (para saber os dias e horários disponíveis)
    const schedulesCol = app.findCollectionByNameOrId('professional_schedules')
    schedulesCol.listRule = ''
    schedulesCol.viewRule = ''
    app.save(schedulesCol)
  },
  (app) => {
    try {
      const servicesCol = app.findCollectionByNameOrId('services')
      servicesCol.listRule = "@request.auth.id != ''"
      servicesCol.viewRule = "@request.auth.id != ''"
      app.save(servicesCol)

      const schedulesCol = app.findCollectionByNameOrId('professional_schedules')
      schedulesCol.listRule = "@request.auth.id != ''"
      schedulesCol.viewRule = "@request.auth.id != ''"
      app.save(schedulesCol)
    } catch (_) {}
  },
)

migrate(
  (app) => {
    // Buscar serviços existentes
    const servicesCol = app.findCollectionByNameOrId('services')
    const schedCol = app.findCollectionByNameOrId('professional_schedules')

    const services = app.findRecordsByFilter('services', '', 'created', 100, 0)
    for (let i = 0; i < services.length; i++) {
      const s = services[i]
      const tipo = s.getString('tipo')
      const sid = s.id

      // Verificar se já possui horários cadastrados
      const existing = app.findRecordsByFilter(
        'professional_schedules',
        "service = '" + sid + "'",
        'dia_semana',
        10,
        0,
      )
      if (existing && existing.length > 0) {
        continue
      }

      if (tipo === 'advogado') {
        // Regra 1: "no caso do advogado o atendimento é 2.a, 4.a e 6.a com 3 horários 09:00, 10:00 e 11:00h."
        // 1=Segunda, 3=Quarta, 5=Sexta
        const diasAdv = [1, 3, 5]
        const horasAdv = ['09:00', '10:00', '11:00']
        for (let j = 0; j < diasAdv.length; j++) {
          const rec = new Record(schedCol, {
            service: sid,
            dia_semana: diasAdv[j],
            horarios: horasAdv,
            ativo: true,
          })
          app.save(rec)
        }
      } else if (tipo === 'massagista') {
        // Regra 1: "já o massagista tem atendimento pela manha (08:00–12:00 em slots de 1h) em dias úteis"
        const diasMass = [1, 2, 3, 4, 5]
        const horasMass = ['08:00', '09:00', '10:00', '11:00', '12:00']
        for (let j = 0; j < diasMass.length; j++) {
          const rec = new Record(schedCol, {
            service: sid,
            dia_semana: diasMass[j],
            horarios: horasMass,
            ativo: true,
          })
          app.save(rec)
        }
      } else {
        // Regra 1: "outros pela tarde (13:00–17:00 em slots de 1h)"
        const diasOutros = [1, 2, 3, 4, 5]
        const horasOutros = ['13:00', '14:00', '15:00', '16:00', '17:00']
        for (let j = 0; j < diasOutros.length; j++) {
          const rec = new Record(schedCol, {
            service: sid,
            dia_semana: diasOutros[j],
            horarios: horasOutros,
            ativo: true,
          })
          app.save(rec)
        }
      }
    }
  },
  (app) => {
    // Reversão
  },
)

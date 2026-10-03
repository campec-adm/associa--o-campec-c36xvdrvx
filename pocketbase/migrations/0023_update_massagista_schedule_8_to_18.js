migrate(
  (app) => {
    // 1. Atualizar horários da escala do massagista para 08:00 às 18:00 (10 slots: 08:00 até 17:00)
    // Usando WHERE service = 'b2nw1ouameslurv' OR service IN (SELECT id FROM services WHERE tipo = 'massagista')
    const massagistaHorarios = JSON.stringify([
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
      '17:00',
    ])

    app
      .db()
      .newQuery(
        `UPDATE professional_schedules
         SET horarios = {:horarios}
         WHERE service = 'b2nw1ouameslurv'
            OR service IN (SELECT id FROM services WHERE tipo = 'massagista')`,
      )
      .bind({ horarios: massagistaHorarios })
      .execute()

    // 2. Atualizar campo horario na coleção services para o massagista
    app
      .db()
      .newQuery(
        `UPDATE services
         SET horario = {:horario}
         WHERE id = 'b2nw1ouameslurv'
            OR tipo = 'massagista'`,
      )
      .bind({ horario: '08:00 às 18:00' })
      .execute()

    console.log(
      '[Migration 0023] Horários do massagista atualizados para 08:00 às 18:00 (08:00-17:00 slots)',
    )
  },
  (app) => {
    // Reversão opcional: volta para 08:00 às 12:00
    const oldHorarios = JSON.stringify(['08:00', '09:00', '10:00', '11:00', '12:00'])
    try {
      app
        .db()
        .newQuery(
          `UPDATE professional_schedules
           SET horarios = {:horarios}
           WHERE service = 'b2nw1ouameslurv'
              OR service IN (SELECT id FROM services WHERE tipo = 'massagista')`,
        )
        .bind({ horarios: oldHorarios })
        .execute()

      app
        .db()
        .newQuery(
          `UPDATE services
           SET horario = {:horario}
           WHERE id = 'b2nw1ouameslurv'
              OR tipo = 'massagista'`,
        )
        .bind({ horario: '08:00 às 17:00' })
        .execute()
    } catch (_) {}
  },
)

migrate(
  (app) => {
    // 1. Coleção `non_members` para persistência de não sócios
    const nonMembers = new Collection({
      name: 'non_members',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'cpf', type: 'text', required: true },
        { name: 'nome', type: 'text', required: true },
        { name: 'telefone', type: 'text', required: false },
        { name: 'email', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_non_members_cpf ON non_members (cpf)',
        'CREATE INDEX idx_non_members_nome ON non_members (nome)',
      ],
    })
    app.save(nonMembers)

    // 2. Coleção `professional_schedules`
    const services = app.findCollectionByNameOrId('services')
    const schedules = new Collection({
      name: 'professional_schedules',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'service',
          type: 'relation',
          required: true,
          collectionId: services.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'dia_semana',
          type: 'number',
          required: true,
          onlyInt: true,
        },
        {
          name: 'horarios',
          type: 'json',
          required: true,
        },
        {
          name: 'ativo',
          type: 'bool',
          required: false,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_prof_sched_service ON professional_schedules (service)',
        'CREATE INDEX idx_prof_sched_dia ON professional_schedules (service, dia_semana)',
      ],
    })
    app.save(schedules)

    // 3. Atualizar coleção `services` com campo de email do profissional e usuário vinculado
    if (!services.fields.getByName('email')) {
      services.fields.add(
        new TextField({
          name: 'email',
          required: false,
        }),
      )
    }
    if (!services.fields.getByName('user_id')) {
      services.fields.add(
        new TextField({
          name: 'user_id',
          required: false,
        }),
      )
    }
    app.save(services)

    // 4. Atualizar coleção `appointments`
    const appointments = app.findCollectionByNameOrId('appointments')

    // Tornar relation `member` opcional para aceitar não associados
    const memberRel = appointments.fields.getByName('member')
    if (memberRel) {
      memberRel.required = false
    }

    // Permitir status 'bloqueado'
    const statusField = appointments.fields.getByName('status')
    if (statusField) {
      statusField.values = ['agendado', 'realizado', 'cancelado', 'bloqueado']
    }

    if (!appointments.fields.getByName('tipo_cliente')) {
      appointments.fields.add(
        new SelectField({
          name: 'tipo_cliente',
          required: false,
          values: ['associado', 'nao_socio', 'bloqueio'],
          maxSelect: 1,
        }),
      )
    }

    if (!appointments.fields.getByName('nome_cliente')) {
      appointments.fields.add(
        new TextField({
          name: 'nome_cliente',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('cpf_cliente')) {
      appointments.fields.add(
        new TextField({
          name: 'cpf_cliente',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('telefone_cliente')) {
      appointments.fields.add(
        new TextField({
          name: 'telefone_cliente',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('email_cliente')) {
      appointments.fields.add(
        new TextField({
          name: 'email_cliente',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('bloqueado')) {
      appointments.fields.add(
        new BoolField({
          name: 'bloqueado',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('motivo_bloqueio')) {
      appointments.fields.add(
        new TextField({
          name: 'motivo_bloqueio',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('bloqueado_por')) {
      appointments.fields.add(
        new TextField({
          name: 'bloqueado_por',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('email_enviado')) {
      appointments.fields.add(
        new BoolField({
          name: 'email_enviado',
          required: false,
        }),
      )
    }

    if (!appointments.fields.getByName('email_log')) {
      appointments.fields.add(
        new TextField({
          name: 'email_log',
          required: false,
        }),
      )
    }

    app.save(appointments)

    // Adicionar índices úteis em appointments
    try {
      appointments.addIndex('idx_appointments_cpf_cliente', false, 'cpf_cliente', '')
      appointments.addIndex('idx_appointments_bloqueado', false, 'bloqueado', '')
      app.save(appointments)
    } catch (_) {}
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('professional_schedules'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('non_members'))
    } catch (_) {}
  },
)

migrate(
  (app) => {
    const members = app.findCollectionByNameOrId('members')
    const benefits = app.findCollectionByNameOrId('benefits')
    const services = app.findCollectionByNameOrId('services')

    // 1. payments
    const payments = new Collection({
      name: 'payments',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'member',
          type: 'relation',
          required: true,
          collectionId: members.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'mes_referencia', type: 'date', required: true },
        { name: 'valor', type: 'number', required: true },
        { name: 'desconto', type: 'number', required: false },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pago', 'pendente', 'atrasado'],
          maxSelect: 1,
        },
        {
          name: 'forma_cobranca',
          type: 'select',
          required: true,
          values: ['holerite', 'boleto', 'debito'],
          maxSelect: 1,
        },
        { name: 'data_pagamento', type: 'date', required: false },
        { name: 'observacao', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_payments_member ON payments (member)',
        'CREATE INDEX idx_payments_status ON payments (status)',
        'CREATE INDEX idx_payments_mes_referencia ON payments (mes_referencia)',
      ],
    })
    app.save(payments)

    // 2. member_benefits
    const memberBenefits = new Collection({
      name: 'member_benefits',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'member',
          type: 'relation',
          required: true,
          collectionId: members.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'benefit',
          type: 'relation',
          required: true,
          collectionId: benefits.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'data_inicio', type: 'date', required: false },
        { name: 'data_fim', type: 'date', required: false },
        {
          name: 'status',
          type: 'select',
          required: false,
          values: ['ativo', 'suspenso', 'cancelado'],
          maxSelect: 1,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_mb_member ON member_benefits (member)',
        'CREATE INDEX idx_mb_benefit ON member_benefits (benefit)',
      ],
    })
    app.save(memberBenefits)

    // 3. appointments
    const appointments = new Collection({
      name: 'appointments',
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
          name: 'member',
          type: 'relation',
          required: true,
          collectionId: members.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'data_hora', type: 'date', required: true },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['agendado', 'realizado', 'cancelado'],
          maxSelect: 1,
        },
        { name: 'observacao', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_appointments_service ON appointments (service)',
        'CREATE INDEX idx_appointments_member ON appointments (member)',
        'CREATE INDEX idx_appointments_data_hora ON appointments (data_hora)',
        'CREATE INDEX idx_appointments_status ON appointments (status)',
      ],
    })
    app.save(appointments)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('appointments'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('member_benefits'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('payments'))
    } catch (_) {}
  },
)

migrate(
  (app) => {
    const payments = app.findCollectionByNameOrId('payments')

    // 1. Tornar o campo relation 'member' opcional
    const memberField = payments.fields.getByName('member')
    if (memberField) {
      memberField.required = false
    }

    // 2. Adicionar campo 'cpf' (text, opcional) para pagamentos órfãos de associados excluídos
    if (!payments.fields.getByName('cpf')) {
      payments.fields.add(
        new TextField({
          name: 'cpf',
          required: false,
        }),
      )
    }

    // 3. Adicionar campo 'nome' (text, opcional) para pagamentos órfãos de associados excluídos
    if (!payments.fields.getByName('nome')) {
      payments.fields.add(
        new TextField({
          name: 'nome',
          required: false,
        }),
      )
    }

    app.save(payments)
  },
  (app) => {
    const payments = app.findCollectionByNameOrId('payments')
    const memberField = payments.fields.getByName('member')
    if (memberField) {
      memberField.required = true
    }
    try {
      payments.fields.removeByName('cpf')
    } catch (_) {}
    try {
      payments.fields.removeByName('nome')
    } catch (_) {}
    app.save(payments)
  },
)

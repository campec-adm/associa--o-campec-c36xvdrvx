migrate(
  (app) => {
    const dependents = new Collection({
      name: 'dependents',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'controle', type: 'number', required: false, onlyInt: true },
        { name: 'cpf_titular', type: 'text', required: true },
        { name: 'cpf_dep', type: 'text', required: false },
        { name: 'nome', type: 'text', required: true },
        {
          name: 'grau_parentesco',
          type: 'select',
          required: false,
          values: ['F', 'P', 'M', 'O', 'T', 'E'],
          maxSelect: 1,
        },
        {
          name: 'situacao',
          type: 'select',
          required: false,
          values: ['D', 'B', 'C'],
          maxSelect: 1,
        },
        { name: 'email', type: 'text', required: false },
        { name: 'telefone', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_dependents_cpf_titular ON dependents (cpf_titular)',
        'CREATE INDEX idx_dependents_cpf_dep ON dependents (cpf_dep)',
        'CREATE INDEX idx_dependents_nome ON dependents (nome)',
        'CREATE INDEX idx_dependents_situacao ON dependents (situacao)',
        'CREATE INDEX idx_dependents_parentesco ON dependents (grau_parentesco)',
      ],
    })
    app.save(dependents)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('dependents'))
    } catch (_) {}
  },
)

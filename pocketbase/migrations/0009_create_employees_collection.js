migrate(
  (app) => {
    const employees = new Collection({
      name: 'employees',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'member_cpf', type: 'text', required: true },
        { name: 'matricula', type: 'text', required: false },
        { name: 'cargo', type: 'text', required: false },
        { name: 'salario', type: 'number', required: false },
        { name: 'data_admissao', type: 'date', required: false },
        {
          name: 'situacao',
          type: 'select',
          required: false,
          values: ['ativo', 'inativo'],
          maxSelect: 1,
        },
        { name: 'observacoes', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_employees_member_cpf ON employees (member_cpf)',
        'CREATE INDEX idx_employees_matricula ON employees (matricula)',
        'CREATE INDEX idx_employees_situacao ON employees (situacao)',
        'CREATE INDEX idx_employees_cargo ON employees (cargo)',
        'CREATE INDEX idx_employees_data_admissao ON employees (data_admissao)',
      ],
    })
    app.save(employees)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('employees'))
    } catch (_) {}
  },
)

migrate(
  (app) => {
    const diretoria = new Collection({
      name: 'diretoria',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'cpf', type: 'text', required: true },
        {
          name: 'cargo',
          type: 'select',
          required: true,
          values: ['presidente', 'vice-presidente', 'secretario', 'tesoureiro'],
          maxSelect: 1,
        },
        { name: 'data_inicio', type: 'date', required: false },
        { name: 'data_fim', type: 'date', required: false },
        { name: 'registrado_por', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_diretoria_cpf ON diretoria (cpf)',
        'CREATE INDEX idx_diretoria_cargo ON diretoria (cargo)',
        'CREATE INDEX idx_diretoria_data_inicio ON diretoria (data_inicio)',
        'CREATE INDEX idx_diretoria_data_fim ON diretoria (data_fim)',
      ],
    })
    app.save(diretoria)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('diretoria'))
    } catch (_) {}
  },
)

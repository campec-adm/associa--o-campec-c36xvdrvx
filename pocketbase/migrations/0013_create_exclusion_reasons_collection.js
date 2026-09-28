migrate(
  (app) => {
    const exclusionReasons = new Collection({
      name: 'exclusion_reasons',
      type: 'base',
      listRule: '', // Leitura pública/autenticada para alimentar dropdowns e consultas
      viewRule: '',
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'controle', type: 'number', required: false, onlyInt: true },
        { name: 'codigo', type: 'text', required: true },
        { name: 'descricao', type: 'text', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_exclusion_reasons_codigo ON exclusion_reasons (codigo)',
        'CREATE INDEX idx_exclusion_reasons_controle ON exclusion_reasons (controle)',
        'CREATE INDEX idx_exclusion_reasons_descricao ON exclusion_reasons (descricao)',
      ],
    })
    app.save(exclusionReasons)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('exclusion_reasons'))
    } catch (_) {}
  },
)

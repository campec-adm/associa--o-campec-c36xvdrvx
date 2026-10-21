migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('import_logs')
      return // Já existe
    } catch (_) {}

    const importLogs = new Collection({
      name: 'import_logs',
      type: 'base',
      listRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      viewRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      fields: [
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['members', 'excluidos', 'payments'],
          maxSelect: 1,
        },
        {
          name: 'arquivo',
          type: 'text',
          required: false,
        },
        {
          name: 'operador',
          type: 'text',
          required: false,
        },
        {
          name: 'data_importacao',
          type: 'date',
          required: false,
        },
        {
          name: 'linhas_lidas',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'criados',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'atualizados',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'ignorados',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'erros',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'excecoes',
          type: 'number',
          required: false,
          onlyInt: true,
        },
        {
          name: 'detalhes',
          type: 'json',
          required: false,
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
      ],
      indexes: [
        'CREATE INDEX idx_import_logs_tipo ON import_logs (tipo)',
        'CREATE INDEX idx_import_logs_data ON import_logs (data_importacao DESC)',
        'CREATE INDEX idx_import_logs_created ON import_logs (created DESC)',
        'CREATE INDEX idx_import_logs_operador ON import_logs (operador)',
      ],
    })

    app.save(importLogs)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('import_logs')
      app.delete(col)
    } catch (_) {}
  },
)

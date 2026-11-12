migrate(
  (app) => {
    // Coleção access_destinations (Destinos de Acesso ao prédio)
    const destCollection = new Collection({
      name: 'access_destinations',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      viewRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      createRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      fields: [
        { name: 'codigo', type: 'text', required: true },
        { name: 'descricao', type: 'text', required: true },
        { name: 'agenda', type: 'bool' },
        { name: 'operador', type: 'text' },
        { name: 'dataCadastro', type: 'date' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_access_destinations_codigo ON access_destinations (codigo)',
      ],
    })
    app.save(destCollection)

    // Coleção access_logs (Registros de Entrada/Saída do prédio)
    const logsCollection = new Collection({
      name: 'access_logs',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      viewRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      createRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')",
      fields: [
        {
          name: 'socio',
          type: 'select',
          values: ['1', '2'],
          maxSelect: 1,
        },
        { name: 'cpf', type: 'text' },
        { name: 'nome', type: 'text' },
        { name: 'codigo', type: 'text' },
        { name: 'dataEntrada', type: 'date' },
        { name: 'horaEntrada', type: 'text' },
        { name: 'dataSaida', type: 'date' },
        { name: 'horaSaida', type: 'text' },
        { name: 'operador', type: 'text' },
        { name: 'dataCadastro', type: 'date' },
        {
          name: 'foto',
          type: 'file',
          maxSize: 10485760,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_access_logs_cpf ON access_logs (cpf)',
        'CREATE INDEX idx_access_logs_dataEntrada ON access_logs (dataEntrada)',
      ],
    })
    app.save(logsCollection)
  },
  (app) => {
    try {
      const logs = app.findCollectionByNameOrId('access_logs')
      if (logs) app.delete(logs)
    } catch (_) {}
    try {
      const dest = app.findCollectionByNameOrId('access_destinations')
      if (dest) app.delete(dest)
    } catch (_) {}
  },
)

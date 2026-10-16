migrate(
  (app) => {
    // 1. Adicionar campo 'operador' em payments caso não exista
    const payments = app.findCollectionByNameOrId('payments')
    if (!payments.fields.getByName('operador')) {
      payments.fields.add(
        new TextField({
          name: 'operador',
          required: false,
        }),
      )
      app.save(payments)
    }

    // 2. Criar coleção system_notifications para avisos e notificações do sistema (sino)
    try {
      app.findCollectionByNameOrId('system_notifications')
    } catch (_) {
      const systemNotifications = new Collection({
        name: 'system_notifications',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'tipo', type: 'text', required: true }, // ex.: 'automacao_mensalidade'
          { name: 'titulo', type: 'text', required: true },
          { name: 'mensagem', type: 'text', required: true },
          { name: 'detalhe', type: 'text', required: false },
          { name: 'link', type: 'text', required: false },
          { name: 'lida', type: 'bool', required: false },
          { name: 'destinatario_perfil', type: 'text', required: false }, // 'admin' ou ''
          { name: 'dados_json', type: 'json', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_sysnotif_tipo ON system_notifications (tipo)',
          'CREATE INDEX idx_sysnotif_created ON system_notifications (created)',
          'CREATE INDEX idx_sysnotif_dest ON system_notifications (destinatario_perfil)',
        ],
      })
      app.save(systemNotifications)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('system_notifications')
      app.delete(col)
    } catch (_) {}

    try {
      const payments = app.findCollectionByNameOrId('payments')
      payments.fields.removeByName('operador')
      app.save(payments)
    } catch (_) {}
  },
)

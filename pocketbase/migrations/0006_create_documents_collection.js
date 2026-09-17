migrate(
  (app) => {
    const membersCol = app.findCollectionByNameOrId('members')

    const documents = new Collection({
      name: 'documents',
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
          required: false,
          collectionId: membersCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'cpf_titular',
          type: 'text',
          required: false,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Ficha de Adesão', 'Ficha de Recadastramento', 'Pedido de Benefício', 'Outro'],
          maxSelect: 1,
        },
        {
          name: 'arquivo',
          type: 'file',
          required: true,
          maxSelect: 1,
          maxSize: 20971520, // 20 MB
          mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        },
        {
          name: 'descricao',
          type: 'text',
          required: false,
        },
        {
          name: 'data_documento',
          type: 'date',
          required: false,
        },
        {
          name: 'registrado_por',
          type: 'text',
          required: false,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_documents_member ON documents (member)',
        'CREATE INDEX idx_documents_cpf_titular ON documents (cpf_titular)',
        'CREATE INDEX idx_documents_tipo ON documents (tipo)',
        'CREATE INDEX idx_documents_data_doc ON documents (data_documento)',
      ],
    })
    app.save(documents)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('documents'))
    } catch (_) {}
  },
)

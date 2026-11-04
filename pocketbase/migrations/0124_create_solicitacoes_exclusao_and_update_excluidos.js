migrate(
  (app) => {
    // 1. Adicionar campo 'verificacoes_exclusao' (text) na coleção 'excluidos', se não existir
    try {
      const excluidosCol = app.findCollectionByNameOrId('excluidos')
      if (!excluidosCol.fields.getByName('verificacoes_exclusao')) {
        excluidosCol.fields.add(
          new TextField({
            name: 'verificacoes_exclusao',
            required: false,
          }),
        )
        app.save(excluidosCol)
      }
    } catch (err) {
      console.warn('Erro ao atualizar coleção excluidos:', err)
    }

    // 2. Criar coleção 'solicitacoes_exclusao'
    const membersColId = app.findCollectionByNameOrId('members').id

    const collection = new Collection({
      name: 'solicitacoes_exclusao',
      type: 'base',
      listRule: '', // Leitura aberta ou por perfil (portal consulta, retaguarda lista)
      viewRule: '',
      createRule: '', // Portal público cria pedidos
      updateRule: "@request.auth.id != ''", // Apenas retaguarda autenticada atualiza status
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'member',
          type: 'relation',
          required: false,
          collectionId: membersColId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: 'member_cpf', type: 'text', required: true },
        { name: 'member_nome', type: 'text', required: true },
        { name: 'member_controle', type: 'number', required: false },
        { name: 'motivo', type: 'text', required: true },
        { name: 'observacoes', type: 'text', required: false },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'atendida', 'recusada'],
          maxSelect: 1,
        },
        { name: 'verificacoes_resumo', type: 'text', required: false },
        { name: 'verificacoes_json', type: 'json', required: false },
        { name: 'solicitado_em', type: 'date', required: false },
        { name: 'atendido_por', type: 'text', required: false },
        { name: 'atendido_em', type: 'date', required: false },
        { name: 'motivo_recusa', type: 'text', required: false },
        { name: 'excluido_id', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_solic_excl_cpf ON solicitacoes_exclusao (member_cpf)',
        'CREATE INDEX idx_solic_excl_status ON solicitacoes_exclusao (status)',
        'CREATE INDEX idx_solic_excl_created ON solicitacoes_exclusao (created DESC)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('solicitacoes_exclusao')
      app.delete(collection)
    } catch (_) {}

    try {
      const excluidosCol = app.findCollectionByNameOrId('excluidos')
      const field = excluidosCol.fields.getByName('verificacoes_exclusao')
      if (field) {
        excluidosCol.fields.removeByName('verificacoes_exclusao')
        app.save(excluidosCol)
      }
    } catch (_) {}
  },
)

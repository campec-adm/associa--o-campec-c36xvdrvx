migrate(
  (app) => {
    // 1. Coleção finance_categories
    const categoriesCollection = new Collection({
      name: 'finance_categories',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      viewRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      createRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      fields: [
        { name: 'nome', type: 'text', required: true },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['receita', 'despesa', 'transferencia'],
          maxSelect: 1,
        },
        { name: 'descricao', type: 'text' },
        { name: 'ativa', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_fincat_tipo ON finance_categories (tipo)',
        'CREATE INDEX idx_fincat_nome ON finance_categories (nome)',
      ],
    })
    app.save(categoriesCollection)

    const categoriesColId = app.findCollectionByNameOrId('finance_categories').id

    // 2. Coleção finance_subcategories
    const subcategoriesCollection = new Collection({
      name: 'finance_subcategories',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      viewRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      createRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      fields: [
        {
          name: 'categoria',
          type: 'relation',
          required: true,
          collectionId: categoriesColId,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'nome', type: 'text', required: true },
        { name: 'descricao', type: 'text' },
        { name: 'ativa', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_finsubcat_categoria ON finance_subcategories (categoria)',
        'CREATE INDEX idx_finsubcat_nome ON finance_subcategories (nome)',
      ],
    })
    app.save(subcategoriesCollection)

    const subcategoriesColId = app.findCollectionByNameOrId('finance_subcategories').id

    // 3. Atualizar finance_transactions com relations categoria/subcategoria, fingerprint e fornecedor
    const txCol = app.findCollectionByNameOrId('finance_transactions')
    if (!txCol.fields.getByName('categoria_rel')) {
      txCol.fields.add(
        new RelationField({
          name: 'categoria_rel',
          collectionId: categoriesColId,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }
    if (!txCol.fields.getByName('subcategoria_rel')) {
      txCol.fields.add(
        new RelationField({
          name: 'subcategoria_rel',
          collectionId: subcategoriesColId,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }
    if (!txCol.fields.getByName('extrato_fingerprint')) {
      txCol.fields.add(
        new TextField({
          name: 'extrato_fingerprint',
        }),
      )
    }
    if (!txCol.fields.getByName('fornecedor')) {
      txCol.fields.add(
        new TextField({
          name: 'fornecedor',
        }),
      )
    }
    if (!txCol.fields.getByName('observacao')) {
      txCol.fields.add(
        new TextField({
          name: 'observacao',
        }),
      )
    }

    // Atualizar opções do select origem para incluir 'extrato'
    const origemField = txCol.fields.getByName('origem')
    if (origemField) {
      origemField.values = ['mensalidade', 'transferencia', 'manual', 'extrato']
      origemField.maxSelect = 1
    }

    txCol.addIndex('idx_fintx_fingerprint', false, 'extrato_fingerprint', '')
    app.save(txCol)

    // 4. Coleção finance_extrato_revisao
    const accountsColId = app.findCollectionByNameOrId('accounts').id
    const revisaoCollection = new Collection({
      name: 'finance_extrato_revisao',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      viewRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      createRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista')",
      fields: [
        {
          name: 'conta',
          type: 'relation',
          required: true,
          collectionId: accountsColId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['entrada', 'saida'],
          maxSelect: 1,
        },
        { name: 'valor', type: 'number', required: true },
        { name: 'data', type: 'date', required: true },
        { name: 'descricao', type: 'text', required: true },
        { name: 'extrato_fingerprint', type: 'text', required: true },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'resolvido', 'descartado'],
          maxSelect: 1,
        },
        {
          name: 'motivo_revisao',
          type: 'select',
          required: true,
          values: ['despesa_pendente', 'incerta', 'nao_identificada'],
          maxSelect: 1,
        },
        { name: 'candidatos_json', type: 'json' },
        { name: 'resolvido_em', type: 'date' },
        { name: 'resolvido_por', type: 'text' },
        { name: 'detalhes_resolucao', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_revisao_status ON finance_extrato_revisao (status)',
        'CREATE INDEX idx_revisao_fingerprint ON finance_extrato_revisao (extrato_fingerprint)',
        'CREATE INDEX idx_revisao_conta ON finance_extrato_revisao (conta)',
      ],
    })
    app.save(revisaoCollection)

    // 5. Seed de categorias e subcategorias padrão
    const catCol = app.findCollectionByNameOrId('finance_categories')
    const subCol = app.findCollectionByNameOrId('finance_subcategories')

    const seedTree = [
      {
        nome: 'Receitas',
        tipo: 'receita',
        descricao: 'Entradas de recursos da associação',
        subs: ['Mensalidades', 'Doações', 'Rendimentos de Aplicação', 'Outras Receitas'],
      },
      {
        nome: 'Despesas Administrativas',
        tipo: 'despesa',
        descricao: 'Gastos operacionais e de manutenção da sede',
        subs: [
          'Energia Elétrica',
          'Água e Esgoto',
          'Telefone e Internet',
          'Aluguel e Condomínio',
          'Material de Escritório',
          'Serviços de Terceiros / Contabilidade',
          'Tarifas Bancárias',
        ],
      },
      {
        nome: 'Despesas de Benefícios',
        tipo: 'despesa',
        descricao: 'Pagamentos de auxílios e benefícios sociais aos associados',
        subs: ['Auxílio Funeral', 'Auxílio Natalidade', 'Auxílio Solidariedade'],
      },
      {
        nome: 'Transferências Internas',
        tipo: 'transferencia',
        descricao: 'Movimentações entre contas próprias da associação',
        subs: ['Aporte / Transferência entre Contas', 'Saque para Caixa'],
      },
    ]

    for (let i = 0; i < seedTree.length; i++) {
      const item = seedTree[i]
      const catRec = new Record(catCol)
      catRec.set('nome', item.nome)
      catRec.set('tipo', item.tipo)
      catRec.set('descricao', item.descricao)
      catRec.set('ativa', true)
      app.save(catRec)

      for (let s = 0; s < item.subs.length; s++) {
        const subNome = item.subs[s]
        const subRec = new Record(subCol)
        subRec.set('categoria', catRec.id)
        subRec.set('nome', subNome)
        subRec.set('ativa', true)
        app.save(subRec)
      }
    }
  },
  (app) => {
    try {
      const rev = app.findCollectionByNameOrId('finance_extrato_revisao')
      if (rev) app.delete(rev)
    } catch (_) {}
    try {
      const sub = app.findCollectionByNameOrId('finance_subcategories')
      if (sub) app.delete(sub)
    } catch (_) {}
    try {
      const cat = app.findCollectionByNameOrId('finance_categories')
      if (cat) app.delete(cat)
    } catch (_) {}
  },
)

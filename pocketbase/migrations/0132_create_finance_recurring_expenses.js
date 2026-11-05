migrate(
  (app) => {
    const accountsCol = app.findCollectionByNameOrId('accounts')
    const categoriesCol = app.findCollectionByNameOrId('finance_categories')
    const subcategoriesCol = app.findCollectionByNameOrId('finance_subcategories')

    // 1. Criar coleção finance_recurring_expenses
    const recurringCollection = new Collection({
      name: 'finance_recurring_expenses',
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
        { name: 'descricao', type: 'text', required: true },
        { name: 'favorecido', type: 'text' },
        {
          name: 'tipo_valor',
          type: 'select',
          required: true,
          values: ['fixo', 'variavel'],
          maxSelect: 1,
        },
        { name: 'valor_base', type: 'number' },
        {
          name: 'conta',
          type: 'relation',
          required: true,
          collectionId: accountsCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'categoria_rel',
          type: 'relation',
          required: false,
          collectionId: categoriesCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'subcategoria_rel',
          type: 'relation',
          required: false,
          collectionId: subcategoriesCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: 'dia_vencimento', type: 'number', required: true, min: 1, max: 31 },
        {
          name: 'periodicidade',
          type: 'select',
          required: true,
          values: ['mensal'],
          maxSelect: 1,
        },
        { name: 'data_inicio', type: 'date', required: true },
        { name: 'data_fim', type: 'date' },
        { name: 'ativa', type: 'bool' },
        { name: 'ultimo_valor_efetivado', type: 'number' },
        { name: 'observacao', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_finrec_ativa ON finance_recurring_expenses (ativa)',
        'CREATE INDEX idx_finrec_conta ON finance_recurring_expenses (conta)',
        'CREATE INDEX idx_finrec_dia ON finance_recurring_expenses (dia_vencimento)',
      ],
    })
    app.save(recurringCollection)

    const recColId = app.findCollectionByNameOrId('finance_recurring_expenses').id

    // 2. Atualizar finance_transactions com novos campos de controle de despesa recorrente
    const txCol = app.findCollectionByNameOrId('finance_transactions')
    if (!txCol.fields.getByName('recorrente')) {
      txCol.fields.add(
        new RelationField({
          name: 'recorrente',
          collectionId: recColId,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }
    if (!txCol.fields.getByName('status_pagamento')) {
      txCol.fields.add(
        new SelectField({
          name: 'status_pagamento',
          values: ['pago', 'pendente', 'cancelado'],
          maxSelect: 1,
        }),
      )
    }
    if (!txCol.fields.getByName('competencia')) {
      txCol.fields.add(
        new TextField({
          name: 'competencia',
        }),
      )
    }
    if (!txCol.fields.getByName('data_pagamento_efetiva')) {
      txCol.fields.add(
        new DateField({
          name: 'data_pagamento_efetiva',
        }),
      )
    }
    app.save(txCol)

    // Adicionar índice para busca rápida de transações por recorrente e competência
    try {
      txCol.addIndex('idx_fintx_recorrente_comp', false, 'recorrente, competencia', '')
      app.save(txCol)
    } catch (_) {}

    // 3. Cadastrar Modelos Típicos pré-cadastrados SEM VALORES (ou com valor 0)
    // Modelos: Folha/Salários (Santander), Tarifas bancárias, Energia, Água, Telefone/Internet, Aluguel
    // Buscar contas padrão
    let santanderAccount = null
    let bbAccount = null
    try {
      santanderAccount = app.findFirstRecordByFilter('accounts', 'apelido ~ "Santander"')
    } catch (_) {}
    try {
      bbAccount = app.findFirstRecordByFilter('accounts', 'apelido ~ "100.184-1" || apelido ~ "BB"')
    } catch (_) {}

    const defaultAccId = santanderAccount
      ? santanderAccount.id
      : bbAccount
        ? bbAccount.id
        : accountsCol.id

    // Buscar categoria Despesas Administrativas
    let catAdmin = null
    try {
      catAdmin = app.findFirstRecordByFilter('finance_categories', 'nome ~ "Administrativas"')
    } catch (_) {}

    // Subcategorias
    const findSub = (nomeSub) => {
      try {
        return app.findFirstRecordByFilter('finance_subcategories', `nome ~ "${nomeSub}"`)
      } catch (_) {
        return null
      }
    }

    const subEnergia = findSub('Energia')
    const subAgua = findSub('Água')
    const subTel = findSub('Telefone')
    const subAluguel = findSub('Aluguel')
    const subTarifas = findSub('Tarifas')
    const subServicos = findSub('Serviços') || findSub('Terceiros')

    const recCol = app.findCollectionByNameOrId('finance_recurring_expenses')
    const todayIso = new Date().toISOString().substring(0, 10) + ' 00:00:00.000Z'

    const modelos = [
      {
        descricao: 'Folha de Pagamento / Salários (Fellipe e Equipe)',
        favorecido: 'Fellipe / Funcionários',
        tipo_valor: 'fixo',
        valor_base: 0,
        conta: santanderAccount ? santanderAccount.id : defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subServicos ? subServicos.id : null,
        dia_vencimento: 5,
        observacao: 'Débito automático em conta Santander - preencher valor conforme folha',
      },
      {
        descricao: 'Tarifas Bancárias',
        favorecido: 'Banco Santander / BB',
        tipo_valor: 'variavel',
        valor_base: 0,
        conta: santanderAccount ? santanderAccount.id : defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subTarifas ? subTarifas.id : null,
        dia_vencimento: 10,
        observacao: 'Tarifas mensais de manutenção de conta e cobrança',
      },
      {
        descricao: 'Energia Elétrica (Sede)',
        favorecido: 'Enel / Distribuidora de Energia',
        tipo_valor: 'variavel',
        valor_base: 0,
        conta: defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subEnergia ? subEnergia.id : null,
        dia_vencimento: 15,
        observacao: 'Conta de luz da sede - valor variável mês a mês',
      },
      {
        descricao: 'Água e Esgoto (Sede)',
        favorecido: 'Companhia de Água e Saneamento',
        tipo_valor: 'variavel',
        valor_base: 0,
        conta: defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subAgua ? subAgua.id : null,
        dia_vencimento: 20,
        observacao: 'Consumo de água da sede',
      },
      {
        descricao: 'Telefone e Internet (Sede)',
        favorecido: 'Operadora de Telecom',
        tipo_valor: 'fixo',
        valor_base: 0,
        conta: defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subTel ? subTel.id : null,
        dia_vencimento: 10,
        observacao: 'Plano fixo de internet e telefonia',
      },
      {
        descricao: 'Aluguel e Condomínio (Sede)',
        favorecido: 'Locador / Imobiliária',
        tipo_valor: 'fixo',
        valor_base: 0,
        conta: defaultAccId,
        categoria_rel: catAdmin ? catAdmin.id : null,
        subcategoria_rel: subAluguel ? subAluguel.id : null,
        dia_vencimento: 5,
        observacao: 'Locação do imóvel da sede da associação',
      },
    ]

    for (let i = 0; i < modelos.length; i++) {
      const m = modelos[i]
      const rec = new Record(recCol)
      rec.set('descricao', m.descricao)
      rec.set('favorecido', m.favorecido)
      rec.set('tipo_valor', m.tipo_valor)
      rec.set('valor_base', m.valor_base)
      rec.set('conta', m.conta)
      if (m.categoria_rel) rec.set('categoria_rel', m.categoria_rel)
      if (m.subcategoria_rel) rec.set('subcategoria_rel', m.subcategoria_rel)
      rec.set('dia_vencimento', m.dia_vencimento)
      rec.set('periodicidade', 'mensal')
      rec.set('data_inicio', todayIso)
      rec.set('ativa', true)
      rec.set('ultimo_valor_efetivado', 0)
      rec.set('observacao', m.observacao)
      app.save(rec)
    }
  },
  (app) => {
    const recCol = app.findCollectionByNameOrId('finance_recurring_expenses')
    if (recCol) app.delete(recCol)
  },
)

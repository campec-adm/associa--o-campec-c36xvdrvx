migrate(
  (app) => {
    // 1. Coleção banks (Bancos)
    const banksCollection = new Collection({
      name: 'banks',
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
        { name: 'codigo', type: 'text', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_banks_codigo ON banks (codigo)',
        'CREATE INDEX idx_banks_nome ON banks (nome)',
      ],
    })
    app.save(banksCollection)

    const banksColId = app.findCollectionByNameOrId('banks').id

    // 2. Coleção accounts (Contas)
    const accountsCollection = new Collection({
      name: 'accounts',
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
        { name: 'apelido', type: 'text', required: true },
        {
          name: 'banco',
          type: 'relation',
          required: false,
          collectionId: banksColId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['corrente', 'virtual', 'caixa'],
          maxSelect: 1,
        },
        { name: 'saldo_inicial', type: 'number' },
        { name: 'data_referencia', type: 'date' },
        { name: 'ativa', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_accounts_tipo ON accounts (tipo)',
        'CREATE INDEX idx_accounts_ativa ON accounts (ativa)',
      ],
    })
    app.save(accountsCollection)

    const accountsColId = app.findCollectionByNameOrId('accounts').id
    const paymentsCol = app.findCollectionByNameOrId('payments')
    const paymentsColId = paymentsCol ? paymentsCol.id : null

    // 3. Coleção finance_transactions (Transações Financeiras)
    const txFields = [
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
      { name: 'categoria', type: 'text' },
      {
        name: 'origem',
        type: 'select',
        required: true,
        values: ['mensalidade', 'transferencia', 'manual'],
        maxSelect: 1,
      },
      { name: 'transferencia_vinculada_id', type: 'text' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ]

    if (paymentsColId) {
      txFields.push({
        name: 'mensalidade',
        type: 'relation',
        required: false,
        collectionId: paymentsColId,
        cascadeDelete: false,
        maxSelect: 1,
      })
    }

    const transactionsCollection = new Collection({
      name: 'finance_transactions',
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
      fields: txFields,
      indexes: [],
    })
    app.save(transactionsCollection)
  },
  (app) => {
    try {
      const tx = app.findCollectionByNameOrId('finance_transactions')
      if (tx) app.delete(tx)
    } catch (_) {}
    try {
      const acc = app.findCollectionByNameOrId('accounts')
      if (acc) app.delete(acc)
    } catch (_) {}
    try {
      const b = app.findCollectionByNameOrId('banks')
      if (b) app.delete(b)
    } catch (_) {}
  },
)

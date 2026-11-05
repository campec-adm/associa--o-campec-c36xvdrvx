migrate(
  (app) => {
    const banksCol = app.findCollectionByNameOrId('banks')
    const accountsCol = app.findCollectionByNameOrId('accounts')

    // 1. Seed bancos principais: 001 Banco do Brasil, 033 Santander, 077 Asaas
    const seedBanks = [
      { nome: 'Banco do Brasil', codigo: '001' },
      { nome: 'Santander', codigo: '033' },
      { nome: 'Asaas', codigo: '077' },
    ]

    const bankRecords = {}

    for (let i = 0; i < seedBanks.length; i++) {
      const sb = seedBanks[i]
      let rec = null
      try {
        rec = app.findFirstRecordByData('banks', 'codigo', sb.codigo)
      } catch (_) {}

      if (!rec) {
        rec = new Record(banksCol)
        rec.set('nome', sb.nome)
        rec.set('codigo', sb.codigo)
        app.save(rec)
      }
      bankRecords[sb.codigo] = rec
    }

    // 2. Seed contas iniciais: BB 1, BB 2, Santander, Asaas (virtual), Caixa
    // Saldo inicial 0, ativa: true, data_referencia: início do ano corrente
    const todayStr = new Date().toISOString().substring(0, 10)
    const startOfYearStr = `${new Date().getFullYear()}-01-01`

    const seedAccounts = [
      {
        apelido: 'BB 1',
        bancoId: bankRecords['001'] ? bankRecords['001'].id : null,
        tipo: 'corrente',
        saldo_inicial: 0,
        data_referencia: startOfYearStr,
        ativa: true,
      },
      {
        apelido: 'BB 2',
        bancoId: bankRecords['001'] ? bankRecords['001'].id : null,
        tipo: 'corrente',
        saldo_inicial: 0,
        data_referencia: startOfYearStr,
        ativa: true,
      },
      {
        apelido: 'Santander',
        bancoId: bankRecords['033'] ? bankRecords['033'].id : null,
        tipo: 'corrente',
        saldo_inicial: 0,
        data_referencia: startOfYearStr,
        ativa: true,
      },
      {
        apelido: 'Asaas',
        bancoId: bankRecords['077'] ? bankRecords['077'].id : null,
        tipo: 'virtual',
        saldo_inicial: 0,
        data_referencia: startOfYearStr,
        ativa: true,
      },
      {
        apelido: 'Caixa',
        bancoId: null,
        tipo: 'caixa',
        saldo_inicial: 0,
        data_referencia: startOfYearStr,
        ativa: true,
      },
    ]

    for (let j = 0; j < seedAccounts.length; j++) {
      const sa = seedAccounts[j]
      let existing = null
      try {
        existing = app.findFirstRecordByData('accounts', 'apelido', sa.apelido)
      } catch (_) {}

      if (!existing) {
        const rec = new Record(accountsCol)
        rec.set('apelido', sa.apelido)
        if (sa.bancoId) rec.set('banco', sa.bancoId)
        rec.set('tipo', sa.tipo)
        rec.set('saldo_inicial', sa.saldo_inicial)
        rec.set('data_referencia', sa.data_referencia)
        rec.set('ativa', sa.ativa)
        app.save(rec)
      }
    }
  },
  (app) => {
    // rollback opcional
  },
)

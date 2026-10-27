migrate(
  (app) => {
    // Localizar associado Bruno Dias Teixeira Pinheiro pelo CPF 37833803839
    let bruno = null
    try {
      bruno = app.findFirstRecordByData('members', 'cpf', '37833803839')
    } catch (_) {
      console.log('[0064] Associado Bruno não encontrado pelo CPF 37833803839 - nada a fazer')
      return
    }

    const paymentsCol = app.findCollectionByNameOrId('payments')

    // Verificar se já existe lançamento para 09/2026
    let existing09 = null
    try {
      const list09 = app.findRecordsByFilter(
        'payments',
        "(member = '" + bruno.id + "' || cpf = '37833803839') && mes_referencia ~ '2026-09'",
        '-created',
        1,
        0,
      )
      if (list09 && list09.length > 0) {
        existing09 = list09[0]
      }
    } catch (_) {}

    const valorMensal = bruno.getFloat('valormensal') || 105.0
    const nowIso = new Date().toISOString()

    if (existing09) {
      existing09.set('status', 'pago')
      existing09.set('data_pagamento', nowIso)
      existing09.set('forma_cobranca', 'boleto')
      existing09.set('origem', 'manual')
      existing09.set('operador', 'Gileno dos Santos')
      existing09.set('observacao', 'Baixa manual FIFO competência 09/2026 por Gileno dos Santos')
      existing09.set('valor', valorMensal)
      existing09.set('juros_multa', 0)
      existing09.set('valor_total_pago', valorMensal)
      if (!existing09.getString('cpf')) existing09.set('cpf', bruno.getString('cpf'))
      if (!existing09.getString('nome')) existing09.set('nome', bruno.getString('nome'))
      app.save(existing09)
      console.log('[0064] Competência 09/2026 do Bruno atualizada para PAGO:', existing09.id)
    } else {
      const newPay09 = new Record(paymentsCol)
      newPay09.set('member', bruno.id)
      newPay09.set('cpf', bruno.getString('cpf'))
      newPay09.set('nome', bruno.getString('nome'))
      newPay09.set('mes_referencia', '2026-09-01 00:00:00.000Z')
      newPay09.set('valor', valorMensal)
      newPay09.set('desconto', 0)
      newPay09.set('status', 'pago')
      newPay09.set('forma_cobranca', 'boleto')
      newPay09.set('data_pagamento', nowIso)
      newPay09.set('operador', 'Gileno dos Santos')
      newPay09.set('origem', 'manual')
      newPay09.set('observacao', 'Baixa manual FIFO competência 09/2026 por Gileno dos Santos')
      newPay09.set('juros_multa', 0)
      newPay09.set('valor_total_pago', valorMensal)
      app.save(newPay09)
      console.log('[0064] Nova competência 09/2026 do Bruno criada como PAGO:', newPay09.id)
    }

    // Verificar competência 10/2026: deve existir e estar em aberto (pendente)
    // Lembre-se: no banco existia gcug29tnjkz30kc com mes_referencia 2026-10-21 pendente.
    // Vamos assegurar que o registro de 10/2026 tenha mes_referencia padrão '2026-10-01 00:00:00.000Z',
    // status 'pendente' e dados de member/cpf/nome completos.
    try {
      const list10 = app.findRecordsByFilter(
        'payments',
        "(member = '" + bruno.id + "' || cpf = '37833803839') && mes_referencia ~ '2026-10'",
        '-created',
        5,
        0,
      )
      if (list10 && list10.length > 0) {
        const p10 = list10[0]
        p10.set('status', 'pendente')
        p10.set('mes_referencia', '2026-10-01 00:00:00.000Z')
        p10.set('cpf', bruno.getString('cpf'))
        p10.set('nome', bruno.getString('nome'))
        p10.set('data_pagamento', '')
        app.save(p10)
        console.log('[0064] Competência 10/2026 do Bruno ajustada para PENDENTE:', p10.id)
      } else {
        const newPay10 = new Record(paymentsCol)
        newPay10.set('member', bruno.id)
        newPay10.set('cpf', bruno.getString('cpf'))
        newPay10.set('nome', bruno.getString('nome'))
        newPay10.set('mes_referencia', '2026-10-01 00:00:00.000Z')
        newPay10.set('valor', valorMensal)
        newPay10.set('desconto', 0)
        newPay10.set('status', 'pendente')
        newPay10.set('forma_cobranca', 'boleto')
        newPay10.set('observacao', 'Lançamento regular de mensalidade 10/2026')
        app.save(newPay10)
        console.log('[0064] Nova competência 10/2026 do Bruno criada como PENDENTE:', newPay10.id)
      }
    } catch (err10) {
      console.log('[0064] Erro ao assegurar 10/2026 pendente:', err10)
    }
  },
  (app) => {
    // Reversão opcional
  },
)

migrate(
  (app) => {
    const log = (...args) => console.log('[0123_diretoria_mandato_isencao_adm]', ...args)

    // 1) Garante a opção 'isencao_adm' no campo select 'vinculo' de members.
    //    Padrão do projeto (cf. 0011/0120): coleção.fields.getByName('vinculo').
    const col = app.findCollectionByNameOrId('members')
    const field = col.fields.getByName('vinculo')
    if (field && !field.values.includes('isencao_adm')) {
      field.values.push('isencao_adm')
    }
    app.save(col)

    const db = app.db()

    // 2) Diretoria/conselheiros com mandato ativo (data_fim vazia OU data_fim >= hoje)
    //    => vinculo 'diretoria', valormensal 0. Não toca categoria 10 (funcionário, 0121).
    const today = new Date().toISOString().slice(0, 10) // 'YYYY-MM-DD'
    const rDir = db
      .newQuery(
        "UPDATE members SET vinculo = 'diretoria', valormensal = 0 WHERE categoria != 10 AND vinculo != 'diretoria' AND cpf IS NOT NULL AND cpf != '' AND EXISTS (SELECT 1 FROM diretoria d WHERE d.cpf = members.cpf AND (d.data_fim IS NULL OR d.data_fim = '' OR date(d.data_fim) >= date('" +
          today +
          "')))",
      )
      .execute()
    log('diretoria/conselheiros convertidos para vinculo=diretoria:', rDir.rowsAffected)

    // 3) Gileno dos Santos (controle 14103) => isenção administrativa pontual 'isencao_adm'.
    //    Idempotente: só converte quem ainda é 'associado'.
    const rGil = db
      .newQuery(
        "UPDATE members SET vinculo = 'isencao_adm', valormensal = 0 WHERE controle = 14103 AND vinculo = 'associado'",
      )
      .execute()
    log('Gileno (14103) convertido para isencao_adm:', rGil.rowsAffected)

    // 4) Zera valormensal de todos os isentos (garantia idempotente)
    const rZero = db
      .newQuery(
        "UPDATE members SET valormensal = 0 WHERE vinculo IN ('funcionario', 'diretoria', 'isencao_adm') AND valormensal IS NOT NULL AND valormensal != 0",
      )
      .execute()
    log('valormensal zerado nos isentos:', rZero.rowsAffected)

    // 5) Remove mensalidades pendentes/atrasadas dos isentos — NUNCA toca em
    //    pagamentos já pagos nem em cobranças com boleto Asaas/Stripe em aberto
    //    (mesma proteção da 0122).
    const rDel = db
      .newQuery(
        "DELETE FROM payments WHERE status IN ('pendente', 'atrasado') AND (data_pagamento IS NULL OR data_pagamento = '') AND (valor_total_pago IS NULL OR valor_total_pago = 0) AND (asaas_payment_id IS NULL OR asaas_payment_id = '') AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = '') AND (stripe_session_id IS NULL OR stripe_session_id = '') AND member IS NOT NULL AND member != '' AND EXISTS (SELECT 1 FROM members m WHERE m.id = payments.member AND m.vinculo IN ('funcionario', 'diretoria', 'isencao_adm'))",
      )
      .execute()
    log('mensalidades pendentes removidas dos isentos:', rDel.rowsAffected)
  },
  (app) => {
    // Down: as conversões de dados (diretoria/isencao_adm) permanecem; a opção
    // 'isencao_adm' volta a ser removida do select para restaurar o schema.
    try {
      const col = app.findCollectionByNameOrId('members')
      const field = col.fields.getByName('vinculo')
      if (field) {
        field.values = field.values.filter((v) => v !== 'isencao_adm')
        app.save(col)
      }
    } catch (_) {}
  },
)

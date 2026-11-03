migrate(
  (app) => {
    // Limpeza idempotente de mensalidades em aberto indevidas dos isentos.
    // Após 0121, funcionários (categoria 10) e diretoria ativa viraram isentos
    // (vinculo 'funcionario'/'diretoria', valormensal 0) e ficam fora da geração
    // de cobranças. As mensalidades pendentes/atrasadas geradas ANTES da
    // correção, quando ainda eram 'associado', são indevidas e são removidas.
    //
    // São removidas APENAS cobranças:
    //  - de members hoje isentos (vinculo IN ('funcionario','diretoria'));
    //  - com status pendente ou atrasado (nada já pago é tocado);
    //  - sem data_pagamento e sem valor pago (valor_total_pago = 0);
    //  - sem cobrança externa em aberto (Asaas/Stripe vazios) — evita
    //    desalinhamento com o provedor de boleto.
    const r1 = app
      .db()
      .newQuery(
        "DELETE FROM payments WHERE status IN ('pendente', 'atrasado') AND (data_pagamento IS NULL OR data_pagamento = '') AND (valor_total_pago IS NULL OR valor_total_pago = 0) AND (asaas_payment_id IS NULL OR asaas_payment_id = '') AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = '') AND (stripe_session_id IS NULL OR stripe_session_id = '') AND member IS NOT NULL AND member != '' AND EXISTS (SELECT 1 FROM members m WHERE m.id = payments.member AND m.vinculo IN ('funcionario', 'diretoria'))",
      )
      .execute()

    console.log(
      '[0122_limpar_mensalidades_isentos]',
      'mensalidades indevidas removidas:',
      r1.rowsAffected,
    )
  },
  (app) => {
    // Reversão não aplicável: cobranças indevidas removidas não são
    // recriadas (a geração automática não emite cobrança para isentos).
    console.log('[0122_limpar_mensalidades_isentos] down: no-op')
  },
)

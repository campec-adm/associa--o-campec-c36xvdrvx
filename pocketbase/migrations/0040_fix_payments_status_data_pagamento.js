migrate(
  (app) => {
    // 0040: Correção idempotente de mensalidades com status 'pendente' + data_pagamento + origem
    const correctionText = 'status corrigido por importação — data de pagamento presente'

    app
      .db()
      .newQuery(
        'UPDATE payments SET ' +
          "  status = 'pago', " +
          '  observacao = CASE ' +
          "    WHEN observacao IS NULL OR TRIM(observacao) = '' THEN '" +
          correctionText +
          "' " +
          "    WHEN observacao LIKE '%" +
          correctionText +
          "%' THEN observacao " +
          "    ELSE observacao || ' | ' || '" +
          correctionText +
          "' " +
          '  END, ' +
          "  updated = strftime('%Y-%m-%d %H:%M:%f', 'now') " +
          "WHERE status = 'pendente' " +
          "  AND data_pagamento IS NOT NULL AND TRIM(data_pagamento) != '' " +
          "  AND origem IS NOT NULL AND TRIM(origem) != '' " +
          '  AND (' +
          "    mes_referencia LIKE '2026-07%' " +
          "    OR mes_referencia LIKE '2026-08%' " +
          "    OR mes_referencia LIKE '2026-09%' " +
          '  )',
      )
      .execute()
  },
  (app) => {},
)

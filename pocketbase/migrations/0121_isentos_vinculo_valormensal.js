migrate(
  (app) => {
    // 1) Funcionários: categoria = 10 (FUNC CAMPEC) => vinculo 'funcionario'
    const r1 = app
      .db()
      .newQuery(
        "UPDATE members SET vinculo = 'funcionario' WHERE categoria = 10 AND (vinculo IS NULL OR vinculo = '' OR vinculo != 'funcionario')",
      )
      .execute()

    // 2) Diretoria/conselheiros ativos (data_fim vazia/nula): CPF presente na
    //    coleção 'diretoria' => vinculo 'diretoria'. Chave de ligação = CPF,
    //    mesmo critério usado pelas telas de Diretoria.
    const r2 = app
      .db()
      .newQuery(
        "UPDATE members SET vinculo = 'diretoria' WHERE cpf IS NOT NULL AND cpf != '' AND EXISTS (SELECT 1 FROM diretoria d WHERE d.cpf = members.cpf AND (d.data_fim IS NULL OR d.data_fim = ''))",
      )
      .execute()

    // 3) Zerar valormensal dos novos isentos (apenas se ainda não for 0)
    const r3 = app
      .db()
      .newQuery(
        "UPDATE members SET valormensal = 0 WHERE vinculo IN ('funcionario', 'diretoria') AND valormensal IS NOT NULL AND valormensal != 0",
      )
      .execute()

    console.log(
      '[0121_isentos_vinculo_valormensal]',
      'funcionarios convertidos:',
      r1.rowsAffected,
      '| diretoria convertida:',
      r2.rowsAffected,
      '| valormensal zerado:',
      r3.rowsAffected,
    )
  },
  (app) => {
    // Reversão apenas do vínculo introduzido por esta migration:
    // funcionários (categoria 10) voltam a 'associado'; diretoria ativa também.
    // valormensal não é restaurado (não há valor anterior memorizado).
    app
      .db()
      .newQuery(
        "UPDATE members SET vinculo = 'associado' WHERE categoria = 10 AND vinculo = 'funcionario'",
      )
      .execute()
    app
      .db()
      .newQuery(
        "UPDATE members SET vinculo = 'associado' WHERE cpf IS NOT NULL AND cpf != '' AND vinculo = 'diretoria' AND EXISTS (SELECT 1 FROM diretoria d WHERE d.cpf = members.cpf AND (d.data_fim IS NULL OR d.data_fim = ''))",
      )
      .execute()
  },
)

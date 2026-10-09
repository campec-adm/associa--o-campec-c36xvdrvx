migrate(
  (app) => {
    // Alinhar a forma_cobranca de cobranças em aberto (pendentes e atrasadas)
    // com a forma de desconto do cadastro de cada associado (members.formadesconto).
    // Cobranças já pagas (status = 'pago') NUNCA são alteradas para preservar integridade histórica.
    //
    // Mapeamento:
    // members.formadesconto = 1 -> 'holerite'
    // members.formadesconto = 2 -> 'debito'
    // members.formadesconto = 3 -> 'boleto'

    // 1. Atualizar para boleto (código 3)
    const resBoleto = app
      .db()
      .newQuery(
        `UPDATE payments
         SET forma_cobranca = 'boleto'
         WHERE status IN ('pendente', 'atrasado')
           AND member IN (
             SELECT id FROM members
             WHERE formadesconto = 3
           )
           AND (forma_cobranca IS NULL OR forma_cobranca != 'boleto')`,
      )
      .execute()

    // 2. Atualizar para debito (código 2)
    const resDebito = app
      .db()
      .newQuery(
        `UPDATE payments
         SET forma_cobranca = 'debito'
         WHERE status IN ('pendente', 'atrasado')
           AND member IN (
             SELECT id FROM members
             WHERE formadesconto = 2
           )
           AND (forma_cobranca IS NULL OR forma_cobranca != 'debito')`,
      )
      .execute()

    // 3. Atualizar para holerite (código 1)
    const resHolerite = app
      .db()
      .newQuery(
        `UPDATE payments
         SET forma_cobranca = 'holerite'
         WHERE status IN ('pendente', 'atrasado')
           AND member IN (
             SELECT id FROM members
             WHERE formadesconto = 1
           )
           AND (forma_cobranca IS NULL OR forma_cobranca != 'holerite')`,
      )
      .execute()

    console.log(
      '[Migration 0032] Formas de cobrança alinhadas com sucesso para pagamentos em aberto.',
    )
  },
  (app) => {
    // Reversão não é necessária pois trata-se de correção de dados inconsistentes
  },
)

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    // 1. Atualizar select forma_cobranca para incluir 'cartao' alem de holerite, boleto, debito
    const formaField = col.fields.getByName('forma_cobranca')
    if (formaField) {
      formaField.values = ['holerite', 'boleto', 'debito', 'cartao']
      formaField.maxSelect = 1
    }

    // 2. Adicionar stripe_session_id
    if (!col.fields.getByName('stripe_session_id')) {
      col.fields.add(
        new TextField({
          name: 'stripe_session_id',
          required: false,
        }),
      )
    }

    // 3. Adicionar stripe_payment_intent_id
    if (!col.fields.getByName('stripe_payment_intent_id')) {
      col.fields.add(
        new TextField({
          name: 'stripe_payment_intent_id',
          required: false,
        }),
      )
    }

    // 4. Adicionar stripe_customer_id
    if (!col.fields.getByName('stripe_customer_id')) {
      col.fields.add(
        new TextField({
          name: 'stripe_customer_id',
          required: false,
        }),
      )
    }

    // 5. Adicionar origem ('manual' | 'lote' | 'asaas' | 'stripe')
    if (!col.fields.getByName('origem')) {
      col.fields.add(
        new TextField({
          name: 'origem',
          required: false,
        }),
      )
    }

    // 6. Adicionar indices para busca rapida
    try {
      col.addIndex('idx_payments_stripe_session_id', false, 'stripe_session_id', '')
    } catch (_) {}

    try {
      col.addIndex('idx_payments_stripe_payment_intent_id', false, 'stripe_payment_intent_id', '')
    } catch (_) {}

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.removeIndex('idx_payments_stripe_payment_intent_id')
    } catch (_) {}
    try {
      col.removeIndex('idx_payments_stripe_session_id')
    } catch (_) {}
    try {
      col.fields.removeByName('origem')
    } catch (_) {}
    try {
      col.fields.removeByName('stripe_customer_id')
    } catch (_) {}
    try {
      col.fields.removeByName('stripe_payment_intent_id')
    } catch (_) {}
    try {
      col.fields.removeByName('stripe_session_id')
    } catch (_) {}
    app.save(col)
  },
)

migrate(
  (app) => {
    // 1. Criar coleção `unmatched_asaas_payments` para fila de pagamentos não conciliados do Asaas
    const unmatched = new Collection({
      name: 'unmatched_asaas_payments',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: '', // público / webhook pode criar se necessário
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'asaas_payment_id', type: 'text', required: true },
        { name: 'asaas_customer_id', type: 'text', required: false },
        { name: 'customer_name', type: 'text', required: false },
        { name: 'customer_cpf', type: 'text', required: false },
        { name: 'customer_email', type: 'text', required: false },
        { name: 'valor', type: 'number', required: false },
        { name: 'billing_type', type: 'text', required: false },
        { name: 'payment_date', type: 'date', required: false },
        { name: 'due_date', type: 'date', required: false },
        { name: 'event', type: 'text', required: false },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'conciliado', 'ignorado'],
          maxSelect: 1,
        },
        { name: 'motivo', type: 'text', required: false },
        { name: 'raw_payload', type: 'json', required: false },
        {
          name: 'member_candidato',
          type: 'relation',
          required: false,
          collectionId: app.findCollectionByNameOrId('members').id,
          maxSelect: 1,
        },
        {
          name: 'payment_conciliado',
          type: 'relation',
          required: false,
          collectionId: app.findCollectionByNameOrId('payments').id,
          maxSelect: 1,
        },
        { name: 'conciliado_por', type: 'text', required: false },
        { name: 'data_conciliacao', type: 'date', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_unmatched_asaas_pay_id ON unmatched_asaas_payments (asaas_payment_id)',
        'CREATE INDEX idx_unmatched_asaas_status ON unmatched_asaas_payments (status)',
        'CREATE INDEX idx_unmatched_asaas_cpf ON unmatched_asaas_payments (customer_cpf)',
      ],
    })
    app.save(unmatched)

    // 2. Tarefa 2: Atualizar em lote o valor da mensalidade de todos para R$ 105,00
    // (a) Atualizar coleção members: valormensal = 105 para todos os associados não isentos
    // Regra de isenção no sistema: vínculo "funcionario" ou "diretoria" têm isenção (valormensal = 0).
    // Membros associados ativos e existentes passam a valormensal = 105.0.
    const resMembers = app
      .db()
      .newQuery(
        `UPDATE members
         SET valormensal = 105.0
         WHERE (vinculo IS NULL OR vinculo = '' OR vinculo = 'associado')`,
      )
      .execute()

    console.log('[Migration 0016] Membros associados atualizados com valormensal = 105.0')

    // (b) Atualizar coleção payments: mensalidades pendentes/atrasadas ou com valor != 105
    // Atualiza pagamentos pendentes ou atrasados para R$ 105.00
    // Preserva eventuais pagamentos de membros funcionários se isentos
    const resPayments = app
      .db()
      .newQuery(
        `UPDATE payments
         SET valor = 105.0
         WHERE status IN ('pendente', 'atrasado')
           AND member IN (
             SELECT id FROM members
             WHERE (vinculo IS NULL OR vinculo = '' OR vinculo = 'associado')
           )`,
      )
      .execute()

    console.log('[Migration 0016] Mensalidades pendentes/atrasadas atualizadas com valor = 105.0')
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('unmatched_asaas_payments'))
    } catch (_) {}
  },
)

migrate(
  (app) => {
    let benefitReqColId = ''
    try {
      benefitReqColId = app.findCollectionByNameOrId('benefit_requests').id
    } catch (_) {}

    let membersColId = ''
    try {
      membersColId = app.findCollectionByNameOrId('members').id
    } catch (_) {}

    const benefitPayments = new Collection({
      name: 'benefit_payments',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        // Relação com o requerimento de benefício
        ...(benefitReqColId
          ? [
              {
                name: 'benefit_request',
                type: 'relation',
                collectionId: benefitReqColId,
                required: false,
                maxSelect: 1,
              },
            ]
          : []),
        // Relação com o associado
        ...(membersColId
          ? [
              {
                name: 'member',
                type: 'relation',
                collectionId: membersColId,
                required: false,
                maxSelect: 1,
              },
            ]
          : []),
        { name: 'member_cpf', type: 'text', required: true },
        { name: 'member_nome', type: 'text', required: true },

        // Tipo do benefício
        {
          name: 'benefit_type',
          type: 'select',
          required: true,
          values: ['funeral_conjuge', 'natalidade', 'solidariedade'],
          maxSelect: 1,
        },

        // Valor financeiro a pagar
        { name: 'valor', type: 'number', required: false },

        // Dados bancários e PIX copiados da solicitação aprovada
        { name: 'banco', type: 'text', required: false },
        { name: 'agencia', type: 'text', required: false },
        { name: 'conta', type: 'text', required: false },
        { name: 'dgconta', type: 'text', required: false },
        { name: 'chave_pix', type: 'text', required: false },
        { name: 'tipo_chave_pix', type: 'text', required: false },

        // Status do pagamento na fila
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['aguardando', 'pago'],
          maxSelect: 1,
        },

        // Auditoria da aprovação (aprovado por X)
        { name: 'aprovado_por', type: 'text', required: false },
        { name: 'aprovado_em', type: 'date', required: false },

        // Execução do pagamento (pago por Y)
        { name: 'pago_em', type: 'date', required: false },
        { name: 'pago_por', type: 'text', required: false },
        { name: 'observacao_pagamento', type: 'text', required: false },

        // Comprovante de pagamento opcional (recibo/upload)
        {
          name: 'comprovante',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },

        // Autodatas obrigatórias
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_benefit_pay_req ON benefit_payments (benefit_request)',
        'CREATE INDEX idx_benefit_pay_cpf ON benefit_payments (member_cpf)',
        'CREATE INDEX idx_benefit_pay_status ON benefit_payments (status)',
        'CREATE INDEX idx_benefit_pay_created ON benefit_payments (created)',
      ],
    })

    app.save(benefitPayments)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('benefit_payments'))
    } catch (_) {}
  },
)

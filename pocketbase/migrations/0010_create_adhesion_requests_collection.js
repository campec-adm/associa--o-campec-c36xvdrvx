migrate(
  (app) => {
    const adhesionRequests = new Collection({
      name: 'adhesion_requests',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: '', // Público para permitir envio de ficha sem autenticação
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        // Tipo do pedido: adesão ou recadastramento
        {
          name: 'modo',
          type: 'select',
          required: true,
          values: ['adesao', 'recadastramento'],
          maxSelect: 1,
        },
        // Status da análise
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'aprovada', 'rejeitada'],
          maxSelect: 1,
        },
        // Dados Pessoais do Titular
        { name: 'cpf', type: 'text', required: true },
        { name: 'nome', type: 'text', required: true },
        { name: 'dtanasc', type: 'date', required: false },
        { name: 'telefone', type: 'text', required: false },
        { name: 'email', type: 'text', required: false },
        { name: 'categoria', type: 'number', required: false, onlyInt: true },
        // Endereço
        { name: 'endereco', type: 'text', required: false },
        { name: 'numero', type: 'text', required: false },
        { name: 'compl', type: 'text', required: false },
        { name: 'bairro', type: 'text', required: false },
        { name: 'cidade', type: 'text', required: false },
        { name: 'estado', type: 'text', required: false },
        { name: 'cep', type: 'text', required: false },
        // Forma de Pagamento e Dados Bancários
        { name: 'formadesconto', type: 'number', required: false, onlyInt: true },
        { name: 'banco', type: 'text', required: false },
        { name: 'agencia', type: 'text', required: false },
        { name: 'dgagen', type: 'text', required: false },
        { name: 'conta', type: 'text', required: false },
        { name: 'dgconta', type: 'text', required: false },
        // Dependentes / Beneficiários em JSON
        { name: 'dependentes_json', type: 'json', required: false },
        // Declarações e Aceites Obrigatórios
        { name: 'declaracao_maior_70', type: 'bool', required: false },
        { name: 'declaracao_estatuto', type: 'bool', required: false },
        { name: 'data_preenchimento', type: 'date', required: false },
        // Arquivos de Validação de Identidade
        {
          name: 'assinatura_arquivo',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        },
        {
          name: 'documento_foto',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'selfie_documento',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
        // Decisão interna (Auditoria do processo)
        { name: 'motivo_rejeicao', type: 'text', required: false },
        { name: 'decidido_por', type: 'text', required: false },
        { name: 'data_decisao', type: 'date', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_adhesion_cpf ON adhesion_requests (cpf)',
        'CREATE INDEX idx_adhesion_status ON adhesion_requests (status)',
        'CREATE INDEX idx_adhesion_modo ON adhesion_requests (modo)',
        'CREATE INDEX idx_adhesion_created ON adhesion_requests (created)',
      ],
    })
    app.save(adhesionRequests)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('adhesion_requests'))
    } catch (_) {}
  },
)

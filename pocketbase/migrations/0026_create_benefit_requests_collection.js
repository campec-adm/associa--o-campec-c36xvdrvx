migrate(
  (app) => {
    let membersColId = ''
    try {
      membersColId = app.findCollectionByNameOrId('members').id
    } catch (_) {}

    const benefitRequests = new Collection({
      name: 'benefit_requests',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        // Tipo do benefício solicitado
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['funeral_conjuge', 'natalidade', 'solidariedade'],
          maxSelect: 1,
        },
        // Status da solicitação
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'aprovada', 'rejeitada'],
          maxSelect: 1,
        },
        // Relação e identificação do associado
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
        { name: 'member_adesao', type: 'date', required: false },
        { name: 'member_rg', type: 'text', required: false },
        { name: 'member_dtanasc', type: 'date', required: false },
        { name: 'member_telefone', type: 'text', required: false },
        { name: 'member_email', type: 'text', required: false },
        { name: 'member_endereco', type: 'text', required: false },
        { name: 'member_categoria', type: 'number', required: false, onlyInt: true },

        // Dados bancários / PIX
        { name: 'banco', type: 'text', required: false },
        { name: 'agencia', type: 'text', required: false },
        { name: 'conta', type: 'text', required: false },
        { name: 'dgconta', type: 'text', required: false },
        { name: 'chave_pix', type: 'text', required: false },
        { name: 'tipo_chave_pix', type: 'text', required: false },

        // Dados do fato gerador do benefício
        { name: 'data_fato', type: 'date', required: true },
        { name: 'valor_solicitado', type: 'number', required: false },
        { name: 'descricao_fato', type: 'text', required: false },

        // Campos específicos por tipo
        // Funeral do Cônjuge:
        { name: 'nome_conjuge', type: 'text', required: false },
        { name: 'cpf_conjuge', type: 'text', required: false },
        { name: 'data_falecimento', type: 'date', required: false },

        // Natalidade:
        { name: 'nome_filho', type: 'text', required: false },
        { name: 'nome_mae', type: 'text', required: false },
        { name: 'data_nascimento_filho', type: 'date', required: false },

        // Solidariedade:
        { name: 'tipo_ocorrencia', type: 'text', required: false },
        { name: 'numero_boletim', type: 'text', required: false },

        // Validações de prazo gravadas para auditoria
        { name: 'carencia_dias_cumpridos', type: 'number', required: false, onlyInt: true },
        { name: 'carencia_valida', type: 'bool', required: false },
        { name: 'prescricao_dias_decorridos', type: 'number', required: false, onlyInt: true },
        { name: 'prescricao_valida', type: 'bool', required: false },

        // Arquivos de documentos anexados
        {
          name: 'doc_solicitante',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'doc_obito',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'doc_casamento_uniao',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'doc_nascimento',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'doc_boletim_ocorrencia',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },
        {
          name: 'doc_outros',
          type: 'file',
          required: false,
          maxSelect: 5,
          maxSize: 10485760, // 10 MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        },

        // Arquivamento na pasta de documentos do associado
        { name: 'arquivado_documentos', type: 'bool', required: false },
        { name: 'arquivado_em', type: 'date', required: false },

        // Análise e aprovação
        { name: 'solicitado_por', type: 'text', required: false },
        { name: 'decidido_por', type: 'text', required: false },
        { name: 'data_decisao', type: 'date', required: false },
        { name: 'motivo_decisao', type: 'text', required: false },

        // Autodatas obrigatórias
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_benefit_req_cpf ON benefit_requests (member_cpf)',
        'CREATE INDEX idx_benefit_req_tipo ON benefit_requests (tipo)',
        'CREATE INDEX idx_benefit_req_status ON benefit_requests (status)',
        'CREATE INDEX idx_benefit_req_data_fato ON benefit_requests (data_fato)',
        'CREATE INDEX idx_benefit_req_created ON benefit_requests (created)',
      ],
    })

    app.save(benefitRequests)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('benefit_requests'))
    } catch (_) {}
  },
)

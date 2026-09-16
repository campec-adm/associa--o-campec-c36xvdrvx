migrate(
  (app) => {
    // 1. members
    const members = new Collection({
      name: 'members',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'controle', type: 'number', required: false, onlyInt: true },
        { name: 'categoria', type: 'number', required: false, onlyInt: true },
        { name: 'cpf', type: 'text', required: false },
        { name: 'nome', type: 'text', required: true },
        { name: 'dtanasc', type: 'date', required: false },
        { name: 'endereco', type: 'text', required: false },
        { name: 'numero', type: 'text', required: false },
        { name: 'bairro', type: 'text', required: false },
        { name: 'compl', type: 'text', required: false },
        { name: 'cidade', type: 'text', required: false },
        { name: 'estado', type: 'text', required: false },
        { name: 'cep', type: 'text', required: false },
        { name: 'telefone', type: 'text', required: false },
        { name: 'email', type: 'text', required: false },
        { name: 'formadesconto', type: 'number', required: false, onlyInt: true },
        { name: 'banco', type: 'text', required: false },
        { name: 'agencia', type: 'text', required: false },
        { name: 'dgagen', type: 'text', required: false },
        { name: 'conta', type: 'text', required: false },
        { name: 'dgconta', type: 'text', required: false },
        { name: 'valormensal', type: 'number', required: false },
        { name: 'adesao', type: 'date', required: false },
        { name: 'motivo_exclusao', type: 'text', required: false },
        { name: 'data_exclusao', type: 'date', required: false },
        { name: 'data_inclusao', type: 'date', required: false },
        { name: 'usuario_inclusao', type: 'text', required: false },
        { name: 'usuario_alteracao', type: 'text', required: false },
        { name: 'data_alteracao', type: 'date', required: false },
        { name: 'direito_seguro', type: 'text', required: false },
        { name: 'NUAvebcSCC', type: 'text', required: false },
        { name: 'NumCtrlConsigrio', type: 'text', required: false },
        { name: 'captacao', type: 'text', required: false },
        {
          name: 'vinculo',
          type: 'select',
          required: false,
          values: ['associado', 'funcionario', 'diretoria'],
          maxSelect: 1,
        },
        { name: 'usuario_sistema', type: 'bool', required: false },
        {
          name: 'perfil',
          type: 'select',
          required: false,
          values: ['atendente', 'analista', 'admin'],
          maxSelect: 1,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_members_cpf ON members (cpf) WHERE cpf IS NOT NULL AND cpf != ""',
        'CREATE UNIQUE INDEX idx_members_controle ON members (controle) WHERE controle IS NOT NULL AND controle != 0',
        'CREATE INDEX idx_members_nome ON members (nome)',
        'CREATE INDEX idx_members_vinculo ON members (vinculo)',
        'CREATE INDEX idx_members_categoria ON members (categoria)',
      ],
    })
    app.save(members)

    // 2. benefits
    const benefits = new Collection({
      name: 'benefits',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'descricao', type: 'text', required: false },
        { name: 'icone', type: 'text', required: false },
        {
          name: 'situacao',
          type: 'select',
          required: true,
          values: ['ativo', 'inativo'],
          maxSelect: 1,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_benefits_situacao ON benefits (situacao)'],
    })
    app.save(benefits)

    // 3. services
    const services = new Collection({
      name: 'services',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['advogado', 'pilates', 'massagista', 'outros'],
          maxSelect: 1,
        },
        { name: 'prestador', type: 'text', required: true },
        { name: 'descricao', type: 'text', required: false },
        { name: 'dias_semana', type: 'text', required: false },
        { name: 'horario', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_services_tipo ON services (tipo)',
        'CREATE INDEX idx_services_prestador ON services (prestador)',
      ],
    })
    app.save(services)

    // 4. member_audit_log
    const memberAuditLog = new Collection({
      name: 'member_audit_log',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'member',
          type: 'relation',
          required: false,
          collectionId: members.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'campo', type: 'text', required: true },
        { name: 'valor_antigo', type: 'text', required: false },
        { name: 'valor_novo', type: 'text', required: false },
        { name: 'usuario', type: 'text', required: false },
        { name: 'data', type: 'date', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_audit_member ON member_audit_log (member)'],
    })
    app.save(memberAuditLog)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('member_audit_log'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('services'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('benefits'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('members'))
    } catch (_) {}
  },
)

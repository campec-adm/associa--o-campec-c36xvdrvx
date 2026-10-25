migrate(
  (app) => {
    // 1. Coleção legal_cases
    let legalCasesCol
    try {
      legalCasesCol = app.findCollectionByNameOrId('legal_cases')
    } catch (_) {
      const membersCol = app.findCollectionByNameOrId('members')
      legalCasesCol = new Collection({
        name: 'legal_cases',
        type: 'base',
        listRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        viewRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        createRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        fields: [
          {
            name: 'member',
            type: 'relation',
            required: false,
            collectionId: membersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'member_cpf',
            type: 'text',
            required: false,
          },
          {
            name: 'member_nome',
            type: 'text',
            required: true,
          },
          {
            name: 'tipo',
            type: 'select',
            required: true,
            values: ['consulta', 'processo'],
            maxSelect: 1,
          },
          {
            name: 'numero_processo',
            type: 'text',
            required: false,
          },
          {
            name: 'assunto',
            type: 'text',
            required: true,
          },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['aberto', 'acompanhamento', 'concluido', 'arquivado'],
            maxSelect: 1,
          },
          {
            name: 'registrado_por',
            type: 'text',
            required: false,
          },
          {
            name: 'criado_a_partir_da_agenda',
            type: 'bool',
            required: false,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
        indexes: [
          'CREATE INDEX idx_legal_cases_cpf ON legal_cases (member_cpf)',
          'CREATE INDEX idx_legal_cases_status ON legal_cases (status)',
          'CREATE INDEX idx_legal_cases_tipo ON legal_cases (tipo)',
          'CREATE INDEX idx_legal_cases_created ON legal_cases (created DESC)',
        ],
      })
      app.save(legalCasesCol)
    }

    // 2. Coleção legal_case_events
    try {
      app.findCollectionByNameOrId('legal_case_events')
    } catch (_) {
      const savedLegalCases = app.findCollectionByNameOrId('legal_cases')
      const legalCaseEvents = new Collection({
        name: 'legal_case_events',
        type: 'base',
        listRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        viewRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        createRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        fields: [
          {
            name: 'case',
            type: 'relation',
            required: true,
            collectionId: savedLegalCases.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'tipo',
            type: 'select',
            required: true,
            values: ['atendimento', 'email'],
            maxSelect: 1,
          },
          {
            name: 'data',
            type: 'date',
            required: true,
          },
          {
            name: 'descricao',
            type: 'text',
            required: true,
          },
          {
            name: 'autor',
            type: 'text',
            required: false,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
        indexes: [
          'CREATE INDEX idx_legal_events_case ON legal_case_events (case)',
          'CREATE INDEX idx_legal_events_tipo ON legal_case_events (tipo)',
          'CREATE INDEX idx_legal_events_data ON legal_case_events (data DESC)',
        ],
      })
      app.save(legalCaseEvents)
    }
  },
  (app) => {
    try {
      const eventsCol = app.findCollectionByNameOrId('legal_case_events')
      app.delete(eventsCol)
    } catch (_) {}

    try {
      const casesCol = app.findCollectionByNameOrId('legal_cases')
      app.delete(casesCol)
    } catch (_) {}
  },
)

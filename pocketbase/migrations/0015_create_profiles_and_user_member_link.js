migrate(
  (app) => {
    // 1. Criar coleção `profiles`
    const profiles = new Collection({
      name: 'profiles',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      updateRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'codigo', type: 'text', required: false },
        { name: 'descricao', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_profiles_nome ON profiles (nome)'],
    })
    app.save(profiles)

    // Seed dos 3 perfis básicos: Administrador, Analista, Atendente
    const seedProfiles = [
      {
        nome: 'Administrador',
        codigo: 'admin',
        descricao:
          'Acesso total a todos os módulos, configurações da retaguarda e gestão de usuários.',
      },
      {
        nome: 'Analista',
        codigo: 'analista',
        descricao: 'Acesso operacional avançado aos associados, relatórios e documentos.',
      },
      {
        nome: 'Atendente',
        codigo: 'atendente',
        descricao: 'Acesso de consulta e atendimento básico de associados.',
      },
    ]

    for (const sp of seedProfiles) {
      try {
        const record = new Record(profiles, {
          nome: sp.nome,
          codigo: sp.codigo,
          descricao: sp.descricao,
        })
        app.save(record)
      } catch (err) {
        console.log('[Migration 0015] Erro ao criar seed profile:', sp.nome, err)
      }
    }

    // 2. Adicionar campos de vínculo de associado na coleção `users`
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    let usersChanged = false

    if (!users.fields.getByName('member_id')) {
      users.fields.add(
        new TextField({
          name: 'member_id',
          required: false,
        }),
      )
      usersChanged = true
    }

    if (!users.fields.getByName('member_cpf')) {
      users.fields.add(
        new TextField({
          name: 'member_cpf',
          required: false,
        }),
      )
      usersChanged = true
    }

    if (!users.fields.getByName('member_nome')) {
      users.fields.add(
        new TextField({
          name: 'member_nome',
          required: false,
        }),
      )
      usersChanged = true
    }

    if (usersChanged) {
      app.save(users)
    }
  },
  (app) => {
    // Reversão
    try {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      const memberIdField = users.fields.getByName('member_id')
      if (memberIdField) users.fields.remove(memberIdField.id)
      const memberCpfField = users.fields.getByName('member_cpf')
      if (memberCpfField) users.fields.remove(memberCpfField.id)
      const memberNomeField = users.fields.getByName('member_nome')
      if (memberNomeField) users.fields.remove(memberNomeField.id)
      app.save(users)
    } catch (_) {}

    try {
      app.delete(app.findCollectionByNameOrId('profiles'))
    } catch (_) {}
  },
)

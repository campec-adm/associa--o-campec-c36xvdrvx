migrate(
  (app) => {
    // 1. Atualizar SelectField 'perfil' na coleção users para incluir 'profissional'
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    const perfilField = users.fields.getByName('perfil')
    if (perfilField) {
      perfilField.values = ['admin', 'analista', 'atendente', 'profissional']
    } else {
      users.fields.add(
        new SelectField({
          name: 'perfil',
          required: false,
          values: ['admin', 'analista', 'atendente', 'profissional'],
          maxSelect: 1,
        }),
      )
    }

    // Adicionar campo de vínculo opcional ao serviço (service_id) no usuário profissional
    if (!users.fields.getByName('service_id')) {
      users.fields.add(
        new TextField({
          name: 'service_id',
          required: false,
        }),
      )
    }

    app.save(users)

    // 2. Garantir registro na tabela profiles com o perfil 'Profissional'
    try {
      const profiles = app.findCollectionByNameOrId('profiles')
      try {
        app.findFirstRecordByData('profiles', 'codigo', 'profissional')
      } catch (_) {
        const profRecord = new Record(profiles, {
          nome: 'Profissional',
          codigo: 'profissional',
          descricao:
            'Acesso exclusivo à própria agenda de atendimentos para visualização e bloqueio de horários.',
        })
        app.save(profRecord)
      }
    } catch (e) {
      console.log('[Migration 0019] Aviso profiles:', e)
    }
  },
  (app) => {
    try {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      const perfilField = users.fields.getByName('perfil')
      if (perfilField) {
        perfilField.values = ['admin', 'analista', 'atendente']
        app.save(users)
      }
    } catch (_) {}
  },
)

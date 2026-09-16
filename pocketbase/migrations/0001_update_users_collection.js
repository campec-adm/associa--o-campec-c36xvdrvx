migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    if (!users.fields.getByName('perfil')) {
      users.fields.add(
        new SelectField({
          name: 'perfil',
          required: false,
          values: ['admin', 'analista', 'atendente'],
          maxSelect: 1,
        }),
      )
    }

    if (!users.fields.getByName('usuario_sistema')) {
      users.fields.add(
        new BoolField({
          name: 'usuario_sistema',
          required: false,
        }),
      )
    }

    if (!users.fields.getByName('nome_completo')) {
      users.fields.add(
        new TextField({
          name: 'nome_completo',
          required: false,
        }),
      )
    }

    users.listRule = "@request.auth.id != ''"
    users.viewRule = "@request.auth.id != ''"
    users.updateRule = "@request.auth.id != ''"
    users.createRule = "@request.auth.id != '' && @request.auth.perfil = 'admin'"
    users.deleteRule = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    const perfilField = users.fields.getByName('perfil')
    if (perfilField) users.fields.remove(perfilField.id)
    const usuarioSistemaField = users.fields.getByName('usuario_sistema')
    if (usuarioSistemaField) users.fields.remove(usuarioSistemaField.id)
    const nomeCompletoField = users.fields.getByName('nome_completo')
    if (nomeCompletoField) users.fields.remove(nomeCompletoField.id)
    app.save(users)
  },
)

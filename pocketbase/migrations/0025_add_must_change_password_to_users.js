migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    if (!users.fields.getByName('must_change_password')) {
      users.fields.add(
        new BoolField({
          name: 'must_change_password',
          required: false,
        }),
      )
      app.save(users)
    }

    // Garantir que todos os usuários existentes atualmente tenham must_change_password = false
    // para não quebrar o login ou fluxo atual dos administradores e operadores já cadastrados.
    app
      .db()
      .newQuery(
        'UPDATE users SET must_change_password = 0 WHERE must_change_password IS NULL OR must_change_password = 1',
      )
      .execute()
  },
  (app) => {
    try {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      const field = users.fields.getByName('must_change_password')
      if (field) {
        users.fields.remove(field.id)
        app.save(users)
      }
    } catch (_) {}
  },
)

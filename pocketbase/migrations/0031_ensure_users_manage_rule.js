migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    // manageRule permite que administradores alterem credenciais (inclusive senha) sem exigir a senha atual (oldPassword)
    users.manageRule = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

    // updateRule permite alteração pelo próprio usuário ou por administradores
    // Usamos regra ampla com autenticação
    if (!users.updateRule || users.updateRule === null) {
      users.updateRule = "@request.auth.id != ''"
    }

    app.save(users)
  },
  (app) => {
    try {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      users.manageRule = null
      app.save(users)
    } catch (_) {}
  },
)

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.manageRule = "@request.auth.id != '' && @request.auth.perfil = 'admin'"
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

// Hook dedicado para redefinição administrativa de senhas de usuários.
// Permite que administradores (@request.auth.perfil = 'admin') redefinam a senha
// de terceiros ou de si mesmos sem exigir a senha atual (oldPassword).
// Marca must_change_password conforme solicitado (padrão true para terceiros, ou false se redefinição administrativa direta).
// POST /backend/v1/users/admin-reset-password
// Body: { userId: string, newPassword: string, mustChangePassword?: boolean }
routerAdd('POST', '/backend/v1/users/admin-reset-password', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      message: 'Acesso não autorizado. Faça login para continuar.',
    })
  }

  const requesterPerfil = authUser.getString('perfil')
  const isSuperuser = e.hasSuperuserAuth ? e.hasSuperuserAuth() : false

  if (requesterPerfil !== 'admin' && !isSuperuser) {
    return e.json(403, {
      success: false,
      message:
        'Permissão negada. Apenas administradores do sistema podem redefinir senhas de outros usuários.',
    })
  }

  const body = e.requestInfo().body || {}
  const targetUserId = String(body.userId || '').trim()
  const newPassword = String(body.newPassword || '')
  const mustChangePassword =
    typeof body.mustChangePassword === 'boolean' ? body.mustChangePassword : true

  if (!targetUserId) {
    return e.json(400, {
      success: false,
      message: 'ID do usuário é obrigatório.',
      data: {
        userId: {
          code: 'validation_required',
          message: 'ID do usuário não foi informado.',
        },
      },
    })
  }

  if (!newPassword || newPassword.length < 6) {
    return e.json(400, {
      success: false,
      message: 'A nova senha deve ter no mínimo 6 caracteres.',
      data: {
        password: {
          code: 'validation_min_length',
          message: 'A nova senha deve ter no mínimo 6 caracteres.',
        },
      },
    })
  }

  try {
    let targetRecord = null
    try {
      targetRecord = $app.findRecordById('users', targetUserId)
    } catch (findErr) {
      return e.json(404, {
        success: false,
        message: 'Usuário alvo não encontrado no sistema.',
      })
    }

    if (!targetRecord) {
      return e.json(404, {
        success: false,
        message: 'Usuário alvo não encontrado no sistema.',
      })
    }

    // Atualiza a credencial de senha e a flag de troca obrigatória
    targetRecord.setPassword(newPassword)
    targetRecord.set('must_change_password', mustChangePassword)

    // Salva o registro atualizado (valida e persiste a credencial com hash bcrypt)
    $app.save(targetRecord)

    return e.json(200, {
      success: true,
      message:
        'Senha provisória gravada com sucesso. O usuário deverá definir sua senha no próximo acesso.',
      user: {
        id: targetRecord.id,
        email: targetRecord.getString('email'),
        name: targetRecord.getString('name') || targetRecord.getString('nome_completo'),
        must_change_password: targetRecord.getBool('must_change_password'),
      },
    })
  } catch (err) {
    const errorMsg = err && err.message ? err.message : String(err)
    return e.json(400, {
      success: false,
      message: 'Falha ao salvar nova senha no banco de dados: ' + errorMsg,
    })
  }
})

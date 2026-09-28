// Hook para impedir que usuários não administradores alterem usuario_sistema e perfil em members
onRecordCreateRequest((e) => {
  const authRecord = e.auth
  const isSuperuser = authRecord && authRecord.isSuperuser && authRecord.isSuperuser()
  const isAdmin = authRecord && (authRecord.getString('perfil') === 'admin' || isSuperuser)

  const body = e.requestInfo().body || {}
  const hasUsuarioSistema = body.usuario_sistema !== undefined && body.usuario_sistema !== null
  const hasPerfil =
    body.perfil !== undefined && body.perfil !== null && String(body.perfil).trim() !== ''

  // Se o usuário não for admin e tentar definir usuario_sistema ou perfil
  if (!isAdmin && (hasUsuarioSistema || hasPerfil)) {
    // Se o valor enviado for para habilitar ou alterar o perfil padrão, recusa
    if (Boolean(body.usuario_sistema) === true || hasPerfil) {
      throw new ForbiddenError(
        'Apenas administradores podem conceder acesso ao sistema ou definir perfis de usuários.',
      )
    }
    // Se enviou usuario_sistema = false / vazio, garante que fique falso/vazio
    e.record.set('usuario_sistema', false)
    e.record.set('perfil', null)
  }

  e.next()
}, 'members')

onRecordUpdateRequest((e) => {
  const authRecord = e.auth
  const isSuperuser = authRecord && authRecord.isSuperuser && authRecord.isSuperuser()
  const isAdmin = authRecord && (authRecord.getString('perfil') === 'admin' || isSuperuser)

  if (!isAdmin) {
    const original = e.record.original()
    const origUsuarioSistema = Boolean(original.get('usuario_sistema'))
    const origPerfil = original.getString('perfil') || ''

    const body = e.requestInfo().body || {}
    const bodyHasUsuarioSistema =
      body.usuario_sistema !== undefined && body.usuario_sistema !== null
    const bodyHasPerfil = body.perfil !== undefined && body.perfil !== null

    // Verificar se houve tentativa de alteração
    if (bodyHasUsuarioSistema) {
      const nextUsuarioSistema = Boolean(body.usuario_sistema)
      if (nextUsuarioSistema !== origUsuarioSistema) {
        throw new ForbiddenError(
          'Apenas administradores podem alterar o status de Usuário do Sistema.',
        )
      }
    }

    if (bodyHasPerfil) {
      const nextPerfil = String(body.perfil || '').trim()
      if (nextPerfil !== origPerfil) {
        throw new ForbiddenError(
          'Apenas administradores podem alterar o perfil de permissão do associado.',
        )
      }
    }

    // Garante que o registro retém os valores originais mesmo se passarem despercebidos
    e.record.set('usuario_sistema', origUsuarioSistema)
    e.record.set('perfil', origPerfil || null)
  }

  e.next()
}, 'members')

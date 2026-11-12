// Endpoint autenticado para zerar com segurança uma coleção operacional
// Restrito a usuários com perfil 'admin' autenticados
// POST /backend/v1/admin/collections/truncate
// Body: { collectionName: string, confirmation: string }
routerAdd('POST', '/backend/v1/admin/collections/truncate', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }

  const userPerfil = authUser.getString('perfil')
  if (userPerfil !== 'admin') {
    return e.json(403, {
      success: false,
      error: 'Apenas administradores podem zerar coleções.',
    })
  }

  const body = e.requestInfo().body || {}
  const collectionName = String(body.collectionName || '')
    .trim()
    .toLowerCase()
  const confirmation = String(body.confirmation || '').trim()

  if (confirmation !== 'ZERAR') {
    return e.json(400, {
      success: false,
      error: 'Confirmação inválida. É obrigatório digitar ZERAR.',
    })
  }

  // Lista estrita de coleções operacionais permitidas
  const ALLOWED_COLLECTIONS = [
    'members',
    'excluidos',
    'dependents',
    'payments',
    'member_benefits',
    'appointments',
    'documents',
    'diretoria',
    'employees',
    'services',
    'benefits',
    'exclusion_reasons',
    'benefit_requests',
    'access_destinations',
    'access_logs',
  ]

  if (!ALLOWED_COLLECTIONS.includes(collectionName)) {
    return e.json(400, {
      success: false,
      error: 'A coleção "' + collectionName + '" não é permitida para zeramento operacional.',
    })
  }

  try {
    let deletedCount = 0
    let col = null
    try {
      col = $app.findCollectionByNameOrId(collectionName)
    } catch (errFind) {
      return e.json(404, {
        success: false,
        error: 'Coleção não encontrada no banco: ' + collectionName,
      })
    }

    // Contar total antes de zerar
    deletedCount = $app.countRecords(collectionName)

    if (deletedCount > 0) {
      $app.truncateCollection(col)
    }

    return e.json(200, {
      success: true,
      message: 'Coleção ' + collectionName + ' zerada com sucesso.',
      collectionName: collectionName,
      deletedCount: deletedCount,
    })
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    return e.json(500, {
      success: false,
      error: 'Falha ao zerar coleção: ' + msg,
    })
  }
})

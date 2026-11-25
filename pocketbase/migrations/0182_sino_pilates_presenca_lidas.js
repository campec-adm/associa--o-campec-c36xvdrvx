migrate(
  (app) => {
    // Idempotência: rodar UMA única vez (marcador em system_notifications.dados_json)
    const col = app.findCollectionByNameOrId('system_notifications')

    let jaRodou = false
    try {
      const marcadores = app.findRecordsByFilter(
        col,
        "tipo = 'migracao' && dados_json ~ 'sino_pilates_presenca_lidas_0372'",
        '',
        1,
        0,
      )
      if (marcadores.length > 0) jaRodou = true
    } catch (err) {
      console.log('[0182] Falha ao checar marcador de idempotência:', err)
    }
    if (jaRodou) {
      console.log('[0182] Já aplicada — nada a fazer.')
      return
    }

    let total = 0
    try {
      const acumuladas = app.findRecordsByFilter(
        col,
        "tipo = 'pilates_presenca' && lida = false",
        '-created',
        500,
        0,
      )
      for (let i = 0; i < acumuladas.length; i++) {
        const n = acumuladas[i]
        try {
          n.set('lida', true)
          app.save(n)
          total++
        } catch (err) {
          console.log('[0182] Falha ao marcar notificação ' + n.id + ':', err)
        }
      }
    } catch (err) {
      console.log('[0182] Falha ao buscar notificações pilates_presenca:', err)
    }

    try {
      const m = new Record(col)
      m.set('tipo', 'migracao')
      m.set('titulo', 'Migration 0182 aplicada')
      m.set(
        'mensagem',
        'Avisos do sino do pilates desativados; ' +
          total +
          ' aviso(s) antigo(s) marcado(s) como lido(s).',
      )
      m.set('lida', true)
      m.set('destinatario_perfil', '')
      m.set(
        'dados_json',
        JSON.stringify({ chave_idempotencia: 'sino_pilates_presenca_lidas_0372' }),
      )
      app.save(m)
    } catch (err) {
      console.log('[0182] Falha ao gravar marcador de idempotência:', err)
    }
  },
  (app) => {
    // down: no-op (reversão não aplicável — notificações permanecem lidas)
  },
)

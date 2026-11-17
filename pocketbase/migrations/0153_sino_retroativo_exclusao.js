// Aviso retroativo (one-shot) do estágio ATUAL para pedidos de exclusão já em andamento
// (em_revisao / aprovada_1 / aprovada_2) — caso SILAS PEDROSO, em 'em_revisao' desde 17/11.
//
// Usa as MESMAS chaves de idempotência do hook exclusao_sino_estagios.js
// ('exclusao_<id>_<estagio>'): se o sino já existir, nada é criado; se o estágio for
// regravado depois, o hook também ignora. Nunca duplica.
//
// NOTA JSVM (goja): sem $app, require nem __hooks — usar o parâmetro `app` da migrate()
// e reimplementar os helpers inline.
migrate(
  (app) => {
    const estagios = [
      {
        status: 'em_revisao',
        titulo: 'Exclusão em Revisão',
        perfil: 'analista',
        detalhe: 'Estágio: Revisão (aviso retroativo)',
      },
      {
        status: 'aprovada_1',
        titulo: 'Exclusão aguardando 1ª Aprovação',
        perfil: 'diretoria',
        detalhe: 'Estágio: 1ª Aprovação (aviso retroativo)',
      },
      {
        status: 'aprovada_2',
        titulo: 'Exclusão aguardando 2ª Aprovação',
        perfil: 'diretoria',
        detalhe: 'Estágio: 2ª Aprovação (aviso retroativo)',
      },
    ]

    let criados = 0

    for (let i = 0; i < estagios.length; i++) {
      const est = estagios[i]
      let pedidos = []
      try {
        pedidos = app.findRecordsByFilter(
          'solicitacoes_exclusao',
          "status = '" + est.status + "'",
          '-created',
          0,
          0,
        )
      } catch (err) {
        console.warn('[Sino Retroativo] falha ao buscar ' + est.status + ': ' + err)
        continue
      }

      for (let j = 0; j < pedidos.length; j++) {
        const ped = pedidos[j]
        const reqId = ped.id
        const nome = ped.getString('member_nome') || 'Associado(a)'
        const controle = ped.getInt('member_controle')
        const cpf = ped.getString('member_cpf') || ''
        const controleTxt = controle > 0 ? 'controle ' + controle : 'CPF ' + cpf
        const chave = 'exclusao_' + reqId + '_' + est.status

        // Idempotência pela chave em system_notifications.dados_json
        try {
          const existing = app.findRecordsByFilter(
            'system_notifications',
            "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
            '-created',
            1,
            0,
          )
          if (existing && existing.length > 0) {
            continue
          }
        } catch (_) {}

        try {
          const col = app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(col)
          notif.set('tipo', 'exclusao')
          notif.set('titulo', est.titulo)
          notif.set(
            'mensagem',
            nome +
              ' (' +
              controleTxt +
              '): pedido de exclusão aguardando ação no estágio ' +
              est.status +
              '. Conferir a fila em /excluidos.',
          )
          notif.set('detalhe', est.detalhe)
          notif.set('link', '/excluidos')
          notif.set('lida', false)
          notif.set('destinatario_perfil', est.perfil)
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem_entidade: 'solicitacoes_exclusao',
            registro_id: reqId,
            estagio: est.status,
            retroativo: true,
          })
          app.save(notif)
          criados++
          console.log('[Sino Retroativo] criado: ' + chave)
        } catch (err) {
          console.warn('[Sino Retroativo] erro ao criar aviso ' + chave + ': ' + err)
        }
      }
    }

    console.log('[Sino Retroativo] concluído — avisos criados: ' + criados)
  },
  (app) => {
    // Down: remove apenas os avisos retroativos criados por esta migração
    try {
      const retro = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'exclusao' && dados_json ~ 'retroativo'",
        '-created',
        0,
        0,
      )
      for (let i = 0; i < retro.length; i++) {
        app.delete(retro[i])
      }
    } catch (_) {}
  },
)

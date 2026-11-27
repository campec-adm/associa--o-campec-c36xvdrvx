/// <reference path="../pb_data/types.d.ts" />

/**
 * Sino de CRIAÇÃO de pedidos de exclusão (coleção 'solicitacoes_exclusao').
 *
 * Complementa exclusao_sino_estagios.js (que só cobre em_revisao/aprovada_1/
 * aprovada_2/recusada): quando o pedido nasce com status 'pendente' — pelo
 * balcão ou pelo portal da Área do Associado — notifica ADMIN e
 * ATENDENTE/ANALISTA para o pedido não ficar esquecido na fila.
 *
 * IDEMPOTÊNCIA (mesmo padrão de exclusao_sino_estagios.js): chave única em
 * dados_json.chave_idempotencia ('exclusao_<id>_pendente[_<perfil>]'); antes de
 * criar, busca por essa chave e ignora se já existir.
 *
 * ONE-SHOT RETROATIVO no bootstrap: cobre pedidos criados antes deste hook
 * (ex. Clementino Simois dos Santos, controle 2767) que ainda não têm sino.
 *
 * NOTA JSVM POCKETBASE: helpers inline no escopo do callback (declarações de
 * nível-topo NÃO são visíveis em callbacks — pool de VMs separado).
 */
onRecordAfterCreateSuccess((e) => {
  try {
    const current = e.record
    const status = current.getString('status')
    if (status !== 'pendente') {
      e.next()
      return
    }

    const reqId = current.id
    const nome = current.getString('member_nome') || 'Associado(a)'
    const controle = current.getInt('member_controle')
    const cpf = current.getString('member_cpf') || ''
    const controleTxt = controle > 0 ? 'controle ' + controle : 'CPF ' + cpf
    const mensagem = 'Novo pedido de exclusão — ' + nome + ', ' + controleTxt + '.'
    const origem = current.getString('origem') || ''

    function criarSinoPendente(chave, perfil) {
      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Exclusao Sino Pendente] Já existente, ignorado: ' + chave)
          return
        }
      } catch (_) {}

      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'exclusao')
        notif.set('titulo', 'Novo pedido de exclusão')
        notif.set('mensagem', mensagem)
        notif.set(
          'detalhe',
          origem ? 'Origem: ' + origem + '. Estágio: Pendente' : 'Estágio: Pendente',
        )
        notif.set('link', '/excluidos')
        notif.set('lida', false)
        notif.set('destinatario_perfil', perfil)
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'solicitacoes_exclusao',
          registro_id: reqId,
          estagio: 'pendente',
        })
        $app.save(notif)
        console.log('[Exclusao Sino Pendente] criado: ' + chave + ' -> ' + perfil)
      } catch (err) {
        console.warn('[Exclusao Sino Pendente] erro ao criar notificação: ' + err)
      }
    }

    criarSinoPendente('exclusao_' + reqId + '_pendente', 'admin')
    criarSinoPendente('exclusao_' + reqId + '_pendente_atendente', 'atendente')
    criarSinoPendente('exclusao_' + reqId + '_pendente_analista', 'analista')
  } catch (err) {
    console.warn('[Exclusao Sino Pendente Hook Error]', err)
  }
  e.next()
}, 'solicitacoes_exclusao')

// One-shot retroativo: pedidos pendentes criados antes do hook (idempotente
// pela mesma chave — quem já tem sino não recebe duplicata).
onBootstrap((e) => {
  e.next()
  try {
    const pendentes = $app.findRecordsByFilter(
      'solicitacoes_exclusao',
      "status = 'pendente'",
      '-created',
      0,
      0,
    )
    if (!pendentes || pendentes.length === 0) return

    for (let i = 0; i < pendentes.length; i++) {
      const pedido = pendentes[i]
      const reqId = pedido.id
      const nome = pedido.getString('member_nome') || 'Associado(a)'
      const controle = pedido.getInt('member_controle')
      const cpf = pedido.getString('member_cpf') || ''
      const controleTxt = controle > 0 ? 'controle ' + controle : 'CPF ' + cpf
      const mensagem = 'Novo pedido de exclusão — ' + nome + ', ' + controleTxt + '.'
      const origem = pedido.getString('origem') || ''

      function criarSinoRetroativo(chave, perfil) {
        try {
          const existing = $app.findRecordsByFilter(
            'system_notifications',
            "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
            '-created',
            1,
            0,
          )
          if (existing && existing.length > 0) return
        } catch (_) {}

        try {
          const col = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(col)
          notif.set('tipo', 'exclusao')
          notif.set('titulo', 'Novo pedido de exclusão')
          notif.set('mensagem', mensagem)
          notif.set(
            'detalhe',
            (origem ? 'Origem: ' + origem + '. ' : '') + 'Estágio: Pendente (aviso retroativo)',
          )
          notif.set('link', '/excluidos')
          notif.set('lida', false)
          notif.set('destinatario_perfil', perfil)
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem_entidade: 'solicitacoes_exclusao',
            registro_id: reqId,
            estagio: 'pendente',
          })
          $app.save(notif)
          console.log('[Exclusao Sino Retroativo] criado: ' + chave + ' -> ' + perfil)
        } catch (err) {
          console.warn('[Exclusao Sino Retroativo] erro ao criar notificação: ' + err)
        }
      }

      criarSinoRetroativo('exclusao_' + reqId + '_pendente', 'admin')
      criarSinoRetroativo('exclusao_' + reqId + '_pendente_atendente', 'atendente')
      criarSinoRetroativo('exclusao_' + reqId + '_pendente_analista', 'analista')
    }
  } catch (err) {
    console.warn('[Exclusao Sino Retroativo Bootstrap Error]', err)
  }
})

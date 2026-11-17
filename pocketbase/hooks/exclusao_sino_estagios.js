/// <reference path="../pb_data/types.d.ts" />

/**
 * Sino de estágios do fluxo de exclusão de associado (coleção 'solicitacoes_exclusao').
 *
 * Dispara notificações em system_notifications na gravação de CADA mudança de estágio
 * (nunca via polling), para o pedido não ficar esquecido na fila:
 *   1. entra em 'em_revisao'  -> sino para ANALISTA (admin vê tudo): 'Exclusão em Revisão'
 *   2. entra em 'aprovada_1'  -> sino para DIRETORIA (admin vê tudo): 'Exclusão aguardando 1ª Aprovação'
 *   3. entra em 'aprovada_2'  -> sino para DIRETORIA (admin vê tudo): 'Exclusão aguardando 2ª Aprovação'
 *   4. 'recusada'             -> sino para quem revisou/aprovou antes (revisado_por /
 *      aprovacao1_por / aprovacao2_por, perfil resolvido em users) + ADMIN: 'Pedido de exclusão recusado'
 *
 * IDEMPOTÊNCIA (mesmo padrão de approvals_send_email.js): cada sino grava uma
 * chave única em dados_json.chave_idempotencia ('exclusao_<id>_<estagio>[_<ator>]');
 * antes de criar, busca por essa chave e ignora se já existir — recarregar/regravar
 * o mesmo estágio nunca duplica o aviso.
 * NOTA JSVM POCKETBASE: helpers inline no escopo do callback (VMs isoladas).
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const curStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    if (!curStatus || curStatus === prevStatus) {
      e.next()
      return
    }

    const reqId = current.id
    const nome = current.getString('member_nome') || 'Associado(a)'
    const controle = current.getInt('member_controle')
    const cpf = current.getString('member_cpf') || ''
    const controleTxt = controle > 0 ? 'controle ' + controle : 'CPF ' + cpf

    function criarSino(chave, titulo, mensagem, detalhe, perfil, estagio) {
      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Exclusao Sino] Já existente, ignorado: ' + chave)
          return
        }
      } catch (_) {}

      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'exclusao')
        notif.set('titulo', titulo)
        notif.set('mensagem', mensagem)
        notif.set('detalhe', detalhe)
        notif.set('link', '/excluidos')
        notif.set('lida', false)
        notif.set('destinatario_perfil', perfil || 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'solicitacoes_exclusao',
          registro_id: reqId,
          estagio: estagio,
        })
        $app.save(notif)
        console.log('[Exclusao Sino] criado: ' + chave + ' -> ' + (perfil || 'admin'))
      } catch (err) {
        console.warn('[Exclusao Sino] erro ao criar notificação: ' + err)
      }
    }

    if (curStatus === 'em_revisao') {
      criarSino(
        'exclusao_' + reqId + '_em_revisao',
        'Exclusão em Revisão',
        nome +
          ' (' +
          controleTxt +
          '): pedido de exclusão enviado para Revisão por ' +
          (current.getString('revisado_por') || 'atendente') +
          '. Conferir a fila em /excluidos.',
        'Estágio: Revisão',
        'analista',
        'em_revisao',
      )
    } else if (curStatus === 'aprovada_1') {
      criarSino(
        'exclusao_' + reqId + '_aprovada_1',
        'Exclusão aguardando 1ª Aprovação',
        nome +
          ' (' +
          controleTxt +
          '): pedido de exclusão aguardando a 1ª Aprovação da diretoria. Revisado por ' +
          (current.getString('revisado_por') || 'atendente') +
          '.',
        'Estágio: 1ª Aprovação',
        'diretoria',
        'aprovada_1',
      )
    } else if (curStatus === 'aprovada_2') {
      criarSino(
        'exclusao_' + reqId + '_aprovada_2',
        'Exclusão aguardando 2ª Aprovação',
        nome +
          ' (' +
          controleTxt +
          '): pedido de exclusão aguardando a 2ª Aprovação da diretoria para efetivação.',
        'Estágio: 2ª Aprovação',
        'diretoria',
        'aprovada_2',
      )
    } else if (curStatus === 'recusada') {
      const motivo = current.getString('motivo_recusa') || 'não informado'
      const recusadoPor = current.getString('atendido_por') || 'operação'

      // Atores que participaram antes (revisão / 1ª / 2ª aprovação), sem duplicar
      const atores = []
      function addAtor(valor) {
        const v = (valor || '').trim()
        if (!v) return
        for (let i = 0; i < atores.length; i++) {
          if (atores[i].toLowerCase() === v.toLowerCase()) return
        }
        atores.push(v)
      }
      addAtor(current.getString('revisado_por'))
      addAtor(current.getString('aprovacao1_por'))
      addAtor(current.getString('aprovacao2_por'))

      for (let i = 0; i < atores.length; i++) {
        const ator = atores[i]
        // Resolve o perfil do ator pelo nome completo em users; fallback 'admin'
        let perfilAtor = 'admin'
        try {
          const esc = ator.replace(/'/g, '')
          const us = $app.findRecordsByFilter(
            'users',
            "nome_completo ~ '" + esc + "'",
            '-created',
            1,
            0,
          )
          if (us && us.length > 0) {
            const p = us[0].getString('perfil')
            if (p) perfilAtor = p
          }
        } catch (_) {}
        const chaveAtor =
          'exclusao_' + reqId + '_recusada_' + ator.toLowerCase().replace(/[^a-z0-9]+/g, '_')
        criarSino(
          chaveAtor,
          'Pedido de exclusão recusado',
          'Pedido de ' +
            nome +
            ' (' +
            controleTxt +
            ') recusado por ' +
            recusadoPor +
            '. Motivo: ' +
            motivo +
            '.',
          'Você revisou/aprovou este pedido anteriormente.',
          perfilAtor,
          'recusada',
        )
      }

      // Admin sempre avisado
      criarSino(
        'exclusao_' + reqId + '_recusada_admin',
        'Pedido de exclusão recusado',
        'Pedido de ' +
          nome +
          ' (' +
          controleTxt +
          ') recusado por ' +
          recusadoPor +
          '. Motivo: ' +
          motivo +
          '.',
        atores.length > 0 ? 'Participaram antes: ' + atores.join(', ') : 'Estágio: Recusa',
        'admin',
        'recusada',
      )
    }
    // 'atendida' (efetivação) já gera o sino 'Remover a Ficha Física' no frontend
    // (MemberExclusaoEtapasModal.tsx, onSuccess) — não duplicar aqui.
  } catch (err) {
    console.warn('[Exclusao Sino Hook Error]', err)
  }
  e.next()
}, 'solicitacoes_exclusao')

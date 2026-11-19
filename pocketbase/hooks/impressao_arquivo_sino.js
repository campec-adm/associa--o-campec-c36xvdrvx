/// <reference path="../pb_data/types.d.ts" />

/**
 * Sino "Imprimir para Arquivo em Papel" (regra da 2ª Aprovação).
 *
 * Quando um pedido recebido online atinge a 2ª Aprovação / Homologação, o sino dos
 * ATENDENTES (e do ADMIN) recebe uma notificação com a ação "Imprimir para arquivo
 * em papel", que abre o snapshot PDF arquivado no ato do envio (campo ficha_pdf).
 * Cobre os 4 módulos (mesma coleção adhesion_requests para adesão/recadastramento/
 * atualização cadastral, diferenciados pelo campo modo):
 *   1. adhesion_requests       -> status 'aprovada' + aprovacao2_status 'aprovada'
 *   2. benefit_requests        -> aprovacao2_status passa a 'aprovada' (status 'aprovada')
 *   3. solicitacoes_exclusao   -> status 'aprovada_2'
 *
 * IDEMPOTÊNCIA (padrão exclusao_sino_estagios.js): cada sino grava a chave única
 * dados_json.chave_idempotencia = 'impressao_<tipo>_<id>_<perfil>'; antes de criar,
 * busca por essa chave e ignora se já existir — reprovar/reaprovar/regravar o mesmo
 * estágio nunca duplica o aviso.
 * CONCLUSÃO: o sino só é concluído quando o atendente imprime/marca como impresso
 * (lida=true no frontend — o registro permanece como histórico).
 * NOTA JSVM POCKETBASE: helpers inline no escopo do callback (VMs isoladas).
 */

// ---------- Módulo 1: adhesion_requests (adesão, recadastramento e atualização) ----------
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const curStatus = current.getString('status')
    const curAprov2 = current.getString('aprovacao2_status')
    const prevStatus = original ? original.getString('status') : ''

    // 2ª Aprovação / Homologação: entrada no status final 'aprovada'
    if (!(curAprov2 === 'aprovada' && curStatus === 'aprovada' && prevStatus !== 'aprovada')) {
      e.next()
      return
    }

    // Sem snapshot PDF arquivado não há o que imprimir em papel
    const fichaPdf = current.getString('ficha_pdf')
    if (!fichaPdf) {
      e.next()
      return
    }

    const reqId = current.id
    const nome = current.getString('nome') || 'Associado(a)'
    const modo = current.getString('modo')
    const tipoNome = modo === 'recadastramento' ? 'Atualização Cadastral' : 'Adesão'

    function criarSinoImpressaoAdesao(perfil) {
      const chave = 'impressao_adesao_' + reqId + '_' + perfil
      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'adhesion' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Impressao Sino] Já existente, ignorado: ' + chave)
          return
        }
      } catch (_) {}

      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'adhesion')
        notif.set('titulo', 'Imprimir para Arquivo em Papel — ' + tipoNome + ' — ' + nome)
        notif.set(
          'mensagem',
          tipoNome +
            ' de ' +
            nome +
            ' recebeu a 2ª Aprovação (Homologação). Imprimir a ficha arquivada (PDF do envio) e guardar a via em papel no arquivo físico.',
        )
        notif.set('detalhe', 'Ação: Imprimir para arquivo em papel')
        notif.set('link', '/adesoes?ficha=' + reqId)
        notif.set('lida', false)
        notif.set('destinatario_perfil', perfil)
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'adhesion_requests',
          registro_id: reqId,
          estagio: 'impressao_arquivo',
          acao: 'imprimir_arquivo_papel',
          tipo_modulo: 'adesao',
          modo: modo,
        })
        $app.save(notif)
        console.log('[Impressao Sino] criado: ' + chave + ' -> ' + perfil)
      } catch (err) {
        console.warn('[Impressao Sino] erro ao criar notificação (adesao): ' + err)
      }
    }

    criarSinoImpressaoAdesao('atendente')
    criarSinoImpressaoAdesao('admin')
  } catch (err) {
    console.warn('[Impressao Sino Hook Error - adhesion_requests]', err)
  }
  e.next()
}, 'adhesion_requests')

// ---------- Módulo 2: benefit_requests (benefícios) ----------
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const curAprov2 = current.getString('aprovacao2_status')
    const prevAprov2 = original ? original.getString('aprovacao2_status') : ''

    // 2ª Aprovação da Diretoria: aprovacao2_status passa a 'aprovada'
    if (!(curAprov2 === 'aprovada' && prevAprov2 !== 'aprovada')) {
      e.next()
      return
    }

    const fichaPdf = current.getString('ficha_pdf')
    if (!fichaPdf) {
      e.next()
      return
    }

    const reqId = current.id
    const nome = current.getString('member_nome') || 'Associado(a)'

    function criarSinoImpressaoBeneficio(perfil) {
      const chave = 'impressao_beneficio_' + reqId + '_' + perfil
      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'benefit' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Impressao Sino] Já existente, ignorado: ' + chave)
          return
        }
      } catch (_) {}

      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'benefit')
        notif.set('titulo', 'Imprimir para Arquivo em Papel — Requerimento de Benefício — ' + nome)
        notif.set(
          'mensagem',
          'Requerimento de benefício de ' +
            nome +
            ' recebeu a 2ª Aprovação (Homologação da Diretoria). Imprimir a ficha arquivada (PDF do envio) e guardar a via em papel no arquivo físico.',
        )
        notif.set('detalhe', 'Ação: Imprimir para arquivo em papel')
        notif.set('link', '/beneficios?req=' + reqId)
        notif.set('lida', false)
        notif.set('destinatario_perfil', perfil)
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'benefit_requests',
          registro_id: reqId,
          estagio: 'impressao_arquivo',
          acao: 'imprimir_arquivo_papel',
          tipo_modulo: 'beneficio',
        })
        $app.save(notif)
        console.log('[Impressao Sino] criado: ' + chave + ' -> ' + perfil)
      } catch (err) {
        console.warn('[Impressao Sino] erro ao criar notificação (beneficio): ' + err)
      }
    }

    criarSinoImpressaoBeneficio('atendente')
    criarSinoImpressaoBeneficio('admin')
  } catch (err) {
    console.warn('[Impressao Sino Hook Error - benefit_requests]', err)
  }
  e.next()
}, 'benefit_requests')

// ---------- Módulo 3: solicitacoes_exclusao (exclusão) ----------
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const curStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    // 2ª Aprovação do fluxo de exclusão: entrada em 'aprovada_2'
    if (!(curStatus === 'aprovada_2' && prevStatus !== 'aprovada_2')) {
      e.next()
      return
    }

    const fichaPdf = current.getString('ficha_pdf')
    if (!fichaPdf) {
      e.next()
      return
    }

    const reqId = current.id
    const nome = current.getString('member_nome') || 'Associado(a)'
    const controle = current.getInt('member_controle')
    const cpf = current.getString('member_cpf') || ''
    const controleTxt = controle > 0 ? 'controle ' + controle : 'CPF ' + cpf

    function criarSinoImpressaoExclusao(perfil) {
      const chave = 'impressao_exclusao_' + reqId + '_' + perfil
      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Impressao Sino] Já existente, ignorado: ' + chave)
          return
        }
      } catch (_) {}

      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'exclusao')
        notif.set('titulo', 'Imprimir para Arquivo em Papel — Pedido de Exclusão — ' + nome)
        notif.set(
          'mensagem',
          'Pedido de exclusão de ' +
            nome +
            ' (' +
            controleTxt +
            ') recebeu a 2ª Aprovação. Imprimir a ficha arquivada (PDF do envio) e guardar a via em papel no arquivo físico.',
        )
        notif.set('detalhe', 'Ação: Imprimir para arquivo em papel')
        notif.set('link', '/excluidos?tab=fila')
        notif.set('lida', false)
        notif.set('destinatario_perfil', perfil)
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'solicitacoes_exclusao',
          registro_id: reqId,
          estagio: 'impressao_arquivo',
          acao: 'imprimir_arquivo_papel',
          tipo_modulo: 'exclusao',
        })
        $app.save(notif)
        console.log('[Impressao Sino] criado: ' + chave + ' -> ' + perfil)
      } catch (err) {
        console.warn('[Impressao Sino] erro ao criar notificação (exclusao): ' + err)
      }
    }

    criarSinoImpressaoExclusao('atendente')
    criarSinoImpressaoExclusao('admin')
  } catch (err) {
    console.warn('[Impressao Sino Hook Error - solicitacoes_exclusao]', err)
  }
  e.next()
}, 'solicitacoes_exclusao')

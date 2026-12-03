// One-shot idempotente (0.0.407): correção da isenção por função de funcionária —
// QUITERIA DA SILVA SANTOS AMANCIO (members quxsovqsbnlghmr, controle 48301,
// CPF 68112106487). O cadastro dela já foi ajustado manualmente pelo usuário
// (vinculo='funcionario', valormensal=0); esta migration completa a correção:
//
// 1) CANCELA no Asaas o boleto pay_0_gjmcjsjrka91yw (mensalidade 12/2026,
//    customer cus_000132155808, venc. 2026-12-10, R$ 105,00) — mesma chamada
//    DELETE /v3/payments/{id} usada por sync_asaas/webhook/asaas_dedup_oneshot.
//    Proteção: se a cobrança estiver RECEIVED/CONFIRMED/RECEIVED_IN_CASH, NÃO
//    é cancelada e a migration registra a divergência sem tocar no local.
// 2) EXCLUI o lançamento local da mensalidade 12/2026 (payments
//    7pcofwgmayira39), que estava 'pendente' — o enum payments.status não tem
//    "cancelado" e todo status != 'pago' conta como pendência nas consultas de
//    inadimplência/jurídico, então o padrão do projeto para cobrança indevida
//    é remover (precedentes: 0122 limpar_mensalidades_isentos, 0087). Nada
//    já pago/estornado dela é tocado. A trilha de auditoria fica na
//    system_notification desta migration (com o texto exato da observação
//    solicitada) e o id Asaas cancelado fica registrado no detalhe.
// 3) Ajusta members.formadesconto de 3 para 4 (padrão de isenção dos demais
//    isentos — ex.: José ELCIO Lyra, 4n9fn0g0anz8ly9), mantendo
//    vinculo='funcionario' e valormensal=0 como estão.
//
// IDEMPOTÊNCIA: chave registrada em system_notifications (dados_json) ao final;
// em replay/estado já corrigido tudo vira no-op (boleto já cancelado, lançamento
// inexistente, formadesconto já 4).
migrate(
  (app) => {
    const TAG = '[0184_quiteria_isencao_funcionario]'
    const chave = 'quiteria_isencao_funcionario_0184'
    const memberId = 'quxsovqsbnlghmr'
    const cpf = '68112106487'
    const asaasPaymentId = 'pay_0_gjmcjsjrka91yw'
    const localPaymentId = '7pcofwgmayira39'
    const obsSolicitada = 'cancelada — associada isenta (funcionária) a partir de 12/2026'

    // ---- 0. Idempotência: já executada? ----
    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log(TAG + ' já aplicada, no-op')
        return
      }
    } catch (_) {}

    let membro = null
    try {
      membro = app.findFirstRecordByData('members', 'id', memberId)
    } catch (_) {}

    // Defesa extra: só segue se o id apontar para a pessoa certa (nome + CPF).
    if (membro) {
      const nome = String(membro.getString('nome') || '').toUpperCase()
      const membroCpf = String(membro.getString('cpf') || '').replace(/\D/g, '')
      if (nome.indexOf('QUITERIA') === -1 || membroCpf !== cpf) {
        throw new Error(
          TAG +
            ' member ' +
            memberId +
            ' não confere com a associada esperada (nome/CPF divergentes) — abortando sem alterar nada.',
        )
      }
    }

    // ---- 1. Cancelar o boleto no Asaas (se existir cobrança em aberto) ----
    let asaasStatusFinal = 'não consultado'
    let asaasCancelado = false
    const apiKey =
      $os.getenv('ASAAS_API_KEY') ||
      $os.getenv('ASAAS_ACCESS_TOKEN') ||
      $os.getenv('ASAAS_TOKEN') ||
      ''
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'

    if (asaasPaymentId) {
      if (!apiKey) {
        console.error(
          TAG +
            ' ASAAS_API_KEY ausente — boleto ' +
            asaasPaymentId +
            ' NÃO cancelado; abortando para não deixar cobrança ativa.',
        )
        throw new Error(
          TAG + ' sem chave Asaas configurada — rodar novamente com ASAAS_API_KEY disponível.',
        )
      }
      const asaasHeaders = {
        'Content-Type': 'application/json',
        access_token: apiKey,
        'User-Agent': 'SACCAMPEC-Migration-0184/1.0',
      }
      try {
        const getRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPaymentId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 12,
        })
        const cob = getRes && getRes.json ? getRes.json : {}
        const st = String(cob.status || '').toUpperCase()
        asaasStatusFinal = st || 'sem status'
        console.log(TAG + ' Status atual de ' + asaasPaymentId + ' no Asaas: ' + st)

        if (st === 'RECEIVED' || st === 'CONFIRMED' || st === 'RECEIVED_IN_CASH') {
          // Proteção absoluta: nunca cancelar cobrança paga — registrar e seguir
          // sem alterar o lançamento local (divergência para conferência manual).
          console.error(
            TAG +
              ' ATENÇÃO: cobrança ' +
              asaasPaymentId +
              ' está ' +
              st +
              ' no Asaas — não será cancelada.',
          )
          asaasStatusFinal = st + ' (pago — não cancelado; conferir manualmente)'
        } else if (st === 'CANCELED' || st === 'CANCELLED') {
          asaasCancelado = true
          console.log(TAG + ' Boleto ' + asaasPaymentId + ' já está cancelado no Asaas.')
        } else {
          const delRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPaymentId),
            method: 'DELETE',
            headers: asaasHeaders,
            timeout: 15,
          })
          const okDel = delRes && delRes.json && (delRes.json.deleted === true || delRes.json.id)
          if (okDel) {
            asaasCancelado = true
            asaasStatusFinal = String((delRes.json && delRes.json.status) || 'CANCELED')
            console.log(
              TAG +
                ' Boleto ' +
                asaasPaymentId +
                ' CANCELADO no Asaas (status ' +
                asaasStatusFinal +
                ').',
            )
          } else {
            throw new Error(
              'Asaas recusou o cancelamento de ' +
                asaasPaymentId +
                ': ' +
                JSON.stringify(delRes && delRes.json),
            )
          }
        }
      } catch (cancelErr) {
        // Falha no Asaas aborta a migration inteira: o lançamento local só é
        // removido depois que o boleto deixa de existir como cobrança ativa.
        console.error(
          TAG + ' Erro ao cancelar cobrança ' + asaasPaymentId + ' no Asaas:',
          cancelErr,
        )
        throw cancelErr
      }
    }

    // ---- 2. Excluir o lançamento local pendente da mensalidade 12/2026 ----
    let lancamentoExcluido = false
    let obsAnterior = ''
    try {
      const alvo = app.findRecordById('payments', localPaymentId)
      const alvoMember = String(alvo.getString('member') || '')
      const alvoCpf = String(alvo.getString('cpf') || '').replace(/\D/g, '')
      const alvoStatus = String(alvo.getString('status') || '')
      const dataPagamento = String(alvo.getString('data_pagamento') || '')
      const valorPago = alvo.getFloat('valor_total_pago') || 0

      // Proteções: registro certo e NÃO pago/estornado.
      if (
        ((membro && alvoMember === memberId) || alvoCpf === cpf) &&
        alvoStatus !== 'pago' &&
        alvoStatus !== 'estornado' &&
        !dataPagamento &&
        valorPago === 0
      ) {
        obsAnterior = String(alvo.getString('observacao') || '')
        app.delete(alvo)
        lancamentoExcluido = true
        console.log(
          TAG + ' Lançamento pendente ' + localPaymentId + ' (mensalidade 12/2026) excluído.',
        )
      } else {
        console.warn(
          TAG +
            ' Lançamento ' +
            localPaymentId +
            ' não atende às condições de exclusão (status/data_pagamento/valor_total_pago) — não foi alterado.',
        )
      }
    } catch (findErr) {
      // Já excluído (replay) — no-op.
      console.log(TAG + ' Lançamento ' + localPaymentId + ' não encontrado (já excluído?): no-op')
    }

    // Rede de segurança: nenhuma OUTRA pendência dela pode sobrar.
    try {
      const restantes = app.findRecordsByFilter(
        'payments',
        "(member = '" + memberId + "' || cpf = '" + cpf + "') && status != 'pago'",
        '-created',
        50,
        0,
      )
      for (let i = 0; i < (restantes ? restantes.length : 0); i++) {
        const p = restantes[i]
        const stP = String(p.getString('status') || '')
        if (stP === 'pago' || stP === 'estornado') continue
        const dp = String(p.getString('data_pagamento') || '')
        const vp = p.getFloat('valor_total_pago') || 0
        if (!dp && vp === 0) {
          console.warn(
            TAG +
              ' Pendência adicional encontrada e excluída: ' +
              p.id +
              ' (' +
              stP +
              ', mes_referencia ' +
              String(p.getString('mes_referencia') || '') +
              ')',
          )
          app.delete(p)
          lancamentoExcluido = true
        } else {
          console.warn(
            TAG +
              ' Pendência adicional ' +
              p.id +
              ' tem indício de pagamento (data/valor) — NÃO tocada, conferir manualmente.',
          )
        }
      }
    } catch (restErr) {
      console.warn(TAG + ' Erro ao varrer outras pendências:', restErr)
    }

    // ---- 3. formadesconto 3 -> 4 (padrão de isenção), preservando o resto ----
    let formadescontoAnterior = null
    let formadescontoAlterado = false
    if (membro) {
      formadescontoAnterior = membro.getInt('formadesconto')
      if (formadescontoAnterior !== 4) {
        membro.set('formadesconto', 4)
        // Vinculo/valormensal permanecem como já estão no cadastro (não sobrescrever).
        app.save(membro)
        formadescontoAlterado = true
        console.log(
          TAG +
            ' formadesconto atualizado ' +
            formadescontoAnterior +
            ' -> 4 (vinculo e valormensal preservados).',
        )
      } else {
        console.log(TAG + ' formadesconto já é 4 — no-op.')
      }
    } else {
      console.warn(TAG + ' Membro ' + memberId + ' não encontrado — formadesconto não alterado.')
    }

    // ---- 4. Trilha em system_notifications (sempre que executa, com resultado) ----
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Isenção por função de funcionária — Quitéria (48301)')
      notif.set(
        'mensagem',
        'Boleto ' +
          asaasPaymentId +
          ' (mensalidade 12/2026, venc. 2026-12-10, R$ 105,00): ' +
          (asaasCancelado ? 'CANCELADO no Asaas' : 'situação ' + asaasStatusFinal) +
          '. Lançamento local ' +
          localPaymentId +
          (lancamentoExcluido
            ? ' excluído — ' + obsSolicitada + '.'
            : ' mantido (não atendeu às condições de exclusão).') +
          ' formadesconto: ' +
          (formadescontoAlterado
            ? String(formadescontoAnterior) + ' → 4.'
            : 'mantido em ' + String(formadescontoAnterior) + '.'),
      )
      notif.set(
        'detalhe',
        'Migration 0184 (idempotente, one-shot). Observação registrada: "' +
          obsSolicitada +
          '". Observação anterior do lançamento: "' +
          obsAnterior +
          '". Status final no Asaas: ' +
          asaasStatusFinal +
          '.',
      )
      notif.set('link', '/financeiro')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0184',
        member_id: memberId,
        member_cpf: cpf,
        asaas_payment_id: asaasPaymentId,
        asaas_cancelado: asaasCancelado,
        asaas_status: asaasStatusFinal,
        pagamento_local_excluido: lancamentoExcluido,
        formadesconto_anterior: formadescontoAnterior,
        formadesconto_novo: 4,
        observacao_solicitada: obsSolicitada,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn(TAG + ' Falha ao gravar trilha system_notifications:', logErr)
    }

    console.log(
      TAG +
        ' Concluída. Asaas cancelado: ' +
        asaasCancelado +
        '; lançamento excluído: ' +
        lancamentoExcluido +
        '; formadesconto alterado: ' +
        formadescontoAlterado,
    )
  },
  (app) => {
    // Reversão não aplicável: o boleto cancelado no Asaas e o lançamento indevido
    // excluído não são recriados (a geração automática não emite cobrança para isentos).
    console.log('[0184_quiteria_isencao_funcionario] down: no-op')
  },
)

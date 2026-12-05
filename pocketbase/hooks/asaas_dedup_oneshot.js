/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * REATIVADO (0.0.417) — ONE-SHOT de deduplicação de boletos Asaas
 * (competência 12/2026), v6 — ESTRATÉGIA RESILIENTE A TIMEOUT.
 *
 * HISTÓRICO: criado na 0.0.401; v1–v3 falharam por HTTP 429; removido na
 * 0.0.412 (ticks de 2–3 min travavam o balcão); reativado na 0.0.413
 * (v4); corrigido na 0.0.414 (v5, filtro dueDate+billingType no
 * servidor). A v5 morreu em TIMEOUTS DE REDE paginando 8.479 cobranças
 * (o filtro dueDate=2026-12-10 traz histórico de TODOS os anos) e o
 * 'concluido=true' gravado na trilha foi PREMATURO — só 11 cancelados
 * (1 deles, pay_0_w411dq3c9rrif8, falhou por erro de rede e pode seguir
 * ativo) e o job terminou removido. Hoje nada cancela os duplicados e
 * os boletos vencem 10/12/2026 — risco de associado pagar boleto órfão.
 *
 * v6 (0.0.417) — ESTRATÉGIA NOVA, nada mais:
 *   1. pageSize 50 na listagem (GET /v3/payments com
 *      dueDate=2026-12-10 e billingType=BOLETO, URL-encoded) —
 *      respostas menores, menos chance de timeout por página.
 *   2. PROGRESSO PERSISTIDO: o offset atual fica em app_counters
 *      (coleção existente, mesmo padrão do 'asaas_dedup_falhas' da v4),
 *      chave 'asaas_dedup_offset' — a cada página avaliada o offset
 *      avança e é persistido ANTES de qualquer risco; o próximo tick
 *      (a cada 5 min) retoma de onde parou. Erro de rede NÃO zera o
 *      offset.
 *   3. MÁXIMO 10 PÁGINAS POR TICK (10 x 50 = 500 cobranças por tick) —
 *      tick curto, não trava o balcão; o resto fica para os próximos.
 *   4. ERRO DE REDE (timeout/HTTP -1/5xx): apenas loga e encerra o tick
 *      — NÃO zera o offset, NÃO remove o cron. cronRemove somente em:
 *      conclusão de verdade, cota 429 ou 3 falhas de rede consecutivas
 *      (contador em app_counters 'asaas_dedup_falhas').
 *   5. CONCLUÍDO somente após varrer a lista INTEIRA (offset >=
 *      totalCount) sem nada pendente — e só então gravar a trilha final
 *      com total cancelado e cronRemove de si.
 *   6. pay_0_w411dq3c9rrif8 é REAVALIADO explicitamente (o cancelamento
 *      dele falhou por rede na v5): GET do status; se ainda ativo
 *      (PENDING/AWAITING_PAYMENT etc.), cancela; se pago, NUNCA.
 *   7. CRITÉRIOS DE SEGURANÇA v4 MANTIDOS: cobrança PAGA
 *      (RECEIVED/RECEIVED_IN_CASH/CONFIRMED) NUNCA é cancelada — é
 *      pulada e avaliada ANTES de qualquer outro critério; só cancela
 *      cobrança não-paga, criada entre 2026-12-02 e 2026-12-04, cujo id
 *      NÃO está no conjunto de asaas_payment_id válidos dos payments de
 *      12/2026 e cujo customer (ou externalReference) pertence a
 *      mensalidade de dezembro.
 *   8. PAUSA de 1,2s entre cancelamentos (não re-queimar a cota).
 *   9. TRILHA em system_notifications, chave asaas_dedup_2026-12: os
 *      registros EXISTENTES (ids 5uo8sxw2wopopv1 e 893ezool7su1rjc) são
 *      ATUALIZADOS em vez de criar novos (o sino não duplica). A busca
 *      usa findRecordsByFilter DENTRO do callback do cron (em migrate()
 *      esse filtro não aplica — regra desta base).
 *  10. Ao concluir: trilha final com total cancelado + cronRemove de si.
 *
 * JSVM (goja): TODA a lógica — inclusive os helpers atualizarTrilha e
 * gravarConclusao — fica INLINE no callback do cron; declarações de
 * nível-topo NÃO são visíveis dentro de callbacks do pool de VM.
 * sleep(ms) e cronRemove(jobId) são binds globais do pb_hooks.
 *
 * v0.0.418 — o sino AVISA a CONCLUSÃO: em gravarConclusao(), o ramo que
 * ATUALIZA os registros existentes da trilha também grava
 * dados_json.conclusao_oficial = true (marcador oficial da conclusão,
 * usado pela idempotência), reseta lida = false (a notificação reaparece
 * como NÃO LIDA no sino) e troca o título para
 * 'Boletos Asaas — deduplicação 12/2026 CONCLUÍDA', mantendo a mensagem
 * com o total cancelado. O ramo que cria registro novo já gravava
 * lida=false. Nada mais mudou (offset, proteções, critérios,
 * cancelamentos, cronRemove).
 * =====================================================================
 */

cronAdd('asaas_dedup_oneshot', '*/5 * * * *', () => {
  const TAG = '[Asaas Dedup One-Shot]'
  const JOB_ID = 'asaas_dedup_oneshot'
  try {
    const CHAVE = 'asaas_dedup_2026-12'
    const COMP = '2026-12'
    const DUE_DATE = '2026-12-10'
    const JANELA_INI = '2026-12-02 00:00:00'
    const JANELA_FIM = '2026-12-04 23:59:59'
    const MAX_FALHAS_REDE = 3
    const PAGE_SIZE = 50
    const MAX_PAGINAS_TICK = 10
    const TRILHA_IDS = ['5uo8sxw2wopopv1', '893ezool7su1rjc']
    const PRIORIDADE_REAVALIAR = ['pay_0_w411dq3c9rrif8']
    // Proteção ABSOLUTA: nunca cancelar cobrança com dinheiro movimentado.
    const STATUS_PROTEGIDOS = { RECEIVED: true, RECEIVED_IN_CASH: true, CONFIRMED: true }
    // Status ainda não pagos — canceláveis (tudo fora de STATUS_PROTEGIDOS
    // é tratado como não-pago na listagem; aqui, na reavaliação individual,
    // só cancela o que o Asaas confirma como ativo).
    const STATUS_ATIVOS = {
      PENDING: true,
      AWAITING_PAYMENT: true,
      AWAITING_CAPTURE: true,
      AUTHORIZED: true,
    }

    // ---- 0. Estado persistido (app_counters): offset + falhas ----
    let offsetAtual = 0
    let falhaCount = 0
    let offsetRec = null
    let falhaRec = null
    try {
      offsetRec = $app.findFirstRecordByFilter('app_counters', "chave = 'asaas_dedup_offset'")
      offsetAtual = offsetRec.getInt('valor') || 0
    } catch (_) {
      offsetRec = null
      offsetAtual = 0
    }
    try {
      falhaRec = $app.findFirstRecordByFilter('app_counters', "chave = 'asaas_dedup_falhas'")
      falhaCount = falhaRec.getInt('valor') || 0
    } catch (_) {
      falhaRec = null
      falhaCount = 0
    }
    const gravarContador = function (rec, chave, n) {
      try {
        if (rec) {
          rec.set('valor', n)
          $app.save(rec)
          return rec
        }
        const col = $app.findCollectionByNameOrId('app_counters')
        const novo = new Record(col)
        novo.set('chave', chave)
        novo.set('valor', n)
        $app.save(novo)
        try {
          return $app.findFirstRecordByFilter('app_counters', "chave = '" + chave + "'")
        } catch (_) {
          return null
        }
      } catch (errC) {
        console.warn(TAG + ' falha ao persistir contador ' + chave + ': ' + errC)
        return rec
      }
    }

    // ---- Helper: ATUALIZA (não cria) a trilha asaas_dedup_2026-12 ----
    // Os registros existentes (5uo8sxw2wopopv1 e 893ezool7su1rjc) recebem
    // os novos totais em dados_json — o sino não duplica notificações.
    const atualizarTrilha = function (cancelados, canceladosIds, errosDetalhe, erros) {
      try {
        const anteriores = $app.findRecordsByFilter(
          'system_notifications',
          "id = '" + TRILHA_IDS[0] + "' || id = '" + TRILHA_IDS[1] + "'",
          'created',
          10,
          0,
        )
        if (!anteriores || anteriores.length === 0) {
          console.warn(TAG + ' trilha: registros existentes não encontrados — nada atualizado.')
          return
        }
        for (let i = 0; i < anteriores.length; i++) {
          const rec = anteriores[i]
          let dados = {}
          try {
            dados = JSON.parse(rec.getString('dados_json') || '{}')
          } catch (_) {
            dados = {}
          }
          const antigos = dados.cancelados_ids || []
          const uniao = antigos.slice(0)
          for (let j = 0; j < canceladosIds.length; j++) {
            if (uniao.indexOf(canceladosIds[j]) === -1) uniao.push(canceladosIds[j])
          }
          dados.chave_idempotencia = CHAVE
          dados.acao = 'cancelamento_duplicados'
          dados.competencia = COMP
          dados.concluido = false
          dados.conclusao_oficial = delete dados.conclusao_oficial // reabra se um novo pendente aparecer
          dados.cancelados_total = uniao.length
          dados.cancelados_ids = uniao
          dados.ultima_passada_cancelados = canceladosIds
          dados.erros_total = erros
          dados.erros_detalhe = errosDetalhe
          dados.filtro_listagem = 'dueDate=' + DUE_DATE + '&billingType=BOLETO (pageSize 50)'
          dados.ultima_execucao = new Date().toISOString()
          rec.set('dados_json', JSON.stringify(dados))
          rec.set(
            'mensagem',
            'Deduplicação de boletos Asaas (competência ' +
              COMP +
              '): ' +
              uniao.length +
              ' cobrança(s) duplicada(s) cancelada(s) no Asaas até agora (listagem com filtro dueDate=' +
              DUE_DATE +
              '+billingType=BOLETO, pageSize 50, progresso retomado por offset persistido; janela 02–04/12 nos critérios; ids válidos de payments ' +
              COMP +
              ' protegidos).',
          )
          $app.save(rec)
        }
        console.log(
          TAG +
            ' trilha ATUALIZADA em ' +
            anteriores.length +
            ' registro(s) existente(s) (sem criar novos no sino).',
        )
      } catch (err) {
        console.error(TAG + ' falha ao ATUALIZAR trilha system_notifications: ' + err)
      }
    }

    // ---- Helper: trilha FINAL de conclusão (atualiza os existentes) ----
    const gravarConclusao = function (cancelados, protegidas) {
      try {
        const anteriores = $app.findRecordsByFilter(
          'system_notifications',
          "id = '" + TRILHA_IDS[0] + "' || id = '" + TRILHA_IDS[1] + "'",
          'created',
          10,
          0,
        )
        if (!anteriores || anteriores.length === 0) {
          const col = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(col)
          notif.set('tipo', 'asaas_boleto_mensal')
          notif.set('titulo', 'Boletos Asaas — deduplicação 12/2026')
          notif.set(
            'mensagem',
            'Deduplicação de boletos Asaas (dez/2026) CONCLUÍDA: lista Asaas inteira varrida (dueDate=' +
              DUE_DATE +
              '+billingType=BOLETO, pageSize 50) sem boleto duplicado elegível restante; ' +
              cancelados +
              ' cancelado(s) no total, ' +
              protegidas +
              ' paga(s)/confirmada(s) intocada(s).',
          )
          notif.set('detalhe', 'Conclusão gravada após varredura completa da lista Asaas.')
          notif.set('link', '/financeiro')
          notif.set('lida', false)
          notif.set('destinatario_perfil', 'admin')
          notif.set(
            'dados_json',
            JSON.stringify({
              chave_idempotencia: CHAVE,
              acao: 'conclusao_deduplicacao',
              competencia: COMP,
              concluido: true,
              cancelados_total: cancelados,
              data_execucao: new Date().toISOString(),
            }),
          )
          $app.save(notif)
          return
        }
        for (let i = 0; i < anteriores.length; i++) {
          const rec = anteriores[i]
          let dados = {}
          try {
            dados = JSON.parse(rec.getString('dados_json') || '{}')
          } catch (_) {
            dados = {}
          }
          dados.chave_idempotencia = CHAVE
          dados.acao = 'conclusao_deduplicacao'
          dados.competencia = COMP
          dados.concluido = true
          dados.conclusao_oficial = true
          dados.cancelados_total = cancelados
          dados.data_conclusao = new Date().toISOString()
          rec.set('dados_json', JSON.stringify(dados))
          rec.set('titulo', 'Boletos Asaas — deduplicação 12/2026 CONCLUÍDA')
          rec.set('lida', false)
          rec.set(
            'mensagem',
            (rec.getString('mensagem') || '') +
              ' | CONCLUÍDO: lista Asaas inteira varrida (dueDate=' +
              DUE_DATE +
              '+billingType=BOLETO, pageSize 50) sem boleto duplicado elegível restante; ' +
              cancelados +
              ' cancelado(s) no total, ' +
              protegidas +
              ' paga(s)/confirmada(s) intocada(s).',
          )
          $app.save(rec)
        }
        console.log(TAG + ' trilha de CONCLUSÃO gravada nos registros existentes.')
      } catch (err) {
        console.error(TAG + ' falha ao gravar trilha de conclusão: ' + err)
      }
    }

    // ---- 1. Idempotência: conclusão OFICIAL → no-op e auto-remove ----
    // (0.0.417) o 'concluido:true' gravado pela v5 foi PREMATURO (11
    // cancelados, 1 pendente) — NÃO conta. Só encerra quando
    // dados_json.conclusao_oficial = true, gravado APENAS pela conclusão
    // real (lista inteira varrida sem pendências).
    try {
      const concl = $app.findRecordsByFilter(
        'system_notifications',
        "dados_json ~ '" + CHAVE + "' && dados_json ~ '\"conclusao_oficial\":true'",
        '-created',
        1,
        0,
      )
      if (concl && concl.length > 0) {
        console.log(
          TAG + ' deduplicação 12/2026 já CONCLUÍDA oficialmente — nada a fazer. Encerrando cron.',
        )
        cronRemove(JOB_ID)
        return
      }
    } catch (chkErr) {
      console.warn(TAG + ' falha ao checar trilha de conclusão (segue o trabalho): ' + chkErr)
    }

    // ---- 2. Credenciais (mesmo padrão das demais integrações Asaas) ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-DedupOneShot/1.0',
    }
    if (!apiKey) {
      console.error(TAG + ' ASAAS_API_KEY ausente — sem a chave a dedup não roda. Encerrando cron.')
      cronRemove(JOB_ID)
      return
    }

    // ---- 3. Conjuntos locais de 12/2026 (ids válidos, customers, members) ----
    const validIds = {}
    const canceledIds = {}
    const customerSet = {}
    const memberSet = {}
    const localPaymentIds = {}
    let totalLocal = 0
    const PAGE = 500
    for (let page = 0; page < 30; page++) {
      let batch = []
      try {
        batch = $app.findRecordsByFilter(
          'payments',
          "mes_referencia ~ '" + COMP + "'",
          '',
          PAGE,
          page * PAGE,
        )
      } catch (errBatch) {
        console.error(TAG + ' falha ao listar payments 12/2026 (página ' + page + '): ' + errBatch)
        break
      }
      for (let i = 0; i < batch.length; i++) {
        const p = batch[i]
        totalLocal++
        localPaymentIds[p.id] = true
        const vid = String(p.getString('asaas_payment_id') || '').trim()
        if (vid) validIds[vid] = true
        const gid = String(p.getString('asaas_grouped_payment_id') || '').trim()
        if (gid) validIds[gid] = true
        const cid = String(p.getString('asaas_canceled_payment_id') || '').trim()
        if (cid) canceledIds[cid] = true
        const cust = String(p.getString('asaas_customer_id') || '').trim()
        if (cust) customerSet[cust] = true
        const mem = String(p.getString('member') || '').trim()
        if (mem) memberSet[mem] = true
      }
      if (batch.length < PAGE) break
    }
    console.log(
      TAG +
        ' base local 12/2026: ' +
        totalLocal +
        ' mensalidade(s), ' +
        Object.keys(validIds).length +
        ' id(s) válido(s) no Asaas, ' +
        Object.keys(customerSet).length +
        ' customer(s), ' +
        Object.keys(canceledIds).length +
        ' já cancelado(s) antes; offset retomado de ' +
        offsetAtual +
        '.',
    )

    // ---- 4. Reavaliação explícita de pay_0_w411dq3c9rrif8 ----
    // O cancelamento dele falhou por rede na v5 — confirmar o status no
    // Asaas e cancelar se ainda estiver ativo (independe do offset).
    for (let r = 0; r < PRIORIDADE_REAVALIAR.length; r++) {
      const payId = PRIORIDADE_REAVALIAR[r]
      if (validIds[payId] || canceledIds[payId]) {
        console.log(
          TAG +
            ' reavaliação: ' +
            payId +
            ' agora consta em payments 12/2026 (válido/já cancelado localmente) — nada a fazer.',
        )
        continue
      }
      let res = null
      let st = 0
      let corpo = ''
      try {
        res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 20,
        })
        st =
          res && res.statusCode !== undefined
            ? res.statusCode
            : res && res.status !== undefined
              ? res.status
              : 0
        corpo = res && res.raw ? String(res.raw) : JSON.stringify(res && res.json ? res.json : {})
      } catch (errGet) {
        // Erro transitório: só loga e encerra o tick (cron mantido).
        falhaCount++
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
        console.error(
          TAG +
            ' reavaliação de ' +
            payId +
            ': erro de rede no GET (' +
            errGet +
            '), falha consecutiva ' +
            falhaCount +
            '/' +
            MAX_FALHAS_REDE +
            ' — cron mantido; próximo tick retoma.',
        )
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(
            TAG +
              ' ' +
              MAX_FALHAS_REDE +
              ' falhas de rede consecutivas — removendo o cron (reativar via novo deploy).',
          )
          cronRemove(JOB_ID)
        }
        return
      }
      console.log(
        TAG +
          ' reavaliação: GET ' +
          payId +
          ' — HTTP status: ' +
          st +
          ' | corpo: ' +
          corpo.slice(0, 500),
      )
      if (st === 429) {
        console.error(TAG + ' cota Asaas esgotada (429) — removendo o cron (protege a cota).')
        cronRemove(JOB_ID)
        return
      }
      if (st !== 200) {
        // 4xx/5xx no GET individual: segue para a listagem (o id pode
        // aparecer nela mesmo assim); nada cancelado aqui.
        console.warn(TAG + ' reavaliação de ' + payId + ': HTTP ' + st + ' — segue a listagem.')
        continue
      }
      const c = res && res.json ? res.json : {}
      const status = String(c.status || '').toUpperCase()
      // PROTEÇÃO ABSOLUTA avaliada primeiro: pago/confirmado nunca cancela.
      if (STATUS_PROTEGIDOS[status]) {
        console.log(TAG + ' reavaliação: ' + payId + ' está ' + status + ' — PAGA, NUNCA cancela.')
        continue
      }
      if (!STATUS_ATIVOS[status]) {
        console.log(
          TAG +
            ' reavaliação: ' +
            payId +
            ' está ' +
            (status || 'SEM STATUS') +
            ' (não ativo, não pago) — nada a cancelar.',
        )
        continue
      }
      // Ainda ativo e não pago: cancela agora (DELETE único por tick).
      console.log(
        TAG + ' reavaliação: ' + payId + ' ainda ATIVO (' + status + ') — cancelando agora.',
      )
      let delRes = null
      try {
        delRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 20,
        })
        const stD =
          delRes && delRes.statusCode !== undefined
            ? delRes.statusCode
            : delRes && delRes.status !== undefined
              ? delRes.status
              : 0
        const corpoD =
          delRes && delRes.raw
            ? String(delRes.raw)
            : JSON.stringify(delRes && delRes.json ? delRes.json : {})
        console.log(
          TAG +
            ' reavaliação: DELETE ' +
            payId +
            ' — HTTP status: ' +
            stD +
            ' | corpo: ' +
            corpoD.slice(0, 500),
        )
        if (stD === 200 && delRes.json && delRes.json.deleted) {
          console.log(TAG + ' reavaliação: ' + payId + ' → CANCELADA')
          atualizarTrilha(1, [payId], [], 0)
        } else {
          const msg =
            delRes && delRes.json && delRes.json.errors && delRes.json.errors.length
              ? delRes.json.errors[0].description || delRes.json.errors[0].code
              : 'HTTP ' + stD
          console.warn(TAG + ' reavaliação: ' + payId + ' → ERRO (' + msg + ') — segue o tick.')
        }
      } catch (errDel) {
        // Erro transitório no DELETE da reavaliação: NÃO zera offset,
        // NÃO remove o cron — loga e encerra o tick.
        falhaCount++
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
        console.error(
          TAG +
            ' reavaliação: DELETE ' +
            payId +
            ' erro de rede (' +
            errDel +
            '), falha consecutiva ' +
            falhaCount +
            '/' +
            MAX_FALHAS_REDE +
            ' — cron mantido; próximo tick retoma.',
        )
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(
            TAG +
              ' ' +
              MAX_FALHAS_REDE +
              ' falhas de rede consecutivas — removendo o cron (reativar via novo deploy).',
          )
          cronRemove(JOB_ID)
        }
        return
      }
    }

    // ---- 5. Listagem Asaas paginada COM FILTRO + PROGRESSO PERSISTIDO ----
    // pageSize 50; retoma do offset salvo; máximo 10 páginas por tick.
    const FILTRO = 'dueDate=' + encodeURIComponent(DUE_DATE) + '&billingType=BOLETO'
    let listagemOk = true
    let ultimoStatus = 0
    let ultimoCorpo = ''
    let paginasTick = 0
    let avaliadasTick = 0
    const elegiveis = []
    let protegidas = 0
    let totalCount = 0
    for (let p = 0; p < MAX_PAGINAS_TICK; p++) {
      const offset = offsetAtual + p * PAGE_SIZE
      let res = null
      try {
        res = $http.send({
          url:
            asaasBaseUrl + '/v3/payments?' + FILTRO + '&limit=' + PAGE_SIZE + '&offset=' + offset,
          method: 'GET',
          headers: asaasHeaders,
          timeout: 20,
        })
      } catch (errHttp) {
        // Erro TRANSITÓRIO (ex. timeout "context deadline exceeded"):
        // NÃO zera o offset, NÃO remove o cron — contabiliza a falha e
        // encerra o tick. O que já foi avaliado nesta passada segue.
        listagemOk = false
        ultimoStatus = -1
        ultimoCorpo = String(errHttp)
        falhaCount++
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
        console.error(
          TAG +
            ' ERRO de rede na listagem (offset ' +
            offset +
            ', falha consecutiva ' +
            falhaCount +
            '/' +
            MAX_FALHAS_REDE +
            ') — offset PERSISTIDO em ' +
            offsetAtual +
            ' (não zerado); próximo tick retoma. ' +
            errHttp,
        )
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(
            TAG +
              ' ' +
              MAX_FALHAS_REDE +
              ' falhas de rede consecutivas — removendo o cron (reativar via novo deploy).',
          )
          cronRemove(JOB_ID)
          return
        }
        break
      }
      const st =
        res && res.statusCode !== undefined
          ? res.statusCode
          : res && res.status !== undefined
            ? res.status
            : 0
      const corpo =
        res && res.raw ? String(res.raw) : JSON.stringify(res && res.json ? res.json : {})
      ultimoStatus = st
      ultimoCorpo = corpo
      if (st === 429) {
        // Cota esgotada: erro FATAL — remove o cron para não re-queimar a cota.
        console.error(
          TAG + ' cota Asaas esgotada (429) na listagem — removendo o cron (protege a cota).',
        )
        cronRemove(JOB_ID)
        return
      }
      if (st !== 200) {
        // Falha HTTP (4xx/5xx, exceto 429 tratado acima): conta como falha
        // consecutiva — 3 seguidas removem o cron; abaixo disso, apenas
        // loga e encerra o tick (offset preservado, cron mantido).
        listagemOk = false
        falhaCount++
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
        console.error(
          TAG +
            ' listagem com HTTP ' +
            st +
            ' (falha consecutiva ' +
            falhaCount +
            '/' +
            MAX_FALHAS_REDE +
            ') — offset preservado em ' +
            offsetAtual +
            '; próximo tick retoma. Corpo: ' +
            corpo.slice(0, 300),
        )
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(
            TAG +
              ' ' +
              MAX_FALHAS_REDE +
              ' falhas consecutivas — removendo o cron (reativar via novo deploy).',
          )
          cronRemove(JOB_ID)
          return
        }
        break
      }
      // HTTP OK: zera o contador de falhas de rede consecutivas.
      if (falhaCount > 0) {
        falhaCount = 0
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', 0)
      }
      const data = res && res.json && res.json.data ? res.json.data : []
      totalCount = res.json && res.json.totalCount ? parseInt(res.json.totalCount, 10) || 0 : 0
      paginasTick++
      // ---- 6. Avaliação de cada cobrança (critérios v4 em JS) ----
      for (let i = 0; i < data.length; i++) {
        const c = data[i]
        const id = String(c.id || '').trim()
        const customer = String(c.customer || '').trim()
        const due = String(c.dueDate || '').slice(0, 10)
        const bType = String(c.billingType || '').toUpperCase()
        const status = String(c.status || '').toUpperCase()
        const dateCreated = String(c.dateCreated || '')
          .replace('T', ' ')
          .slice(0, 19)
        const extRef = String(c.externalReference || '').trim()

        let veredito = ''
        let motivo = ''
        // PROTEÇÃO ABSOLUTA AVALIADA PRIMEIRO: pago/confirmado nunca cancela.
        if (STATUS_PROTEGIDOS[status]) {
          protegidas++
          veredito = 'PULADA'
          motivo = 'status pago/confirmado (' + status + ') — proteção absoluta'
        } else if (!id) {
          veredito = 'PULADA'
          motivo = 'sem id'
        } else if (validIds[id]) {
          veredito = 'PULADA'
          motivo = 'id presente em payments 12/2026 (boleto válido)'
        } else if (canceledIds[id]) {
          veredito = 'PULADA'
          motivo = 'já cancelado em passada anterior (asaas_canceled_payment_id)'
        } else if (due !== DUE_DATE) {
          veredito = 'PULADA'
          motivo = 'dueDate ' + (due || 'vazio') + ' ≠ ' + DUE_DATE
        } else if (bType !== 'BOLETO') {
          veredito = 'PULADA'
          motivo = 'billingType ' + (bType || 'vazio') + ' ≠ BOLETO'
        } else if (dateCreated < JANELA_INI || dateCreated > JANELA_FIM) {
          veredito = 'PULADA'
          motivo = 'criada fora da janela 02–04/12/2026 (' + (dateCreated || 'sem data') + ')'
        } else {
          // Vínculo com mensalidade de dezembro: customer OU externalReference
          let vinculado = false
          let via = ''
          if (customer && customerSet[customer]) {
            vinculado = true
            via = 'customer'
          } else if (extRef && localPaymentIds[extRef]) {
            vinculado = true
            via = 'externalReference=payment'
          } else if (extRef && extRef.indexOf('GROUPED_') === 0) {
            const memberId = extRef.slice(8).split('_')[0]
            if (memberId && memberSet[memberId]) {
              vinculado = true
              via = 'externalReference=GROUPED'
            }
          }
          if (!vinculado) {
            veredito = 'PULADA'
            motivo = 'sem vínculo com mensalidade 12/2026 (customer/extRef)'
          } else {
            veredito = 'ELEGÍVEL (duplicado órfão, vínculo via ' + via + ')'
            // guarda o offset absoluto para poder RETOMAR exatamente
            // neste item se o cancelamento falhar.
            elegiveis.push({ id: id, off: offset + i })
          }
        }
        console.log(
          TAG +
            ' avaliada (offset ' +
            (offset + i) +
            '): id=' +
            (id || '?') +
            ' | customer=' +
            (customer || '?') +
            ' | dueDate=' +
            (due || '?') +
            ' | billingType=' +
            (bType || '?') +
            ' | status=' +
            (status || '?') +
            ' | criada=' +
            (dateCreated || '?') +
            ' → ' +
            veredito +
            (motivo ? ' — ' + motivo : ''),
        )
      }
      avaliadasTick += data.length
      offsetAtual = offset + data.length
      // Persiste o progresso a cada página avaliada (sobrevive a timeout).
      offsetRec = gravarContador(offsetRec, 'asaas_dedup_offset', offsetAtual)
      console.log(
        TAG +
          ' página ' +
          paginasTick +
          '/' +
          MAX_PAGINAS_TICK +
          ' do tick ok (offset ' +
          offset +
          '): ' +
          data.length +
          ' cobrança(s) avaliada(s); progresso persistido em ' +
          offsetAtual +
          (totalCount ? ' de totalCount=' + totalCount : '') +
          '.',
      )
      if (totalCount > 0 && offsetAtual >= totalCount) {
        console.log(
          TAG + ' fim da lista Asaas alcançado (offset ' + offsetAtual + ' >= ' + totalCount + ').',
        )
        break
      }
      if (data.length < PAGE_SIZE) {
        // Página curta = fim da lista também.
        console.log(TAG + ' página curta (' + data.length + ' < ' + PAGE_SIZE + ') — fim da lista.')
        break
      }
      sleep(500) // gentileza com a cota entre páginas
    }

    if (!listagemOk && ultimoStatus !== 0) {
      // Falha já contabilizada/logada no loop (4xx/5xx/rede) — apenas o
      // log final do tick: NÃO cancela nada, NÃO grava conclusão e o
      // cron segue no ar para o próximo tick.
      console.warn(
        TAG +
          ' listagem incompleta nesta passada (último HTTP ' +
          ultimoStatus +
          ') — nenhum cancelamento por aqui; offset preservado. Último corpo: ' +
          ultimoCorpo.slice(0, 300),
      )
    }

    console.log(
      TAG +
        ' tick: ' +
        paginasTick +
        ' página(s), ' +
        avaliadasTick +
        ' cobrança(s) avaliada(s) (offset agora ' +
        offsetAtual +
        '), ' +
        protegidas +
        ' paga(s)/confirmada(s) intocada(s) na listagem, ' +
        elegiveis.length +
        ' elegível(is) para cancelamento.',
    )
    // offset de RETOMADA: o mais antigo entre o offset salvo no fim da
    // passada e o primeiro elegível não resolvido; nunca recua além dele.
    const offsetFimPassada = offsetAtual

    // ---- 7. Cancelamento com pausa de 1,2s entre cada DELETE ----
    // Nem o timeout da v5 (pay_0_w411dq3c9rrif8) nem o estado entre a
    // listagem e o DELETE são confiáveis: antes de tratar qualquer falha,
    // o status ATUAL é consultado no Asaas — pago NUNCA cancela (proteção
    // v4), não-ativo já está resolvido, e só aí sobra falha de verdade.
    let cancelados = 0
    let erros = 0
    let protegidasDelete = 0
    const canceladosIds = []
    const errosDetalhe = []
    let offsetRegresso = -1 // offset do 1º elegível NÃO resolvido (retomada)
    for (let i = 0; i < elegiveis.length; i++) {
      const alvo = elegiveis[i]
      const payId = alvo.id
      if (i > 0) sleep(1200) // não re-queimar a cota
      let st = 0
      let delJson = null
      let errDelMsg = ''
      try {
        const delRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 20,
        })
        st =
          delRes && delRes.statusCode !== undefined
            ? delRes.statusCode
            : delRes && delRes.status !== undefined
              ? delRes.status
              : 0
        delJson = delRes && delRes.json ? delRes.json : null
        const corpo =
          delRes && delRes.raw
            ? String(delRes.raw)
            : JSON.stringify(delRes && delRes.json ? delRes.json : {})
        console.log(
          TAG + ' DELETE ' + payId + ' — HTTP status: ' + st + ' | corpo: ' + corpo.slice(0, 800),
        )
      } catch (errDel) {
        // Erro de rede TRANSITÓRIO no DELETE: NÃO zera o offset, NÃO
        // remove o cron — contabiliza a falha e segue para a verificação.
        errDelMsg = String(errDel)
        falhaCount++
        falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
        console.error(
          TAG +
            ' cobrança ' +
            payId +
            ' → ERRO de rede no DELETE: ' +
            errDelMsg +
            ' (falha consecutiva ' +
            falhaCount +
            '/' +
            MAX_FALHAS_REDE +
            ') — offset preservado; consultando status atual antes de decidir.',
        )
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(
            TAG +
              ' ' +
              MAX_FALHAS_REDE +
              ' falhas consecutivas — removendo o cron (reativar via novo deploy).',
          )
          cronRemove(JOB_ID)
          return
        }
      }
      if (st === 429) {
        console.error(
          TAG + ' cota excedida (429) durante cancelamentos — removendo o cron (protege a cota).',
        )
        cronRemove(JOB_ID)
        return
      }
      if (!(st === 200 && delJson && delJson.deleted)) {
        // DELETE não confirmou cancelamento — verificação idempotente.
        let stAtual = ''
        let okConsulta = false
        try {
          const vRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
            method: 'GET',
            headers: asaasHeaders,
            timeout: 15,
          })
          const stV =
            vRes && vRes.statusCode !== undefined
              ? vRes.statusCode
              : vRes && vRes.status !== undefined
                ? vRes.status
                : 0
          if (stV === 200) {
            stAtual = String(vRes.json && vRes.json.status ? vRes.json.status : '').toUpperCase()
            okConsulta = true
          } else if (stV === 429) {
            console.error(
              TAG + ' cota excedida (429) na verificação — removendo o cron (protege a cota).',
            )
            cronRemove(JOB_ID)
            return
          }
        } catch (_) {
          okConsulta = false
        }
        // PROTEÇÃO ABSOLUTA reavaliada no status ATUAL: pago nunca cancela.
        if (okConsulta && STATUS_PROTEGIDOS[stAtual]) {
          protegidasDelete++
          console.log(
            TAG +
              ' ' +
              payId +
              ' está ' +
              stAtual +
              ' — PAGA, NUNCA cancela (proteção reavaliada no status atual).',
          )
          continue
        }
        if (okConsulta && !STATUS_ATIVOS[stAtual]) {
          // Já não está ativa (cancelada entre ticks, expirada etc.).
          console.log(TAG + ' ' + payId + ' está ' + stAtual + ' — já não ativa; nada a cancelar.')
          continue
        }
        if (okConsulta && STATUS_ATIVOS[stAtual]) {
          // A consulta confirma que AINDA ESTÁ ATIVA (caso clássico do
          // pay_0_w411dq3c9rrif8 na v5): o DELETE falhou por rede, mas a
          // cobrança segue cancelável — UMA nova tentativa neste tick.
          let st2 = 0
          let json2 = null
          try {
            const del2 = $http.send({
              url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
              method: 'DELETE',
              headers: asaasHeaders,
              timeout: 20,
            })
            st2 =
              del2 && del2.statusCode !== undefined
                ? del2.statusCode
                : del2 && del2.status !== undefined
                  ? del2.status
                  : 0
            json2 = del2 && del2.json ? del2.json : null
            const corpo2 =
              del2 && del2.raw
                ? String(del2.raw)
                : JSON.stringify(del2 && del2.json ? del2.json : {})
            console.log(
              TAG +
                ' retry DELETE ' +
                payId +
                ' (GET confirmou ' +
                stAtual +
                ') — HTTP ' +
                st2 +
                ' | corpo: ' +
                corpo2.slice(0, 500),
            )
          } catch (errRetry) {
            falhaCount++
            falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', falhaCount)
            console.error(
              TAG +
                ' retry DELETE ' +
                payId +
                ' erro de rede: ' +
                errRetry +
                ' (falha consecutiva ' +
                falhaCount +
                '/' +
                MAX_FALHAS_REDE +
                ')',
            )
          }
          if (st2 === 429) {
            console.error(
              TAG + ' cota excedida (429) no retry — removendo o cron (protege a cota).',
            )
            cronRemove(JOB_ID)
            return
          }
          if (st2 === 200 && json2 && json2.deleted) {
            cancelados++
            canceladosIds.push(payId)
            console.log(TAG + ' cobrança ' + payId + ' → CANCELADA (no retry)')
            continue
          }
          if (falhaCount >= MAX_FALHAS_REDE) {
            console.error(
              TAG +
                ' ' +
                MAX_FALHAS_REDE +
                ' falhas consecutivas — removendo o cron (reativar via novo deploy).',
            )
            cronRemove(JOB_ID)
            return
          }
        }
        // Falha de verdade (rede persistente, recusa do Asaas ou consulta
        // também falhou): contabiliza, registra e RETROCEDE o offset para
        // este item — o próximo tick retoma exatamente daqui.
        erros++
        const msg = errDelMsg
          ? 'erro de rede ao cancelar — ' + errDelMsg
          : delJson && delJson.errors && delJson.errors.length
            ? delJson.errors[0].description || delJson.errors[0].code
            : 'HTTP ' + st
        errosDetalhe.push(payId + ': ' + msg)
        console.error(TAG + ' cobrança ' + payId + ' → PENDENTE (' + msg + ')')
        if (offsetRegresso < 0) offsetRegresso = alvo.off
        break
      }
      cancelados++
      canceladosIds.push(payId)
      console.log(TAG + ' cobrança ' + payId + ' → CANCELADA')
    }

    // ---- 8. Trilha de auditoria: ATUALIZAR os registros existentes ----
    if (cancelados > 0 || erros > 0 || protegidasDelete > 0) {
      atualizarTrilha(cancelados, canceladosIds, errosDetalhe, erros)
    }

    // Tick terminou bem: zera o contador de falhas de rede consecutivas.
    if (erros === 0 && falhaCount > 0 && falhaRec) {
      falhaCount = 0
      falhaRec = gravarContador(falhaRec, 'asaas_dedup_falhas', 0)
    }

    // ---- 9. Conclusão: SÓ com a lista INTEIRA varrida e NADA pendente ----
    if (erros > 0) {
      // Há cobrança que PRECISA ser cancelada e não foi: NÃO grava
      // conclusão e mantém o cron. O offset de retomada é o MAIS ANTIGO
      // entre o salvo no fim da passada e o do primeiro elegível não
      // resolvido — o próximo tick reavalia a pendência (a consulta de
      // status decide: paga é pulada; ativa é cancelada; já cancelada
      // segue adiante), sem zerar o progresso já feito.
      const retomada =
        offsetRegresso >= 0 ? Math.min(offsetRegresso, offsetFimPassada) : offsetFimPassada
      gravarContador(offsetRec, 'asaas_dedup_offset', retomada)
      console.error(
        TAG +
          ' pendência(s) (' +
          erros +
          '): offset de retomada gravado em ' +
          retomada +
          ' — próximo tick reavalia a partir daí (cron mantido).',
      )
    } else {
      const listaInteira =
        listagemOk && ((totalCount > 0 && offsetAtual >= totalCount) || totalCount === 0)
      if (listaInteira) {
        gravarConclusao(cancelados, protegidas + protegidasDelete)
        try {
          // Reset do offset para uma futura reativação limpa.
          gravarContador(offsetRec, 'asaas_dedup_offset', 0)
        } catch (_) {}
        cronRemove(JOB_ID)
        console.log(
          TAG +
            ' CONCLUÍDO — lista Asaas inteira varrida sem pendências; trilha final gravada (' +
            cancelados +
            ' cancelado(s)); cron removido.',
        )
        return
      }
      console.log(
        TAG +
          ' fim do tick: ' +
          cancelados +
          ' cancelado(s), ' +
          erros +
          ' erro(s), offset ' +
          offsetAtual +
          (totalCount ? '/' + totalCount : '') +
          ' — lista ainda não inteira; cron de 5 min mantido (progresso preservado).',
      )
    }
  } catch (err) {
    // Erro inesperado (ex. banco): NÃO é falha de listagem nem de cota —
    // mantém o cron e deixa o próximo tick retomar.
    console.error(
      TAG + ' ERRO inesperado no tick do cron (cron mantido; próximo tick retoma): ' + err,
    )
  }
})

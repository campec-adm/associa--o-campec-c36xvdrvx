/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * REATIVADO (0.0.413) — ONE-SHOT de deduplicação de boletos Asaas
 * (competência 12/2026). A cota da API Asaas se recuperou (último tick
 * pré-remoção respondeu em 56s) e os boletos duplicados de 02–03/12
 * AINDA ESTÃO ATIVOS no painel do Asaas.
 *
 * HISTÓRICO: criado na 0.0.401; versões v1–v3 falharam por HTTP 429
 * ("Cota de requisições das últimas 12 horas excedida"); removido na
 * 0.0.412 porque ticks de 2–3 min travavam o balcão. Os critérios v4
 * estão documentados no topo de pocketbase/hooks/asaas_reprocess_logic.js.
 *
 * O QUE FAZ (v4 — critérios em JS, NUNCA filtro na query):
 *   1. Lista TODAS as cobranças do Asaas (GET /v3/payments paginado
 *      limit=100&offset=..., SEM filtro de customer) e avalia cada uma:
 *        - dueDate = '2026-12-10' && billingType = 'BOLETO';
 *        - dateCreated na janela 02–04/12/2026 (critério, não query);
 *        - status NÃO-pago (RECEIVED/RECEIVED_IN_CASH/CONFIRMED são
 *          proteção ABSOLUTA — nunca cancelar);
 *        - id FORA do conjunto de ids válidos locais (asaas_payment_id
 *          + asaas_grouped_payment_id dos payments de 12/2026) e ainda
 *          não cancelado antes (asaas_canceled_payment_id);
 *        - vínculo com mensalidade de dezembro: customer ∈ conjunto de
 *          asaas_customer_id dos payments 12/2026 OU externalReference
 *          = id de payment local OU 'GROUPED_<memberId>_' de membro com
 *          mensalidade 12/2026.
 *   2. Cancela (DELETE /v3/payments/{id}) cada elegível, com pausa de
 *      1,2s ENTRE cancelamentos (não re-queimar a cota).
 *   3. Log de auditoria no console: HTTP status + corpo de TODA resposta
 *      e uma linha por cobrança avaliada (id, customer, dueDate,
 *      billingType, status, veredito PULADA/CANCELADA/ERRO + motivo).
 *   4. Trilha 'Deduplicação de boletos Asaas (dez/2026)' em
 *      system_notifications (chave asaas_dedup_2026-12), gravada
 *      SOMENTE se cancelar algo (ou na conclusão final, para marcar
 *      concluido=true = no-op permanente).
 *   5. AUTO-REMOÇÃO: ao concluir (ou erro fatal de cota), chama
 *      cronRemove('asaas_dedup_oneshot') — NÃO fica job de 5 min
 *      rodando permanentemente (padrão asaas_boleto_oneshot 0.0.406).
 *      Em deploy futuro o hook se re-registra, mas o 1º tick então é
 *      no-op idempotente (trilha concluido=true) e se auto-remove.
 *
 * JSVM (goja): TODA a lógica é INLINE no callback do cron — declarações
 * de nível-topo não são visíveis dentro de callbacks do pool de VM.
 * sleep(ms) e cronRemove(jobId) são binds globais do pb_hooks.
 * =====================================================================
 */

cronAdd('asaas_dedup_oneshot', '*/5 * * * *', () => {
  const TAG = '[Asaas Dedup One-Shot]'
  try {
    const CHAVE = 'asaas_dedup_2026-12'
    const COMP = '2026-12'
    const DUE_DATE = '2026-12-10'
    const JANELA_INI = '2026-12-02 00:00:00'
    const JANELA_FIM = '2026-12-04 23:59:59'
    // Proteção ABSOLUTA: nunca cancelar cobrança com dinheiro movimentado.
    const STATUS_PROTEGIDOS = { RECEIVED: true, RECEIVED_IN_CASH: true, CONFIRMED: true }

    // ---- 1. Idempotência: trilha com concluido=true → no-op e auto-remove ----
    try {
      const concl = $app.findRecordsByFilter(
        'system_notifications',
        "dados_json ~ '" + CHAVE + "' && dados_json ~ '\"concluido\":true'",
        '-created',
        1,
        0,
      )
      if (concl && concl.length > 0) {
        console.log(TAG + ' deduplicação 12/2026 já concluída — nada a fazer. Encerrando cron.')
        cronRemove('asaas_dedup_oneshot')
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
      cronRemove('asaas_dedup_oneshot')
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
        ' já cancelado(s) antes.',
    )

    // ---- 4. Listagem Asaas paginada SEM filtro na query ----
    let todas = []
    let listagemOk = true
    let ultimoStatus = 0
    let ultimoCorpo = ''
    const LIMIT_ASAAS = 100
    for (let offset = 0; offset < 10000; offset += LIMIT_ASAAS) {
      let res = null
      try {
        res = $http.send({
          url:
            asaasBaseUrl +
            '/v3/payments?limit=' +
            LIMIT_ASAAS +
            '&offset=' +
            offset +
            '&order=dateCreated',
          method: 'GET',
          headers: asaasHeaders,
          timeout: 20,
        })
      } catch (errHttp) {
        listagemOk = false
        ultimoStatus = -1
        ultimoCorpo = String(errHttp)
        console.error(TAG + ' ERRO de rede na listagem (offset ' + offset + '): ' + errHttp)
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
      console.log(
        TAG +
          ' GET /v3/payments offset=' +
          offset +
          ' — HTTP status: ' +
          st +
          ' | corpo: ' +
          corpo.slice(0, 800),
      )
      ultimoStatus = st
      ultimoCorpo = corpo
      if (st !== 200) {
        listagemOk = false
        break
      }
      const data = res.json && res.json.data ? res.json.data : []
      for (let i = 0; i < data.length; i++) todas.push(data[i])
      if (data.length < LIMIT_ASAAS) break
      sleep(500) // gentileza com a cota entre páginas
    }

    if (!listagemOk) {
      // Sem listagem não há como avaliar com segurança: NÃO cancela nada,
      // NÃO grava conclusão — apenas encerra o cron (protege a cota do 429).
      console.error(
        TAG +
          ' listagem Asaas indisponível (HTTP ' +
          ultimoStatus +
          ') — nenhum cancelamento nesta passada. Encerrando cron (reativar via novo deploy).',
      )
      cronRemove('asaas_dedup_oneshot')
      return
    }
    console.log(TAG + ' listagem Asaas: ' + todas.length + ' cobrança(s) retornada(s).')

    // ---- 5. Avaliação de cada cobrança (critérios v4 em JS) ----
    const elegiveis = []
    let protegidas = 0
    for (let i = 0; i < todas.length; i++) {
      const c = todas[i]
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
          elegiveis.push(id)
        }
      }
      console.log(
        TAG +
          ' avaliada: id=' +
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

    if (elegiveis.length === 0) {
      // ---- 6. Conclusão: nada mais a cancelar → flag concluido + auto-remove ----
      try {
        const anteriores = $app.findRecordsByFilter(
          'system_notifications',
          "dados_json ~ '" + CHAVE + "'",
          '-created',
          10,
          0,
        )
        if (anteriores && anteriores.length > 0) {
          const rec = anteriores[0]
          let dados = {}
          try {
            dados = JSON.parse(rec.getString('dados_json') || '{}')
          } catch (_) {}
          dados.concluido = true
          dados.data_conclusao = new Date().toISOString()
          rec.set('dados_json', JSON.stringify(dados))
          rec.set(
            'mensagem',
            (rec.getString('mensagem') || '') +
              ' | CONCLUÍDO: nenhum boleto duplicado elegível restante na listagem Asaas (' +
              todas.length +
              ' cobranças avaliadas, ' +
              protegidas +
              ' pagas/confirmadas intocadas).',
          )
          $app.save(rec)
        } else {
          const col = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(col)
          notif.set('tipo', 'asaas_boleto_mensal')
          notif.set('titulo', 'Boletos Asaas — deduplicação 12/2026')
          notif.set(
            'mensagem',
            'Deduplicação de boletos Asaas (dez/2026) CONCLUÍDA: nenhum boleto duplicado elegível restante (' +
              todas.length +
              ' cobranças avaliadas, ' +
              protegidas +
              ' pagas/confirmadas intocadas).',
          )
          notif.set('detalhe', 'Nenhuma cobrança cancelada nesta passada final.')
          notif.set('link', '/financeiro')
          notif.set('lida', false)
          notif.set('destinatario_perfil', 'admin')
          notif.set(
            'dados_json',
            JSON.stringify({
              chave_idempotencia: CHAVE,
              acao: 'conclusao_sem_elegiveis',
              competencia: COMP,
              concluido: true,
              cancelados_total: 0,
              cancelados_ids: [],
              data_execucao: new Date().toISOString(),
            }),
          )
          $app.save(notif)
        }
        console.log(TAG + ' CONCLUÍDO — flag concluido=true gravada. Encerrando cron.')
      } catch (errConcl) {
        console.error(TAG + ' erro ao gravar flag de conclusão: ' + errConcl)
      }
      cronRemove('asaas_dedup_oneshot')
      return
    }

    // ---- 7. Cancelamento com pausa de 1,2s entre cada DELETE ----
    let cancelados = 0
    let erros = 0
    const canceladosIds = []
    const errosDetalhe = []
    for (let i = 0; i < elegiveis.length; i++) {
      const payId = elegiveis[i]
      if (i > 0) sleep(1200) // não re-queimar a cota
      try {
        const delRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 20,
        })
        const st =
          delRes && delRes.statusCode !== undefined
            ? delRes.statusCode
            : delRes && delRes.status !== undefined
              ? delRes.status
              : 0
        const corpo =
          delRes && delRes.raw
            ? String(delRes.raw)
            : JSON.stringify(delRes && delRes.json ? delRes.json : {})
        console.log(
          TAG + ' DELETE ' + payId + ' — HTTP status: ' + st + ' | corpo: ' + corpo.slice(0, 800),
        )
        if (st === 200 && delRes.json && delRes.json.deleted) {
          cancelados++
          canceladosIds.push(payId)
          console.log(TAG + ' cobrança ' + payId + ' → CANCELADA')
        } else {
          erros++
          const msg =
            delRes && delRes.json && delRes.json.errors && delRes.json.errors.length
              ? delRes.json.errors[0].description || delRes.json.errors[0].code
              : 'HTTP ' + st
          errosDetalhe.push(payId + ': ' + msg)
          console.log(TAG + ' cobrança ' + payId + ' → ERRO (' + msg + ')')
          if (st === 429) {
            console.error(TAG + ' cota excedida (429) durante cancelamentos — interrompendo.')
            break
          }
        }
      } catch (errDel) {
        erros++
        errosDetalhe.push(payId + ': erro de rede ao cancelar — ' + errDel)
        console.error(TAG + ' cobrança ' + payId + ' → ERRO de rede: ' + errDel)
      }
    }

    // ---- 8. Trilha de auditoria: gravada SOMENTE se cancelou algo ----
    if (cancelados > 0) {
      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'asaas_boleto_mensal')
        notif.set('titulo', 'Boletos Asaas — deduplicação 12/2026')
        notif.set(
          'mensagem',
          'Deduplicação de boletos Asaas (competência 12/2026): ' +
            cancelados +
            ' cobrança(s) duplicada(s) cancelada(s) no Asaas (listagem SEM filtro na query, janela 02–04/12 nos critérios; ids válidos de payments 12/2026 protegidos; ' +
            protegidas +
            ' cobrança(s) paga(s)/confirmada(s) intocada(s)).',
        )
        notif.set('detalhe', 'Cancelados: ' + canceladosIds.join(', '))
        notif.set('link', '/financeiro')
        notif.set('lida', false)
        notif.set('destinatario_perfil', 'admin')
        notif.set(
          'dados_json',
          JSON.stringify({
            chave_idempotencia: CHAVE,
            acao: 'cancelamento_duplicados',
            competencia: COMP,
            concluido: false,
            cancelados_total: cancelados,
            cancelados_ids: canceladosIds,
            erros_total: erros,
            erros_detalhe: errosDetalhe,
            data_execucao: new Date().toISOString(),
          }),
        )
        $app.save(notif)
        console.log(
          TAG + ' trilha gravada em system_notifications (' + cancelados + ' cancelado(s)).',
        )
      } catch (errTrilha) {
        console.error(TAG + ' falha ao gravar trilha system_notifications: ' + errTrilha)
      }
    }

    console.log(
      TAG +
        ' fim da passada: ' +
        elegiveis.length +
        ' elegível(is), ' +
        cancelados +
        ' cancelado(s), ' +
        erros +
        ' erro(s).' +
        (erros > 0 ? ' Continua no cron de 5 min para a próxima passada.' : ''),
    )
    // Se não houve erro nem 429 e tudo que era elegível foi cancelado, o
    // PRÓXIMO tick grava concluido=true e se auto-remove (caminho 6).
    // Com erro/429, a próxima passada reavalia — o cron só para quando
    // concluir ou em erro fatal de listagem.
  } catch (err) {
    console.error(TAG + ' ERRO inesperado no tick do cron: ' + err)
    try {
      cronRemove('asaas_dedup_oneshot')
      console.log(TAG + ' cron removido após erro inesperado (proteção).')
    } catch (_) {}
  }
})

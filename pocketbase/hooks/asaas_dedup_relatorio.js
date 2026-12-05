/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.419 — RELATÓRIO DE DUPLICADOS CANCELADOS (Asaas)
 *
 * GET /backend/v1/asaas/dedup-relatorio
 *
 * Lê a trilha da deduplicação de boletos Asaas (competência 2026-12) em
 * system_notifications (chave_idempotencia 'asaas_dedup_2026-12' — há 2
 * registros, ids 5uo8sxw2wopopv1 e 893ezool7su1rjc, que são a MESMA trilha
 * criada por um bug antigo de duplicação do sino; eles são MESCLADOS aqui,
 * nunca tratados como trilhas distintas).
 *
 * Para cada id em ids_cancelados:
 *   1. Procura primeiro no CACHE local (coleção asaas_dedup_detalhes,
 *      migration 0186) — reabrir o relatório NÃO consulta o Asaas de novo.
 *   2. Só o que falta em cache é buscado na API (GET /v3/payments/{id}),
 *      MESMO padrão de auth/URL dos outros hooks Asaas (ASAAS_API_KEY +
 *      ASAAS_ENV), com pausa curta entre chamadas e TETO por requisição
 *      (MAX_NOVOS_POR_REQ) — a conta já queimou a cota 429 uma vez.
 *   3. 429/erro de rede/5xx: NÃO falha — interrompe as buscas, serve o que
 *      tem em cache e devolve aviso_parcial para a tela exibir.
 *
 * SOMENTE LEITURA no Asaas; somente upsert no cache. Não altera a lógica do
 * dedup (asaas_dedup_oneshot.js) nem de nenhum cron.
 *
 * JSVM (goja): guarda de admin refeita inline (helper de outro arquivo de
 * hook não é visível dentro deste callback no pool de VM).
 * =====================================================================
 */

routerAdd('GET', '/backend/v1/asaas/dedup-relatorio', (e) => {
  const TAG = '[Asaas Dedup Relatório]'
  try {
    // ---- 0. Guarda de perfil admin (padrão asaas_boleto_mensal.js) ----
    const auth = e.auth
    if (!auth) {
      return e.json(401, {
        success: false,
        error: 'Acesso não autorizado. Faça login para continuar.',
      })
    }
    let isSuperuser = false
    if (typeof e.hasSuperuserAuth === 'function') {
      try {
        isSuperuser = !!e.hasSuperuserAuth()
      } catch (_) {
        isSuperuser = false
      }
    }
    const perfil = String(auth.getString('perfil') || '').trim()
    if (perfil !== 'admin' && perfil !== 'analista' && !isSuperuser) {
      return e.json(403, {
        success: false,
        error: 'Permissão negada. Este relatório exige perfil administrador ou analista.',
      })
    }

    const CHAVE = 'asaas_dedup_2026-12'

    // ---- 1. Trilha da dedup: mesclar os registros duplicados ----
    let trilhaRecs = []
    try {
      trilhaRecs = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'asaas_boleto_mensal' && dados_json ~ '" + CHAVE + "'",
        'created',
        10,
        0,
      )
    } catch (errT) {
      return e.json(500, {
        success: false,
        error: 'Falha ao ler a trilha da deduplicação: ' + errT,
      })
    }
    if (!trilhaRecs || trilhaRecs.length === 0) {
      return e.json(200, {
        success: true,
        trilha: {
          competencia: '2026-12',
          concluido: false,
          cancelados_total: 0,
          erros_total: 0,
          erros_detalhe: [],
          ultima_execucao: '',
          registros_trilha: 0,
        },
        itens: [],
        totalizadores: { total: 0, soma_valores: 0, com_detalhe: 0, sem_detalhe: 0 },
        aviso_parcial: 'Nenhuma trilha de deduplicação asaas_dedup_2026-12 encontrada.',
      })
    }

    // Mesclagem: união dos ids_cancelados; indicadores consolidados.
    // "Concluída" = conclusao_oficial OU concluido em QUALQUER registro da
    // trilha (os dois registros são sempre atualizados juntos pelo hook).
    const idsUnion = []
    let concluido = false
    let canceladosTotal = 0
    let errosTotal = 0
    const errosDetalheUnion = []
    let ultimaExecucao = ''
    for (let t = 0; t < trilhaRecs.length; t++) {
      let dados = {}
      try {
        dados = JSON.parse(trilhaRecs[t].getString('dados_json') || '{}')
      } catch (_) {
        dados = {}
      }
      if (dados.conclusao_oficial === true || dados.concluido === true) concluido = true
      if (typeof dados.cancelados_total === 'number' && dados.cancelados_total > canceladosTotal) {
        canceladosTotal = dados.cancelados_total
      }
      if (typeof dados.erros_total === 'number' && dados.erros_total > errosTotal) {
        errosTotal = dados.erros_total
      }
      const det = dados.erros_detalhe || []
      for (let d = 0; d < det.length; d++) {
        if (errosDetalheUnion.indexOf(String(det[d])) === -1) errosDetalheUnion.push(String(det[d]))
      }
      const ex = String(dados.ultima_execucao || dados.data_conclusao || '')
      if (ex && ex > ultimaExecucao) ultimaExecucao = ex
      const ids = dados.ids_cancelados || dados.cancelados_ids || []
      for (let i = 0; i < ids.length; i++) {
        const id = String(ids[i] || '').trim()
        if (id && idsUnion.indexOf(id) === -1) idsUnion.push(id)
      }
    }

    // ---- 2. Cache local + busca só do que falta ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-DedupRelatorio/1.0',
    }

    const MAX_NOVOS_POR_REQ = 30
    const PAUSA_MS = 300
    let novosBuscados = 0
    let avisoParcial = ''
    const collectionCache = $app.findCollectionByNameOrId('asaas_dedup_detalhes')

    const buscarECachear = function (payId) {
      if (!apiKey) return { erro: 'ASAAS_API_KEY ausente no servidor' }
      if (novosBuscados >= MAX_NOVOS_POR_REQ) {
        return { erro: 'teto de buscas novas por requisição atingido — reabra o relatório' }
      }
      let res = null
      try {
        res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 15,
        })
      } catch (errHttp) {
        return { erro: 'erro de rede ao consultar o Asaas — ' + errHttp }
      }
      const st =
        res && res.statusCode !== undefined
          ? res.statusCode
          : res && res.status !== undefined
            ? res.status
            : 0
      if (st === 429) {
        return { erro: 'cota da API Asaas esgotada (429)' }
      }
      if (st !== 200 || !res.json) {
        let msg = 'HTTP ' + st
        try {
          if (res.json && res.json.errors && res.json.errors.length) {
            msg = res.json.errors[0].description || res.json.errors[0].code || msg
          }
        } catch (_) {}
        return { erro: 'Asaas respondeu ' + msg }
      }
      novosBuscados++
      const c = res.json
      const nome = String(c.customer || '').trim()
      const item = {
        cobranca_id: payId,
        competencia: String(c.dueDate || '').slice(0, 7),
        nome: '',
        cpf_cnpj: '',
        valor: typeof c.value === 'number' ? c.value : parseFloat(c.value) || 0,
        vencimento: String(c.dueDate || '').slice(0, 10),
        status_asaas: String(c.status || '').toUpperCase(),
        data_criacao: String(c.dateCreated || '')
          .slice(0, 19)
          .replace('T', ' '),
        dados_json: JSON.stringify({
          customer: nome,
          externalReference: String(c.externalReference || ''),
          billingType: String(c.billingType || ''),
          invoiceNumber: String(c.invoiceNumber || ''),
          paymentLink: String(c.paymentLink || ''),
          deleted: !!c.deleted,
          consulta: new Date().toISOString(),
        }),
      }
      // O GET /v3/payments/{id} traz apenas o id do customer; o NOME do
      // associado vem de GET /v3/customers/{id} — buscado no MESMO teto,
      // com a mesma pausa, e só quando ainda não está no cache.
      if (nome) {
        let custRes = null
        try {
          if (typeof sleep === 'function') sleep(PAUSA_MS)
          custRes = $http.send({
            url: asaasBaseUrl + '/v3/customers/' + encodeURIComponent(nome),
            method: 'GET',
            headers: asaasHeaders,
            timeout: 15,
          })
        } catch (_) {
          custRes = null
        }
        const stC =
          custRes && custRes.statusCode !== undefined
            ? custRes.statusCode
            : custRes && custRes.status !== undefined
              ? custRes.status
              : 0
        if (stC === 200 && custRes.json) {
          item.nome = String(custRes.json.name || '').trim()
          item.cpf_cnpj = String(custRes.json.cpfCnpj || '').trim()
        } else if (stC === 429) {
          avisoParcial = 'Cota da API Asaas esgotada (429) ao buscar clientes — dados parciais.'
          return { item: item } // cobrança cacheada mesmo assim
        }
      }
      return { item: item }
    }

    const upsertCache = function (item) {
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter(
            'asaas_dedup_detalhes',
            "cobranca_id = '" + item.cobranca_id + "'",
          )
        } catch (_) {
          rec = null
        }
        if (rec) {
          rec.set('nome', item.nome)
          rec.set('cpf_cnpj', item.cpf_cnpj)
          rec.set('valor', item.valor)
          rec.set('vencimento', item.vencimento)
          rec.set('status_asaas', item.status_asaas)
          rec.set('data_criacao', item.data_criacao)
          rec.set('dados_json', item.dados_json)
          rec.set('competencia', item.competencia)
          $app.save(rec)
        } else {
          const novo = new Record(collectionCache)
          novo.set('cobranca_id', item.cobranca_id)
          novo.set('competencia', item.competencia)
          novo.set('nome', item.nome)
          novo.set('cpf_cnpj', item.cpf_cnpj)
          novo.set('valor', item.valor)
          novo.set('vencimento', item.vencimento)
          novo.set('status_asaas', item.status_asaas)
          novo.set('data_criacao', item.data_criacao)
          novo.set('dados_json', item.dados_json)
          $app.save(novo)
        }
      } catch (errUps) {
        console.error(TAG + ' falha ao gravar cache de ' + item.cobranca_id + ': ' + errUps)
      }
    }

    // ---- 3. Monta a lista final (cache primeiro; Asaas só o que falta) ----
    const itens = []
    let comDetalhe = 0
    let somaValores = 0
    let buscasInterrompidas = false
    for (let i = 0; i < idsUnion.length; i++) {
      const payId = idsUnion[i]
      let cached = null
      try {
        cached = $app.findFirstRecordByFilter(
          'asaas_dedup_detalhes',
          "cobranca_id = '" + payId + "'",
        )
      } catch (_) {
        cached = null
      }
      if (cached) {
        const valor = cached.getFloat('valor') || 0
        somaValores += valor
        comDetalhe++
        itens.push({
          cobranca_id: payId,
          nome: cached.getString('nome'),
          cpf_cnpj: cached.getString('cpf_cnpj'),
          valor: valor,
          vencimento: cached.getString('vencimento'),
          status_asaas: cached.getString('status_asaas'),
          data_criacao: cached.getString('data_criacao'),
          origem: 'cache',
        })
        continue
      }
      if (buscasInterrompidas) {
        itens.push({
          cobranca_id: payId,
          nome: '',
          cpf_cnpj: '',
          valor: 0,
          vencimento: '',
          status_asaas: '',
          data_criacao: '',
          origem: 'pendente',
        })
        continue
      }
      const r = buscarECachear(payId)
      if (r.erro) {
        buscasInterrompidas = true
        avisoParcial =
          avisoParcial ||
          'Detalhes incompletos: ' +
            r.erro +
            '. Exibindo o que já está em cache — reabra mais tarde.'
        console.warn(TAG + ' ' + payId + ': ' + r.erro)
        itens.push({
          cobranca_id: payId,
          nome: '',
          cpf_cnpj: '',
          valor: 0,
          vencimento: '',
          status_asaas: '',
          data_criacao: '',
          origem: 'pendente',
        })
        continue
      }
      if (r.item) {
        upsertCache(r.item)
        somaValores += r.item.valor
        comDetalhe++
        itens.push({
          cobranca_id: payId,
          nome: r.item.nome,
          cpf_cnpj: r.item.cpf_cnpj,
          valor: r.item.valor,
          vencimento: r.item.vencimento,
          status_asaas: r.item.status_asaas,
          data_criacao: r.item.data_criacao,
          origem: 'asaas',
        })
        if (typeof sleep === 'function') sleep(PAUSA_MS)
      }
    }

    console.log(
      TAG +
        ' relatório: ' +
        itens.length +
        ' cobrança(s) na trilha, ' +
        comDetalhe +
        ' com detalhe, ' +
        novosBuscados +
        ' busca(s) nova(s) no Asaas, concluido=' +
        concluido +
        (avisoParcial ? ' | ' + avisoParcial : ''),
    )

    return e.json(200, {
      success: true,
      trilha: {
        competencia: '2026-12',
        concluido: concluido,
        cancelados_total: canceladosTotal || itens.length,
        erros_total: errosTotal,
        erros_detalhe: errosDetalheUnion,
        ultima_execucao: ultimaExecucao,
        registros_trilha: trilhaRecs.length,
      },
      itens: itens,
      totalizadores: {
        total: itens.length,
        soma_valores: Math.round(somaValores * 100) / 100,
        com_detalhe: comDetalhe,
        sem_detalhe: itens.length - comDetalhe,
      },
      aviso_parcial: avisoParcial,
    })
  } catch (err) {
    console.error(TAG + ' erro fatal: ' + err)
    return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
  }
})

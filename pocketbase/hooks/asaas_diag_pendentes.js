/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.421 — MODO DIAGNÓSTICO do relatório de duplicados (Asaas)
 *
 * GET /backend/v1/asaas/dedup-relatorio/diagnostico
 *
 * LISTA SEM CANCELAR: varre o Asaas (paginado, pageSize 50, offset
 * persistido em app_counters 'asaas_diag_offset') coletando toda cobrança
 * PENDING cujo id NÃO conste no conjunto de ids Asaas dos payments locais
 * da competência 2026-12 (asaas_payment_id, asaas_grouped_payment_id e
 * asaas_canceled_payment_id) nem no cache de órfãs já encontrados.
 *
 * Cada órfã é gravada na coleção asaas_dedup_detalhes (migration 0186) com
 * status_asaas='PENDING_ORFÃ': id, customer, CPF/nome (resolvidos do banco
 * local — SEM chamada extra ao Asaas), valor, vencimento e data de criação.
 *
 * 0.0.422 — resolução de nome/CPF corrigida (members NÃO tem
 * asaas_customer_id): mapa asaas_customer_id → {cpf, nome} montado de
 * payments (todas as competências), com fallback unmatched_asaas_payments
 * (customer_name/customer_cpf); backfill: ao abrir o endpoint, registros
 * PENDING_ORFÃ já em cache com nome/cpf_cnpj vazios são reprocessados.
 *
 * NENHUM cancelamento, NENHUMA alteração de cobrança — somente leitura no
 * Asaas e upsert no cache local. 429/erro de rede: devolve PARCIAL com
 * aviso_parcial; o offset persistido NÃO é zerado (a varredura retoma de
 * onde parou na próxima abertura/Atualizar).
 *
 * Mesmos padrões de auth/URL de asaas_dedup_relatorio.js. Não altera a
 * lógica do dedup (asaas_dedup_oneshot.js) nem de nenhum cron.
 *
 * JSVM (goja): guarda de admin refeita inline (helper de outro arquivo de
 * hook não é visível dentro deste callback no pool de VM).
 * =====================================================================
 */

routerAdd('GET', '/backend/v1/asaas/dedup-relatorio/diagnostico', (e) => {
  const TAG = '[Asaas Diag Pendentes]'
  try {
    // ---- 0. Guarda de perfil admin/analista (padrão do relatório) ----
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

    const COMPETENCIA = '2026-12'
    const CHAVE_OFFSET = 'asaas_diag_offset'
    const PAGE_SIZE = 50
    const MAX_PAGINAS_REQ = 20 // teto de páginas por requisição (protege a cota)
    const PAUSA_MS = 300

    // ---- 1. Offset persistido (retoma a varredura de onde parou) ----
    let offsetRec = null
    let offset = 0
    try {
      offsetRec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_OFFSET + "'")
      offset = offsetRec.getInt('valor') || 0
    } catch (_) {
      offsetRec = null
      offset = 0
    }

    const gravarOffset = function (rec, valor) {
      try {
        if (rec) {
          rec.set('valor', valor)
          $app.save(rec)
          return rec
        }
        const novo = new Record($app.findCollectionByNameOrId('app_counters'))
        novo.set('chave', CHAVE_OFFSET)
        novo.set('valor', valor)
        $app.save(novo)
        return novo
      } catch (errOff) {
        console.error(TAG + ' falha ao gravar offset: ' + errOff)
        return rec
      }
    }

    // ---- 2. Conjunto de ids Asaas JÁ conhecidos localmente ----
    // 2a. payments da competência (boleto, agrupado e já cancelado) —
    // mes_referencia ~ '2026-12' garante que só a competência do relatório
    // marca um id como conhecido (nada de outra competência interfere).
    const conhecidos = {}
    let offLote = 0
    while (true) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'payments',
          "(asaas_payment_id != '' || asaas_grouped_payment_id != '' || asaas_canceled_payment_id != '') && mes_referencia ~ '" +
            COMPETENCIA +
            "'",
          '-created',
          500,
          offLote,
        )
      } catch (errPay) {
        return e.json(500, {
          success: false,
          error: 'Falha ao ler os payments locais: ' + errPay,
        })
      }
      for (let i = 0; i < lote.length; i++) {
        const f = ['asaas_payment_id', 'asaas_grouped_payment_id', 'asaas_canceled_payment_id']
        for (let fidx = 0; fidx < f.length; fidx++) {
          const id = String(lote[i].getString(f[fidx]) || '').trim()
          if (id) conhecidos[id] = true
        }
      }
      if (lote.length < 500) break
      offLote += 500
    }

    // 2b. Cache de órfãs já diagnosticados (não re-diagnosticar).
    try {
      const orfaosCache = $app.findRecordsByFilter(
        'asaas_dedup_detalhes',
        "status_asaas = 'PENDING_ORFÃ'",
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < orfaosCache.length; i++) {
        conhecidos[String(orfaosCache[i].getString('cobranca_id') || '').trim()] = true
      }
    } catch (_) {}

    // 2c. Mapa customer → nome/CPF do banco local (ZERO chamada ao Asaas).
    // 0.0.422: members não tem asaas_customer_id — o mapa vem de payments
    // (todas as competências; cpf/nome já preenchidos lá), com fallback em
    // unmatched_asaas_payments (customer_name/customer_cpf).
    const custMap = {}
    offLote = 0
    while (true) {
      let loteP = []
      try {
        loteP = $app.findRecordsByFilter(
          'payments',
          "asaas_customer_id != ''",
          '-created',
          500,
          offLote,
        )
      } catch (errP) {
        console.warn(TAG + ' falha ao ler payments (nomes/CPFs ficam vazios): ' + errP)
        break
      }
      for (let i = 0; i < loteP.length; i++) {
        const cid = String(loteP[i].getString('asaas_customer_id') || '').trim()
        if (cid && !custMap[cid]) {
          custMap[cid] = {
            nome: String(loteP[i].getString('nome') || '').trim(),
            cpf: String(loteP[i].getString('cpf') || '').trim(),
          }
        }
      }
      if (loteP.length < 500) break
      offLote += 500
    }
    // Fallback: unmatched_asaas_payments (só completa customers ainda sem nome).
    try {
      const unmatched = $app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "asaas_customer_id != '' && (customer_name != '' || customer_cpf != '')",
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < unmatched.length; i++) {
        const cid = String(unmatched[i].getString('asaas_customer_id') || '').trim()
        if (!cid) continue
        const nomeU = String(unmatched[i].getString('customer_name') || '').trim()
        const cpfU = String(unmatched[i].getString('customer_cpf') || '').trim()
        if (!custMap[cid]) {
          custMap[cid] = { nome: nomeU, cpf: cpfU }
        } else {
          if (!custMap[cid].nome && nomeU) custMap[cid].nome = nomeU
          if (!custMap[cid].cpf && cpfU) custMap[cid].cpf = cpfU
        }
      }
    } catch (errU) {
      console.warn(TAG + ' falha ao ler unmatched_asaas_payments (fallback ignorado): ' + errU)
    }

    // ---- 2d. Backfill: reprocessa PENDING_ORFÃ em cache com nome/CPF vazios ----
    // Nada de varredura nova: só resolve nome/cpf_cnpj com as fontes locais.
    let backfillN = 0
    try {
      const pendentesCache = $app.findRecordsByFilter(
        'asaas_dedup_detalhes',
        "status_asaas = 'PENDING_ORFÃ' && (nome = '' || cpf_cnpj = '')",
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < pendentesCache.length; i++) {
        const r = pendentesCache[i]
        let cid = ''
        try {
          const dj = JSON.parse(r.getString('dados_json') || '{}')
          cid = String(dj.customer || '').trim()
        } catch (_) {
          cid = ''
        }
        // (o customer só existe em dados_json.customer — não há coluna própria)
        const loc = cid ? custMap[cid] || { nome: '', cpf: '' } : { nome: '', cpf: '' }
        const nomeNovo = String(r.getString('nome') || '').trim() || loc.nome
        const cpfNovo = String(r.getString('cpf_cnpj') || '').trim() || loc.cpf
        if (
          nomeNovo !== String(r.getString('nome') || '').trim() ||
          cpfNovo !== String(r.getString('cpf_cnpj') || '').trim()
        ) {
          r.set('nome', nomeNovo)
          r.set('cpf_cnpj', cpfNovo)
          $app.save(r)
          backfillN++
        }
      }
    } catch (errBf) {
      console.warn(TAG + ' falha no backfill de nome/CPF (segue sem ele): ' + errBf)
    }

    // ---- 3. Varredura paginada SOMENTE LEITURA no Asaas ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-DiagPendentes/1.0',
    }

    const collectionCache = $app.findCollectionByNameOrId('asaas_dedup_detalhes')

    const upsertOrfao = function (c) {
      const id = String(c.id || '').trim()
      const customer = String(c.customer || '').trim()
      const loc = custMap[customer] || { nome: '', cpf: '' }
      const item = {
        cobranca_id: id,
        competencia: String(c.dueDate || '').slice(0, 7),
        nome: loc.nome,
        cpf_cnpj: loc.cpf,
        valor: typeof c.value === 'number' ? c.value : parseFloat(c.value) || 0,
        vencimento: String(c.dueDate || '').slice(0, 10),
        status_asaas: 'PENDING_ORFÃ',
        data_criacao: String(c.dateCreated || '')
          .slice(0, 19)
          .replace('T', ' '),
        dados_json: JSON.stringify({
          customer: customer,
          billingType: String(c.billingType || ''),
          externalReference: String(c.externalReference || ''),
          invoiceNumber: String(c.invoiceNumber || ''),
          origem: 'diagnostico_pendentes',
          consulta: new Date().toISOString(),
        }),
      }
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('asaas_dedup_detalhes', "cobranca_id = '" + id + "'")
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
        console.error(TAG + ' falha ao gravar cache de ' + id + ': ' + errUps)
      }
    }

    let avisoParcial = ''
    let varridasTick = 0
    let novosOrfaos = 0
    let totalCount = 0
    let finalizada = false

    if (!apiKey) {
      avisoParcial = 'ASAAS_API_KEY ausente no servidor — varredura não executada.'
      finalizada = false
    } else {
      for (let p = 0; p < MAX_PAGINAS_REQ; p++) {
        let res = null
        try {
          res = $http.send({
            url:
              asaasBaseUrl +
              '/v3/payments?status=PENDING&dueDate%5Bge%5D=' +
              COMPETENCIA +
              '-01&dueDate%5Ble%5D=' +
              COMPETENCIA +
              '-31&limit=' +
              PAGE_SIZE +
              '&offset=' +
              offset,
            method: 'GET',
            headers: asaasHeaders,
            timeout: 20,
          })
        } catch (errHttp) {
          avisoParcial =
            'Erro de rede ao consultar o Asaas — varredura PARCIAL (offset ' +
            offset +
            ' preservado); reabra mais tarde. ' +
            errHttp
          console.warn(TAG + ' erro de rede na listagem (offset ' + offset + '): ' + errHttp)
          break
        }
        const st =
          res && res.statusCode !== undefined
            ? res.statusCode
            : res && res.status !== undefined
              ? res.status
              : 0
        if (st === 429) {
          avisoParcial =
            'Cota da API Asaas esgotada (429) — varredura PARCIAL (offset ' +
            offset +
            ' preservado); reabra mais tarde.'
          console.warn(TAG + ' 429 na listagem (offset ' + offset + ') — parcial.')
          break
        }
        if (st !== 200 || !res.json) {
          let msg = 'HTTP ' + st
          try {
            if (res.json && res.json.errors && res.json.errors.length) {
              msg = res.json.errors[0].description || res.json.errors[0].code || msg
            }
          } catch (_) {}
          avisoParcial =
            'Asaas respondeu ' + msg + ' — varredura PARCIAL (offset ' + offset + ' preservado).'
          console.warn(TAG + ' ' + msg + ' na listagem (offset ' + offset + ')')
          break
        }

        const data = res.json.data || []
        totalCount = res.json.totalCount ? parseInt(res.json.totalCount, 10) || 0 : 0
        for (let i = 0; i < data.length; i++) {
          const c = data[i]
          const id = String(c.id || '').trim()
          varridasTick++
          if (!id || conhecidos[id]) continue
          conhecidos[id] = true
          upsertOrfao(c)
          novosOrfaos++
        }
        offset += data.length
        offsetRec = gravarOffset(offsetRec, offset)
        console.log(
          TAG +
            ' página ' +
            (p + 1) +
            '/' +
            MAX_PAGINAS_REQ +
            ' ok (offset agora ' +
            offset +
            ', totalCount PENDING=' +
            totalCount +
            '), ' +
            novosOrfaos +
            ' órfã(s) nova(s).',
        )
        if (totalCount > 0 && offset >= totalCount) {
          finalizada = true
          break
        }
        if (data.length < PAGE_SIZE) {
          finalizada = true
          break
        }
        if (typeof sleep === 'function') sleep(PAUSA_MS)
      }
      // Offset já alcança (ou passou) o fim da lista → varredura concluída.
      if (!finalizada && totalCount > 0 && offset >= totalCount) finalizada = true
    }

    // ---- 4. Lista exibida: TODOS os órfãos em cache (mesmo com varredura parcial) ----
    let pendentes = []
    try {
      const recs = $app.findRecordsByFilter(
        'asaas_dedup_detalhes',
        "status_asaas = 'PENDING_ORFÃ'",
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i]
        pendentes.push({
          cobranca_id: r.getString('cobranca_id'),
          customer: '',
          nome: r.getString('nome'),
          cpf_cnpj: r.getString('cpf_cnpj'),
          valor: r.getFloat('valor') || 0,
          vencimento: r.getString('vencimento'),
          status_asaas: r.getString('status_asaas'),
          data_criacao: r.getString('data_criacao'),
          origem: 'cache',
        })
      }
      pendentes.sort(function (a, b) {
        const va = String(a.vencimento || '')
        const vb = String(b.vencimento || '')
        if (va !== vb) return va < vb ? -1 : 1
        return String(a.nome || '').localeCompare(String(b.nome || ''))
      })
    } catch (errList) {
      console.error(TAG + ' falha ao ler cache de órfãs: ' + errList)
    }

    let somaValores = 0
    for (let i = 0; i < pendentes.length; i++) somaValores += pendentes[i].valor || 0

    console.log(
      TAG +
        ' diagnóstico: ' +
        varridasTick +
        ' cobrança(s) PENDING varrida(s) nesta requisição (offset ' +
        offset +
        ' de totalCount ' +
        totalCount +
        '), ' +
        novosOrfaos +
        ' órfã(s) nova(s), ' +
        pendentes.length +
        ' no cache' +
        (avisoParcial ? ' | ' + avisoParcial : ''),
    )

    return e.json(200, {
      success: true,
      diagnostico: {
        competencia: COMPETENCIA,
        em_andamento: !finalizada && !avisoParcial,
        finalizada: finalizada,
        offset: offset,
        total_count_asaas: totalCount,
        varridas_esta_requisicao: varridasTick,
        novos_orfaos: novosOrfaos,
      },
      pendentes: pendentes,
      totalizadores_pendentes: {
        total: pendentes.length,
        soma_valores: Math.round(somaValores * 100) / 100,
      },
      aviso_parcial: avisoParcial,
    })
  } catch (err) {
    console.error(TAG + ' erro fatal: ' + err)
    return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
  }
})

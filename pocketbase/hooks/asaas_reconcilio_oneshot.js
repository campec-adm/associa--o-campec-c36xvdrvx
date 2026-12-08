/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.423 — RECONCILIAÇÃO FINAL de boletos Asaas (competência 12/2026)
 *
 * Cron one-shot 'asaas_reconcilio', a cada 5 min, auto-remove-se ao
 * concluir. OBJETIVO ÚNICO: exatamente UM boleto ativo por associado com
 * mensalidade dez/2026 via boleto, vencimento 2026-12-10.
 *
 * 0.0.426 — CORREÇÃO da conclusão prematura (marcou CONCLUÍDA com 40 de
 * 271 CPFs e se auto-removeu): (1) totais CUMULATIVOS vivem na própria
 * trilha (dados_json), lidos a cada tick — cpfs_avaliados nunca mais
 * reinicia por tick; (2) customer resolvido PRIMARIAMENTE pela própria
 * linha de payment 12/2026 (asaas_customer_id) — o mapa custToChave
 * "primeiro vence" deixava 231 CPFs sem customer; (3) sem customer local,
 * resolve pelo CPF direto no Asaas (GET /v3/customers?cpfCnpj=) — todos
 * os CPFs são VERIFICADOS; (4) concluida=true SÓ com cpfs_avaliados >=
 * cpfs_alvo; marcador prematuro existente é DESFEITO e a varredura
 * recomeça do CPF 0 (idempotente: cobranças já canceladas não são ativas).
 *
 * ETAPA A (ação, por CPF):
 *   (a) 2+ cobranças ativas (PENDING) venc. 2026-12-10 billingType=BOLETO
 *       no Asaas para o mesmo customer → mantém a que casa com o
 *       asaas_payment_id do payment local (senão a mais recente) e CANCELA
 *       (DELETE /v3/payments/{id}) as demais, com log de auditoria
 *       (status HTTP + corpo) de cada resposta;
 *   (b) exatamente 1 ativa não vinculada → NÃO cancela: VINCULA, gravando
 *       o asaas_payment_id no payment local;
 *   (c) nenhuma ativa → registra na trilha para regeração manual.
 *
 * ETAPA B (conferência global): varredura paginada com filtro server-side
 * dueDate=2026-12-10&billingType=BOLETO (lição da v4: sem filtro são
 * 11.353 cobranças e a paginação estoura timeout), pageSize 50, pausa
 * 300ms, offset persistido em app_counters 'asaas_reconcilio_offset'.
 * Cobrança ativa cujo customer não pertence a nenhum CPF-alvo vai para a
 * trilha (conferência manual) — nunca é cancelada às cegas.
 *
 * REGRAS RÍGIDAS:
 *   - NUNCA cancela RECEIVED/RECEIVED_IN_CASH/CONFIRMED (avaliado na
 *     listagem e REAVALIADO no status atual do Asaas antes de cada DELETE);
 *   - erro de rede NÃO zera o progresso nem remove o cron — só 3 falhas
 *     seguidas (contador 'asaas_reconcilio_falhas'); 429 remove o cron
 *     para proteger a cota;
 *   - critérios por CPF cobrem TODAS as órfãs (criadas 01/11, 04/11,
 *     16/11, 01–02/12...), independentemente da data de criação;
 *   - members NÃO tem asaas_customer_id — o mapa customer→nome/CPF vem de
 *     payments (todas as competências) com fallback unmatched_asaas_payments;
 *   - trilha ÚNICA em system_notifications, chave 'asaas_reconcilio_2026-12':
 *     ATUALIZA o registro existente (nunca cria novo a cada tick); na
 *     conclusão lida=false, título '... CONCLUÍDA' e totais por CPF
 *     (mantido/cancelado/vinculado/sem-boleto);
 *   - ao concluir a varredura inteira: trilha final + cronRemove de si.
 *
 * JSVM (goja): TODA a lógica fica INLINE no callback do cron; sleep(ms) e
 * cronRemove(jobId) são binds globais do pb_hooks.
 * =====================================================================
 */

cronAdd('asaas_reconcilio', '*/5 * * * *', () => {
  const TAG = '[Asaas Reconcilio]'
  const JOB_ID = 'asaas_reconcilio'
  try {
    const CHAVE = 'asaas_reconcilio_2026-12'
    const DUE_DATE = '2026-12-10'
    const PAGE_SIZE = 50
    const MAX_PAGINAS_TICK = 10
    const MAX_CPF_TICK = 60
    const PAUSA_MS = 300
    const MAX_FALHAS_REDE = 3
    const CHAVE_OFFSET = 'asaas_reconcilio_offset'
    const CHAVE_CPFIDX = 'asaas_reconcilio_cpfidx'
    const CHAVE_FALHAS = 'asaas_reconcilio_falhas'
    const CHAVE_ETAPA = 'asaas_reconcilio_etapa'
    const ETAPA_ACAO = 0
    const ETAPA_CONFERENCIA = 1
    const ETAPA_CONCLUIDA = 2

    // Proteção ABSOLUTA: nunca cancelar cobrança com dinheiro movimentado.
    const STATUS_PROTEGIDOS = { RECEIVED: true, RECEIVED_IN_CASH: true, CONFIRMED: true }
    // Status ativos (não pagos) — alvos dos critérios (a)/(b)/(c).
    const STATUS_ATIVOS = {
      PENDING: true,
      AWAITING_PAYMENT: true,
      AWAITING_CAPTURE: true,
      AUTHORIZED: true,
    }

    // ---- 0. Estado persistido (app_counters) ----
    const lerContador = function (chave) {
      try {
        const rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + chave + "'")
        if (!rec) return { rec: null, valor: 0 }
        return { rec: rec, valor: rec.getInt('valor') || 0 }
      } catch (_) {
        return { rec: null, valor: 0 }
      }
    }
    const gravarContador = function (rec, chave, n) {
      try {
        if (rec && rec.id) {
          rec.set('valor', n)
          $app.save(rec)
          return rec
        }
        // Criar ou atualizar: a unique pode já ter o registro (find falhou
        // antes em tick anterior) — tenta criar e, na colisão, atualiza.
        const col = $app.findCollectionByNameOrId('app_counters')
        let existente = null
        try {
          existente = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
            chave: chave,
          })
        } catch (_) {
          existente = null
        }
        if (!existente) {
          const novo = new Record(col)
          novo.set('chave', chave)
          novo.set('valor', n)
          try {
            $app.save(novo)
            return novo
          } catch (errUniq) {
            try {
              existente = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
                chave: chave,
              })
            } catch (_e2) {
              existente = null
            }
            if (!existente) {
              console.warn(TAG + ' contador ' + chave + ': colisão sem registro visível.')
              return null
            }
          }
        }
        existente.set('valor', n)
        $app.save(existente)
        return existente
      } catch (errC) {
        console.warn(TAG + ' falha ao persistir contador ' + chave + ': ' + errC)
        return rec
      }
    }

    const etapaState = lerContador(CHAVE_ETAPA)
    let etapa = etapaState.valor
    const falhaState = lerContador(CHAVE_FALHAS)
    let falhaCount = falhaState.valor
    let falhaRec = falhaState.rec
    const cpfIdxState = lerContador(CHAVE_CPFIDX)
    let cpfIdx = cpfIdxState.valor
    let cpfIdxRec = cpfIdxState.rec
    const offState = lerContador(CHAVE_OFFSET)
    let offsetAtual = offState.valor
    let offsetRec = offState.rec

    // ---- 1. Credenciais (mesmo padrão das demais integrações Asaas) ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    if (!apiKey) {
      console.error(
        TAG + ' ASAAS_API_KEY ausente — sem a chave a reconciliação não roda. Encerrando cron.',
      )
      cronRemove(JOB_ID)
      return
    }
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-Reconcilio/1.0',
    }

    // ---- 1b. Helper HTTP: SEMPRE loga status HTTP + corpo (auditoria) ----
    const httpSend = function (metodo, url) {
      const res = $http.send({
        url: url,
        method: metodo,
        headers: asaasHeaders,
        timeout: 60,
      })
      let corpo = ''
      try {
        corpo = JSON.stringify(res.json || {})
      } catch (_) {
        corpo = String(res.raw || '')
      }
      console.log(TAG + ' ' + metodo + ' ' + url + ' → HTTP ' + res.statusCode + ' ' + corpo)
      return { st: res.statusCode, json: res.json || null, corpo: corpo }
    }

    const normCPF = function (v) {
      return String(v || '').replace(/\D/g, '')
    }

    // ---- 2. Índice por CPF dos associados com mensalidade 12/2026 boleto ----
    // members NÃO tem asaas_customer_id; o eixo é o payment local.
    const cpfIndex = {}
    const memberSemPay = {}
    let offPay = 0
    for (let guardP = 0; guardP < 200; guardP++) {
      let lotePay = []
      try {
        lotePay = $app.findRecordsByFilter(
          'payments',
          "mes_referencia >= '2026-12-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00'",
          'created',
          500,
          offPay,
        )
      } catch (errPay) {
        console.error(TAG + ' falha ao listar payments 12/2026: ' + errPay)
        break
      }
      for (let i = 0; i < lotePay.length; i++) {
        const p = lotePay[i]
        const mem = String(p.getString('member') || '').trim()
        const forma = String(p.getString('forma_cobranca') || '')
          .toLowerCase()
          .trim()
        if (forma !== 'boleto') {
          if (mem) memberSemPay[mem] = false
          continue
        }
        const cpf = normCPF(p.getString('cpf'))
        const chaveCPF = cpf || (mem ? 'MEM:' + mem : '')
        if (!chaveCPF) continue
        const custDez = String(p.getString('asaas_customer_id') || '').trim()
        if (!cpfIndex[chaveCPF]) {
          cpfIndex[chaveCPF] = {
            nome: String(p.getString('nome') || '').trim(),
            cpf: cpf,
            members: [],
            payments: [],
            customer: custDez,
          }
        }
        const idx = cpfIndex[chaveCPF]
        // 0.0.426: o customer da PRÓPRIA linha de 12/2026 é a fonte primária —
        // o mapa custToChave ("primeiro vence") deixava 231 CPFs sem customer.
        if (custDez && !idx.customer) idx.customer = custDez
        if (mem && idx.members.indexOf(mem) === -1) idx.members.push(mem)
        idx.payments.push({
          id: p.id,
          asaas_payment_id: String(p.getString('asaas_payment_id') || '').trim(),
          asaas_customer_id: String(p.getString('asaas_customer_id') || '').trim(),
        })
        if (mem) memberSemPay[mem] = false
      }
      if (lotePay.length < 500) break
      offPay += 500
    }

    // members sem payment de 12/2026: entram como alvo se já têm payment
    // de competência anterior via boleto (customer conhecido em payments).
    let totalMembers = 0
    for (let pageM = 0; pageM < 60; pageM++) {
      let batchM = []
      try {
        batchM = $app.findRecordsByFilter('members', '', 'created', 500, pageM * 500)
      } catch (errM) {
        console.error(TAG + ' falha ao listar members (página ' + pageM + '): ' + errM)
        break
      }
      for (let i = 0; i < batchM.length; i++) {
        const m = batchM[i]
        totalMembers++
        const mem = m.id
        if (memberSemPay[mem] === false) continue
        memberSemPay[mem] = true
        const cpf = normCPF(m.getString('cpf'))
        const chaveCPF = cpf || 'MEM:' + mem
        if (!cpfIndex[chaveCPF]) {
          cpfIndex[chaveCPF] = {
            nome: String(m.getString('nome') || '').trim(),
            cpf: cpf,
            members: [],
            payments: [],
            customer: '',
          }
        }
        const idx = cpfIndex[chaveCPF]
        if (!idx.nome) idx.nome = String(m.getString('nome') || '').trim()
        if (idx.members.indexOf(mem) === -1) idx.members.push(mem)
      }
      if (batchM.length < 500) break
    }
    console.log(TAG + ' members: ' + totalMembers + ' indexado(s) por CPF.')

    // ---- 2b. Mapa customer → nome/CPF (payments de TODAS as competências,
    // fallback unmatched_asaas_payments) e customer → chaveCPF ----
    const custMap = {}
    const custToChave = {}
    let offLote = 0
    for (let guard2 = 0; guard2 < 200; guard2++) {
      let loteP = []
      try {
        loteP = $app.findRecordsByFilter('payments', "asaas_customer_id != ''", '', 500, offLote)
      } catch (errP) {
        console.warn(TAG + ' falha ao montar mapa customer→CPF de payments: ' + errP)
        break
      }
      for (let i = 0; i < loteP.length; i++) {
        const cid = String(loteP[i].getString('asaas_customer_id') || '').trim()
        if (!cid) continue
        const cpf = normCPF(loteP[i].getString('cpf'))
        const mem = String(loteP[i].getString('member') || '').trim()
        const chaveCPF = cpf || (mem ? 'MEM:' + mem : '')
        if (!custMap[cid]) {
          custMap[cid] = {
            nome: String(loteP[i].getString('nome') || '').trim(),
            cpf: cpf,
          }
        } else {
          if (!custMap[cid].nome)
            custMap[cid].nome = String(loteP[i].getString('nome') || '').trim()
          if (!custMap[cid].cpf && cpf) custMap[cid].cpf = cpf
        }
        if (chaveCPF && !custToChave[cid]) custToChave[cid] = chaveCPF
      }
      if (loteP.length < 500) break
      offLote += 500
    }
    try {
      const unmatched = $app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "asaas_customer_id != ''",
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < unmatched.length; i++) {
        const cid = String(unmatched[i].getString('asaas_customer_id') || '').trim()
        if (!cid) continue
        const nomeU = String(unmatched[i].getString('customer_name') || '').trim()
        const cpfU = normCPF(unmatched[i].getString('customer_cpf'))
        if (!custMap[cid]) {
          custMap[cid] = { nome: nomeU, cpf: cpfU }
        } else {
          if (!custMap[cid].nome && nomeU) custMap[cid].nome = nomeU
          if (!custMap[cid].cpf && cpfU) custMap[cid].cpf = cpfU
        }
        if (cpfU && !custToChave[cid]) custToChave[cid] = cpfU
      }
    } catch (errU) {
      console.warn(TAG + ' falha ao ler unmatched_asaas_payments (fallback ignorado): ' + errU)
    }
    // customer resolvido por member (payments anteriores podem não ter cpf
    // preenchido, mas o member tem).
    for (const cid in custToChave) {
      const k = custToChave[cid]
      if (cpfIndex[k] && !cpfIndex[k].customer) cpfIndex[k].customer = cid
    }

    // ---- 3. Trilha ÚNICA em system_notifications (atualiza se existir) ----
    const buscarTrilha = function () {
      try {
        return $app.findRecordsByFilter(
          'system_notifications',
          "dados_json ~ '" + CHAVE + "'",
          'created',
          10,
          0,
        )
      } catch (_) {
        return []
      }
    }
    const upsertTrilha = function (titulo, mensagem, dados) {
      try {
        const existentes = buscarTrilha()
        let rec = null
        if (existentes && existentes.length > 0) {
          rec = existentes[0]
          // Mescla defensiva: se houver duplicados de ticks anteriores,
          // remove os extras mantendo o mais antigo.
          for (let d = 1; d < existentes.length; d++) {
            try {
              $app.delete(existentes[d])
            } catch (_) {}
          }
        } else {
          const col = $app.findCollectionByNameOrId('system_notifications')
          rec = new Record(col)
          rec.set('tipo', 'migracao')
        }
        rec.set('titulo', titulo)
        rec.set('mensagem', mensagem)
        rec.set('lida', false)
        rec.set('dados_json', JSON.stringify(dados))
        $app.save(rec)
      } catch (errT) {
        console.error(TAG + ' falha ao gravar trilha: ' + errT)
      }
    }

    // ---- 3b. Totais CUMULATIVOS: a própria trilha é o armazém (0.0.426) ----
    // A v0.0.423 zerava os contadores a cada tick — o "40 avaliados" era só
    // do último tick. Aqui os totais acumulados são lidos da trilha.
    // Um tick SEM avanço (CPF travado, rede instável, erros de loop) NÃO
    // grava a trilha com o mesmo número: deixa o último estado real em pé
    // para o critério de conclusão ler cpfs_avaliados >= cpfs_alvo.
    let carried = null
    try {
      const anterioresT = buscarTrilha()
      if (anterioresT && anterioresT.length > 0) {
        carried = JSON.parse(anterioresT[0].getString('dados_json') || '{}')
      }
    } catch (errCar) {
      console.warn(TAG + ' falha ao ler totais acumulados da trilha (segue zerado): ' + errCar)
      carried = null
    }

    // ---- 3c. Idempotência + CORREÇÃO da conclusão prematura (0.0.426) ----
    // concluida:true só encerra o cron quando cpfs_avaliados >= cpfs_alvo.
    // A v0.0.423 gravou CONCLUÍDA com 40/271: o marcador é DESFEITO, os
    // contadores (etapa/cpfidx/offset) voltam a zero e a varredura recomeça
    // do CPF 0 — idempotente, pois cobrança já cancelada não está mais ativa.
    try {
      if (carried && carried.chave === CHAVE && carried.concluida === true) {
        const alvoAnt = carried.cpfs_alvo || 0
        const avalAnt = carried.cpfs_avaliados || 0
        if (alvoAnt > 0 && avalAnt >= alvoAnt) {
          console.log(
            TAG +
              ' reconciliação 12/2026 já CONCLUÍDA (' +
              avalAnt +
              '/' +
              alvoAnt +
              ') — nada a fazer. Encerrando cron.',
          )
          gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONCLUIDA)
          cronRemove(JOB_ID)
          return
        }
        console.error(
          TAG +
            ' CONCLUSÃO PREMATURA detectada (' +
            avalAnt +
            '/' +
            alvoAnt +
            ' CPFs) — desfazendo o marcador e retomando do CPF 0.',
        )
        carried.concluida = false
        carried.etapa = ETAPA_ACAO
        carried.cpfs_avaliados = 0
        carried.mantido = 0
        carried.cancelado = 0
        carried.vinculado = 0
        carried.sem_boleto = 0
        carried.protegidas_nao_canceladas = 0
        carried.conferencia_manual = []
        carried.detalhes = []
        carried.erros = []
        carried.retomada = {
          motivo: 'conclusão prematura corrigida (0.0.426)',
          avaliados_antes: avalAnt,
          alvo: alvoAnt,
          quando: new Date().toISOString(),
        }
        carried.atualizado_em = new Date().toISOString().slice(0, 19).replace('T', ' ')
        etapa = ETAPA_ACAO
        cpfIdx = 0
        offsetAtual = 0
        gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_ACAO)
        cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, 0)
        offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, 0)
        upsertTrilha(
          'Reconciliação Asaas 12/2026 — RETOMADA (conclusão prematura corrigida)',
          'A execução anterior marcou CONCLUÍDA com apenas ' +
            avalAnt +
            ' de ' +
            alvoAnt +
            ' CPFs avaliados. Marcador desfeito; varredura recomeça do CPF 0 (totais zerados; ações já válidas no Asaas não são desfeitas nem repetidas).',
          carried,
        )
      }
    } catch (chkErr) {
      console.warn(TAG + ' falha ao checar trilha de conclusão (segue o trabalho): ' + chkErr)
    }

    // ---- 4. Alvos: CPFs com mensalidade 12/2026 via boleto (ordenado) ----
    const cpfsBoletoDez = []
    for (const k in cpfIndex) {
      const idx = cpfIndex[k]
      if (idx.payments.length > 0) cpfsBoletoDez.push(k)
    }
    cpfsBoletoDez.sort()

    const carry = carried && carried.chave === CHAVE && carried.concluida !== true ? carried : null
    const totaisBase = {
      chave: CHAVE,
      concluida: false,
      etapa: etapa,
      cpfs_alvo: cpfsBoletoDez.length,
      cpfs_avaliados: carry ? carry.cpfs_avaliados || 0 : 0,
      mantido: carry ? carry.mantido || 0 : 0,
      cancelado: carry ? carry.cancelado || 0 : 0,
      vinculado: carry ? carry.vinculado || 0 : 0,
      sem_boleto: carry ? carry.sem_boleto || 0 : 0,
      protegidas_nao_canceladas: carry ? carry.protegidas_nao_canceladas || 0 : 0,
      conferencia_manual: carry && carry.conferencia_manual ? carry.conferencia_manual : [],
      detalhes: carry && carry.detalhes ? carry.detalhes : [],
      erros: carry && carry.erros ? carry.erros : [],
      retomada: carry && carry.retomada ? carry.retomada : undefined,
      atualizado_em: new Date().toISOString().slice(0, 19).replace('T', ' '),
    }

    // ---- 5. ETAPA A — ação por CPF ----
    let abortouRede = false
    let abortouCota = false
    if (etapa === ETAPA_ACAO) {
      const cpfIdxInicioTick = cpfIdx
      const avaliadosInicioTick = totaisBase.cpfs_avaliados
      const fin = Math.min(cpfIdx + MAX_CPF_TICK, cpfsBoletoDez.length)
      while (cpfIdx < fin) {
        const chaveCPF = cpfsBoletoDez[cpfIdx]
        const idx = cpfIndex[chaveCPF]
        let customer = idx.customer
        cpfIdx++ // consumo; em erro de rede/cota regresso e gravo de novo
        if (!customer && idx.cpf && idx.cpf.length === 11) {
          // 0.0.426: sem customer local, resolve pelo CPF direto no Asaas
          // (GET /v3/customers?cpfCnpj=) — os 231 CPFs "sem_customer" da
          // execução anterior passam a ser VERIFICADOS de verdade.
          let rCust
          try {
            rCust = httpSend(
              'GET',
              asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(idx.cpf) + '&limit=1',
            )
          } catch (errCust) {
            cpfIdx--
            falhaCount++
            falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
            cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
            console.error(
              TAG + ' erro de rede ao resolver customer de ' + chaveCPF + ': ' + errCust,
            )
            if (falhaCount >= MAX_FALHAS_REDE) {
              console.error(
                TAG +
                  ' ' +
                  MAX_FALHAS_REDE +
                  ' falhas seguidas — removendo o cron. Progresso preservado.',
              )
              cronRemove(JOB_ID)
              return
            }
            abortouRede = true
            break
          }
          if (rCust.st === 429) {
            cpfIdx--
            cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
            console.error(
              TAG + ' cota Asaas esgotada (429) no customers — removendo o cron (protege a cota).',
            )
            cronRemove(JOB_ID)
            return
          }
          if (
            rCust.st >= 200 &&
            rCust.st < 300 &&
            rCust.json &&
            rCust.json.data &&
            rCust.json.data.length > 0 &&
            String(rCust.json.data[0].id || '').trim()
          ) {
            customer = String(rCust.json.data[0].id || '').trim()
            idx.customer = customer
          }
        }
        if (!customer) {
          // Nem local nem no Asaas: CPF avaliado como sem cobrança verificável
          // (fica nos detalhes para conferência manual/regeneração).
          totaisBase.cpfs_avaliados++
          totaisBase.sem_boleto++
          totaisBase.detalhes.push({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'sem_customer',
          })
          cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
          continue
        }
        let rList
        try {
          rList = httpSend(
            'GET',
            asaasBaseUrl +
              '/v3/payments?customer=' +
              encodeURIComponent(customer) +
              '&dueDate=' +
              DUE_DATE +
              '&billingType=BOLETO&limit=100&offset=0',
          )
        } catch (errNet) {
          // Erro de rede: NÃO zera progresso; só 3 falhas seguidas removem.
          cpfIdx--
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
          console.error(TAG + ' erro de rede na listagem de ' + chaveCPF + ': ' + errNet)
          if (falhaCount >= MAX_FALHAS_REDE) {
            console.error(
              TAG +
                ' ' +
                MAX_FALHAS_REDE +
                ' falhas seguidas — removendo o cron. Progresso preservado.',
            )
            cronRemove(JOB_ID)
            return
          }
          abortouRede = true
          break
        }
        if (rList.st === 429) {
          cpfIdx--
          cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
          console.error(TAG + ' cota Asaas esgotada (429) — removendo o cron (protege a cota).')
          cronRemove(JOB_ID)
          return
        }
        if (rList.st < 200 || rList.st >= 300) {
          // 0.0.426: o CPF foi consumido e avaliado (resultado: erro, que
          // fica registrado na trilha) — conta em cpfs_avaliados, senão a
          // conclusão nunca chegaria.
          totaisBase.cpfs_avaliados++
          totaisBase.erros.push({
            cpf: idx.cpf || chaveCPF,
            id: customer,
            erro: 'listagem por customer HTTP ' + rList.st + ': ' + rList.corpo.slice(0, 200),
          })
          cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
          continue
        }
        // HTTP OK: zera falhas consecutivas.
        if (falhaCount > 0) {
          falhaCount = 0
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, 0)
        }
        cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
        totaisBase.cpfs_avaliados++
        const data = rList.json && rList.json.data ? rList.json.data : []
        const ativas = []
        for (let i = 0; i < data.length; i++) {
          const c = data[i]
          if (STATUS_ATIVOS[c.status]) ativas.push(c)
        }
        if (ativas.length === 0) {
          // (c) nenhuma ativa → regeração manual.
          totaisBase.sem_boleto++
          totaisBase.detalhes.push({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'sem_boleto_ativo',
          })
          continue
        }
        if (ativas.length === 1) {
          // (b) uma ativa: se não está vinculada a nenhum payment local, VINCULAR.
          const unica = ativas[0]
          let vinculada = false
          for (let j = 0; j < idx.payments.length; j++) {
            if (idx.payments[j].asaas_payment_id === unica.id) {
              vinculada = true
              break
            }
          }
          if (vinculada) {
            totaisBase.mantido++
            totaisBase.detalhes.push({
              cpf: idx.cpf || chaveCPF,
              nome: idx.nome,
              acao: 'ja_vinculado',
              id: unica.id,
            })
          } else {
            // Vincula ao payment de 12/2026 do CPF (primeiro sem asaas_payment_id).
            let alvoPay = null
            for (let j = 0; j < idx.payments.length; j++) {
              if (!idx.payments[j].asaas_payment_id) {
                alvoPay = idx.payments[j]
                break
              }
            }
            if (alvoPay) {
              try {
                const payRec = $app.findRecordById('payments', alvoPay.id)
                payRec.set('asaas_payment_id', unica.id)
                payRec.set('asaas_customer_id', customer)
                payRec.set('cod_barras', String(unica.identificationField || '').trim())
                $app.save(payRec)
                totaisBase.vinculado++
                totaisBase.detalhes.push({
                  cpf: idx.cpf || chaveCPF,
                  nome: idx.nome,
                  acao: 'vinculado',
                  id: unica.id,
                  payment: alvoPay.id,
                })
                console.log(
                  TAG +
                    ' VINCULADO payment ' +
                    alvoPay.id +
                    ' ← Asaas ' +
                    unica.id +
                    ' (' +
                    (idx.nome || idx.cpf) +
                    ')',
                )
              } catch (errV) {
                totaisBase.erros.push({
                  cpf: idx.cpf || chaveCPF,
                  id: unica.id,
                  erro: 'falha ao vincular: ' + errV,
                })
              }
            } else {
              // Sem payment local livre: mantém (não cancela — única ativa).
              totaisBase.mantido++
              totaisBase.detalhes.push({
                cpf: idx.cpf || chaveCPF,
                nome: idx.nome,
                acao: 'unica_sem_payment_local',
                id: unica.id,
              })
            }
          }
          continue
        }
        // (a) 2+ ativas: manter a que casa com o asaas_payment_id local,
        // senão a mais recente; cancelar as demais.
        let manter = null
        for (let j = 0; j < idx.payments.length; j++) {
          const pid = idx.payments[j].asaas_payment_id
          if (!pid) continue
          for (let a = 0; a < ativas.length; a++) {
            if (ativas[a].id === pid) {
              manter = ativas[a]
              break
            }
          }
          if (manter) break
        }
        if (!manter) {
          for (let a = 0; a < ativas.length; a++) {
            if (!manter || String(ativas[a].createdDate || '') > String(manter.createdDate || '')) {
              manter = ativas[a]
            }
          }
        }
        for (let a = 0; a < ativas.length; a++) {
          const alvo = ativas[a]
          if (manter && alvo.id === manter.id) {
            totaisBase.mantido++
            totaisBase.detalhes.push({
              cpf: idx.cpf || chaveCPF,
              nome: idx.nome,
              acao: 'mantido',
              id: alvo.id,
            })
            continue
          }
          // Proteção ABSOLUTA: reavalia o status ATUAL no Asaas antes do DELETE.
          let statusAtual = alvo.status
          try {
            const rGet = httpSend('GET', asaasBaseUrl + '/v3/payments/' + alvo.id)
            if (rGet.st >= 200 && rGet.st < 300 && rGet.json && rGet.json.status) {
              statusAtual = rGet.json.status
            }
          } catch (errG) {
            console.warn(TAG + ' falha ao reavaliar ' + alvo.id + ' (segue com status listado).')
          }
          if (STATUS_PROTEGIDOS[statusAtual]) {
            totaisBase.protegidas_nao_canceladas++
            totaisBase.detalhes.push({
              cpf: idx.cpf || chaveCPF,
              nome: idx.nome,
              acao: 'protegida_nao_cancelada',
              id: alvo.id,
              status: statusAtual,
            })
            console.log(
              TAG +
                ' PROTEGIDA ' +
                alvo.id +
                ' (' +
                statusAtual +
                ') de ' +
                (idx.nome || idx.cpf) +
                ' — NÃO cancelada.',
            )
            continue
          }
          try {
            const rDel = httpSend('DELETE', asaasBaseUrl + '/v3/payments/' + alvo.id)
            if (rDel.st >= 200 && rDel.st < 300) {
              totaisBase.cancelado++
              totaisBase.detalhes.push({
                cpf: idx.cpf || chaveCPF,
                nome: idx.nome,
                acao: 'cancelado',
                id: alvo.id,
                status_http: rDel.st,
              })
              console.log(
                TAG +
                  ' CANCELADO ' +
                  alvo.id +
                  ' de ' +
                  (idx.nome || idx.cpf) +
                  ' (mantido: ' +
                  (manter ? manter.id : '-') +
                  ')',
              )
            } else if (rDel.st === 429) {
              totaisBase.erros.push({
                cpf: idx.cpf || chaveCPF,
                id: alvo.id,
                erro: '429 no DELETE',
              })
              cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
              console.error(
                TAG + ' cota excedida (429) no DELETE — removendo o cron (protege a cota).',
              )
              cronRemove(JOB_ID)
              return
            } else {
              totaisBase.erros.push({
                cpf: idx.cpf || chaveCPF,
                id: alvo.id,
                erro: 'DELETE HTTP ' + rDel.st + ': ' + rDel.corpo.slice(0, 200),
              })
            }
          } catch (errD) {
            falhaCount++
            falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
            totaisBase.erros.push({
              cpf: idx.cpf || chaveCPF,
              id: alvo.id,
              erro: 'rede no DELETE: ' + errD,
            })
            if (falhaCount >= MAX_FALHAS_REDE) {
              cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
              console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
              cronRemove(JOB_ID)
              return
            }
            abortouRede = true
            break
          }
          sleep(PAUSA_MS)
        }
        sleep(PAUSA_MS)
      }
      if (!abortouRede && cpfIdx >= cpfsBoletoDez.length) {
        if (totaisBase.cpfs_avaliados >= cpfsBoletoDez.length) {
          etapaState.rec = gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONFERENCIA)
          etapa = ETAPA_CONFERENCIA
          console.log(
            TAG +
              ' ETAPA A concluída (' +
              totaisBase.cpfs_avaliados +
              '/' +
              cpfsBoletoDez.length +
              ' CPFs avaliados) — conferência global.',
          )
        } else {
          // 0.0.426: estado inconsistente (cpfidx sobreviveu à trilha) —
          // reavalia TODOS os CPFs em vez de avançar com lista incompleta.
          console.error(
            TAG +
              ' estado inconsistente (cpfidx=' +
              cpfIdx +
              ', avaliados=' +
              totaisBase.cpfs_avaliados +
              ') — reavaliando todos os CPFs.',
          )
          cpfIdx = 0
          cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, 0)
        }
      }
      // Progresso parcial da etapa A vai para a trilha a cada tick — MAS
      // apenas se houve avanço REAL nesta passada (cpfidx mudou e/ou o
      // número de avaliados cresceu). Tick sem avanço NÃO regrava a
      // trilha (o sino não pisca em falso e a conclusão lê o último
      // estado real, não um estado estagnado).
      if (cpfIdx > cpfIdxInicioTick || totaisBase.cpfs_avaliados > avaliadosInicioTick) {
        totaisBase.etapa = etapa
        upsertTrilha(
          'Reconciliação Asaas 12/2026 em andamento (avaliados ' +
            totaisBase.cpfs_avaliados +
            '/' +
            cpfsBoletoDez.length +
            ' CPFs)',
          'Etapa A (ação por CPF): ' +
            totaisBase.cpfs_avaliados +
            ' avaliados, ' +
            totaisBase.cancelado +
            ' cancelado(s), ' +
            totaisBase.vinculado +
            ' vinculado(s), ' +
            totaisBase.sem_boleto +
            ' sem boleto ativo.',
          totaisBase,
        )
      }
      if (abortouRede || abortouCota) return
      if (etapa !== ETAPA_CONFERENCIA) return
    }

    // ---- 6. ETAPA B — conferência global (offset persistido) ----
    const offsetInicioTick = offsetAtual
    let terminou = false
    for (let pag = 0; pag < MAX_PAGINAS_TICK; pag++) {
      let r
      try {
        r = httpSend(
          'GET',
          asaasBaseUrl +
            '/v3/payments?dueDate=' +
            DUE_DATE +
            '&billingType=BOLETO&limit=' +
            PAGE_SIZE +
            '&offset=' +
            offsetAtual,
        )
      } catch (errNetB) {
        falhaCount++
        falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
        offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, offsetAtual)
        console.error(TAG + ' erro de rede na conferência (offset ' + offsetAtual + '): ' + errNetB)
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
          cronRemove(JOB_ID)
          return
        }
        return // offset preservado; próximo tick retoma
      }
      if (r.st === 429) {
        offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, offsetAtual)
        console.error(TAG + ' cota Asaas esgotada (429) na conferência — removendo o cron.')
        cronRemove(JOB_ID)
        return
      }
      if (r.st < 200 || r.st >= 300) {
        falhaCount++
        falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
        offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, offsetAtual)
        console.error(TAG + ' conferência HTTP ' + r.st + ': ' + r.corpo.slice(0, 200))
        if (falhaCount >= MAX_FALHAS_REDE) {
          console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
          cronRemove(JOB_ID)
          return
        }
        return
      }
      if (falhaCount > 0) {
        falhaCount = 0
        falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, 0)
      }
      const dataB = r.json && r.json.data ? r.json.data : []
      const hasNext = !!(r.json && r.json.hasNext)
      for (let i = 0; i < dataB.length; i++) {
        const c = dataB[i]
        const cid = String(c.customer || '').trim()
        const chaveDoCid = custToChave[cid] || ''
        if (chaveDoCid && cpfIndex[chaveDoCid]) {
          // Já tratado na etapa A (ou CPF-alvo): nada a fazer aqui.
          continue
        }
        // Cobrança ativa de customer FORA dos CPFs-alvo → conferência manual.
        if (STATUS_ATIVOS[c.status]) {
          const infoC = custMap[cid] || { nome: '', cpf: '' }
          totaisBase.conferencia_manual.push({
            id: c.id,
            status: c.status,
            customer: cid,
            nome: infoC.nome,
            cpf: infoC.cpf,
            value: c.value,
          })
        }
      }
      offsetAtual += dataB.length
      offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, offsetAtual)
      if (dataB.length === 0 || !hasNext) {
        terminou = true
        break
      }
      sleep(PAUSA_MS)
    }
    if (!terminou) {
      // Parcial do tick: grava trilha e volta no próximo — MAS apenas se
      // a conferência AVANÇOU de verdade nesta passada (offset mudou);
      // tick estagnado NÃO regrava a trilha (nada mudou).
      if (offsetAtual > offsetInicioTick) {
        totaisBase.etapa = etapa
        upsertTrilha(
          'Reconciliação Asaas 12/2026 em andamento (conferência offset ' + offsetAtual + ')',
          'Conferência global: ' +
            offsetAtual +
            ' cobranças varridas, ' +
            totaisBase.conferencia_manual.length +
            ' para conferência manual.',
          totaisBase,
        )
      }
      return
    }

    // ---- 7. CONCLUSÃO — APENAS com 271/271 (0.0.426) ----
    // A v0.0.423 concluiu com 40/271 (cpfs_avaliados por tick e CPFs sem
    // customer pulados sem avaliar). Sem cpfs_avaliados >= cpfs_alvo NÃO
    // conclui: reseta a etapa A e recomeça a varredura do CPF 0.
    if (totaisBase.cpfs_avaliados < cpfsBoletoDez.length) {
      console.error(
        TAG +
          ' lista incompleta (' +
          totaisBase.cpfs_avaliados +
          '/' +
          cpfsBoletoDez.length +
          ' CPFs avaliados) — NÃO conclui; reavaliação total no próximo tick.',
      )
      totaisBase.cpfs_avaliados = 0
      totaisBase.mantido = 0
      totaisBase.cancelado = 0
      totaisBase.vinculado = 0
      totaisBase.sem_boleto = 0
      totaisBase.protegidas_nao_canceladas = 0
      totaisBase.conferencia_manual = []
      totaisBase.detalhes = []
      totaisBase.erros = []
      totaisBase.retomada = {
        motivo: 'etapa A reaberta: lista incompleta detectada na conclusão (0.0.426)',
        quando: new Date().toISOString(),
      }
      etapa = ETAPA_ACAO
      cpfIdx = 0
      offsetAtual = 0
      gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_ACAO)
      cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, 0)
      offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, 0)
      totaisBase.etapa = ETAPA_ACAO
      totaisBase.concluida = false
      upsertTrilha(
        'Reconciliação Asaas 12/2026 — INCOMPLETA, retomando',
        'A conferência global terminou com menos CPFs avaliados (' +
          cpfsBoletoDez.length +
          ' esperados) que o alvo — a etapa A recomeça do CPF 0. Conclusão apenas com ' +
          cpfsBoletoDez.length +
          '/' +
          cpfsBoletoDez.length +
          '.',
        totaisBase,
      )
      return
    }
    totaisBase.concluida = true
    totaisBase.etapa = ETAPA_CONCLUIDA
    etapaState.rec = gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONCLUIDA)
    upsertTrilha(
      'RECONCILIAÇÃO ASAAS 12/2026 — CONCLUÍDA',
      'Um boleto ativo por associado (venc. 10/12/2026): ' +
        totaisBase.mantido +
        ' mantido(s), ' +
        totaisBase.cancelado +
        ' cancelado(s), ' +
        totaisBase.vinculado +
        ' vinculado(s), ' +
        totaisBase.sem_boleto +
        ' sem boleto ativo (regeneração manual), ' +
        totaisBase.protegidas_nao_canceladas +
        ' protegida(s) não cancelada(s), ' +
        totaisBase.conferencia_manual.length +
        ' para conferência manual.',
      totaisBase,
    )
    console.log(
      TAG +
        ' CONCLUÍDA: mantido=' +
        totaisBase.mantido +
        ' cancelado=' +
        totaisBase.cancelado +
        ' vinculado=' +
        totaisBase.vinculado +
        ' sem_boleto=' +
        totaisBase.sem_boleto,
    )
    cronRemove(JOB_ID)
  } catch (errFatal) {
    console.error('[Asaas Reconcilio] erro fatal (cron mantido, progresso preservado): ' + errFatal)
  }
})

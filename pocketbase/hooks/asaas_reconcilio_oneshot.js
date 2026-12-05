/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.423 — RECONCILIAÇÃO FINAL de boletos Asaas (competência 12/2026)
 *
 * Cron one-shot 'asaas_reconcilio', a cada 5 min, auto-remove-se ao
 * concluir. OBJETIVO ÚNICO: exatamente UM boleto ativo por associado com
 * mensalidade dez/2026 via boleto, vencimento 2026-12-10.
 *
 * Por CPF com mensalidade 12/2026 via boleto (ETAPA A — ação):
 *   (a) 2+ cobranças ATIVAS (PENDING) venc. 2026-12-10 billingType=BOLETO
 *       no Asaas para o mesmo customer → mantém a que casa com o
 *       asaas_payment_id do payment local (senão a mais recente) e CANCELA
 *       (DELETE /v3/payments/{id}) as demais, com log de auditoria
 *       (status HTTP + corpo) de cada resposta;
 *   (b) exatamente 1 ativa não vinculada → NÃO cancela: VINCULA, gravando
 *       o asaas_payment_id no payment local;
 *   (c) nenhuma ativa → registra na trilha para regeração manual.
 *
 * ETAPA B — conferência global: varredura paginada da listagem Asaas com
 * filtro server-side dueDate=2026-12-10&billingType=BOLETO (lição da v4:
 * sem filtro são 11.353 cobranças e a paginação estoura timeout),
 * pageSize 50, pausa 300ms, offset persistido em app_counters
 * ('asaas_reconcilio_offset'). Cobrança ativa cujo customer não pertence
 * a nenhum CPF-alvo é registrada na trilha (conferência manual), nunca
 * cancelada às cegas.
 *
 * REGRAS RÍGIDAS:
 *   - NUNCA cancela cobrança RECEIVED/RECEIVED_IN_CASH/CONFIRMED
 *     (proteção ABSOLUTA: avaliada na listagem e reavaliada no status
 *     atual do Asaas ANTES de cada DELETE);
 *   - erro de rede NÃO zera o progresso (offset/cpfidx persistidos) nem
 *     remove o cron — só 3 falhas seguidas (contador
 *     'asaas_reconcilio_falhas');
 *   - critérios por CPF cobrem TODAS as órfãs (criadas 01/11, 04/11,
 *     16/11, 01–02/12...), independentemente da data de criação;
 *   - members NÃO tem asaas_customer_id — o mapa customer→nome/CPF vem de
 *     payments (todas as competências) com fallback unmatched_asaas_payments;
 *   - trilha ÚNICA em system_notifications, chave 'asaas_reconcilio_2026-12':
 *     ATUALIZA o registro existente (nunca cria novo a cada tick); na
 *     conclusão, lida=false, título '... CONCLUÍDA' e totais por CPF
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
    const COMP = '2026-12'
    const DUE_DATE = '2026-12-10'
    const PAGE_SIZE = 50
    const MAX_PAGINAS_TICK = 10
    const MAX_CPF_TICK = 50
    const PAUSA_PAGINA_MS = 300
    const PAUSA_DELETE_MS = 300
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
    // Status ainda não pagos — cobrança "ativa" para os critérios (a)/(b).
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
        return { rec: rec, valor: rec.getInt('valor') || 0 }
      } catch (_) {
        return { rec: null, valor: 0 }
      }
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

    // ---- 0b. Idempotência: conclusão oficial → no-op e auto-remove ----
    try {
      const concl = $app.findRecordsByFilter(
        'system_notifications',
        "dados_json ~ '" + CHAVE + "' && dados_json ~ '\"concluida\":true'",
        '-created',
        1,
        0,
      )
      if (concl && concl.length > 0) {
        console.log(TAG + ' reconciliação 12/2026 já CONCLUÍDA — nada a fazer. Encerrando cron.')
        gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONCLUIDA)
        cronRemove(JOB_ID)
        return
      }
    } catch (chkErr) {
      console.warn(TAG + ' falha ao checar trilha de conclusão (segue o trabalho): ' + chkErr)
    }

    // ---- 1. Credenciais (mesmo padrão das demais integrações Asaas) ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-Reconcilio/1.0',
    }
    if (!apiKey) {
      console.error(
        TAG + ' ASAAS_API_KEY ausente — sem a chave a reconciliação não roda. Encerrando cron.',
      )
      cronRemove(JOB_ID)
      return
    }

    // ---- 1b. Helpers HTTP (auditoria: status HTTP + corpo em todo log) ----
    const httpSend = function (metodo, url, timeout) {
      try {
        const res = $http.send({
          url: url,
          method: metodo,
          headers: asaasHeaders,
          timeout: timeout,
        })
        const st =
          res && res.statusCode !== undefined
            ? res.statusCode
            : res && res.status !== undefined
              ? res.status
              : 0
        const corpo =
          res && res.raw ? String(res.raw) : JSON.stringify(res && res.json ? res.json : {})
        return { st: st, corpo: corpo, json: res && res.json ? res.json : null, rede: false }
      } catch (errH) {
        return { st: -1, corpo: String(errH), json: null, rede: true }
      }
    }
    const urlPagamentos = function (query) {
      return asaasBaseUrl + '/v3/payments' + (query ? '?' + query : '')
    }

    // ---- 2. Índice local: payments 12/2026 + members + customer→CPF ----
    const normCPF = function (v) {
      return String(v || '').replace(/\D/g, '')
    }
    // cpfIndex: chaveCPF → { nome, cpf, members[], payments[], customer }
    const cpfIndex = {}
    const pagosCPF = {} // chaveCPF → true se alguma mensalidade 12/2026 está paga
    const memberSemPay = {} // member id → true (member sem payment 12/2026)
    const PAGE = 500
    let totalLocal = 0
    let boletosDez = 0
    for (let page = 0; page < 60; page++) {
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
        const forma = String(p.getString('forma_cobranca') || '').toLowerCase()
        const status = String(p.getString('status') || '').toLowerCase()
        const cpf = normCPF(p.getString('cpf'))
        const mem = String(p.getString('member') || '').trim()
        const chaveCPF = cpf || (mem ? 'MEM:' + mem : '')
        if (!chaveCPF) continue
        if (!cpfIndex[chaveCPF]) {
          cpfIndex[chaveCPF] = {
            nome: String(p.getString('nome') || '').trim(),
            cpf: cpf,
            members: [],
            payments: [],
            customer: '',
          }
        }
        const idx = cpfIndex[chaveCPF]
        if (!idx.nome) idx.nome = String(p.getString('nome') || '').trim()
        if (mem && idx.members.indexOf(mem) === -1) idx.members.push(mem)
        idx.payments.push({
          id: p.id,
          forma: forma,
          status: status,
          asaas_payment_id: String(p.getString('asaas_payment_id') || '').trim(),
          asaas_grouped_payment_id: String(p.getString('asaas_grouped_payment_id') || '').trim(),
          asaas_customer_id: String(p.getString('asaas_customer_id') || '').trim(),
        })
        if (forma === 'boleto') boletosDez++
        if (status === 'pago') pagosCPF[chaveCPF] = true
        const cust = String(p.getString('asaas_customer_id') || '').trim()
        if (cust && !idx.customer) idx.customer = cust
        if (mem) memberSemPay[mem] = false
      }
      if (batch.length < PAGE) break
    }
    const cpfsBoletoDez = [] // CPFs-ALVO: mensalidade 12/2026 via boleto
    for (const k in cpfIndex) {
      let boleto = false
      for (let i = 0; i < cpfIndex[k].payments.length; i++) {
        if (cpfIndex[k].payments[i].forma === 'boleto') boleto = true
      }
      if (boleto) cpfsBoletoDez.push(k)
    }
    cpfsBoletoDez.sort()
    console.log(
      TAG +
        ' base local: ' +
        totalLocal +
        ' payment(s) ' +
        COMP +
        ', ' +
        boletosDez +
        ' via boleto → ' +
        cpfsBoletoDez.length +
        ' CPF(s)-alvo; etapa=' +
        etapa +
        ', cpfidx=' +
        cpfIdx +
        ', offset=' +
        offsetAtual +
        '.',
    )

    // members sem payment de 12/2026: forma de cobrança corrente
    // (formadesconto number ≠ forma_cobranca do payment; sem mapeamento
    // confiável number→boleto, member só entra como alvo se já tem payment
    // de competência anterior via boleto — see below).
    let totalMembers = 0
    for (let pageM = 0; pageM < 60; pageM++) {
      let batchM = []
      try {
        batchM = $app.findRecordsByFilter('members', '', 'created', PAGE, pageM * PAGE)
      } catch (errM) {
        console.error(TAG + ' falha ao listar members (página ' + pageM + '): ' + errM)
        break
      }
      for (let i = 0; i < batchM.length; i++) {
        const m = batchM[i]
        totalMembers++
        const mem = m.id
        if (memberSemPay[mem] === false) continue // já tem payment 12/2026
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
      if (batchM.length < PAGE) break
    }
    console.log(TAG + ' members: ' + totalMembers + ' indexado(s) por CPF.')

    // ---- 2b. Mapa customer → nome/CPF (payments de TODAS as competências,
    // fallback unmatched_asaas_payments) e customer → chaveCPF ----
    const custMap = {}
    const custToChave = {}
    let offLote = 0
    for (let guard = 0; guard < 200; guard++) {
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
        if (existentes && existentes.length > 0) {
          for (let i = 0; i < existentes.length; i++) {
            const rec = existentes[i]
            rec.set('titulo', titulo)
            rec.set('mensagem', mensagem)
            rec.set('detalhe', 'Chave ' + CHAVE + ' — atualizada em ' + new Date().toISOString())
            rec.set('dados_json', JSON.stringify(dados))
            rec.set('lida', false)
            $app.save(rec)
          }
          return
        }
        const col = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(col)
        notif.set('tipo', 'asaas_boleto_mensal')
        notif.set('titulo', titulo)
        notif.set('mensagem', mensagem)
        notif.set('detalhe', 'Chave ' + CHAVE + ' — atualizada em ' + new Date().toISOString())
        notif.set('link', '/financeiro')
        notif.set('lida', false)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', JSON.stringify(dados))
        $app.save(notif)
        console.log(TAG + ' trilha CRIADA (primeiro tick com atividade).')
      } catch (errT) {
        console.error(TAG + ' falha ao gravar trilha: ' + errT)
      }
    }

    // ---- 4. Totais acumulados (recarregados da trilha a cada tick) ----
    const totais = {
      chave_idempotencia: CHAVE,
      acao: 'reconciliacao_boletos',
      competencia: COMP,
      concluida: false,
      etapa: etapa,
      cpfs_alvo: 0,
      cpfs_avaliados: 0,
      mantidos: [],
      cancelados: [],
      vinculados: [],
      sem_boleto: [],
      fora_escopo: [],
      pagos_protegidos: 0,
      erros: [],
      filtro_listagem: 'dueDate=' + DUE_DATE + '&billingType=BOLETO (pageSize 50)',
      ultima_execucao: new Date().toISOString(),
    }
    try {
      const trilhaAnterior = buscarTrilha()
      if (trilhaAnterior && trilhaAnterior.length > 0) {
        let dadosAnt = {}
        try {
          dadosAnt = JSON.parse(trilhaAnterior[0].getString('dados_json') || '{}')
        } catch (_) {
          dadosAnt = {}
        }
        if (dadosAnt.mantidos) totais.mantidos = dadosAnt.mantidos
        if (dadosAnt.cancelados) totais.cancelados = dadosAnt.cancelados
        if (dadosAnt.vinculados) totais.vinculados = dadosAnt.vinculados
        if (dadosAnt.sem_boleto) totais.sem_boleto = dadosAnt.sem_boleto
        if (dadosAnt.fora_escopo) totais.fora_escopo = dadosAnt.fora_escopo
        if (dadosAnt.erros) totais.erros = dadosAnt.erros
        if (dadosAnt.pagos_protegidos) totais.pagos_protegidos = dadosAnt.pagos_protegidos
        if (dadosAnt.cpfs_avaliados) totais.cpfs_avaliados = dadosAnt.cpfs_avaliados
        if (dadosAnt.cpfs_alvo) totais.cpfs_alvo = dadosAnt.cpfs_alvo
      }
    } catch (errRec) {
      console.warn(TAG + ' falha ao recarregar totais da trilha: ' + errRec)
    }

    const msgParcial = function () {
      return (
        'Reconciliação de boletos Asaas (competência ' +
        COMP +
        ', venc. ' +
        DUE_DATE +
        '): ' +
        totais.cpfs_avaliados +
        '/' +
        Math.max(totais.cpfs_alvo, totais.cpfs_avaliados) +
        ' CPF(s) avaliado(s) — ' +
        totais.mantidos.length +
        ' mantido(s), ' +
        totais.cancelados.length +
        ' cancelado(s), ' +
        totais.vinculados.length +
        ' vinculado(s), ' +
        totais.sem_boleto.length +
        ' sem boleto ativo. Em andamento.'
      )
    }

    // Helper de vínculo: payment local 12/2026 via boleto, pendente, sem id
    const paymentParaVincular = function (idx) {
      for (let i = 0; i < idx.payments.length; i++) {
        const p = idx.payments[i]
        if (
          p.forma === 'boleto' &&
          p.status !== 'pago' &&
          !p.asaas_payment_id &&
          !p.asaas_grouped_payment_id
        ) {
          return p
        }
      }
      return null
    }
    const gravarVinculo = function (paymentId, asaasId, customer) {
      try {
        const rec = $app.findRecordById('payments', paymentId)
        rec.set('asaas_payment_id', asaasId)
        if (customer && !rec.getString('asaas_customer_id')) {
          rec.set('asaas_customer_id', customer)
        }
        $app.save(rec)
        return true
      } catch (errV) {
        console.warn(
          TAG + ' falha ao vincular ' + asaasId + ' ao payment ' + paymentId + ': ' + errV,
        )
        return false
      }
    }

    // =================================================================
    // ETAPA A — fase de AÇÃO por CPF (a)/(b)/(c)
    // =================================================================
    if (etapa === ETAPA_ACAO) {
      totais.cpfs_alvo = cpfsBoletoDez.length
      if (cpfIdx >= cpfsBoletoDez.length) {
        // Fase de ação concluída em tick anterior.
        gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONFERENCIA)
        etapa = ETAPA_CONFERENCIA
        console.log(TAG + ' ETAPA A concluída em tick anterior — passando à conferência global.')
      } else {
        let processados = 0
        let abortouRede = false
        let abortouCota = false
        while (cpfIdx < cpfsBoletoDez.length && processados < MAX_CPF_TICK) {
          const chaveCPF = cpfsBoletoDez[cpfIdx]
          const idx = cpfIndex[chaveCPF]
          cpfIdx++
          processados++
          if (!idx) continue
          const customer = idx.customer
          if (!customer) {
            totais.sem_boleto.push({
              cpf: idx.cpf || chaveCPF,
              nome: idx.nome,
              motivo:
                'customer Asaas não identificado nos payments locais — não é possível consultar; REGENERAR MANUALMENTE',
            })
            continue
          }
          // Listagem por customer COM filtro server-side (venc. + boleto).
          const q =
            'customer=' +
            encodeURIComponent(customer) +
            '&dueDate=' +
            encodeURIComponent(DUE_DATE) +
            '&billingType=BOLETO&limit=100'
          const rList = httpSend('GET', urlPagamentos(q), 20)
          if (rList.rede) {
            // Erro de rede: NÃO zera o progresso — cpfIdx já avançado é
            // regresso manual: este CPF será reavaliado no próximo tick.
            cpfIdx--
            falhaCount++
            falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
            gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
            console.error(
              TAG +
                ' CPF ' +
                chaveCPF +
                ': erro de rede na listagem (' +
                rList.corpo.slice(0, 200) +
                '), falha consecutiva ' +
                falhaCount +
                '/' +
                MAX_FALHAS_REDE +
                ' — cpfidx preservado em ' +
                cpfIdx +
                '.',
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
            abortouRede = true
            break
          }
          if (rList.st === 429) {
            cpfIdx--
            gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
            console.error(TAG + ' cota Asaas esgotada (429) — removendo o cron (protege a cota).')
            cronRemove(JOB_ID)
            return
          }
          if (rList.st !== 200) {
            totais.erros.push({
              cpf: idx.cpf || chaveCPF,
              id: customer,
              erro: 'listagem por customer HTTP ' + rList.st + ': ' + rList.corpo.slice(0, 200),
            })
            gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
            continue
          }
          // HTTP OK: zera falhas consecutivas.
          if (falhaCount > 0) {
            falhaCount = 0
            falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, 0)
          }
          gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
          totais.cpfs_avaliados++
          const data = rList.json && rList.json.data ? rList.json.data : []
          const ativas = []
          for (let i = 0; i < data.length; i++) {
            const c = data[i]
            const st = String(c.status || '').toUpperCase()
            if (STATUS_PROTEGIDOS[st]) {
              totais.pagos_protegidos++
              continue
            }
            if (STATUS_ATIVOS[st]) ativas.push(c)
          }
          // (a) 2+ ativas → mantém a vinculada (senão a mais recente).
          if (ativas.length >= 2) {
            let manterId = ''
            for (let i = 0; i < idx.payments.length; i++) {
              const vid = idx.payments[i].asaas_payment_id
              const gid = idx.payments[i].asaas_grouped_payment_id
              if (!vid && !gid) continue
              for (let j = 0; j < ativas.length; j++) {
                if (ativas[j].id === vid || ativas[j].id === gid) {
                  manterId = ativas[j].id
                  break
                }
              }
              if (manterId) break
            }
            if (!manterId) {
              let maisRecenteData = ''
              for (let j = 0; j < ativas.length; j++) {
                const dc = String(ativas[j].dateCreated || '')
                if (!manterId || dc > maisRecenteData) {
                  manterId = ativas[j].id
                  maisRecenteData = dc
                }
              }
            }
            totais.mantidos.push({
              cpf: idx.cpf || chaveCPF,
              nome: idx.nome,
              id: manterId,
              motivo: 'boletos ativos mantidos: 1 (de ' + ativas.length + ')',
            })
            for (let j = 0; j < ativas.length; j++) {
              const alvo = ativas[j]
              if (alvo.id === manterId) continue
              // Proteção reavaliada no status ATUAL antes de cada DELETE.
              const rGet = httpSend('GET', urlPagamentos('/' + encodeURIComponent(alvo.id)), 15)
              if (rGet.rede || rGet.st === 429) {
                falhaCount++
                falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
                totais.erros.push({
                  cpf: idx.cpf || chaveCPF,
                  id: alvo.id,
                  erro: rGet.rede
                    ? 'consulta pré-DELETE erro de rede: ' + rGet.corpo.slice(0, 150)
                    : '429 cota esgotada',
                })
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
                continue
              }
              if (rGet.st !== 200) {
                totais.erros.push({
                  cpf: idx.cpf || chaveCPF,
                  id: alvo.id,
                  erro: 'consulta pré-DELETE HTTP ' + rGet.st,
                })
                continue
              }
              const stAtual = String(rGet.json.status || '').toUpperCase()
              if (STATUS_PROTEGIDOS[stAtual]) {
                totais.pagos_protegidos++
                console.log(
                  TAG +
                    ' ' +
                    alvo.id +
                    ' (' +
                    idx.nome +
                    ') está ' +
                    stAtual +
                    ' — PAGA, NUNCA cancela.',
                )
                continue
              }
              if (!STATUS_ATIVOS[stAtual]) {
                console.log(
                  TAG + ' ' + alvo.id + ' (' + idx.nome + ') está ' + stAtual + ' — já não ativa.',
                )
                continue
              }
              if (j > 0) sleep(PAUSA_DELETE_MS)
              const rDel = httpSend('DELETE', urlPagamentos('/' + encodeURIComponent(alvo.id)), 20)
              // AUDITORIA: status HTTP + corpo de CADA resposta.
              console.log(
                TAG +
                  ' DELETE ' +
                  alvo.id +
                  ' (' +
                  idx.nome +
                  ') — HTTP status: ' +
                  rDel.st +
                  ' | corpo: ' +
                  rDel.corpo.slice(0, 800),
              )
              if (rDel.rede) {
                falhaCount++
                falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
                totais.erros.push({
                  cpf: idx.cpf || chaveCPF,
                  id: alvo.id,
                  erro: 'DELETE erro de rede: ' + rDel.corpo.slice(0, 150),
                })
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
                continue
              }
              if (rDel.st === 429) {
                totais.erros.push({ cpf: idx.cpf || chaveCPF, id: alvo.id, erro: '429 no DELETE' })
                gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
                console.error(
                  TAG + ' cota excedida (429) no DELETE — removendo o cron (protege a cota).',
                )
                cronRemove(JOB_ID)
                return
              }
              if (rDel.st === 200 && rDel.json && rDel.json.deleted) {
                totais.cancelados.push({
                  cpf: idx.cpf || chaveCPF,
                  nome: idx.nome,
                  id: alvo.id,
                  motivo: 'duplicada (2+ ativas venc. ' + DUE_DATE + ') — mantida ' + manterId,
                })
                console.log(TAG + ' cobrança ' + alvo.id + ' (' + idx.nome + ') → CANCELADA')
              } else {
                let msg = 'HTTP ' + rDel.st + ' corpo: ' + rDel.corpo.slice(0, 200)
                if (rDel.json && rDel.json.errors && rDel.json.errors.length) {
                  msg = rDel.json.errors[0].description || rDel.json.errors[0].code || msg
                }
                totais.erros.push({ cpf: idx.cpf || chaveCPF, id: alvo.id, erro: 'DELETE: ' + msg })
              }
            }
            // A mantida pode ser órfã (escolhida por ser a mais recente) —
            // vincula também.
            if (manterId) {
              const pagoLocal = paymentParaVincular(idx)
              let jaVinculado = false
              for (let i = 0; i < idx.payments.length; i++) {
                if (idx.payments[i].asaas_payment_id === manterId) jaVinculado = true
              }
              if (!jaVinculado && pagoLocal) {
                if (gravarVinculo(pagoLocal.id, manterId, customer)) {
                  totais.vinculados.push({
                    cpf: idx.cpf || chaveCPF,
                    nome: idx.nome,
                    payment_id: pagoLocal.id,
                    asaas_id: manterId,
                  })
                }
              }
            }
            continue
          }
          // (b) exatamente 1 ativa não vinculada → VINCULA (nunca cancela).
          if (ativas.length === 1) {
            const unica = ativas[0]
            let jaVinculado = false
            for (let i = 0; i < idx.payments.length; i++) {
              if (
                idx.payments[i].asaas_payment_id === unica.id ||
                idx.payments[i].asaas_grouped_payment_id === unica.id
              ) {
                jaVinculado = true
              }
            }
            if (jaVinculado) {
              totais.mantidos.push({
                cpf: idx.cpf || chaveCPF,
                nome: idx.nome,
                id: unica.id,
                motivo: 'único boleto ativo, já vinculado ao payment local',
              })
            } else {
              const pagoLocal = paymentParaVincular(idx)
              if (!pagoLocal) {
                totais.sem_boleto.push({
                  cpf: idx.cpf || chaveCPF,
                  nome: idx.nome,
                  motivo: pagosCPF[chaveCPF]
                    ? 'mensalidade 12/2026 já PAGA localmente com boleto ativo órfão no Asaas — conferir manualmente (não vincula, não cancela)'
                    : 'boleto ativo único sem payment local 12/2026 via boleto para vincular — conferir manualmente',
                })
              } else if (gravarVinculo(pagoLocal.id, unica.id, customer)) {
                totais.vinculados.push({
                  cpf: idx.cpf || chaveCPF,
                  nome: idx.nome,
                  payment_id: pagoLocal.id,
                  asaas_id: unica.id,
                })
                console.log(
                  TAG +
                    ' vinculado: ' +
                    unica.id +
                    ' → payment ' +
                    pagoLocal.id +
                    ' (' +
                    idx.nome +
                    ')',
                )
              }
            }
            continue
          }
          // (c) nenhuma ativa → registra para regeração manual.
          totais.sem_boleto.push({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            motivo: pagosCPF[chaveCPF]
              ? 'mensalidade 12/2026 já PAGA localmente — nenhuma cobrança ativa (ok)'
              : 'NENHUMA cobrança ativa venc. ' + DUE_DATE + ' no Asaas — REGENERAR MANUALMENTE',
          })
          if (processados > 0 && processados % 10 === 0) sleep(PAUSA_PAGINA_MS)
        }
        if (abortouCota) return
        gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
        if (!abortouRede && cpfIdx >= cpfsBoletoDez.length) {
          gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONFERENCIA)
          etapa = ETAPA_CONFERENCIA
          console.log(
            TAG + ' ETAPA A (fase de ação por CPF) CONCLUÍDA — inicia conferência global.',
          )
        }
      }
    }

    // =================================================================
    // ETAPA B — conferência global (varredura com filtro server-side)
    // =================================================================
    if (etapa === ETAPA_CONFERENCIA) {
      let paginasTick = 0
      let totalCount = 0
      let fimDaLista = false
      for (let p = 0; p < MAX_PAGINAS_TICK; p++) {
        const offset = offsetAtual + p * PAGE_SIZE
        const q =
          'dueDate=' +
          encodeURIComponent(DUE_DATE) +
          '&billingType=BOLETO&limit=' +
          PAGE_SIZE +
          '&offset=' +
          offset
        const rList = httpSend('GET', urlPagamentos(q), 20)
        if (rList.rede) {
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          console.error(
            TAG +
              ' ERRO de rede na conferência (offset ' +
              offset +
              ', falha consecutiva ' +
              falhaCount +
              '/' +
              MAX_FALHAS_REDE +
              ') — offset PERSISTIDO em ' +
              offsetAtual +
              ' (não zerado). ' +
              rList.corpo.slice(0, 200),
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
        if (rList.st === 429) {
          console.error(
            TAG + ' cota Asaas esgotada (429) na conferência — removendo o cron (protege a cota).',
          )
          cronRemove(JOB_ID)
          return
        }
        if (rList.st !== 200) {
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          console.error(
            TAG +
              ' conferência com HTTP ' +
              rList.st +
              ' (falha consecutiva ' +
              falhaCount +
              '/' +
              MAX_FALHAS_REDE +
              ') — offset preservado em ' +
              offsetAtual +
              '. Corpo: ' +
              rList.corpo.slice(0, 200),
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
        if (falhaCount > 0) {
          falhaCount = 0
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, 0)
        }
        paginasTick++
        const data = rList.json && rList.json.data ? rList.json.data : []
        totalCount =
          rList.json && rList.json.totalCount ? parseInt(rList.json.totalCount, 10) || 0 : 0
        for (let i = 0; i < data.length; i++) {
          const c = data[i]
          const id = String(c.id || '').trim()
          const customer = String(c.customer || '').trim()
          const status = String(c.status || '').toUpperCase()
          if (STATUS_PROTEGIDOS[status]) continue // PAGA — nunca toca
          if (!STATUS_ATIVOS[status]) continue
          const chaveDoCust = custToChave[customer] || ''
          const cpfCust = custMap[customer] ? custMap[customer].cpf : ''
          const idxLocal = chaveDoCust && cpfIndex[chaveDoCust] ? cpfIndex[chaveDoCust] : null
          // É uma ativa de CPF-ALVO? (mensalidade 12/2026 via boleto)
          let ehAlvo = false
          if (idxLocal) {
            for (let k = 0; k < idxLocal.payments.length; k++) {
              if (idxLocal.payments[k].forma === 'boleto') ehAlvo = true
            }
          }
          let jaTratada = false
          if (ehAlvo) {
            // A fase de ação garantiu 1 ativa mantida por CPF — esta aqui
            // deve ser a mantida (ou vinculada).
            for (let k = 0; k < totais.mantidos.length; k++) {
              if (totais.mantidos[k].id === id) jaTratada = true
            }
            for (let k = 0; k < totais.vinculados.length; k++) {
              if (totais.vinculados[k].asaas_id === id) jaTratada = true
            }
            for (let k = 0; k < idxLocal.payments.length; k++) {
              if (idxLocal.payments[k].asaas_payment_id === id) jaTratada = true
            }
          }
          if (!jaTratada) {
            totais.fora_escopo.push({
              cpf: cpfCust || chaveDoCust || '',
              nome: custMap[customer] ? custMap[customer].nome : '',
              id: id,
              motivo: ehAlvo
                ? 'ativa de CPF-alvo não tratada pela fase de ação — CONFERIR'
                : 'ativa venc. ' +
                  DUE_DATE +
                  ' de customer fora do escopo 12/2026-boleto — CONFERIR MANUALMENTE (não cancelada)',
            })
            console.warn(
              TAG +
                ' conferência: ativa não tratada — id=' +
                id +
                ' customer=' +
                customer +
                ' cpf=' +
                (cpfCust || '?') +
                '.',
            )
          }
        }
        offsetAtual = offset + data.length
        offsetRec = gravarContador(offsetRec, CHAVE_OFFSET, offsetAtual)
        if (totalCount > 0 && offsetAtual >= totalCount) {
          fimDaLista = true
          break
        }
        if (data.length < PAGE_SIZE) {
          fimDaLista = true
          break
        }
        sleep(PAUSA_PAGINA_MS)
      }
      console.log(
        TAG +
          ' conferência: ' +
          paginasTick +
          ' página(s) desta passada, offset ' +
          offsetAtual +
          (totalCount ? '/' + totalCount : '') +
          ', ' +
          totais.fora_escopo.length +
          ' ativa(s) fora do tratado (acumulado).',
      )
      if (fimDaLista && totais.fora_escopo.length === 0) {
        // Varredura inteira concluída sem pendências → CONCLUÍDA.
        totais.concluida = true
        totais.etapa = ETAPA_CONCLUIDA
        totais.data_conclusao = new Date().toISOString()
        upsertTrilha(
          'Boletos Asaas — reconciliação 12/2026 CONCLUÍDA',
          'Reconciliação final de boletos Asaas (competência ' +
            COMP +
            ', venc. ' +
            DUE_DATE +
            ') CONCLUÍDA: ' +
            totais.cpfs_avaliados +
            ' CPF(s) avaliado(s) — ' +
            totais.mantidos.length +
            ' mantido(s), ' +
            totais.cancelados.length +
            ' cancelado(s), ' +
            totais.vinculados.length +
            ' vinculado(s), ' +
            totais.sem_boleto.length +
            ' sem boleto ativo (regeneração manual), ' +
            totais.pagos_protegidos +
            ' paga(s)/confirmada(s) intocada(s). Listagem global conferida com filtro dueDate=' +
            DUE_DATE +
            '+billingType=BOLETO.',
          totais,
        )
        gravarContador(etapaState.rec, CHAVE_ETAPA, ETAPA_CONCLUIDA)
        cronRemove(JOB_ID)
        console.log(
          TAG +
            ' CONCLUÍDA — trilha final gravada (' +
            totais.cancelados.length +
            ' cancelado(s), ' +
            totais.vinculados.length +
            ' vinculado(s)); cron removido.',
        )
        return
      }
      if (fimDaLista && totais.fora_escopo.length > 0) {
        // Varredura completa MAS há ativas não tratadas: NÃO conclui —
        // mantém o cron e grava a trilha com os pendências visíveis.
        upsertTrilha(
          'Boletos Asaas — reconciliação 12/2026 com pendências',
          'Varredura global concluída, mas há ' +
            totais.fora_escopo.length +
            ' cobrança(s) ativa(s) venc. ' +
            DUE_DATE +
            ' fora do tratado pela fase de ação — conferir a lista na trilha.',
          totais,
        )
        console.warn(
          TAG +
            ' varredura completa com ' +
            totais.fora_escopo.length +
            ' ativa(s) fora do tratado — cron MANTIDO (reavalia no próximo tick).',
        )
        return
      }
    }

    // ---- Trilha de progresso (atualiza o registro existente, nunca cria
    // um novo por tick — exceto o primeiro, quando ainda não há trilha) ----
    totais.etapa = etapa
    totais.ultima_execucao = new Date().toISOString()
    upsertTrilha('Boletos Asaas — reconciliação 12/2026 em andamento', msgParcial(), totais)
    console.log(
      TAG +
        ' fim do tick: etapa=' +
        etapa +
        ', cpfidx=' +
        cpfIdx +
        '/' +
        cpfsBoletoDez.length +
        ', offset=' +
        offsetAtual +
        ', falhas=' +
        falhaCount +
        '.',
    )
  } catch (err) {
    console.error(
      TAG + ' ERRO inesperado no tick do cron (cron mantido; próximo tick retoma): ' + err,
    )
  }
})

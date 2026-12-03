// pocketbase/hooks/asaas_dedup_oneshot.js — 0.0.411 (v4)
//
// EXECUÇÃO ÚNICA (one-shot) de CORREÇÃO: em 02–03/12/2026 a primeira tentativa
// do one-shot de boletos (0.0.401, ativa desde 02/12/2026 ~18:32) criou cobranças
// REAIS no Asaas e morreu ANTES de gravar os ids locais; a retomada (0.0.402,
// 03/12 ~01:55) recriou tudo. Resultado: no painel do Asaas cada associado ficou
// com 2 boletos; localmente cada mensalidade de 12/2026 tem exatamente 1
// asaas_payment_id válido (lote 01:55).
//
// ESTRATÉGIA (v4 — 0.0.411 — causa raiz: HTTP 429 "Cota de requisições das
// últimas 12 horas excedida"): o diagnóstico da v3 (status+corpo no stream
// hooks) revelou que a listagem vazia NÃO era filtro nem chave — era a cota da
// API Asaas queimada pelo próprio hook rodando a cada 5 min desde 02/12. Agora:
//  - TODOS os console.warn/console.error viraram console.log (stream 'hooks');
//  - PRIMEIRO request de listagem SEM NENHUM filtro
//    (GET /v3/payments?limit=100&offset=0) — se vier vazio com HTTP 200, a
//    trilha em system_notifications registra 'LISTAGEM VAZIA MESMO SEM FILTRO'
//    (problema de conta/chave) em vez de falhar em silêncio;
//  - A JANELA de criação (02/12–04/12) saiu da QUERY e entrou nos CRITÉRIOS de
//    avaliação: cobrança só é cancelável se (a) dateCreated entre 02 e 04/12,
//    (b) status não-pago, (c) id fora do conjunto de 271 válidos, (d) customer
//    OU externalReference vinculado a mensalidade de 12/2026 — as cobranças
//    antigas de adesão/agrupamento do mesmo customer ficam intocadas;
//  - DELAY de 1200 ms entre cancelamentos (protege a cota do Asaas);
//  - HTTP 429 na listagem → trilha informativa (sem cancelamento) e nova
//    tentativa no próximo tick */5.
//
// MANTIDO:
// - IDEMPOTENTE: trilha em system_notifications tipo 'asaas_boleto_mensal',
//   dados_json.chave_idempotencia = 'asaas_dedup_2026-12', concluido:true =
//   no-op permanente; trilha GRAVADA SOMENTE SE algo foi cancelado.
// - Flag __asaasDedupOneshotRunning liberada em finally (nunca trava os ticks).
// - Proteção ABSOLUTA: nunca cancelar cobrança paga (RECEIVED* / CONFIRMED).
//
// Este arquivo é TEMPORÁRIO: pode ser removido em versão futura após verificação.

cronAdd('asaas_dedup_oneshot', '*/5 * * * *', () => {
  const TAG = '[Asaas Dedup One-Shot]'

  if (globalThis.__asaasDedupOneshotRunning) {
    return // tick anterior ainda rodando — não sobrepor
  }
  globalThis.__asaasDedupOneshotRunning = true

  try {
    const compYm = '2026-12' // ESCOPO FIXO (execução única de correção em 03/12/2026)
    const mesFormatado = '12/2026'
    const janelaInicio = '2026-12-02' // dateCreated >= 02/12 (inclusive) — CRITÉRIO, não filtro
    const janelaFim = '2026-12-04' // dateCreated <= 04/12 (inclusive) — CRITÉRIO, não filtro
    const chave = 'asaas_dedup_' + compYm

    // ---- 1. Trilha existente? (idempotência de nível de execução) ----
    try {
      const trilhas = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'asaas_boleto_mensal'",
        '-created',
        10,
        0,
      )
      for (let t = 0; t < trilhas.length; t++) {
        const dj = String(trilhas[t].getString('dados_json') || '')
        if (dj.indexOf(chave) !== -1 && dj.indexOf('"concluido":true') !== -1) {
          return // já concluído — no-op permanente
        }
      }
    } catch (tErr) {
      console.log(TAG + ' Erro ao consultar trilha anterior: ' + String(tErr))
    }

    // ---- 2. Conjunto de ids VÁLIDOS + mapa customer/externalReference -> mensalidade ----
    const validosPorCustomer = {} // customerId -> { idValido, memberNome, paymentId }
    const validIdSet = {} // todo id válido (asaas_payment_id) de 12/2026
    const paymentIdMap = {} // payment.id (externalReference) -> { memberNome, custId }
    let pagamentos = []
    let page = 0
    const pageSize = 500
    while (true) {
      const batch = $app.findRecordsByFilter(
        'payments',
        "mes_referencia ~ '" + compYm + "' && asaas_payment_id != ''",
        '-created',
        pageSize,
        page * pageSize,
      )
      if (!batch || batch.length === 0) break
      pagamentos = pagamentos.concat(batch)
      if (batch.length < pageSize) break
      page++
      if (page > 20) break // trava de segurança (máx. ~10k registros)
    }

    for (let i = 0; i < pagamentos.length; i++) {
      const p = pagamentos[i]
      const idValido = String(p.getString('asaas_payment_id')).trim()
      const custId = String(p.getString('asaas_customer_id') || '').trim()
      validIdSet[idValido] = true
      paymentIdMap[String(p.id)] = {
        memberNome: String(p.getString('nome') || ''),
        custId: custId,
      }
      if (!custId) continue
      const existente = validosPorCustomer[custId]
      if (existente) {
        // Mesmo customer com 2 mensalidades locais: preserva os DOIS ids válidos
        // (nunca cancela boleto válido de nenhuma mensalidade).
        console.log(
          TAG +
            ' Customer ' +
            custId +
            ' tem mais de 1 mensalidade local c/ boleto — preservando ' +
            existente.idValido +
            ' (também válido: ' +
            idValido +
            ')',
        )
      }
      if (!validosPorCustomer[custId]) {
        validosPorCustomer[custId] = {
          idValido: idValido,
          memberNome: String(p.getString('nome') || ''),
          paymentId: p.id,
        }
      }
      // TODOS os ids locais são válidos: cada um vai ao conjunto (o primeiro
      // id do customer NÃO torna os demais canceláveis).
      validIdSet[idValido] = true
    }

    if (pagamentos.length === 0) {
      console.log(
        TAG + ' Nenhuma mensalidade de ' + mesFormatado + ' com boleto gravado — nada a fazer.',
      )
      return
    }
    console.log(
      TAG +
        ' Alvos locais: ' +
        pagamentos.length +
        ' mensalidade(s) de ' +
        mesFormatado +
        ', ' +
        Object.keys(validosPorCustomer).length +
        ' customer(s), ' +
        Object.keys(validIdSet).length +
        ' id(s) válido(s).',
    )

    // ---- 3. API Asaas (mesma config do fluxo de boletos) ----
    const apiKey = $os.getenv('ASAAS_API_KEY') || ''
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-BoletoMensal/1.0',
    }
    if (!apiKey) {
      console.log(TAG + ' ASAAS_API_KEY ausente — nenhuma cobrança pode ser cancelada.')
      return
    }

    // ---- 4. LISTAGEM DIAGNÓSTICA: primeiro request SEM NENHUM filtro ----
    let listagemSemFiltroFunciona = false
    let primeiraListagemStatus = ''
    let primeiraListagemCorpo = ''
    try {
      const resSemFiltro = $http.send({
        url: asaasBaseUrl + '/v3/payments?limit=100&offset=0',
        method: 'GET',
        headers: asaasHeaders,
        timeout: 20,
      })
      primeiraListagemStatus =
        resSemFiltro && resSemFiltro.statusCode !== undefined
          ? String(resSemFiltro.statusCode)
          : 'desconhecido'
      primeiraListagemCorpo =
        resSemFiltro && resSemFiltro.raw ? String(resSemFiltro.raw).substring(0, 500) : ''
      console.log(
        TAG +
          ' LISTAGEM SEM FILTRO — HTTP status: ' +
          primeiraListagemStatus +
          (primeiraListagemCorpo ? ' | corpo: ' + primeiraListagemCorpo : ''),
      )
      const dataSemFiltro =
        resSemFiltro && resSemFiltro.json && resSemFiltro.json.data ? resSemFiltro.json.data : null
      if (resSemFiltro && resSemFiltro.statusCode === 200 && dataSemFiltro) {
        listagemSemFiltroFunciona = dataSemFiltro.length > 0
        console.log(
          TAG +
            ' Listagem SEM filtro retornou ' +
            dataSemFiltro.length +
            ' cobrança(s) na 1ª página' +
            (listagemSemFiltroFunciona
              ? ''
              : ' — VAZIA com HTTP 200 (verificar conta/chave no Asaas)'),
        )
      }
    } catch (semFiltroErr) {
      console.log(TAG + ' Erro na listagem SEM filtro: ' + String(semFiltroErr))
    }

    // ---- 5. LISTAR TODAS as cobranças (paginado, SEM filtro na query — a
    //         janela de criação é aplicada como CRITÉRIO de avaliação) ----
    const candidatos = {} // id Asaas -> cobrança
    const limit = 100 // máximo do Asaas
    let offset = 0
    let totalListadas = 0
    let houve429 = false
    while (true) {
      let res
      try {
        res = $http.send({
          url: asaasBaseUrl + '/v3/payments?limit=' + limit + '&offset=' + offset,
          method: 'GET',
          headers: asaasHeaders,
          timeout: 20,
        })
      } catch (listErr) {
        console.log(TAG + ' Erro ao listar cobranças (offset ' + offset + '): ' + String(listErr))
        break
      }
      const statusCod = res && res.statusCode !== undefined ? res.statusCode : 'desconhecido'
      const data = res && res.json && res.json.data ? res.json.data : null
      if (!data || data.length === 0) {
        console.log(
          TAG +
            ' Listagem paginada vazio/erro no offset ' +
            offset +
            ' — HTTP status: ' +
            statusCod +
            (res && res.raw ? ' | corpo: ' + String(res.raw).substring(0, 300) : ''),
        )
        if (String(statusCod) === '429') houve429 = true
        break
      }
      totalListadas += data.length
      for (let k = 0; k < data.length; k++) {
        const cob = data[k]
        if (cob && cob.id && !candidatos[cob.id]) candidatos[cob.id] = cob
      }
      if (data.length < limit) break
      offset += limit
      if (offset > 20000) break // trava de segurança
    }
    console.log(
      TAG +
        ' Listagem Asaas SEM filtro na query (janela ' +
        janelaInicio +
        ' a ' +
        janelaFim +
        ' aplicada nos critérios): ' +
        totalListadas +
        ' cobrança(s), ' +
        Object.keys(candidatos).length +
        ' distinta(s)' +
        (houve429 ? ' — HTTP 429 (cota excedida), retomando no próximo tick' : '') +
        '.',
    )

    // ---- 6. Avaliar: 1 linha de log POR cobrança + cancelar duplicados ----
    // CRITÉRIOS (todos obrigatórios):
    //  (a) dateCreated entre janelaInicio e janelaFim (02–04/12) — MOVEU da
    //      query para cá: não cancela adesão/agrupamento antiga do mesmo customer;
    //  (b) status não-pago (RECEIVED*/CONFIRMED → PULADA, proteção absoluta);
    //  (c) id fora do conjunto de ids válidos (asaas_payment_id local de 12/2026);
    //  (d) customer OU externalReference vinculado a mensalidade de 12/2026.
    let cancelados = 0
    const idsCancelados = []
    const errosTick = []

    for (const cobId in candidatos) {
      const cob = candidatos[cobId]
      const custId = String(cob.customer || '')
      const st = String(cob.status || '')
      const createdDate = String(cob.dateCreated || '')
      const extRef = String(cob.externalReference || '')
      const dueDate = String(cob.dueDate || '')
      const bType = String(cob.billingType || '')
      const valor = cob.value !== undefined && cob.value !== null ? String(cob.value) : ''
      const linha =
        TAG +
        ' Cobrança ' +
        cobId +
        ' | customer=' +
        (custId || '—') +
        ' | dueDate=' +
        (dueDate || '—') +
        ' | billingType=' +
        (bType || '—') +
        ' | status=' +
        (st || '—') +
        ' | value=' +
        (valor || '—') +
        ' | criada=' +
        (createdDate || '—') +
        ' | externalReference=' +
        (extRef || '—')

      // 6a. Boleto válido gravado localmente — NUNCA tocar.
      if (validIdSet[cobId]) {
        continue // id válido: sem log por cobrança (271 linhas desnecessárias)
      }

      // 6b. Proteção absoluta: nunca tocar em cobrança paga/recebida/confirmada.
      if (st === 'RECEIVED' || st === 'RECEIVED_IN_CASH' || st === 'CONFIRMED') {
        console.log(linha + ' → PULADA: cobrança PAGA — proteção absoluta.')
        continue
      }

      // 6c. Janela de criação (critério, não filtro de query).
      const criadaDia = createdDate.substring(0, 10) // 'YYYY-MM-DD'
      if (!criadaDia || criadaDia < janelaInicio || criadaDia > janelaFim) {
        continue // fora da janela 02–04/12: sem log (centenas de cobranças antigas)
      }

      // 6d. Vínculo com mensalidade de 12/2026 de boleto: customer conhecido dos
      //     pagamentos locais OU externalReference apontando para um payment
      //     local de 12/2026 (cobre órfãos criados sob customer recriado).
      const viaExtRef = extRef && paymentIdMap[extRef] ? paymentIdMap[extRef] : null
      const viaCustomer = validosPorCustomer[custId] ? validosPorCustomer[custId] : null
      if (!viaCustomer && !viaExtRef) {
        console.log(linha + ' → PULADA: customer/extRef sem mensalidade de 12/2026.')
        continue
      }

      // 6e. Duplicado confirmado — cancelar no Asaas (DELETE → status CANCELLED).
      const associado = viaCustomer
        ? viaCustomer.memberNome
        : viaExtRef
          ? viaExtRef.memberNome
          : '?'
      try {
        const delRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(cobId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 15,
        })
        const okDel = delRes && delRes.json && (delRes.json.deleted === true || delRes.json.id)
        if (okDel) {
          cancelados++
          idsCancelados.push(cobId)
          console.log(
            linha +
              ' → CANCELADA: duplicado do lote órfão (associado ' +
              (associado || '?') +
              '; id válido preservado).',
          )
          $time.sleep(1200) // pausa após CADA cancelamento — protege a cota do Asaas
        } else {
          errosTick.push(
            cobId + ': falha ao cancelar (' + JSON.stringify(delRes && delRes.json) + ')',
          )
          console.log(
            linha +
              ' → ERRO: Asaas recusou o cancelamento: ' +
              JSON.stringify(delRes && delRes.json),
          )
        }
      } catch (delErr) {
        errosTick.push(cobId + ': erro de rede ao cancelar (' + String(delErr) + ')')
        console.log(linha + ' → ERRO de rede ao cancelar: ' + String(delErr))
      }
    }

    // ---- 7. Trilha em system_notifications ----
    if (cancelados > 0) {
      try {
        const mensagem =
          'Deduplicação de boletos Asaas (competência ' +
          mesFormatado +
          '): ' +
          cancelados +
          ' cobrança(s) duplicada(s) cancelada(s) no Asaas (listagem SEM filtro na query, janela ' +
          janelaInicio +
          ' a ' +
          janelaFim +
          ' aplicada nos critérios; ids válidos preservados).' +
          (errosTick.length > 0
            ? ' ' + errosTick.length + ' cancelamento(s) com erro (re-tentados no próximo tick).'
            : '')
        const sysCol = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'asaas_boleto_mensal')
        notif.set('titulo', 'Boletos Asaas — deduplicação ' + mesFormatado)
        notif.set('mensagem', mensagem)
        notif.set(
          'detalhe',
          'Cancelados: ' +
            idsCancelados.join(', ') +
            (errosTick.length ? ' | Erros: ' + errosTick.join(' | ') : ''),
        )
        notif.set('link', '/financeiro')
        notif.set('lida', false)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem: 'oneshot',
          origem_entidade: 'payments',
          competencia: compYm,
          acao: 'cancelamento_duplicados',
          listagem_sem_filtro: {
            http_status: primeiraListagemStatus,
            corpo: primeiraListagemCorpo,
            funcionou: listagemSemFiltroFunciona,
          },
          janela_listagem: { inicio: janelaInicio, fim: janelaFim },
          cancelados_total: cancelados,
          ids_cancelados: idsCancelados,
          erros_total: errosTick.length,
          erros_detalhe: errosTick,
          concluido: errosTick.length === 0,
        })
        $app.save(notif)
      } catch (notifErr) {
        console.log(TAG + ' Falha ao gravar trilha system_notifications: ' + String(notifErr))
      }
    } else {
      console.log(
        TAG +
          ' Tick sem cancelamentos (' +
          mesFormatado +
          '): 0 cancelados' +
          (houve429 ? ' — listagem bloqueada por cota (HTTP 429), retomando no próximo tick' : '') +
          (errosTick.length > 0
            ? ' — ' + errosTick.length + ' erro(s): ' + errosTick.join(' | ')
            : ''),
      )

      // Trilha informativa quando a listagem falha MESMO SEM filtro (suspeita de
      // conta/chave — erro que antes ficava invisível e mascarava o dedup).
      if (!listagemSemFiltroFunciona && primeiraListagemStatus === '200' && !houve429) {
        try {
          const sysCol = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(sysCol)
          notif.set('tipo', 'asaas_boleto_mensal')
          notif.set(
            'titulo',
            'Asaas Dedup — LISTAGEM VAZIA MESMO SEM FILTRO (verificar conta/chave)',
          )
          notif.set(
            'mensagem',
            'GET /v3/payments sem filtro retornou HTTP ' +
              primeiraListagemStatus +
              ' com corpo vazio no tick ' +
              new Date().toISOString() +
              '. Com 271 boletos válidos de 12/2026 esperava-se dados — possível problema de conta/chave no Asaas. Nada foi cancelado.',
          )
          notif.set('detalhe', 'corpo: ' + (primeiraListagemCorpo || '(vazio)'))
          notif.set('link', '/financeiro')
          notif.set('lida', false)
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem: 'oneshot',
            acao: 'diagnostico_listagem_vazia',
            http_status: primeiraListagemStatus,
            corpo: primeiraListagemCorpo,
            concluido: false,
          })
          $app.save(notif)
        } catch (notifErr2) {
          console.log(TAG + ' Falha ao gravar trilha de diagnóstico: ' + String(notifErr2))
        }
      }
    }
  } finally {
    // LIBERA a flag em TODAS as saídas (return precoces, erros, conclusão).
    globalThis.__asaasDedupOneshotRunning = false
  }
})

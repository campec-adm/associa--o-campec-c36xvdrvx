// pocketbase/hooks/asaas_dedup_oneshot.js — 0.0.408
//
// EXECUÇÃO ÚNICA (one-shot) de CORREÇÃO: em 03/12/2026 a primeira tentativa do
// one-shot de boletos (0.0.401, ativa desde 02/12/2026 ~18:32) criou cobranças
// BOLETO REAIS no Asaas e morreu ANTES de gravar todos os ids locais; a retomada
// (0.0.402, 03/12 ~01:55) recriou tudo. Resultado: no Asaas cada associado ficou
// com 2 boletos (mesmo cliente, mesmo valor, venc. 2026-12-10); localmente cada
// mensalidade de 12/2026 tem exatamente 1 asaas_payment_id válido (lote 01:55).
//
// ESTRATÉGIA (v0.0.408 — corrige a busca da versão anterior):
// A versão anterior buscava POR CUSTOMER, e os órfãos escapavam dos dois
// crivos: (a) se a 1ª tentativa criou customers novos, a busca por customer
// nunca os encontrava; (b) o filtro createdDate >= '2026-12-03' exclía órfãos
// criados em 02/12. Agora: LISTAR no Asaas (GET /v3/payments, paginado
// offset/limit, SEM filtro de customer) todas as cobranças com
// dueDate=2026-12-10 e billingType=BOLETO, e cancelar toda cobrança cujo id
// NÃO esteja no conjunto de ids válidos (asaas_payment_id dos payments locais
// de 12/2026), cujo customer corresponda a um member com mensalidade de
// dezembro (ou cujo externalReference aponte para um payment local de 12/2026
// — cobre o caso de customer recriado), cujo status não seja
// RECEIVED/RECEIVED_IN_CASH/CONFIRMED e cuja data de criação esteja entre
// 2026-12-02 e 2026-12-04 (adesão/agrupamento antigas têm outro vencimento, e a
// janela é proteção extra).
//
// MANTIDO da versão anterior:
// - Trilha em system_notifications tipo 'asaas_boleto_mensal',
//   dados_json.chave_idempotencia = 'asaas_dedup_2026-12', gravada SOMENTE se
//   algo foi cancelado (padrão dos one-shots: trilha apenas com trabalho real).
// - IDEMPOTENTE: cobrança já cancelada não é cancelada de novo; rodar 2x é no-op.
// - Flag __asaasDedupOneshotRunning liberada em finally (nunca trava os ticks).
// - Proteção ABSOLUTA: nunca cancelar cobrança paga (RECEIVED* / CONFIRMED).
// - Log em console de CADA cobrança avaliada e do motivo (cancelada/pulada),
//   para auditoria neste primeiro ciclo.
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
    const dueDateAlvo = '2026-12-10'
    const dataInicioJanela = '2026-12-02' // duplicados = criados entre 02/12 e 04/12
    const dataFimJanela = '2026-12-04' // (inclusive; fora da janela = intocável)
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
      console.warn(TAG + ' Erro ao consultar trilha anterior:', tErr)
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
        // Mesmo customer com 2 mensalidades locais: mantém o primeiro id válido
        // (não cancela boleto válido de outra mensalidade).
        console.warn(
          TAG +
            ' Customer ' +
            custId +
            ' tem mais de 1 mensalidade local c/ boleto — preservando ' +
            existente.idValido +
            ' (também válido: ' +
            idValido +
            ')',
        )
        continue
      }
      validosPorCustomer[custId] = {
        idValido: idValido,
        memberNome: String(p.getString('nome') || ''),
        paymentId: p.id,
      }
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
      console.error(TAG + ' ASAAS_API_KEY ausente — nenhuma cobrança pode ser cancelada.')
      return
    }

    // ---- 4. LISTAR no Asaas (paginado, SEM filtro de customer): dueDate + BOLETO ----
    const candidatos = {} // id Asaas -> cobrança
    const limit = 100 // máximo do Asaas
    let offset = 0
    let totalListadas = 0
    while (true) {
      let res
      try {
        res = $http.send({
          url:
            asaasBaseUrl +
            '/v3/payments?billingType=BOLETO&dueDate=' +
            dueDateAlvo +
            '&limit=' +
            limit +
            '&offset=' +
            offset,
          method: 'GET',
          headers: asaasHeaders,
          timeout: 20,
        })
      } catch (listErr) {
        console.warn(TAG + ' Erro ao listar cobranças (offset ' + offset + '):', listErr)
        break
      }
      const data = res && res.json && res.json.data ? res.json.data : null
      if (!data || data.length === 0) break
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
        ' Listagem Asaas (dueDate=' +
        dueDateAlvo +
        ', BOLETO, sem filtro de customer): ' +
        totalListadas +
        ' cobrança(s), ' +
        Object.keys(candidatos).length +
        ' distinta(s).',
    )

    // ---- 5. Avaliar e cancelar duplicados ----
    let cancelados = 0
    const idsCancelados = []
    const errosTick = []

    for (const cobId in candidatos) {
      const cob = candidatos[cobId]
      const custId = String(cob.customer || '')
      const st = String(cob.status || '')
      const createdDate = String(cob.dateCreated || '')
      const extRef = String(cob.externalReference || '')

      // 5a. Boleto válido gravado localmente — NUNCA tocar.
      if (validIdSet[cobId]) {
        console.log(
          TAG +
            ' Avaliada ' +
            cobId +
            ' (customer ' +
            custId +
            ', status ' +
            st +
            ', criada ' +
            createdDate +
            ') → PULADA: id válido gravado localmente.',
        )
        continue
      }

      // 5b. Proteção absoluta: nunca tocar em cobrança paga/recebida/confirmada.
      if (st === 'RECEIVED' || st === 'RECEIVED_IN_CASH' || st === 'CONFIRMED') {
        console.log(
          TAG +
            ' Avaliada ' +
            cobId +
            ' (customer ' +
            custId +
            ', status ' +
            st +
            ', criada ' +
            createdDate +
            ') → PULADA: cobrança PAGA — proteção absoluta.',
        )
        continue
      }

      // 5c. Janela de criação (proteção extra; adesão/agrupamento antigas têm
      //     outro vencimento e nem aparecem na listagem por dueDate).
      if (!createdDate || createdDate < dataInicioJanela || createdDate > dataFimJanela) {
        console.log(
          TAG +
            ' Avaliada ' +
            cobId +
            ' (customer ' +
            custId +
            ', status ' +
            st +
            ', criada ' +
            createdDate +
            ') → PULADA: fora da janela ' +
            dataInicioJanela +
            ' a ' +
            dataFimJanela +
            '.',
        )
        continue
      }

      // 5d. Vínculo com mensalidade de dezembro: customer conhecido dos pagamentos
      //     locais OU externalReference apontando para um payment local de 12/2026
      //     (cobre órfãos criados sob customer recriado na 1ª tentativa).
      const viaExtRef = extRef && paymentIdMap[extRef] ? paymentIdMap[extRef] : null
      const viaCustomer = validosPorCustomer[custId] ? validosPorCustomer[custId] : null
      if (!viaCustomer && !viaExtRef) {
        console.log(
          TAG +
            ' Avaliada ' +
            cobId +
            ' (customer ' +
            custId +
            ', status ' +
            st +
            ', criada ' +
            createdDate +
            ', extRef ' +
            (extRef || '—') +
            ') → PULADA: customer/extRef sem mensalidade de 12/2026.',
        )
        continue
      }

      // 5e. Duplicado confirmado — cancelar no Asaas (DELETE → status CANCELLED).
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
            TAG +
              ' Avaliada ' +
              cobId +
              ' (customer ' +
              custId +
              ', status ' +
              st +
              ', criada ' +
              createdDate +
              ', associado ' +
              (associado || '?') +
              ') → CANCELADA: duplicado do lote órfão (id válido preservado).',
          )
        } else {
          errosTick.push(
            cobId + ': falha ao cancelar (' + JSON.stringify(delRes && delRes.json) + ')',
          )
          console.error(
            TAG +
              ' Avaliada ' +
              cobId +
              ' (customer ' +
              custId +
              ', status ' +
              st +
              ', criada ' +
              createdDate +
              ') → ERRO: Asaas recusou o cancelamento.',
            delRes && delRes.json,
          )
        }
      } catch (delErr) {
        errosTick.push(cobId + ': erro de rede ao cancelar (' + String(delErr) + ')')
        console.error(TAG + ' Avaliada ' + cobId + ' → ERRO de rede ao cancelar:', delErr)
      }
    }

    // ---- 6. Trilha em system_notifications — SOMENTE se algo foi cancelado ----
    if (cancelados > 0) {
      try {
        const mensagem =
          'Deduplicação de boletos Asaas (competência ' +
          mesFormatado +
          '): ' +
          cancelados +
          ' boleto(s) duplicado(s) cancelado(s) no Asaas (criados entre 02/12 e 04/12; id válido do lote 01:55 preservado).' +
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
          cancelados_total: cancelados,
          ids_cancelados: idsCancelados,
          erros_total: errosTick.length,
          erros_detalhe: errosTick,
          concluido: errosTick.length === 0,
        })
        $app.save(notif)
      } catch (notifErr) {
        console.warn(TAG + ' Falha ao gravar trilha system_notifications:', notifErr)
      }
    } else {
      console.log(
        TAG +
          ' Tick sem cancelamentos (' +
          mesFormatado +
          '): nada duplicado encontrado' +
          (errosTick.length > 0
            ? ' — ' + errosTick.length + ' erro(s): ' + errosTick.join(' | ')
            : ''),
      )
    }
  } finally {
    // LIBERA a flag em TODAS as saídas (return precoces, erros, conclusão).
    globalThis.__asaasDedupOneshotRunning = false
  }
})

// pocketbase/hooks/asaas_dedup_oneshot.js — 0.0.404
//
// EXECUÇÃO ÚNICA (one-shot) de CORREÇÃO: em 03/12/2026 a primeira tentativa do
// one-shot de boletos (0.0.401, ~01:09) criou cobranças BOLETO no Asaas e morreu
// ANTES de gravar os ids locais; a retomada (0.0.402, 01:55) recriou todos os
// boletos. Resultado: no Asaas cada associado ficou com 2 boletos (mesmo
// customer, mesmo valor, venc. 2026-12-10) e localmente cada mensalidade tem
// gravado o id do lote VÁLIDO (01:55). Este hook cancela no Asaas todos os
// boletos DUPLICADOS criados ~01:09 (lote órfão), preservando o boleto cujo id
// está gravado localmente.
//
// O QUE FAZ (escopo restrito, competência 2026-12):
// - Para cada payment local de 12/2026 com asaas_payment_id preenchido, consulta
//   no Asaas as cobranças do mesmo customer com externalReference = payment.id
//   (janela de criação 2026-12-03 a 2026-12-04) e, como rede de segurança,
//   também por customer + dueDate=2026-12-10 + billingType=BOLETO.
// - CANCELA (DELETE /v3/payments/{id} → status CANCELLED) toda cobrança cujo id
//   != asaas_payment_id gravado localmente.
// - NÃO toca em: cobranças pagas/recebidas (status RECEIVED*),
//   cobranças criadas antes de 03/12 (adesão/agrupamento antigas), nem no boleto
//   válido de cada mensalidade.
// - Trilha em system_notifications tipo 'asaas_boleto_mensal',
//   dados_json.chave_idempotencia = 'asaas_dedup_2026-12', gravada SOMENTE se
//   algo foi cancelado (padrão dos one-shots: trilha apenas com trabalho real).
// - IDEMPOTENTE: cobrança já cancelada não é cancelada de novo; rodar 2x é no-op.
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
    const dataInicioJanela = '2026-12-03' // duplicados = criados a partir de 03/12
    const dataFimJanela = '2026-12-04' // (inclusive; antes disso = adesão/agrupamento — intocáveis)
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

    // ---- 2. Alvos locais: mensalidades de 12/2026 com boleto gravado ----
    const validosPorCustomer = {} // customerId -> { idValido, memberNome, paymentId }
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
      const custId = String(p.getString('asaas_customer_id') || '').trim()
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
            ' (ignorando ' +
            p.getString('asaas_payment_id') +
            ')',
        )
        continue
      }
      validosPorCustomer[custId] = {
        idValido: String(p.getString('asaas_payment_id')).trim(),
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

    let cancelados = 0
    const idsCancelados = []
    const errosTick = []

    // ---- 4. Para cada alvo, buscar cobranças e cancelar as duplicadas ----
    const customerIds = Object.keys(validosPorCustomer)
    for (let i = 0; i < customerIds.length; i++) {
      const custId = customerIds[i]
      const info = validosPorCustomer[custId]
      const idValido = info.idValido

      // 4a. Busca primária: cobranças do customer vinculadas a ESTA mensalidade
      //     (externalReference = payment id) criadas na janela 03/12.
      const candidatos = {}
      const vistos = {}
      const buscas = [
        asaasBaseUrl +
          '/v3/payments?customer=' +
          encodeURIComponent(custId) +
          '&externalReference=' +
          encodeURIComponent(info.paymentId) +
          '&createdDateStart=' +
          dataInicioJanela +
          '&createdDateEnd=' +
          dataFimJanela,
        asaasBaseUrl +
          '/v3/payments?customer=' +
          encodeURIComponent(custId) +
          '&billingType=BOLETO&dueDate=' +
          dueDateAlvo,
      ]
      for (let b = 0; b < buscas.length; b++) {
        try {
          const res = $http.send({
            url: buscas[b],
            method: 'GET',
            headers: asaasHeaders,
            timeout: 15,
          })
          if (res && res.json && res.json.data && res.json.data.length > 0) {
            for (let k = 0; k < res.json.data.length; k++) {
              const cob = res.json.data[k]
              if (!cob || !cob.id || vistos[cob.id]) continue
              vistos[cob.id] = true
              // Janela: só cobranças criadas a partir de 03/12 (duplicados do
              // lote órfão ~01:09 e do lote válido 01:55). Adesão/agrupamento
              // antigos (pré-03/12) ficam FORA por data de criação.
              const createdDate = String(cob.dateCreated || '')
              if (createdDate && createdDate < dataInicioJanela) continue
              if (String(cob.billingType || '') !== 'BOLETO') continue
              if (String(cob.dueDate || '') !== dueDateAlvo) continue
              // Proteção absoluta: nunca tocar em cobrança paga/recebida.
              const st = String(cob.status || '')
              if (st === 'RECEIVED' || st === 'RECEIVED_IN_CASH' || st === 'CONFIRMED') {
                if (cob.id !== idValido) {
                  console.warn(
                    TAG +
                      ' ATENÇÃO: cobrança ' +
                      cob.id +
                      ' do customer ' +
                      custId +
                      ' está ' +
                      st +
                      ' — NÃO será cancelada.',
                  )
                }
                continue
              }
              candidatos[cob.id] = cob
            }
          }
        } catch (qErr) {
          console.warn(TAG + ' Erro ao consultar cobranças do customer ' + custId + ':', qErr)
        }
      }

      // 4b. Cancelar tudo que não é o id válido gravado localmente.
      for (const cobId in candidatos) {
        if (cobId === idValido) continue // boleto válido — NÃO tocar
        const cob = candidatos[cobId]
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
                ' Boleto duplicado CANCELADO no Asaas: ' +
                cobId +
                ' (customer ' +
                custId +
                ', associado ' +
                (info.memberNome || '?') +
                ', status Asaas=' +
                String(delRes.json.status || '?') +
                ')',
            )
          } else {
            errosTick.push(
              cobId + ': falha ao cancelar (' + JSON.stringify(delRes && delRes.json) + ')',
            )
            console.error(TAG + ' Asaas recusou cancelamento de ' + cobId, delRes && delRes.json)
          }
        } catch (delErr) {
          errosTick.push(cobId + ': erro de rede ao cancelar (' + String(delErr) + ')')
          console.error(TAG + ' Erro de rede ao cancelar ' + cobId + ':', delErr)
        }
      }
    }

    // ---- 5. Trilha em system_notifications — SOMENTE se algo foi cancelado ----
    if (cancelados > 0) {
      try {
        const mensagem =
          'Limpeza de boletos duplicados (competência ' +
          mesFormatado +
          '): ' +
          cancelados +
          ' boleto(s) duplicado(s) cancelado(s) no Asaas (criados ~01:09; id válido do lote 01:55 preservado).' +
          (errosTick.length > 0
            ? ' ' + errosTick.length + ' cancelamento(s) com erro (não re-tentados aqui).'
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
          concluido: true,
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
      if (errosTick.length > 0) {
        // Erros na 1ª passada: NÃO marcar concluído — próximo tick re-tenta
        // (a trilha só existe/é conclusiva quando algo foi cancelado sem erro).
        return
      }
    }

    console.log(
      TAG +
        ' Tick finalizado (' +
        mesFormatado +
        '): ' +
        cancelados +
        ' cancelado(s), ' +
        errosTick.length +
        ' erro(s).',
    )
  } finally {
    // LIBERA a flag em TODAS as saídas (return precoces, erros, conclusão).
    globalThis.__asaasDedupOneshotRunning = false
  }
})

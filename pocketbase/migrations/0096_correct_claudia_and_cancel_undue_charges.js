// pocketbase/migrations/0096_correct_claudia_and_cancel_undue_charges.js
// Correção do caso Claudia de Britto Gonzales (CPF 02288930896) e cancelamento das cobranças indevidas no Asaas
// Fato confirmado: Pagou boleto Asaas de R$ 318,00 em 07/10/2026 (pay_vcxkh37lw2k5vx7a) cobrindo 08/2026, 09/2026 e 10/2026.
// Cobranças no Asaas a cancelar:
// - pay_wx6avkrtxmuqqiyi (agrupada da Claudia cobrando 09/2026 indevidamente)
// - pay_1vg2k3dsecp4hok1 (agrupada de Wanderson Dias de Freitas, cujo lançamento local já foi excluído na 0087)
// - pay_usg54la4a0o9icyu (agrupada de Elinete Correia dos Passos, cujo lançamento local já foi excluído na 0087)

migrate(
  (app) => {
    console.log('[Migration 0096] Iniciando correção de Claudia Gonzales e cancelamentos Asaas...')

    const claudiaCpf = '02288930896'
    let claudiaMember = null
    try {
      claudiaMember = app.findFirstRecordByData('members', 'cpf', claudiaCpf)
    } catch (e) {
      console.warn('[Migration 0096] Claudia de Britto Gonzales não encontrada pelo CPF:', e)
    }

    const memberId = claudiaMember ? claudiaMember.id : ''
    const memberNome = claudiaMember
      ? claudiaMember.getString('nome')
      : 'CLAUDIA DE BRITTO GONZALEZ'
    const memberValor = claudiaMember ? claudiaMember.getFloat('valormensal') || 105.0 : 105.0

    const paymentsCol = app.findCollectionByNameOrId('payments')

    // 1. Criar lançamento 08/2026 da Claudia (se ainda não existir) com status pago
    // Rateio: R$ 318,00 = 08/2026 R$ 105,00 + 09/2026 R$ 105,00 + 10/2026 R$ 105,00 + juros/multa R$ 3,00
    const obsRateio =
      'Pagamento Asaas R$ 318,00 em 07/10/2026 (pay_vcxkh37lw2k5vx7a) — rateio: 08/2026 R$ 105,00; 09/2026 R$ 105,00; 10/2026 R$ 105,00; juros/multa R$ 3,00'

    let p08 = null
    try {
      const p08List = app.findRecordsByFilter(
        'payments',
        "(member = '" + memberId + "' || cpf = '" + claudiaCpf + "') && mes_referencia ~ '2026-08'",
        '-created',
        1,
        0,
      )
      if (p08List && p08List.length > 0) {
        p08 = p08List[0]
      }
    } catch (_) {}

    if (!p08) {
      p08 = new Record(paymentsCol)
      if (memberId) p08.set('member', memberId)
      p08.set('cpf', claudiaCpf)
      p08.set('nome', memberNome)
      p08.set('mes_referencia', '2026-08-01 00:00:00.000Z')
      p08.set('valor', memberValor)
      p08.set('desconto', 0)
      p08.set('status', 'pago')
      p08.set('forma_cobranca', 'boleto')
      p08.set('origem', 'asaas')
      p08.set('data_pagamento', '2026-10-07 00:00:00.000Z')
      p08.set('asaas_payment_id', 'pay_vcxkh37lw2k5vx7a')
      p08.set('asaas_customer_id', 'cus_000053130521')
      p08.set('juros_multa', 0)
      p08.set('valor_total_pago', memberValor)
      p08.set('observacao', obsRateio)
      app.save(p08)
      console.log('[Migration 0096] Lançamento 08/2026 criado e quitado para Claudia. ID:', p08.id)
    } else {
      p08.set('status', 'pago')
      p08.set('data_pagamento', '2026-10-07 00:00:00.000Z')
      p08.set('forma_cobranca', 'boleto')
      p08.set('origem', 'asaas')
      p08.set('asaas_payment_id', 'pay_vcxkh37lw2k5vx7a')
      p08.set('observacao', obsRateio)
      app.save(p08)
      console.log('[Migration 0096] Lançamento 08/2026 existente atualizado para pago. ID:', p08.id)
    }

    // 2. Baixar o lançamento 09/2026 da Claudia (estava pendente na agrupada pay_wx6avkrtxmuqqiyi)
    let p09 = null
    try {
      const p09List = app.findRecordsByFilter(
        'payments',
        "(member = '" + memberId + "' || cpf = '" + claudiaCpf + "') && mes_referencia ~ '2026-09'",
        '-created',
        1,
        0,
      )
      if (p09List && p09List.length > 0) {
        p09 = p09List[0]
      }
    } catch (_) {}

    if (p09) {
      p09.set('status', 'pago')
      p09.set('data_pagamento', '2026-10-07 00:00:00.000Z')
      p09.set('forma_cobranca', 'boleto')
      p09.set('origem', 'asaas')
      p09.set('asaas_payment_id', 'pay_vcxkh37lw2k5vx7a')
      p09.set('asaas_customer_id', 'cus_000053130521')
      p09.set(
        'asaas_canceled_payment_id',
        p09.getString('asaas_grouped_payment_id') || 'pay_wx6avkrtxmuqqiyi',
      )
      p09.set('asaas_grouped_payment_id', '')
      p09.set('valor', memberValor)
      p09.set('juros_multa', 0)
      p09.set('valor_total_pago', memberValor)
      p09.set('observacao', obsRateio)
      app.save(p09)
      console.log('[Migration 0096] Lançamento 09/2026 da Claudia baixado como pago. ID:', p09.id)
    } else {
      p09 = new Record(paymentsCol)
      if (memberId) p09.set('member', memberId)
      p09.set('cpf', claudiaCpf)
      p09.set('nome', memberNome)
      p09.set('mes_referencia', '2026-09-01 00:00:00.000Z')
      p09.set('valor', memberValor)
      p09.set('desconto', 0)
      p09.set('status', 'pago')
      p09.set('forma_cobranca', 'boleto')
      p09.set('origem', 'asaas')
      p09.set('data_pagamento', '2026-10-07 00:00:00.000Z')
      p09.set('asaas_payment_id', 'pay_vcxkh37lw2k5vx7a')
      p09.set('asaas_customer_id', 'cus_000053130521')
      p09.set('juros_multa', 0)
      p09.set('valor_total_pago', memberValor)
      p09.set('observacao', obsRateio)
      app.save(p09)
      console.log('[Migration 0096] Lançamento 09/2026 criado e quitado para Claudia. ID:', p09.id)
    }

    // 3. Confirmar 10/2026 da Claudia como pago, ajustando observação com rateio e juros/multa R$ 3,00
    let p10 = null
    try {
      const p10List = app.findRecordsByFilter(
        'payments',
        "(member = '" + memberId + "' || cpf = '" + claudiaCpf + "') && mes_referencia ~ '2026-10'",
        '-created',
        1,
        0,
      )
      if (p10List && p10List.length > 0) {
        p10 = p10List[0]
      }
    } catch (_) {}

    if (p10) {
      p10.set('status', 'pago')
      p10.set('data_pagamento', '2026-10-07 00:00:00.000Z')
      p10.set('forma_cobranca', 'boleto')
      p10.set('origem', 'asaas')
      p10.set('valor', memberValor)
      p10.set('juros_multa', 3.0)
      p10.set('valor_total_pago', memberValor + 3.0)
      p10.set('asaas_payment_id', 'pay_vcxkh37lw2k5vx7a')
      p10.set('observacao', obsRateio)
      app.save(p10)
      console.log(
        '[Migration 0096] Lançamento 10/2026 da Claudia ajustado com valor principal R$ 105 + juros R$ 3. ID:',
        p10.id,
      )
    }

    // 4. Cancelar cobranças indevidas no Asaas via API:
    // a) pay_wx6avkrtxmuqqiyi (agrupada de Claudia)
    // b) pay_1vg2k3dsecp4hok1 (agrupada de Wanderson)
    // c) pay_usg54la4a0o9icyu (agrupada de Elinete)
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

    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-Migration-0096/1.0',
    }

    const chargesToCancel = [
      { id: 'pay_wx6avkrtxmuqqiyi', desc: 'Claudia Gonzales (agrupada cobrando mês já pago)' },
      { id: 'pay_1vg2k3dsecp4hok1', desc: 'Wanderson Dias de Freitas (agrupada indevida)' },
      { id: 'pay_usg54la4a0o9icyu', desc: 'Elinete Correia dos Passos (agrupada indevida)' },
    ]

    for (let c = 0; c < chargesToCancel.length; c++) {
      const charge = chargesToCancel[c]
      if (!apiKey) {
        console.warn(
          '[Migration 0096] Sem chave de API Asaas, cancelamento de ' +
            charge.id +
            ' não executado por API.',
        )
        continue
      }

      try {
        console.log(
          '[Migration 0096] Verificando cobrança Asaas ' + charge.id + ' (' + charge.desc + ')...',
        )
        const getRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(charge.id),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 12,
        })

        const currentStatus =
          getRes && getRes.json ? String(getRes.json.status || '').toUpperCase() : ''
        console.log('[Migration 0096] Status atual de ' + charge.id + ' no Asaas: ' + currentStatus)

        if (currentStatus === 'RECEIVED' || currentStatus === 'CONFIRMED') {
          console.warn(
            '[Migration 0096] Cobrança ' +
              charge.id +
              ' já está recebida/confirmada. Não será cancelada.',
          )
          continue
        }

        if (currentStatus === 'CANCELED' || currentStatus === 'CANCELLED') {
          console.log('[Migration 0096] Cobrança ' + charge.id + ' já está cancelada no Asaas.')
          continue
        }

        // Enviar DELETE para cancelar
        console.log('[Migration 0096] Enviando DELETE para ' + charge.id + ' no Asaas...')
        const delRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(charge.id),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 15,
        })
        const statusCode = delRes ? delRes.statusCode : 0
        console.log(
          '[Migration 0096] Resposta DELETE Asaas ' + charge.id + ': status ' + statusCode,
        )
      } catch (cancelErr) {
        console.error(
          '[Migration 0096] Erro ao cancelar cobrança ' + charge.id + ' no Asaas:',
          cancelErr,
        )
      }
    }

    console.log('[Migration 0096] Concluída com sucesso!')
  },
  (app) => {
    // Reversão no-op
  },
)

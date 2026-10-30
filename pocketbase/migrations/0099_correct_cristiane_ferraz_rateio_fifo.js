// pocketbase/migrations/0099_correct_cristiane_ferraz_rateio_fifo.js
// Correção do caso Cristiane Santos Nunes Ferraz (CPF 25455622897):
// Pagamento de R$ 214,20 em 20/10/2026 (origem 99, lançamento bwo30dz1d00cd4z)
// = 2 × 105,00 + 4,20 de juros/multa, quitando 09/2026 e 10/2026.
// Foi atribuído inteiro a outubro.
// Rateio FIFO:
// - Corrigir 10/2026 (id bwo30dz1d00cd4z): valor 105,00, juros_multa 4,20, valor_total_pago 109,20, observação do rateio.
// - Quitar 09/2026 (id batrnh61o7jthsf): status 'pago', data_pagamento '2026-10-20 00:00:00.000Z', valor 105,00, juros_multa 0, valor_total_pago 105,00, asaas_canceled_payment_id 'pay_kaz1a4bpcwypijev', asaas_grouped_payment_id '', observação do rateio.
// - Cancelar no Asaas a cobrança agrupada pay_kaz1a4bpcwypijev (DELETE /v3/payments/pay_kaz1a4bpcwypijev).

migrate(
  (app) => {
    console.log('[Migration 0099] Iniciando rateio FIFO de Cristiane Santos Nunes Ferraz...')

    const cpf = '25455622897'
    const obsRateio =
      'Pagamento R$ 214,20 em 20/10/2026 (origem 99) — rateio FIFO: 09/2026 R$ 105,00; 10/2026 R$ 105,00; juros/multa R$ 4,20'

    // 1. Corrigir lançamento de 10/2026 (id bwo30dz1d00cd4z)
    try {
      let p10 = null
      try {
        p10 = app.findRecordById('payments', 'bwo30dz1d00cd4z')
      } catch (errFind) {
        console.warn(
          '[Migration 0099] Não encontrado por ID bwo30dz1d00cd4z, buscando por filtro:',
          errFind,
        )
        const list10 = app.findRecordsByFilter(
          'payments',
          "cpf = '" + cpf + "' && mes_referencia ~ '2026-10'",
          '-created',
          1,
          0,
        )
        if (list10 && list10.length > 0) {
          p10 = list10[0]
        }
      }

      if (p10) {
        p10.set('valor', 105.0)
        p10.set('juros_multa', 4.2)
        p10.set('valor_total_pago', 109.2)
        p10.set('status', 'pago')
        p10.set('data_pagamento', '2026-10-20 00:00:00.000Z')
        const currentObs = p10.getString('observacao') || ''
        p10.set('observacao', currentObs ? currentObs + ' | ' + obsRateio : obsRateio)
        app.save(p10)
        console.log('[Migration 0099] Lançamento 10/2026 corrigido com sucesso. ID:', p10.id)
      } else {
        console.warn('[Migration 0099] Lançamento 10/2026 não encontrado para Cristiane.')
      }
    } catch (e10) {
      console.error('[Migration 0099] Erro ao corrigir 10/2026:', e10)
      throw e10
    }

    // 2. Quitar lançamento de 09/2026 (id batrnh61o7jthsf)
    try {
      let p09 = null
      try {
        p09 = app.findRecordById('payments', 'batrnh61o7jthsf')
      } catch (errFind09) {
        console.warn(
          '[Migration 0099] Não encontrado por ID batrnh61o7jthsf, buscando por filtro:',
          errFind09,
        )
        const list09 = app.findRecordsByFilter(
          'payments',
          "cpf = '" + cpf + "' && mes_referencia ~ '2026-09'",
          '-created',
          1,
          0,
        )
        if (list09 && list09.length > 0) {
          p09 = list09[0]
        }
      }

      if (p09) {
        const prevGrouped = p09.getString('asaas_grouped_payment_id') || 'pay_kaz1a4bpcwypijev'
        p09.set('status', 'pago')
        p09.set('data_pagamento', '2026-10-20 00:00:00.000Z')
        p09.set('valor', 105.0)
        p09.set('juros_multa', 0.0)
        p09.set('valor_total_pago', 105.0)
        p09.set('asaas_canceled_payment_id', prevGrouped)
        p09.set('asaas_grouped_payment_id', '')
        const currentObs09 = p09.getString('observacao') || ''
        p09.set('observacao', currentObs09 ? currentObs09 + ' | ' + obsRateio : obsRateio)
        app.save(p09)
        console.log('[Migration 0099] Lançamento 09/2026 quitado com sucesso. ID:', p09.id)
      } else {
        console.warn('[Migration 0099] Lançamento 09/2026 não encontrado para Cristiane.')
      }
    } catch (e09) {
      console.error('[Migration 0099] Erro ao quitar 09/2026:', e09)
      throw e09
    }

    // 3. Cancelar cobrança agrupada no Asaas via API: pay_kaz1a4bpcwypijev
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
      'User-Agent': 'SACCAMPEC-Migration-0099/1.0',
    }

    const groupedPaymentId = 'pay_kaz1a4bpcwypijev'

    if (!apiKey) {
      console.warn(
        '[Migration 0099] Sem chave de API Asaas, cancelamento de ' +
          groupedPaymentId +
          ' não executado por API.',
      )
    } else {
      try {
        console.log('[Migration 0099] Verificando cobrança Asaas ' + groupedPaymentId + '...')
        const getRes = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(groupedPaymentId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 12,
        })

        const currentStatus =
          getRes && getRes.json ? String(getRes.json.status || '').toUpperCase() : ''
        console.log(
          '[Migration 0099] Status atual de ' + groupedPaymentId + ' no Asaas: ' + currentStatus,
        )

        if (currentStatus === 'RECEIVED' || currentStatus === 'CONFIRMED') {
          console.warn(
            '[Migration 0099] Cobrança ' +
              groupedPaymentId +
              ' já está recebida/confirmada. Não será cancelada.',
          )
        } else if (currentStatus === 'CANCELED' || currentStatus === 'CANCELLED') {
          console.log(
            '[Migration 0099] Cobrança ' + groupedPaymentId + ' já está cancelada no Asaas.',
          )
        } else {
          // Enviar DELETE para cancelar
          console.log('[Migration 0099] Enviando DELETE para ' + groupedPaymentId + ' no Asaas...')
          const delRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(groupedPaymentId),
            method: 'DELETE',
            headers: asaasHeaders,
            timeout: 15,
          })
          const statusCode = delRes ? delRes.statusCode : 0
          console.log(
            '[Migration 0099] Resposta DELETE Asaas ' + groupedPaymentId + ': status ' + statusCode,
          )
        }
      } catch (cancelErr) {
        console.error(
          '[Migration 0099] Erro ao cancelar cobrança ' + groupedPaymentId + ' no Asaas:',
          cancelErr,
        )
      }
    }

    console.log('[Migration 0099] Concluída com sucesso!')
  },
  (app) => {
    // Reversão no-op
  },
)

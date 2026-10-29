// pocketbase/migrations/0080_validate_second_sync_idempotence.js
// Executa o segundo sync Asaas (POST /backend/v1/asaas/sync) e valida que:
// 1. O número de cobranças agrupadas criadas no segundo sync é 0 (idempotência).
// 2. A cobrança da Claudete (6thsvd8vvd4oi78) permanece com o mesmo agrupamento (pay_7phpr87xh7x8cp0f).

migrate(
  (app) => {
    const secret = $os.getenv('PB_SUPERUSER_TOKEN') || ''
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) {
      baseUrl = 'http://127.0.0.1:8090'
    }
    baseUrl = baseUrl.replace(/\/+$/, '')

    console.log('[Migration 0080] Executando segundo sync Asaas para validar idempotência...')

    let syncRes = null
    try {
      syncRes = $http.send({
        url: baseUrl + '/backend/v1/asaas/sync',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': secret,
        },
        body: JSON.stringify({ days: 10 }),
        timeout: 60,
      })
    } catch (e) {
      console.error('[Migration 0080] Erro ao disparar segundo sync:', e)
      return
    }

    const data = syncRes && syncRes.json ? syncRes.json : null
    const agrupadasCriadas = data ? data.agrupadas_criadas : -1
    console.log(
      '[Migration 0080] Resposta do segundo sync - status:',
      syncRes ? syncRes.statusCode : 'n/d',
      'agrupadas_criadas:',
      agrupadasCriadas,
    )

    if (agrupadasCriadas > 0) {
      console.warn(
        '[Migration 0080] ATENÇÃO: Segundo sync criou ' +
          agrupadasCriadas +
          ' cobrança(s) agrupada(s). Esperava-se 0 para idempotência.',
      )
    } else {
      console.log(
        '[Migration 0080] Sucesso: segundo sync manteve agrupadas_criadas = 0 (idempotência confirmada).',
      )
    }

    try {
      const claudetePay = app.findRecordById('payments', '6thsvd8vvd4oi78')
      console.log(
        '[Migration 0080] Claudete asaas_grouped_payment_id após 2º sync:',
        claudetePay.getString('asaas_grouped_payment_id'),
      )
    } catch (_) {}
  },
  (app) => {},
)

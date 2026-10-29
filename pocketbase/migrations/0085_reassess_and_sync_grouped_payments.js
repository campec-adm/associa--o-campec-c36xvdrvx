// pocketbase/migrations/0085_reassess_and_sync_grouped_payments.js
// Executa o sync completo no Asaas para:
// 1. Reavaliar agrupadas existentes: se o associado tiver a competência 10/2026 em aberto,
//    a agrupada antiga é cancelada no Asaas e reemitida somando atrasos + mês corrente.
// 2. Se a competência do mês corrente já foi quitada, mantém a agrupada como está.
// 3. Verifica a idempotência em um segundo sync imediato.

migrate(
  (app) => {
    const secret = $os.getenv('PB_SUPERUSER_TOKEN') || ''
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) {
      baseUrl = 'http://127.0.0.1:8090'
    }
    baseUrl = baseUrl.replace(/\/+$/, '')

    console.log(
      '[Migration 0085] Disparando 1º sync com a nova regra de agrupamento (atrasos + mês corrente)...',
    )

    let sync1Res = null
    try {
      sync1Res = $http.send({
        url: baseUrl + '/backend/v1/asaas/sync',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': secret,
        },
        body: JSON.stringify({ days: 10 }),
        timeout: 90,
      })
    } catch (e) {
      console.error('[Migration 0085] Erro ao disparar 1º sync:', e)
    }

    if (sync1Res) {
      console.log('[Migration 0085] Resultado do 1º sync - status:', sync1Res.statusCode)
      if (sync1Res.json) {
        console.log(
          '[Migration 0085] 1º sync detalhes: agrupadas_criadas:',
          sync1Res.json.agrupadas_criadas,
          'boletos_antigos_cancelados:',
          sync1Res.json.boletos_antigos_cancelados,
        )
      }
    }

    console.log('[Migration 0085] Disparando 2º sync imediato para testar idempotência...')
    let sync2Res = null
    try {
      sync2Res = $http.send({
        url: baseUrl + '/backend/v1/asaas/sync',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': secret,
        },
        body: JSON.stringify({ days: 10 }),
        timeout: 90,
      })
    } catch (e2) {
      console.error('[Migration 0085] Erro ao disparar 2º sync:', e2)
    }

    if (sync2Res) {
      console.log('[Migration 0085] Resultado do 2º sync - status:', sync2Res.statusCode)
      if (sync2Res.json) {
        console.log(
          '[Migration 0085] 2º sync detalhes: agrupadas_criadas:',
          sync2Res.json.agrupadas_criadas,
          'boletos_antigos_cancelados:',
          sync2Res.json.boletos_antigos_cancelados,
        )
      }
    }
  },
  (app) => {},
)

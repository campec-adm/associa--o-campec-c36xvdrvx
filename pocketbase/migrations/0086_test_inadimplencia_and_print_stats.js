// pocketbase/migrations/0086_test_inadimplencia_and_print_stats.js
// Testa o endpoint GET /backend/v1/inadimplencia/stats e imprime os números finais no log

migrate(
  (app) => {
    const secret = $os.getenv('PB_SUPERUSER_TOKEN') || ''
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) {
      baseUrl = 'http://127.0.0.1:8090'
    }
    baseUrl = baseUrl.replace(/\/+$/, '')

    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/backend/v1/inadimplencia/stats',
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': secret,
        },
        timeout: 30,
      })
    } catch (e) {
      console.error('[Migration 0086] Erro ao consultar /inadimplencia/stats:', e)
      return
    }

    if (res && res.json) {
      console.log(
        '[Migration 0086] STATS INADIMPLÊNCIA: total=' +
          res.json.total_inadimplentes +
          ', boleto=' +
          (res.json.por_forma_pagamento ? res.json.por_forma_pagamento.boleto.count : 'n/d') +
          ', holerite=' +
          (res.json.por_forma_pagamento ? res.json.por_forma_pagamento.holerite.count : 'n/d') +
          ', debito=' +
          (res.json.por_forma_pagamento ? res.json.por_forma_pagamento.debito.count : 'n/d') +
          ', grupo_1=' +
          (res.json.por_quantidade ? res.json.por_quantidade.grupo_1.count : 'n/d') +
          ', grupo_2=' +
          (res.json.por_quantidade ? res.json.por_quantidade.grupo_2.count : 'n/d') +
          ', grupo_3_plus=' +
          (res.json.por_quantidade ? res.json.por_quantidade.grupo_3_plus.count : 'n/d'),
      )
    } else {
      console.log('[Migration 0086] Resposta sem JSON, status:', res ? res.statusCode : 'n/d')
    }
  },
  (app) => {},
)

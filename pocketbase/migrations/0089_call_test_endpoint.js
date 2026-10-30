// pocketbase/migrations/0089_call_test_endpoint.js
migrate(
  (app) => {
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) baseUrl = 'http://127.0.0.1:8090'
    baseUrl = baseUrl.replace(/\/+$/, '')

    try {
      const res = $http.send({
        url: baseUrl + '/backend/v1/test/check-wanderson-elinete',
        method: 'GET',
        timeout: 20,
      })
      console.log(
        '[Migration 0089] CHECK RESULTS: status=' + (res ? res.statusCode : 0),
        'body=' + JSON.stringify(res ? res.json || res.body : null),
      )
    } catch (e) {
      console.error('[Migration 0089] Erro ao chamar endpoint de teste:', e)
    }
  },
  (app) => {},
)

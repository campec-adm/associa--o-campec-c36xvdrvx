// pocketbase/migrations/0090_trigger_log.js
migrate(
  (app) => {
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) baseUrl = 'http://127.0.0.1:8090'
    baseUrl = baseUrl.replace(/\/+$/, '')

    try {
      $http.send({
        url: baseUrl + '/backend/v1/test/check-wanderson-elinete',
        method: 'GET',
        timeout: 20,
      })
    } catch (_) {}
  },
  (app) => {},
)

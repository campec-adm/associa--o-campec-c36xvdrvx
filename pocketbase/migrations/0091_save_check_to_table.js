// pocketbase/migrations/0091_save_check_to_table.js
migrate(
  (app) => {
    let baseUrl = $os.getenv('PB_INSTANCE_URL') || ''
    if (!baseUrl) baseUrl = 'http://127.0.0.1:8090'
    baseUrl = baseUrl.replace(/\/+$/, '')

    let resJson = null
    try {
      const res = $http.send({
        url: baseUrl + '/backend/v1/test/check-wanderson-elinete',
        method: 'GET',
        timeout: 20,
      })
      if (res && res.json) {
        resJson = res.json
      } else if (res && res.body) {
        resJson = JSON.parse(res.body)
      }
    } catch (_) {}

    if (resJson) {
      const wandersonMem = app.findFirstRecordByData('members', 'cpf', '11412759889')
      if (wandersonMem) {
        wandersonMem.set('compl', ('CHECK: ' + JSON.stringify(resJson)).substring(0, 250))
        app.save(wandersonMem)
      }
    }
  },
  (app) => {},
)

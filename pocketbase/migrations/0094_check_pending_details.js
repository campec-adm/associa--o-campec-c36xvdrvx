// pocketbase/migrations/0094_check_pending_details.js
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
        const wPnd =
          (resJson.wanderson_cust_pending_payments &&
            resJson.wanderson_cust_pending_payments.data) ||
          []
        const ePnd =
          (resJson.elinete_cust_pending_payments && resJson.elinete_cust_pending_payments.data) ||
          []
        const wItem = wPnd[0] || {}
        const eItem = ePnd[0] || {}

        const details =
          'W: id=' +
          wItem.id +
          ', del=' +
          wItem.deleted +
          ', st=' +
          wItem.status +
          ', desc=' +
          wItem.description +
          ' | E: id=' +
          eItem.id +
          ', del=' +
          eItem.deleted +
          ', st=' +
          eItem.status +
          ', desc=' +
          eItem.description

        wandersonMem.set('compl', details.substring(0, 250))
        app.save(wandersonMem)
      }
    }
  },
  (app) => {},
)

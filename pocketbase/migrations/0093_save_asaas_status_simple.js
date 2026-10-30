// pocketbase/migrations/0093_save_asaas_status_simple.js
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
      const elineteMem = app.findFirstRecordByData('members', 'cpf', '09233374823')
      if (elineteMem) {
        const wBody = (resJson.wanderson_grouped && resJson.wanderson_grouped.body) || {}
        const eBody = (resJson.elinete_grouped && resJson.elinete_grouped.body) || {}
        const wPnd =
          (resJson.wanderson_cust_pending_payments &&
            resJson.wanderson_cust_pending_payments.data) ||
          []
        const ePnd =
          (resJson.elinete_cust_pending_payments && resJson.elinete_cust_pending_payments.data) ||
          []

        const simple =
          'W_grp: status=' +
          wBody.status +
          ', deleted=' +
          wBody.deleted +
          ' | E_grp: status=' +
          eBody.status +
          ', deleted=' +
          eBody.deleted +
          ' | W_pend_count=' +
          wPnd.length +
          ' | E_pend_count=' +
          ePnd.length

        elineteMem.set('compl', simple)
        app.save(elineteMem)
      }
    }
  },
  (app) => {},
)

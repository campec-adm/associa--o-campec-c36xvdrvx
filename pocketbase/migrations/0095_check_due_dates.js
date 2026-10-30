// pocketbase/migrations/0095_check_due_dates.js
migrate(
  (app) => {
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
      'User-Agent': 'SACCAMPEC-Verification-0095/1.0',
    }

    const testIds = ['pay_yssjk49n6yejm49k', 'pay_57zstxsthy8v3nt3']
    const out = []
    for (let i = 0; i < testIds.length; i++) {
      const pId = testIds[i]
      try {
        const res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(pId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 10,
        })
        const b = res ? res.json || JSON.parse(res.body || '{}') : {}
        out.push(
          pId +
            ': dueDate=' +
            b.dueDate +
            ', val=' +
            b.value +
            ', desc=' +
            b.description +
            ', extRef=' +
            b.externalReference,
        )
      } catch (e) {
        out.push(pId + ': err=' + String(e))
      }
    }

    const wandersonMem = app.findFirstRecordByData('members', 'cpf', '11412759889')
    if (wandersonMem) {
      wandersonMem.set('compl', out.join(' | ').substring(0, 250))
      app.save(wandersonMem)
    }
  },
  (app) => {},
)

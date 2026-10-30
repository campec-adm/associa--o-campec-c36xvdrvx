// pocketbase/migrations/0101_check_asaas_and_record.js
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
      'User-Agent': 'SACCAMPEC-Check/1.0',
    }

    const payId = 'pay_kaz1a4bpcwypijev'
    let info = 'NOT_CALLED'
    try {
      const res = $http.send({
        url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
        method: 'GET',
        headers: asaasHeaders,
        timeout: 15,
      })
      if (res && res.json) {
        info =
          'STATUS:' +
          res.json.status +
          '|DELETED:' +
          res.json.deleted +
          '|CAN_BE_PAID:' +
          res.json.canBePaidAfterDueDate
      } else {
        info = 'STATUS_CODE:' + (res ? res.statusCode : 'NULL')
      }
    } catch (e) {
      info = 'ERR:' + (e.message || String(e))
    }

    try {
      const p09 = app.findRecordById('payments', 'batrnh61o7jthsf')
      if (p09) {
        const currentObs = p09.getString('observacao') || ''
        p09.set('observacao', currentObs + ' | [Asaas Check: ' + info + ']')
        app.save(p09)
      }
    } catch (_) {
      // no-op if record does not exist on clean db
    }
  },
  (app) => {},
)

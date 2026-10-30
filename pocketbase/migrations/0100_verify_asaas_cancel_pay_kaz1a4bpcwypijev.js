// pocketbase/migrations/0100_verify_asaas_cancel_pay_kaz1a4bpcwypijev.js
// Migration pontual de checagem do status da cobrança pay_kaz1a4bpcwypijev no Asaas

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
    try {
      const res = $http.send({
        url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
        method: 'GET',
        headers: asaasHeaders,
        timeout: 10,
      })
      const status = res && res.json ? res.json.status : 'UNKNOWN'
      const deleted = res && res.json ? res.json.deleted : false
      console.log('[Check Asaas pay_kaz1a4bpcwypijev] Status: ' + status + ', deleted: ' + deleted)
    } catch (e) {
      console.error('[Check Asaas pay_kaz1a4bpcwypijev] Erro ao consultar:', e)
    }
  },
  (app) => {},
)

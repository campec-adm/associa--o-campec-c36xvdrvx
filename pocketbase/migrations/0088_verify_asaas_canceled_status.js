// pocketbase/migrations/0088_verify_asaas_canceled_status.js
// Verifica o status final no Asaas das cobranças canceladas pela migration 0087:
// pay_1vg2k3dsecp4hok1 (Wanderson) e pay_usg54la4a0o9icyu (Elinete)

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
      'User-Agent': 'SACCAMPEC-Verification-0088/1.0',
    }

    const testIds = ['pay_1vg2k3dsecp4hok1', 'pay_usg54la4a0o9icyu']
    for (let i = 0; i < testIds.length; i++) {
      const pId = testIds[i]
      try {
        const res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(pId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 10,
        })
        const sc = res ? res.statusCode : 0
        let statusStr = ''
        let deleted = false
        if (res && res.json) {
          statusStr = res.json.status || ''
          deleted = Boolean(res.json.deleted)
        } else if (res && res.body) {
          try {
            const parsed = JSON.parse(res.body)
            statusStr = parsed.status || ''
            deleted = Boolean(parsed.deleted)
          } catch (_) {}
        }
        console.log(
          '[Migration 0088] Asaas payment ' +
            pId +
            ': HTTP ' +
            sc +
            ', status=' +
            statusStr +
            ', deleted=' +
            deleted,
        )
      } catch (err) {
        console.warn('[Migration 0088] Erro ao consultar Asaas ' + pId + ':', err)
      }
    }
  },
  (app) => {},
)

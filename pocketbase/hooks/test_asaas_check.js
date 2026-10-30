// pocketbase/hooks/test_asaas_check.js
// Endpoint temporário para verificar cancelamento Asaas e inadimplência
routerAdd('GET', '/backend/v1/test/check-wanderson-elinete', (e) => {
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
    'User-Agent': 'SACCAMPEC-Verification/1.0',
  }

  const results = {}

  // 1. Checar Asaas
  const asaasIds = {
    wanderson_grouped: 'pay_1vg2k3dsecp4hok1',
    elinete_grouped: 'pay_usg54la4a0o9icyu',
  }

  for (const [key, id] of Object.entries(asaasIds)) {
    try {
      const res = $http.send({
        url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(id),
        method: 'GET',
        headers: asaasHeaders,
        timeout: 10,
      })
      results[key] = {
        statusCode: res ? res.statusCode : 0,
        body: res ? res.json || res.body : null,
      }
    } catch (err) {
      results[key] = { error: String(err) }
    }
  }

  // 1.1 Consultar se existe qualquer cobrança pendente/aberta no Asaas para os dois clientes
  const customerIds = {
    wanderson_cust: 'cus_000203380113',
    elinete_cust: 'cus_000203765556',
  }
  for (const [key, custId] of Object.entries(customerIds)) {
    try {
      const res = $http.send({
        url:
          asaasBaseUrl + '/v3/payments?customer=' + encodeURIComponent(custId) + '&status=PENDING',
        method: 'GET',
        headers: asaasHeaders,
        timeout: 10,
      })
      results[key + '_pending_payments'] = {
        statusCode: res ? res.statusCode : 0,
        data: res && res.json ? res.json.data : null,
      }
    } catch (err) {
      results[key + '_pending_payments'] = { error: String(err) }
    }
  }

  // 2. Checar pagamentos locais
  const localPayments = $app.findRecordsByFilter(
    'payments',
    "cpf = '11412759889' || cpf = '09233374823'",
    '-created',
    20,
    0,
  )
  results.localPayments = localPayments.map((p) => ({
    id: p.id,
    cpf: p.getString('cpf'),
    nome: p.getString('nome'),
    mes_referencia: p.getString('mes_referencia'),
    status: p.getString('status'),
    valor: p.getFloat('valor'),
    asaas_grouped_payment_id: p.getString('asaas_grouped_payment_id'),
    asaas_payment_id: p.getString('asaas_payment_id'),
  }))

  console.log('[Check Result Output]', JSON.stringify(results))
  return e.json(200, results)
})

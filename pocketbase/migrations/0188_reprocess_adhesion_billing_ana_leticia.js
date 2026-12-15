// pocketbase/migrations/0188_reprocess_adhesion_billing_ana_leticia.js
//
// Reprocessa a cobrança de adesão da Ana Letícia (member 4nn3xyzx3i3y5rn).
// Contexto: adesão aprovada em 15/12/2026 (2ª aprovação 17:20:08), mas a chamada
// a /backend/v1/adhesions/process-adhesion-billing falhou silenciosamente
// (rajada de 429 às 17:21). Nenhum lançamento em payments foi criado.
//
// O endpoint é idempotente: verifica lançamento existente com asaas_payment_id
// antes de criar, portanto reexecutá-lo nunca duplica o boleto.
migrate(
  (app) => {
    const baseUrl = ($os.getenv('PB_INSTANCE_URL') || 'http://127.0.0.1:8090').replace(/\/+$/, '')
    const token = $os.getenv('PB_SUPERUSER_TOKEN') || ''

    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/backend/v1/adhesions/process-adhesion-billing?member_id=4nn3xyzx3i3y5rn',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token,
        },
        body: JSON.stringify({ member_id: '4nn3xyzx3i3y5rn' }),
        timeout: 60,
      })
      console.log(
        '[Migration 0188] process-adhesion-billing Ana Letícia: status=' +
          (res ? res.statusCode : 0) +
          ' body=' +
          JSON.stringify(res ? res.json || res.body : null),
      )
    } catch (e) {
      // Timeout da chamada externa ao Asaas não deve travar o apply:
      // o resultado real é provado pela verificação de payments abaixo.
      console.error('[Migration 0188] Erro/timeout ao chamar process-adhesion-billing:', e)
    }

    // Confere o estado local gravado (prova em runtime nos logs)
    try {
      // Idempotência: re-executar a migration NÃO recria boleto (o endpoint
      // verifica lançamento com asaas_payment_id antes de criar).
      const lista = $app.findRecordsByFilter(
        'payments',
        "member = '4nn3xyzx3i3y5rn'",
        '-created',
        5,
        0,
      )
      console.log(
        '[Migration 0188] payments de Ana Letícia: ' +
          lista.length +
          ' registro(s): ' +
          lista
            .map(function (p) {
              return (
                p.id +
                ' comp=' +
                p.getString('mes_referencia') +
                ' asaas=' +
                p.getString('asaas_payment_id') +
                ' valor=' +
                p.getFloat('valor') +
                ' status=' +
                p.getString('status')
              )
            })
            .join(' | '),
      )
    } catch (vErr) {
      console.error('[Migration 0188] Erro ao verificar payments:', vErr)
    }
  },
  (app) => {},
)

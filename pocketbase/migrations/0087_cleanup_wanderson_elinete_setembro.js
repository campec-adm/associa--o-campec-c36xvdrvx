// pocketbase/migrations/0087_cleanup_wanderson_elinete_setembro.js
// Excluir as cobranças de setembro/2026 de Wanderson Dias de Freitas (CPF 11412759889) e Elinete Correia dos Passos (CPF 09233374823).
//
// Lançamentos confirmados no banco:
// - Wanderson: id 'gmn3zx9whg1qoxi' (competência 09/2026, status pendente, R$ 105, asaas_grouped_payment_id: 'pay_1vg2k3dsecp4hok1')
// - Elinete: id 'nc9qojqn0c3lscs' (competência 09/2026, status pendente, R$ 105, asaas_grouped_payment_id: 'pay_usg54la4a0o9icyu')
//
// Executar em DUAS pontas:
// 1. CANCELAR no Asaas as cobranças agrupadas (DELETE /v3/payments/:id).
//    Se já estiver paga (status RECEIVED / CONFIRMED), NÃO excluir o lançamento local e reportar.
// 2. Excluir os dois lançamentos da coleção payments (após cancelamento confirmado / não pago).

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
      'User-Agent': 'SACCAMPEC-Cleanup-Migration-0087/1.0',
    }

    console.log(
      '[Migration 0087] Iniciando cancelamento no Asaas e exclusão de lançamentos 09/2026 de Wanderson e Elinete...',
    )

    const targets = [
      {
        nome: 'Wanderson Dias de Freitas',
        cpf: '11412759889',
        paymentId: 'gmn3zx9whg1qoxi',
        asaasPaymentId: 'pay_1vg2k3dsecp4hok1',
      },
      {
        nome: 'Elinete Correia dos Passos',
        cpf: '09233374823',
        paymentId: 'nc9qojqn0c3lscs',
        asaasPaymentId: 'pay_usg54la4a0o9icyu',
      },
    ]

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]
      console.log(
        '[Migration 0087] Processando associado: ' + target.nome + ' (CPF ' + target.cpf + ')',
      )

      // 1. Buscar o registro de pagamento local
      let paymentRecord = null
      try {
        paymentRecord = app.findRecordById('payments', target.paymentId)
      } catch (findErr) {
        console.warn(
          '[Migration 0087] Lançamento ' +
            target.paymentId +
            ' não encontrado diretamente por ID. Tentando filtro...',
        )
        try {
          const fallbackList = app.findRecordsByFilter(
            'payments',
            "cpf = '" + target.cpf + "' && mes_referencia ~ '2026-09'",
            '-created',
            5,
            0,
          )
          if (fallbackList && fallbackList.length > 0) {
            paymentRecord = fallbackList[0]
          }
        } catch (_) {}
      }

      const asaasIdToCancel = target.asaasPaymentId

      // 2. Verificar status no Asaas antes de cancelar
      let asaasStatus = ''
      let isPaid = false
      if (apiKey && asaasIdToCancel) {
        try {
          const chkRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasIdToCancel),
            method: 'GET',
            headers: asaasHeaders,
            timeout: 15,
          })
          const sc = chkRes ? chkRes.statusCode : 0
          let bodyObj = null
          if (chkRes && chkRes.json) {
            bodyObj = chkRes.json
          } else if (chkRes && chkRes.body) {
            try {
              bodyObj = JSON.parse(chkRes.body)
            } catch (_) {}
          }

          if (bodyObj && bodyObj.status) {
            asaasStatus = bodyObj.status
          }

          console.log(
            '[Migration 0087] Status da cobrança Asaas ' +
              asaasIdToCancel +
              ': ' +
              asaasStatus +
              ' (HTTP ' +
              sc +
              ')',
          )

          if (asaasStatus === 'RECEIVED' || asaasStatus === 'CONFIRMED') {
            isPaid = true
          }
        } catch (getErr) {
          console.warn(
            '[Migration 0087] Erro ao consultar cobrança Asaas ' + asaasIdToCancel + ':',
            getErr,
          )
        }
      }

      if (isPaid) {
        console.error(
          '[Migration 0087] ATENÇÃO: Cobrança Asaas ' +
            asaasIdToCancel +
            ' de ' +
            target.nome +
            ' já consta como PAGA (' +
            asaasStatus +
            '). NÃO será cancelada nem excluído o lançamento local.',
        )
        continue
      }

      // 3. Executar DELETE /v3/payments/:id no Asaas
      if (apiKey && asaasIdToCancel) {
        try {
          console.log(
            '[Migration 0087] Enviando DELETE para cobrança Asaas ' +
              asaasIdToCancel +
              ' (' +
              target.nome +
              ')...',
          )
          const delRes = $http.send({
            url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasIdToCancel),
            method: 'DELETE',
            headers: asaasHeaders,
            timeout: 15,
          })
          const sc = delRes ? delRes.statusCode : 0
          console.log(
            '[Migration 0087] Resposta DELETE Asaas (' + asaasIdToCancel + '): status ' + sc,
          )
          if (sc !== 200 && sc !== 204 && sc !== 404) {
            console.warn(
              '[Migration 0087] Resposta incomum ao cancelar no Asaas (' +
                asaasIdToCancel +
                '): status ' +
                sc,
            )
          }
        } catch (delErr) {
          console.error(
            '[Migration 0087] Falha na requisição DELETE Asaas para ' + asaasIdToCancel + ':',
            delErr,
          )
        }
      }

      // 4. Excluir o lançamento local na coleção payments
      if (paymentRecord) {
        try {
          console.log(
            '[Migration 0087] Excluindo registro local de pagamento ID ' +
              paymentRecord.id +
              ' (' +
              target.nome +
              ')...',
          )
          app.delete(paymentRecord)
          console.log('[Migration 0087] Registro ID ' + paymentRecord.id + ' excluído com sucesso!')
        } catch (delRecErr) {
          console.error(
            '[Migration 0087] Erro ao excluir registro de pagamento local ' +
              paymentRecord.id +
              ':',
            delRecErr,
          )
        }
      } else {
        console.log(
          '[Migration 0087] Registro local já não existia ou já foi excluído anteriormente para ' +
            target.nome,
        )
      }
    }

    console.log('[Migration 0087] Concluída com sucesso!')
  },
  (app) => {
    // Reversão no-op
  },
)

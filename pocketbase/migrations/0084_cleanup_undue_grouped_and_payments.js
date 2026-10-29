// pocketbase/migrations/0084_cleanup_undue_grouped_and_payments.js
// FRENTE 2 — LIMPEZA DOS BOLETOS INDEVIDOS:
// A automação mensal de 27/10 gerou a competência 09/2026 para associados que aderiram em OUTUBRO,
// e o agrupamento emitiu boletos por ela.
// Para estes 6 CPFs:
// - Claudete Novaes de Oliveira: 93198914515
// - Maria do Socorro: 06359456818
// - Vivian: 88969371591
// - Irani: 74635565491
// - Roseli: 10541386808
// - Patrícia: 11132301858
//
// Ações executadas:
// 1. Localizar para cada um deles as cobranças no Asaas vinculadas aos lançamentos 09/2026 (asaas_grouped_payment_id e asaas_payment_id)
// 2. CANCELAR no Asaas as cobranças agrupadas e boletos vinculados em aberto (DELETE /v3/payments/:id)
// 3. EXCLUIR do sistema (app.delete) os lançamentos 09/2026 espúrios.
// 4. Associados com adesão em SETEMBRO (ex: Wanderson 28/09, Elinete 30/09) são PRESERVADOS intactos.
// Idempotente: se o lançamento já foi excluído ou o boleto cancelado, não falha.

migrate(
  (app) => {
    const targetCpfs = [
      '93198914515',
      '06359456818',
      '88969371591',
      '74635565491',
      '10541386808',
      '11132301858',
    ]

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
      'User-Agent': 'SACCAMPEC-Cleanup-Migration-0084/1.0',
    }

    console.log(
      '[Migration 0084] Iniciando limpeza de cobranças e lançamentos indevidos 09/2026 para os 6 associados...',
    )

    let totalBoletosAsaasCancelados = 0
    let totalLancamentosExcluidos = 0

    for (let i = 0; i < targetCpfs.length; i++) {
      const cpf = targetCpfs[i]

      // Buscar membro pelo CPF
      let member = null
      try {
        const memList = app.findRecordsByFilter('members', "cpf = '" + cpf + "'", '-created', 1, 0)
        if (memList && memList.length > 0) {
          member = memList[0]
        }
      } catch (mErr) {
        console.warn('[Migration 0084] Erro ao buscar membro CPF ' + cpf + ':', mErr)
      }

      const memberNome = member ? member.getString('nome') : 'CPF ' + cpf
      console.log('[Migration 0084] Processando associado: ' + memberNome + ' (CPF ' + cpf + ')')

      // Buscar lançamentos 09/2026 deste CPF
      let payments09 = []
      try {
        payments09 = app.findRecordsByFilter(
          'payments',
          "cpf = '" + cpf + "' && mes_referencia ~ '2026-09'",
          '-created',
          20,
          0,
        )
      } catch (pErr) {
        console.warn('[Migration 0084] Erro ao buscar pagamentos 09/2026:', pErr)
      }

      console.log(
        '[Migration 0084] Lançamentos 09/2026 encontrados para ' + cpf + ': ' + payments09.length,
      )

      const asaasIdsToCancel = []

      for (let j = 0; j < payments09.length; j++) {
        const pRec = payments09[j]
        const groupedId = pRec.getString('asaas_grouped_payment_id')
        const singleId = pRec.getString('asaas_payment_id')

        if (groupedId && asaasIdsToCancel.indexOf(groupedId) === -1) {
          asaasIdsToCancel.push(groupedId)
        }
        if (singleId && asaasIdsToCancel.indexOf(singleId) === -1) {
          asaasIdsToCancel.push(singleId)
        }
      }

      // Cancelar no Asaas cada cobrança identificada
      if (apiKey && asaasIdsToCancel.length > 0) {
        for (let k = 0; k < asaasIdsToCancel.length; k++) {
          const payId = asaasIdsToCancel[k]
          try {
            console.log(
              '[Migration 0084] Cancelando cobrança no Asaas: ' + payId + ' para ' + memberNome,
            )
            const delRes = $http.send({
              url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(payId),
              method: 'DELETE',
              headers: asaasHeaders,
              timeout: 15,
            })
            const sc = delRes ? delRes.statusCode : 0
            console.log(
              '[Migration 0084] Resposta cancelamento Asaas (' + payId + '): status ' + sc,
            )
            if (sc === 200 || sc === 204 || sc === 404) {
              totalBoletosAsaasCancelados++
            }
          } catch (delErr) {
            console.warn('[Migration 0084] Falha ao cancelar cobrança Asaas ' + payId + ':', delErr)
          }
        }
      }

      // Excluir os lançamentos 09/2026 espúrios
      for (let j = 0; j < payments09.length; j++) {
        const pRec = payments09[j]
        try {
          console.log(
            '[Migration 0084] Excluindo lançamento 09/2026 ID ' + pRec.id + ' de ' + memberNome,
          )
          app.delete(pRec)
          totalLancamentosExcluidos++
        } catch (delRecErr) {
          console.error(
            '[Migration 0084] Erro ao excluir registro de pagamento ' + pRec.id + ':',
            delRecErr,
          )
        }
      }
    }

    console.log(
      '[Migration 0084] Concluída com sucesso! Total boletos Asaas cancelados: ' +
        totalBoletosAsaasCancelados +
        ', Total lançamentos 09/2026 excluídos: ' +
        totalLancamentosExcluidos,
    )
  },
  (app) => {},
)

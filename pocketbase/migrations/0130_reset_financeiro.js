// RESET DO FINANCEIRO — esvazia lançamentos importados e reverte mensalidades baixadas via balancete
// Executa de uma vez:
//  1. Reverte TODAS as mensalidades (payments) com origem='extrato' e observação
//     contendo 'Baixa via balancete': status -> 'pendente', limpa data_pagamento,
//     valor_total_pago e origem; forma_cobranca volta ao padrão 'boleto' (campo obrigatório).
//  2. Apaga TODAS as linhas de finance_transactions e finance_extrato_revisao.
//  3. Exclui SOMENTE a conta corrompida 'APLICA...O BB CDB DI-PLUS...AGIL' (resquício da 1ª importação).
//     As demais contas (saldo_inicial e data_referencia) NÃO são alteradas.
//  4. NÃO toca em banks, finance_categories, finance_subcategories.
// Idempotente: em banco vazio/zera novamente, todas as etapas são no-op.
migrate(
  (app) => {
    let totalMensalidadesRevertidas = 0
    let totalTransacoesApagadas = 0
    let totalRevisoesApagadas = 0
    let totalContasExcluidas = 0

    // ---- 1. Reverter mensalidades baixadas via balancete ----
    try {
      const revertidas = $app.findRecordsByFilter(
        'payments',
        'origem = "extrato"',
        '-created',
        10000,
        0,
      )
      for (let i = 0; i < revertidas.length; i++) {
        const p = revertidas[i]
        const obs = (p.getString('observacao') || '').toUpperCase()
        if (obs.indexOf('BAIXA VIA BALANCETE') === -1) continue
        p.set('status', 'pendente')
        p.set('data_pagamento', '')
        p.set('valor_total_pago', 0)
        p.set('origem', '')
        p.set('forma_cobranca', 'boleto')
        $app.save(p)
        totalMensalidadesRevertidas++
      }
    } catch (err) {
      console.log('[reset-financeiro] aviso ao reverter mensalidades: ' + err)
    }

    // ---- 2. Apagar lançamentos financeiros e fila de revisão ----
    try {
      const txCol = $app.findCollectionByNameOrId('finance_transactions')
      totalTransacoesApagadas = $app.countRecords('finance_transactions')
      if (totalTransacoesApagadas > 0) {
        $app.truncateCollection(txCol)
      }
    } catch (err) {
      console.log('[reset-financeiro] aviso ao zerar finance_transactions: ' + err)
    }

    try {
      const revCol = $app.findCollectionByNameOrId('finance_extrato_revisao')
      totalRevisoesApagadas = $app.countRecords('finance_extrato_revisao')
      if (totalRevisoesApagadas > 0) {
        $app.truncateCollection(revCol)
      }
    } catch (err) {
      console.log('[reset-financeiro] aviso ao zerar finance_extrato_revisao: ' + err)
    }

    // ---- 3. Excluir apenas a conta corrompida (resquício de encoding) ----
    const normalizeAcc = (str) => {
      if (!str) return ''
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
    }

    try {
      const accounts = $app.findRecordsByFilter('accounts', '', '', 1000, 0)
      for (let i = 0; i < accounts.length; i++) {
        const acc = accounts[i]
        const nomeNorm = normalizeAcc(acc.getString('apelido') || acc.getString('nome'))
        // Corrompida: "APLICAÁ├O BB CDB DI-PLUSáAGIL" -> normalizada ~ "APLICACAOBBCDBDIPLUSAGIL"
        const isCorrompida =
          nomeNorm.includes('BBCDB') &&
          nomeNorm.includes('DIPLUS') &&
          nomeNorm.includes('AGIL') &&
          (nomeNorm.includes('APLICA') || nomeNorm.includes('APLICACAO'))
        if (isCorrompida) {
          $app.delete(acc)
          totalContasExcluidas++
          console.log('[reset-financeiro] conta corrompida excluída: ' + acc.getString('apelido'))
        }
      }
    } catch (err) {
      console.log('[reset-financeiro] aviso ao excluir conta corrompida: ' + err)
    }

    console.log(
      '[reset-financeiro] Concluído — transações apagadas: ' +
        totalTransacoesApagadas +
        ' | revisões apagadas: ' +
        totalRevisoesApagadas +
        ' | mensalidades revertidas: ' +
        totalMensalidadesRevertidas +
        ' | contas corrompidas excluídas: ' +
        totalContasExcluidas,
    )
  },
  (app) => {
    // down: não há reversão de um reset destrutivo — no-op intencional
  },
)

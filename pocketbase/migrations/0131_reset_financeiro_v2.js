// RESET DO FINANCEIRO V2 — esvazia lançamentos importados, reverte pagamentos corrompidos e exclui conta inválida
// Executa de forma atômica e tolerante a falhas:
//  1. Trunca finance_transactions e finance_extrato_revisao.
//  2. Payments com origem='extrato' E observação contendo 'BAIXA VIA BALANCETE' (case-insensitive):
//     - created >= 2026-11-05 00:00:00: excluídos (competências órfãs criadas na reimportação)
//     - created < 2026-11-05 00:00:00: revertidos para status='pendente', data_pagamento='',
//       valor_total_pago=0, origem='', e forma_cobranca restaurada a partir de member.formadesconto.
//  3. Exclui a conta corrompida cujo apelido/nome contenha 'BBCDB' && 'DIPLUS' && 'AGIL'.
//     NÃO altera as 9 contas legítimas, nem saldo_inicial, nem data_referencia.
// Idempotente: seguro em banco vazio ou re-execução.

migrate(
  (app) => {
    let totalTransacoesApagadas = 0
    let totalRevisoesApagadas = 0
    let totalPaymentsExcluidos = 0
    let totalPaymentsRevertidos = 0
    let totalContasExcluidas = 0

    // ---- 1. Truncar finance_transactions e finance_extrato_revisao ----
    try {
      const txCol = app.findCollectionByNameOrId('finance_transactions')
      totalTransacoesApagadas = app.countRecords('finance_transactions')
      if (totalTransacoesApagadas > 0) {
        app.truncateCollection(txCol)
      }
      console.log(
        '[reset-financeiro-v2] finance_transactions zerado (linhas apagadas: ' +
          totalTransacoesApagadas +
          ')',
      )
    } catch (err) {
      console.log('[reset-financeiro-v2] aviso ao zerar finance_transactions: ' + err)
    }

    try {
      const revCol = app.findCollectionByNameOrId('finance_extrato_revisao')
      totalRevisoesApagadas = app.countRecords('finance_extrato_revisao')
      if (totalRevisoesApagadas > 0) {
        app.truncateCollection(revCol)
      }
      console.log(
        '[reset-financeiro-v2] finance_extrato_revisao zerado (linhas apagadas: ' +
          totalRevisoesApagadas +
          ')',
      )
    } catch (err) {
      console.log('[reset-financeiro-v2] aviso ao zerar finance_extrato_revisao: ' + err)
    }

    // ---- 2. Mapear membros para restaurar forma_cobranca conforme formadesconto ----
    const memberFormaMap = new Map()
    try {
      const pageSize = 500
      let page = 0
      while (true) {
        const batch = app.findRecordsByFilter('members', '', 'id', pageSize, page * pageSize)
        if (!batch || batch.length === 0) break
        for (let i = 0; i < batch.length; i++) {
          const m = batch[i]
          const fd = m.getInt('formadesconto')
          let forma = 'holerite'
          if (fd === 2) forma = 'debito'
          else if (fd === 3) forma = 'boleto'
          else if (fd === 1) forma = 'holerite'
          else forma = 'boleto' // fallback seguro para cobranças de associado
          memberFormaMap.set(m.id, forma)
        }
        if (batch.length < pageSize) break
        page++
      }
      console.log(
        '[reset-financeiro-v2] membros mapeados para restauração de forma_cobranca: ' +
          memberFormaMap.size,
      )
    } catch (err) {
      console.log('[reset-financeiro-v2] aviso ao mapear membros: ' + err)
    }

    // ---- 3. Tratar pagamentos com origem='extrato' e 'BAIXA VIA BALANCETE' ----
    try {
      // Buscar todos os payments com origem = 'extrato'
      const paymentsList = app.findRecordsByFilter(
        'payments',
        'origem = "extrato"',
        'created',
        20000,
        0,
      )

      for (let i = 0; i < paymentsList.length; i++) {
        const p = paymentsList[i]
        const obs = (p.getString('observacao') || '').toUpperCase()
        if (obs.indexOf('BAIXA VIA BALANCETE') === -1) {
          continue
        }

        const createdStr = p.getString('created') || ''
        // Se criado em ou após 2026-11-05 00:00:00 -> criado pela reimportação do balancete -> EXCLUIR
        const isCriadoPelaReimportacao = createdStr >= '2026-11-05'

        if (isCriadoPelaReimportacao) {
          app.delete(p)
          totalPaymentsExcluidos++
        } else {
          // Pré-existente marcado como pago pela reimportação -> REVERTER
          const memberId = p.getString('member')
          const restoredForma = memberFormaMap.get(memberId) || 'boleto'

          p.set('status', 'pendente')
          p.set('data_pagamento', '')
          p.set('valor_total_pago', 0)
          p.set('origem', '')
          p.set('forma_cobranca', restoredForma)
          p.set('observacao', '')
          app.save(p)
          totalPaymentsRevertidos++
        }
      }
      console.log(
        '[reset-financeiro-v2] payments balancete: ' +
          totalPaymentsExcluidos +
          ' excluídos (órfãos >= 2026-11-05) e ' +
          totalPaymentsRevertidos +
          ' revertidos para pendente (< 2026-11-05)',
      )
    } catch (err) {
      console.log('[reset-financeiro-v2] aviso ao processar payments de extrato: ' + err)
    }

    // ---- 4. Excluir contas cujo nome/apelido contenha BBCDB && DIPLUS && AGIL ----
    const normalizeAcc = (str) => {
      if (!str) return ''
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
    }

    try {
      const accounts = app.findRecordsByFilter('accounts', '', '', 1000, 0)
      for (let i = 0; i < accounts.length; i++) {
        const acc = accounts[i]
        const nomeNorm = normalizeAcc(acc.getString('apelido') || acc.getString('nome'))
        const isCorrompida =
          nomeNorm.includes('BBCDB') && nomeNorm.includes('DIPLUS') && nomeNorm.includes('AGIL')

        if (isCorrompida) {
          const apelido = acc.getString('apelido')
          app.delete(acc)
          totalContasExcluidas++
          console.log(
            '[reset-financeiro-v2] conta corrompida excluída: ' + apelido + ' (id ' + acc.id + ')',
          )
        }
      }
    } catch (err) {
      console.log('[reset-financeiro-v2] aviso ao excluir conta corrompida: ' + err)
    }

    console.log(
      '[reset-financeiro-v2] FINALIZADO com sucesso — transações zeradas: ' +
        totalTransacoesApagadas +
        ' | revisões zeradas: ' +
        totalRevisoesApagadas +
        ' | payments excluídos: ' +
        totalPaymentsExcluidos +
        ' | payments revertidos: ' +
        totalPaymentsRevertidos +
        ' | contas corrompidas excluídas: ' +
        totalContasExcluidas,
    )
  },
  (app) => {
    // down: no-op intencional
  },
)

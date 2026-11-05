// Hook para Importação de Balancete do Sistema Antigo
// Suporta múltiplas contas e múltiplos meses no mesmo arquivo
// Rota registrada: POST /backend/v1/finance/balancete/executar

routerAdd(
  'POST',
  '/backend/v1/finance/balancete/executar',
  (e) => {
    const normalizeTextComp = (str) => {
      if (!str) return ''
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    const extractDigits = (str) => {
      if (!str) return ''
      return String(str).replace(/\D/g, '')
    }

    const generateFingerprint = (contaId, dataIso, valor, descricao) => {
      const d = (dataIso || '').substring(0, 10)
      const v = Math.round(Math.abs(parseFloat(valor) || 0) * 100)
      const desc = normalizeTextComp(descricao).substring(0, 40)
      return `${contaId}_${d}_${v}_${desc}`
    }

    const addMonthsYyyyMm = (yyyyMm, count) => {
      const parts = yyyyMm.split('-')
      let y = parseInt(parts[0], 10)
      let m = parseInt(parts[1], 10) - 1 + count
      const d = new Date(Date.UTC(y, m, 1))
      const ny = d.getUTCFullYear()
      const nm = String(d.getUTCMonth() + 1).padStart(2, '0')
      return `${ny}-${nm}`
    }

    const body = e.requestInfo().body || {}
    const transacoes = Array.isArray(body.transacoes) ? body.transacoes : []
    const transferPairs = Array.isArray(body.transfer_pairs) ? body.transfer_pairs : []
    const dataCorte = body.data_corte ? String(body.data_corte).substring(0, 10) : ''
    const authRecord = e.auth

    if (transacoes.length === 0) {
      return e.json(400, { success: false, error: 'Nenhuma transação enviada para importação.' })
    }

    const userName = authRecord
      ? authRecord.getString('nome_completo') || authRecord.getString('name') || authRecord.email
      : 'Operador'

    // Carregar mapa de contas existentes
    const accountsCol = $app.findCollectionByNameOrId('accounts')
    const accountsList = $app.findRecordsByFilter('accounts', '', '', 1000, 0)
    const accountsMap = {}
    for (let i = 0; i < accountsList.length; i++) {
      accountsMap[accountsList[i].id] = accountsList[i]
    }

    // Carregar membros para matching por nome/CPF nas mensalidades
    let members = []
    try {
      members = $app.findRecordsByFilter('members', '', 'nome', 5000, 0)
    } catch (_) {}

    const memberNameIndex = []
    for (let i = 0; i < members.length; i++) {
      const m = members[i]
      const nomeNorm = normalizeTextComp(m.getString('nome'))
      const parts = nomeNorm.split(' ').filter((p) => p.length >= 3)
      memberNameIndex.push({
        record: m,
        nomeNorm: nomeNorm,
        parts: parts,
        valormensal: m.getFloat('valormensal') || 105.0,
      })
    }

    const txCol = $app.findCollectionByNameOrId('finance_transactions')
    const paymentsCol = $app.findCollectionByNameOrId('payments')

    // Carregar fingerprints de transações existentes para evitar duplicação estrita
    const existingFingerprints = {}
    try {
      const allTx = $app.findRecordsByFilter(
        'finance_transactions',
        'extrato_fingerprint != ""',
        '',
        10000,
        0,
      )
      for (let i = 0; i < allTx.length; i++) {
        const fp = allTx[i].getString('extrato_fingerprint')
        if (fp) existingFingerprints[fp] = true
      }
    } catch (_) {}

    // Ordenar transações em ORDEM CRONOLÓGICA por data
    transacoes.sort((a, b) => {
      const da = a.data ? a.data.substring(0, 10) : '9999-12-31'
      const db = b.data ? b.data.substring(0, 10) : '9999-12-31'
      if (da !== db) return da.localeCompare(db)
      return (a.index || 0) - (b.index || 0)
    })

    // Mapear transferências espelhadas para criar um par único com o mesmo vinculoId
    const pairMapByRowIndex = {}
    for (let p = 0; p < transferPairs.length; p++) {
      const pair = transferPairs[p]
      pairMapByRowIndex[pair.linhaSaidaIndex] = pair
      pairMapByRowIndex[pair.linhaEntradaIndex] = pair
    }

    let totalImportadas = 0
    let totalDuplicadas = 0
    let totalTransferencias = 0
    let totalMensalidadesBaixadas = 0
    let totalDespesasClassificadas = 0
    let totalOutrasReceitas = 0
    const avisosDataCorte = []

    for (let i = 0; i < transacoes.length; i++) {
      const item = transacoes[i]
      const contaId = item.conta_id
      if (!contaId || !accountsMap[contaId]) {
        // Conta não mapeada ou inválida, pular
        continue
      }

      const tipo = item.tipo === 'saida' ? 'saida' : 'entrada'
      const valor = Math.abs(parseFloat(item.valor) || 0)
      if (valor <= 0) continue

      const rawData = item.data
        ? item.data.substring(0, 10)
        : new Date().toISOString().substring(0, 10)
      const dataIso = `${rawData} 12:00:00.000Z`
      const descricao = String(item.descricao || item.favorecido || '').trim()

      const fingerprint =
        item.fingerprint || generateFingerprint(contaId, dataIso, valor, descricao)

      // Verificar deduplicação
      if (existingFingerprints[fingerprint]) {
        totalDuplicadas++
        continue
      }

      // Alerta de data de corte: se lançamento for posterior à data de corte
      if (dataCorte && rawData > dataCorte) {
        avisosDataCorte.push(
          `Lançamento em ${rawData} (R$ ${valor.toFixed(2)} - ${descricao}) é posterior à data de corte (${dataCorte}).`,
        )
      }

      // 1. Caso de transferência espelhada
      const transferPair = pairMapByRowIndex[item.index]
      if (transferPair) {
        const vincId = transferPair.id
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', tipo)
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        ftx.set(
          'descricao',
          descricao || (tipo === 'saida' ? 'Transferência Enviada' : 'Transferência Recebida'),
        )
        ftx.set('origem', 'transferencia')
        ftx.set('transferencia_vinculada_id', vincId)
        ftx.set('extrato_fingerprint', fingerprint)
        if (item.categoria_rel_id) ftx.set('categoria_rel', item.categoria_rel_id)
        if (item.subcategoria_rel_id) ftx.set('subcategoria_rel', item.subcategoria_rel_id)
        ftx.set('categoria', item.categoria_nome || 'Transferências Internas')
        $app.save(ftx)

        existingFingerprints[fingerprint] = true
        totalImportadas++
        totalTransferencias++
        continue
      }

      // 2. Se for PAGAMENTO (saída): entra JÁ CLASSIFICADA
      if (tipo === 'saida') {
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', 'saida')
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        ftx.set('descricao', descricao)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprint)
        ftx.set('fornecedor', item.fornecedor || item.favorecido || '')
        if (item.categoria_rel_id) ftx.set('categoria_rel', item.categoria_rel_id)
        if (item.subcategoria_rel_id) ftx.set('subcategoria_rel', item.subcategoria_rel_id)
        ftx.set(
          'categoria',
          item.categoria_nome || item.categoria_original || 'Despesas Administrativas',
        )
        $app.save(ftx)

        existingFingerprints[fingerprint] = true
        totalImportadas++
        totalDespesasClassificadas++
        continue
      }

      // 3. Se for DEPOSITO (entrada):
      // Se a categoria for Mensalidades / Sócios, tentar casar com mensalidade em aberto
      const upperCat = (item.categoria_original || '').toUpperCase()
      const upperSub = (item.subcategoria_original || '').toUpperCase()
      const isMensalidade =
        upperCat.includes('MENSALIDADE') ||
        upperSub.includes('MENSALIDADE') ||
        upperCat.includes('SOCIO') ||
        upperCat.includes('SÓCIO') ||
        upperSub.includes('SOCIO') ||
        upperSub.includes('SÓCIO') ||
        item.is_mensalidade === true

      let memberCasado = null
      if (isMensalidade && descricao) {
        const descNorm = normalizeTextComp(descricao)
        // Procurar por match forte de nome
        for (let m = 0; m < memberNameIndex.length; m++) {
          const cand = memberNameIndex[m]
          if (cand.nomeNorm.length >= 6 && descNorm.includes(cand.nomeNorm)) {
            memberCasado = cand.record
            break
          }
          if (cand.parts.length >= 2) {
            const matchesCount = cand.parts.filter((p) => descNorm.includes(p)).length
            if (matchesCount >= 2 && matchesCount >= cand.parts.length - 1) {
              memberCasado = cand.record
              break
            }
          }
        }
      }

      if (memberCasado) {
        // Efetuar baixa respeitando baixas já existentes para não baixar duas vezes
        const mId = memberCasado.id
        const mNome = memberCasado.getString('nome')
        const mCpf = memberCasado.getString('cpf')
        const baseMensal = memberCasado.getFloat('valormensal') || valor

        // Carregar mensalidades já existentes deste associado
        let openPayments = []
        let paidMonths = {}
        try {
          const allPays = $app.findRecordsByFilter(
            'payments',
            `member = "${mId}"`,
            'mes_referencia',
            500,
            0,
          )
          for (let p = 0; p < allPays.length; p++) {
            const pRec = allPays[p]
            const mesRef = (pRec.getString('mes_referencia') || '').substring(0, 7)
            if (pRec.getString('status') === 'pago') {
              paidMonths[mesRef] = true
            } else if (pRec.getString('status') === 'pendente') {
              openPayments.push({ rec: pRec, mesRef: mesRef })
            }
          }
        } catch (_) {}

        // Encontrar competência mais antiga em aberto ou não criada
        let compAlvo = item.mes_prod ? item.mes_prod.replace('/', '-') : ''
        if (compAlvo.length === 7 && compAlvo.indexOf('-') === 2) {
          // MM-AAAA -> AAAA-MM
          const p = compAlvo.split('-')
          compAlvo = `${p[1]}-${p[0]}`
        }
        if (!compAlvo || compAlvo.length !== 7) {
          compAlvo = rawData.substring(0, 7)
        }

        // Se o mês alvo já estiver pago, avançar para o próximo mês não pago
        let safety = 0
        while (paidMonths[compAlvo] && safety < 60) {
          compAlvo = addMonthsYyyyMm(compAlvo, 1)
          safety++
        }

        const refDateIso = `${compAlvo}-01 00:00:00.000Z`
        const openPayMatch = openPayments.find((op) => op.mesRef === compAlvo)

        let paymentId = ''
        const obsBaixa = `Baixa via balancete antigo (${item.conta_nome || 'Conta'}) por ${userName}`

        if (openPayMatch) {
          const pRec = openPayMatch.rec
          pRec.set('status', 'pago')
          pRec.set('data_pagamento', dataIso)
          pRec.set('forma_cobranca', 'debito')
          pRec.set('operador', userName)
          pRec.set('origem', 'extrato')
          pRec.set('observacao', obsBaixa)
          pRec.set('valor_total_pago', valor)
          if (!pRec.getString('cpf') && mCpf) pRec.set('cpf', mCpf)
          if (!pRec.getString('nome') && mNome) pRec.set('nome', mNome)
          $app.save(pRec)
          paymentId = pRec.id
        } else {
          const newPay = new Record(paymentsCol)
          newPay.set('member', mId)
          newPay.set('cpf', mCpf)
          newPay.set('nome', mNome)
          newPay.set('mes_referencia', refDateIso)
          newPay.set('valor', valor)
          newPay.set('desconto', 0)
          newPay.set('status', 'pago')
          newPay.set('forma_cobranca', 'debito')
          newPay.set('data_pagamento', dataIso)
          newPay.set('operador', userName)
          newPay.set('origem', 'extrato')
          newPay.set('observacao', obsBaixa)
          newPay.set('valor_total_pago', valor)
          $app.save(newPay)
          paymentId = newPay.id
        }

        paidMonths[compAlvo] = true
        totalMensalidadesBaixadas++

        // Lançamento financeiro
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', 'entrada')
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        ftx.set('descricao', `Mensalidade ${compAlvo} - ${mNome}`)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprint)
        if (paymentId) ftx.set('mensalidade', paymentId)
        if (item.categoria_rel_id) ftx.set('categoria_rel', item.categoria_rel_id)
        if (item.subcategoria_rel_id) ftx.set('subcategoria_rel', item.subcategoria_rel_id)
        ftx.set('categoria', item.categoria_nome || 'Receitas / Mensalidades')
        $app.save(ftx)

        existingFingerprints[fingerprint] = true
        totalImportadas++
      } else {
        // Entrada não casada ou outra receita classificada
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', 'entrada')
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        ftx.set('descricao', descricao || 'Receita')
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprint)
        if (item.categoria_rel_id) ftx.set('categoria_rel', item.categoria_rel_id)
        if (item.subcategoria_rel_id) ftx.set('subcategoria_rel', item.subcategoria_rel_id)
        ftx.set('categoria', item.categoria_nome || item.categoria_original || 'Receitas')
        $app.save(ftx)

        existingFingerprints[fingerprint] = true
        totalImportadas++
        totalOutrasReceitas++
      }
    }

    return e.json(200, {
      success: true,
      message: `Balancete processado com sucesso. ${totalImportadas} lançamentos importados.`,
      stats: {
        totalImportadas,
        totalDuplicadas,
        totalTransferencias,
        totalMensalidadesBaixadas,
        totalDespesasClassificadas,
        totalOutrasReceitas,
      },
      avisosDataCorte,
    })
  },
  $apis.requireAuth(),
)

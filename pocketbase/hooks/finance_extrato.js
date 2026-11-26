// Hook para Importação de Extrato Bancário (OFX/CSV), Deduplicação e Resolução de Linhas
// Rotas registradas:
// POST /backend/v1/finance/extrato/preview
// POST /backend/v1/finance/extrato/confirmar
// POST /backend/v1/finance/extrato/revisao/resolver

// 1. PREVIEW DE EXTRATO (Cruze de entradas com mensalidades em aberto e verificação de duplicidades)
routerAdd(
  'POST',
  '/backend/v1/finance/extrato/preview',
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

    const body = e.requestInfo().body || {}
    const contaId = String(body.conta_id || '').trim()
    const linhas = Array.isArray(body.linhas) ? body.linhas : []

    if (!contaId) {
      return e.json(400, { success: false, error: 'A conta bancária é obrigatória.' })
    }

    let contaRec = null
    try {
      contaRec = $app.findRecordById('accounts', contaId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Conta bancária não encontrada.' })
    }

    // Carregar todas as fingerprints já registradas em finance_transactions ou finance_extrato_revisao
    const existingFingerprints = {}
    try {
      const txs = $app.findRecordsByFilter(
        'finance_transactions',
        `conta = "${contaId}" && extrato_fingerprint != ""`,
        '',
        5000,
        0,
      )
      for (let i = 0; i < txs.length; i++) {
        const fp = txs[i].getString('extrato_fingerprint')
        if (fp) existingFingerprints[fp] = 'transacao'
      }
    } catch (_) {}

    try {
      const revs = $app.findRecordsByFilter(
        'finance_extrato_revisao',
        `conta = "${contaId}" && status = "pendente"`,
        '',
        5000,
        0,
      )
      for (let i = 0; i < revs.length; i++) {
        const fp = revs[i].getString('extrato_fingerprint')
        if (fp) existingFingerprints[fp] = 'revisao_pendente'
      }
    } catch (_) {}

    // Carregar associados ativos para matching
    let members = []
    try {
      members = $app.findRecordsByFilter('members', '', 'nome', 5000, 0)
    } catch (_) {}

    // Pré-indexar membros por CPF e por palavras do nome
    const membersByCpf = {}
    const memberNameIndex = []

    for (let i = 0; i < members.length; i++) {
      const m = members[i]
      const cpfNorm = extractDigits(m.getString('cpf'))
      if (cpfNorm.length >= 11) {
        membersByCpf[cpfNorm] = m
      }
      const nomeNorm = normalizeTextComp(m.getString('nome'))
      const parts = nomeNorm.split(' ').filter((p) => p.length >= 3)
      memberNameIndex.push({
        record: m,
        nomeNorm: nomeNorm,
        parts: parts,
        valormensal: m.getFloat('valormensal') || 105.0,
      })
    }

    // 0.0.381 — ÍNDICE DE HERANÇA POR DESCRIÇÃO NORMALIZADA
    // Lançamentos anteriores classificados (com categoria/subcategoria) viram uma
    // memória: uma linha nova cuja descrição, normalizada, seja igual à de um
    // lançamento anterior herda a categoria e a subcategoria dele. Preferência
    // por lançamentos do MESMO tipo (entrada herda de entrada); se não houver,
    // aceita o tipo oposto. A normalização é a MESMA do recurso de lote do modal
    // de classificação ("Aplicar a todas", v0.0.376) e do preview
    // (normalizeTextComp).
    const categoriasHerancaIndex = {}
    const registrarHeranca = function (descNorm, tx) {
      if (!descNorm) return
      const catRelId = tx.getString('categoria_rel')
      if (!catRelId) return
      if (!categoriasHerancaIndex[descNorm]) {
        categoriasHerancaIndex[descNorm] = {}
      }
      const bucket = categoriasHerancaIndex[descNorm]
      const tipo = tx.getString('tipo') === 'saida' ? 'saida' : 'entrada'
      if (bucket[tipo]) return
      bucket[tipo] = {
        categoria_rel: catRelId,
        subcategoria_rel: tx.getString('subcategoria_rel') || '',
        categoria_nome: tx.getString('categoria') || '',
      }
    }
    try {
      const txsClassif = $app.findRecordsByFilter(
        'finance_transactions',
        'categoria_rel != ""',
        '',
        10000,
        0,
      )
      for (let hIdx = 0; hIdx < txsClassif.length; hIdx++) {
        const tx = txsClassif[hIdx]
        registrarHeranca(normalizeTextComp(tx.getString('descricao')), tx)
      }
    } catch (eHeranca) {
      console.warn('[finance_extrato] Erro ao montar índice de herança:', eHeranca)
    }

    const buscarHeranca = function (descNorm, tipo) {
      if (!descNorm) return null
      const bucket = categoriasHerancaIndex[descNorm]
      if (!bucket) return null
      return bucket[tipo] || bucket['entrada'] || bucket['saida'] || null
    }

    const previewLinhas = []
    let totalDuplicadas = 0
    let totalEntradas = 0
    let totalSaidas = 0
    let totalHerdadas = 0

    for (let idx = 0; idx < linhas.length; idx++) {
      const item = linhas[idx]
      const rawValor = parseFloat(item.valor) || 0
      const tipo = rawValor >= 0 ? 'entrada' : 'saida'
      const valorAbs = Math.abs(rawValor)
      const dataIso = item.data
        ? `${item.data.substring(0, 10)} 12:00:00.000Z`
        : new Date().toISOString()
      const descricao = String(item.descricao || item.historico || '').trim()
      const fingerprint = generateFingerprint(contaId, dataIso, valorAbs, descricao)

      const isDuplicada = Boolean(existingFingerprints[fingerprint])
      if (isDuplicada) {
        totalDuplicadas++
      }

      if (tipo === 'entrada') totalEntradas++
      else totalSaidas++

      let classificacao = 'nao_identificada' // casada, incerta, nao_identificada, despesa
      let candidatos = []

      if (tipo === 'saida') {
        classificacao = 'despesa'
      } else if (!isDuplicada) {
        // ENTRADA: Tentar matching com associados
        const descDigits = extractDigits(descricao)
        const descNorm = normalizeTextComp(descricao)

        // 1. Busca por CPF contido na descrição
        let matchedByCpf = null
        for (const cpfKey in membersByCpf) {
          if (descDigits.includes(cpfKey)) {
            matchedByCpf = membersByCpf[cpfKey]
            break
          }
        }

        if (matchedByCpf) {
          candidatos.push({
            id: matchedByCpf.id,
            nome: matchedByCpf.getString('nome'),
            cpf: matchedByCpf.getString('cpf'),
            valormensal: matchedByCpf.getFloat('valormensal') || 105.0,
            score: 100,
            motivo: 'CPF encontrado no texto do extrato',
          })
          classificacao = 'casada'
        } else {
          // 2. Busca por nome e múltiplos de mensalidade
          const scoreMap = []

          for (let mIdx = 0; mIdx < memberNameIndex.length; mIdx++) {
            const mData = memberNameIndex[mIdx]
            const mRecord = mData.record
            let matchScore = 0

            // Verificar se o nome completo ou partes significativas aparecem
            if (descNorm.includes(mData.nomeNorm)) {
              matchScore += 80
            } else {
              let matchedWords = 0
              for (let w = 0; w < mData.parts.length; w++) {
                if (descNorm.includes(mData.parts[w])) {
                  matchedWords++
                }
              }
              if (mData.parts.length >= 2 && matchedWords >= 2) {
                matchScore += Math.round((matchedWords / mData.parts.length) * 60)
              }
            }

            // Compatibilidade de valor: verificar se valorAbs é múltiplo do valormensal (com tolerância)
            const baseVal = mData.valormensal || 105.0
            if (baseVal > 0) {
              const div = valorAbs / baseVal
              const roundDiv = Math.round(div)
              if (roundDiv >= 1 && Math.abs(valorAbs - roundDiv * baseVal) < 1.0) {
                matchScore += 25
              }
            }

            if (matchScore >= 40) {
              scoreMap.push({
                id: mRecord.id,
                nome: mRecord.getString('nome'),
                cpf: mRecord.getString('cpf'),
                valormensal: mData.valormensal,
                score: matchScore,
                motivo: `Semelhança no nome (${matchScore}% match)`,
              })
            }
          }

          scoreMap.sort((a, b) => b.score - a.score)

          if (scoreMap.length === 1 && scoreMap[0].score >= 50) {
            candidatos = scoreMap
            classificacao = 'casada'
          } else if (scoreMap.length > 1) {
            candidatos = scoreMap.slice(0, 4)
            if (scoreMap[0].score >= 80 && scoreMap[0].score - scoreMap[1].score >= 30) {
              classificacao = 'casada'
            } else {
              classificacao = 'incerta'
            }
          } else {
            classificacao = 'nao_identificada'
          }
        }

        // 0.0.381 — HERANÇA POR DESCRIÇÃO NORMALIZADA: sem CPF/nome casado,
        // herdar a categoria de lançamentos anteriores com a mesma descrição
        // normalizada (mesma normalização do recurso de lote v0.0.376).
        if (classificacao === 'nao_identificada' && candidatos.length === 0) {
          if (buscarHeranca(descNorm, 'entrada')) {
            classificacao = 'herdada'
            totalHerdadas++
          }
        }
      }

      previewLinhas.push({
        id: `linha_${idx}`,
        data: dataIso,
        descricao: descricao,
        valor: valorAbs,
        tipo: tipo,
        fingerprint: fingerprint,
        isDuplicada: isDuplicada,
        classificacao: isDuplicada ? 'duplicada' : classificacao,
        candidatos: candidatos,
        candidatoEscolhidoId: candidatos.length === 1 ? candidatos[0].id : null,
        categoriaHerdada: classificacao === 'herdada' && !isDuplicada ? true : false,
      })
    }

    return e.json(200, {
      success: true,
      conta: {
        id: contaRec.id,
        apelido: contaRec.getString('apelido'),
        tipo: contaRec.getString('tipo'),
      },
      resumo: {
        totalLinhas: linhas.length,
        totalEntradas: totalEntradas,
        totalSaidas: totalSaidas,
        totalDuplicadas: totalDuplicadas,
        totalNovas: linhas.length - totalDuplicadas,
      },
      linhas: previewLinhas,
    })
  },
  $apis.requireAuth(),
)

// 2. CONFIRMAR E APLICAR IMPORTAÇÃO DO EXTRATO
routerAdd(
  'POST',
  '/backend/v1/finance/extrato/confirmar',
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
    const contaId = String(body.conta_id || '').trim()
    const linhas = Array.isArray(body.linhas) ? body.linhas : []
    const authRecord = e.auth

    if (!contaId) {
      return e.json(400, { success: false, error: 'A conta bancária é obrigatória.' })
    }

    let contaRec = null
    try {
      contaRec = $app.findRecordById('accounts', contaId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Conta bancária não encontrada.' })
    }

    const userName = authRecord
      ? authRecord.getString('nome_completo') || authRecord.getString('name') || authRecord.email
      : 'Operador'

    // Obter categoria padrão Receitas / Mensalidades
    let catMensalidadesId = ''
    let subMensalidadesId = ''
    try {
      const catRec = $app.findFirstRecordByFilter(
        'finance_categories',
        'nome ~ "Receitas" && tipo = "receita"',
      )
      if (catRec) {
        catMensalidadesId = catRec.id
        const subRec = $app.findFirstRecordByFilter(
          'finance_subcategories',
          `categoria = "${catRec.id}" && nome ~ "Mensalidades"`,
        )
        if (subRec) subMensalidadesId = subRec.id
      }
    } catch (_) {}

    const txCol = $app.findCollectionByNameOrId('finance_transactions')
    const revCol = $app.findCollectionByNameOrId('finance_extrato_revisao')
    const paymentsCol = $app.findCollectionByNameOrId('payments')

    // 0.0.381 — ÍNDICE DE HERANÇA POR DESCRIÇÃO NORMALIZADA
    // Lançamentos anteriores classificados (com categoria/subcategoria) viram uma
    // memória: uma linha nova cuja descrição, normalizada, seja igual à de um
    // lançamento anterior herda a categoria e a subcategoria dele.
    // A normalização é a MESMA do recurso de lote do modal de classificação
    // ("Aplicar a todas", v0.0.376) e do preview (normalizeTextComp).
    // Precedência mantida: baixa de mensalidade (entrada c/ associado) e casamento
    // com despesas recorrentes (saídas) continuam avaliados ANTES da herança.
    const categoriasHerancaIndex = {}
    const subcategoriasHerancaIndex = {}
    try {
      const txsClassif = $app.findRecordsByFilter(
        'finance_transactions',
        'categoria_rel != ""',
        '',
        10000,
        0,
      )
      for (let hIdx = 0; hIdx < txsClassif.length; hIdx++) {
        const tx = txsClassif[hIdx]
        const descNormTx = normalizeTextComp(tx.getString('descricao'))
        if (!descNormTx) continue
        const catRelId = tx.getString('categoria_rel')
        const subRelId = tx.getString('subcategoria_rel')
        if (!catRelId) continue
        if (!categoriasHerancaIndex[descNormTx]) {
          categoriasHerancaIndex[descNormTx] = {
            categoria_rel: catRelId,
            subcategoria_rel: '',
            categoria_nome: tx.getString('categoria') || '',
          }
        }
        if (subRelId) {
          const atual = categoriasHerancaIndex[descNormTx]
          if (!atual.subcategoria_rel) {
            atual.subcategoria_rel = subRelId
            atual.categoria_nome = tx.getString('categoria') || ''
          } else if (atual.subcategoria_rel !== subRelId) {
            atual.subcategoria_rel = ''
          }
        }
      }
    } catch (eHeranca) {
      console.warn('[finance_extrato] Erro ao montar índice de herança:', eHeranca)
    }

    let aplicadasCount = 0
    let duplicadasPuladasCount = 0
    let mensalidadesBaixadasCount = 0
    let despesasPendentesCount = 0
    let revisoesCriadasCount = 0
    let herdadasCount = 0

    for (let i = 0; i < linhas.length; i++) {
      const item = linhas[i]
      const fingerprint =
        item.fingerprint || generateFingerprint(contaId, item.data, item.valor, item.descricao)

      // Verificar deduplicação estrita no banco antes de gravar
      let jaExiste = false
      try {
        const checkTx = $app.findFirstRecordByFilter(
          'finance_transactions',
          `extrato_fingerprint = "${fingerprint}"`,
        )
        if (checkTx) jaExiste = true
      } catch (_) {}

      if (!jaExiste) {
        try {
          const checkRev = $app.findFirstRecordByFilter(
            'finance_extrato_revisao',
            `extrato_fingerprint = "${fingerprint}" && status = "pendente"`,
          )
          if (checkRev) jaExiste = true
        } catch (_) {}
      }

      if (jaExiste) {
        duplicadasPuladasCount++
        continue
      }

      const tipo = item.tipo === 'saida' ? 'saida' : 'entrada'
      const valor = Math.abs(parseFloat(item.valor) || 0)
      const dataIso = item.data
        ? `${item.data.substring(0, 10)} 12:00:00.000Z`
        : new Date().toISOString()
      const descricao = String(item.descricao || '').trim()
      const classificacao =
        item.classificacao || (tipo === 'saida' ? 'despesa' : 'nao_identificada')
      const chosenMemberId = item.candidatoEscolhidoId || null

      if (tipo === 'saida') {
        // 1. TENTAR CASAR COM DESPESA RECORRENTE PREVISTA/PENDENTE
        // Critério: mesma conta, mesmo mês de competência (YYYY-MM), e valor compatível (ou favorecido/descrição compatível)
        const mesCompetencia = dataIso.substring(0, 7) // 'YYYY-MM'
        let txPrevistaCasada = null

        try {
          const candidatasPrevistas = $app.findRecordsByFilter(
            'finance_transactions',
            `conta = "${contaId}" && tipo = "saida" && status_pagamento = "pendente" && competencia = "${mesCompetencia}"`,
            '-created',
            50,
            0,
          )

          const descNormLinha = normalizeTextComp(descricao)

          for (let cIdx = 0; cIdx < candidatasPrevistas.length; cIdx++) {
            const cand = candidatasPrevistas[cIdx]
            const candValor = cand.getFloat('valor')
            const candForn = normalizeTextComp(cand.getString('fornecedor') || '')
            const candDesc = normalizeTextComp(cand.getString('descricao') || '')

            // Casamento exato de valor E (favorecido em comum OU descrição em comum)
            const valorMatch = Math.abs(candValor - valor) < 0.05
            const textoMatch =
              (candForn &&
                (descNormLinha.includes(candForn) || candForn.includes(descNormLinha))) ||
              (candDesc && (descNormLinha.includes(candDesc) || candDesc.includes(descNormLinha)))

            // Se valor bate e texto bate, match perfeito!
            if (valorMatch && textoMatch) {
              txPrevistaCasada = cand
              break
            }
            // Se só o texto bate com forte correspondência e a recorrente é variável (candValor <= 0 ou valor diferente)
            if (!txPrevistaCasada && textoMatch && candForn.length >= 4) {
              txPrevistaCasada = cand
            }
            // Se só o valor bate e tem apenas uma candidata prevista na conta
            if (!txPrevistaCasada && valorMatch && candidatasPrevistas.length === 1) {
              txPrevistaCasada = cand
            }
          }
        } catch (eMatch) {
          console.warn('[finance_extrato] Erro ao buscar previsão para saída:', eMatch)
        }

        if (txPrevistaCasada) {
          // BAIXA AUTOMÁTICA NA DESPESA PREVISTA (Sem duplicar!)
          txPrevistaCasada.set('status_pagamento', 'pago')
          txPrevistaCasada.set('data_pagamento_efetiva', dataIso)
          txPrevistaCasada.set('valor', valor)
          txPrevistaCasada.set('extrato_fingerprint', fingerprint)
          txPrevistaCasada.set(
            'observacao',
            `${txPrevistaCasada.getString('observacao') || ''} [Baixado automaticamente via extrato ${contaRec.getString('apelido')} em ${dataIso.substring(0, 10)}]`.trim(),
          )
          $app.save(txPrevistaCasada)

          // Atualizar último valor efetivado na recorrente
          const recId = txPrevistaCasada.getString('recorrente')
          if (recId) {
            try {
              const rec = $app.findRecordById('finance_recurring_expenses', recId)
              if (rec) {
                rec.set('ultimo_valor_efetivado', valor)
                $app.save(rec)
              }
            } catch (_) {}
          }

          aplicadasCount++
        } else {
          // Sem previsão casada -> Toda SAÍDA não casada vai para fila de despesas pendentes de classificação em finance_extrato_revisao
          const rev = new Record(revCol)
          rev.set('conta', contaId)
          rev.set('tipo', 'saida')
          rev.set('valor', valor)
          rev.set('data', dataIso)
          rev.set('descricao', descricao)
          rev.set('extrato_fingerprint', fingerprint)
          rev.set('status', 'pendente')
          rev.set('motivo_revisao', 'despesa_pendente')
          $app.save(rev)

          despesasPendentesCount++
          aplicadasCount++
        }
      } else {
        // ENTRADA:
        if ((classificacao === 'casada' || item.forcarBaixa) && chosenMemberId) {
          // BAIXA AUTOMÁTICA COM FIFO
          let mRec = null
          try {
            mRec = $app.findRecordById('members', chosenMemberId)
          } catch (_) {}

          if (mRec) {
            const memberNome = mRec.getString('nome') || 'Associado'
            const memberCpf = mRec.getString('cpf') || ''
            const baseMensalidade = mRec.getFloat('valormensal') || 105.0

            // Buscar competências em aberto do associado
            let existingPayments = []
            try {
              const filterStr = memberCpf
                ? "member = '" + mRec.id + "' || cpf = '" + memberCpf + "'"
                : "member = '" + mRec.id + "'"
              existingPayments = $app.findRecordsByFilter(
                'payments',
                filterStr,
                'mes_referencia',
                500,
                0,
              )
            } catch (_) {}

            const paidMonths = {}
            const openPaymentsMap = {}

            for (let pIdx = 0; pIdx < existingPayments.length; pIdx++) {
              const p = existingPayments[pIdx]
              const mesRefStr = p.getString('mes_referencia') || ''
              if (!mesRefStr) continue
              const yyyyMm = mesRefStr.substring(0, 7)
              const st = p.getString('status')
              if (st === 'pago') paidMonths[yyyyMm] = true
              else if (st === 'pendente' || st === 'atrasado') {
                if (!openPaymentsMap[yyyyMm]) openPaymentsMap[yyyyMm] = p
              }
            }

            // Calcular competência inicial FIFO
            let oldestOpenInDb = ''
            const openKeys = Object.keys(openPaymentsMap).sort()
            if (openKeys.length > 0) oldestOpenInDb = openKeys[0]

            let latestPaid = ''
            const paidKeys = Object.keys(paidMonths).sort()
            if (paidKeys.length > 0) latestPaid = paidKeys[paidKeys.length - 1]

            let candidateFromPaid = ''
            if (latestPaid) {
              candidateFromPaid = addMonthsYyyyMm(latestPaid, 1)
            } else {
              const adesao = mRec.getString('adesao') || mRec.getString('data_inclusao') || ''
              candidateFromPaid = adesao
                ? adesao.substring(0, 7)
                : new Date().toISOString().substring(0, 7)
            }

            let oldestUnpaid =
              oldestOpenInDb && candidateFromPaid
                ? oldestOpenInDb < candidateFromPaid
                  ? oldestOpenInDb
                  : candidateFromPaid
                : oldestOpenInDb || candidateFromPaid

            let safety = 0
            while (paidMonths[oldestUnpaid] && safety < 120) {
              oldestUnpaid = addMonthsYyyyMm(oldestUnpaid, 1)
              safety++
            }

            // Calcular quantidade de meses quitados pelo valor
            let qtdQuitadas = 1
            if (baseMensalidade > 0 && valor >= baseMensalidade * 1.5) {
              qtdQuitadas = Math.max(1, Math.round(valor / baseMensalidade))
            }

            let lastPaymentId = ''
            let compAtiva = oldestUnpaid
            const quitadasNomes = []

            for (let q = 0; q < qtdQuitadas; q++) {
              let sCount = 0
              while (paidMonths[compAtiva] && sCount < 120) {
                compAtiva = addMonthsYyyyMm(compAtiva, 1)
                sCount++
              }

              const refDateIso = `${compAtiva}-01 00:00:00.000Z`
              let payRec = openPaymentsMap[compAtiva] || null

              const obsBaixa = `Baixa automática via extrato bancário (${contaRec.getString('apelido')}) por ${userName}`

              if (payRec) {
                payRec.set('status', 'pago')
                payRec.set('data_pagamento', dataIso)
                payRec.set('forma_cobranca', 'debito')
                payRec.set('operador', userName)
                payRec.set('origem', 'extrato')
                payRec.set('observacao', obsBaixa)
                payRec.set('valor_total_pago', baseMensalidade)
                if (!payRec.getString('cpf') && memberCpf) payRec.set('cpf', memberCpf)
                if (!payRec.getString('nome') && memberNome) payRec.set('nome', memberNome)
                $app.save(payRec)
              } else {
                const newPay = new Record(paymentsCol)
                newPay.set('member', mRec.id)
                newPay.set('cpf', memberCpf)
                newPay.set('nome', memberNome)
                newPay.set('mes_referencia', refDateIso)
                newPay.set('valor', baseMensalidade)
                newPay.set('desconto', 0)
                newPay.set('status', 'pago')
                newPay.set('forma_cobranca', 'debito')
                newPay.set('data_pagamento', dataIso)
                newPay.set('operador', userName)
                newPay.set('origem', 'extrato')
                newPay.set('observacao', obsBaixa)
                newPay.set('valor_total_pago', baseMensalidade)
                $app.save(newPay)
                payRec = newPay
              }

              lastPaymentId = payRec.id
              paidMonths[compAtiva] = true
              quitadasNomes.push(compAtiva)
              mensalidadesBaixadasCount++
              compAtiva = addMonthsYyyyMm(compAtiva, 1)
            }

            // Criar lançamento financeiro de ENTRADA
            const ftx = new Record(txCol)
            ftx.set('conta', contaId)
            ftx.set('tipo', 'entrada')
            ftx.set('valor', valor)
            ftx.set('data', dataIso)
            ftx.set('descricao', `Mensalidade(s) ${quitadasNomes.join(', ')} - ${memberNome}`)
            ftx.set('origem', 'extrato')
            ftx.set('extrato_fingerprint', fingerprint)
            if (lastPaymentId) ftx.set('mensalidade', lastPaymentId)
            if (catMensalidadesId) ftx.set('categoria_rel', catMensalidadesId)
            if (subMensalidadesId) ftx.set('subcategoria_rel', subMensalidadesId)
            ftx.set('categoria', 'Receitas / Mensalidades')
            $app.save(ftx)

            aplicadasCount++
          } else {
            // Membro não encontrado -> enviar para revisão
            const rev = new Record(revCol)
            rev.set('conta', contaId)
            rev.set('tipo', 'entrada')
            rev.set('valor', valor)
            rev.set('data', dataIso)
            rev.set('descricao', descricao)
            rev.set('extrato_fingerprint', fingerprint)
            rev.set('status', 'pendente')
            rev.set('motivo_revisao', 'nao_identificada')
            $app.save(rev)
            revisoesCriadasCount++
            aplicadasCount++
          }
        } else {
          // 0.0.381 — HERANÇA POR DESCRIÇÃO NORMALIZADA: sem casamento com
          // associado, a entrada herda a categoria/subcategoria de lançamentos
          // anteriores classificados com a MESMA descrição normalizada (regra do
          // lote v0.0.376). Sem correspondência, segue para Pendentes de Revisão.
          const herdado = buscarHeranca(normalizeTextComp(descricao), 'entrada')

          if (herdado) {
            const ftx = new Record(txCol)
            ftx.set('conta', contaId)
            ftx.set('tipo', 'entrada')
            ftx.set('valor', valor)
            ftx.set('data', dataIso)
            ftx.set('descricao', descricao)
            ftx.set('origem', 'extrato')
            ftx.set('extrato_fingerprint', fingerprint)
            ftx.set('categoria_rel', herdado.categoria_rel)
            if (herdado.subcategoria_rel) ftx.set('subcategoria_rel', herdado.subcategoria_rel)
            if (herdado.categoria_nome) ftx.set('categoria', herdado.categoria_nome)
            $app.save(ftx)

            herdadasCount++
            aplicadasCount++
          } else {
            // Linha incerta ou não identificada -> Vai para finance_extrato_revisao
            const rev = new Record(revCol)
            rev.set('conta', contaId)
            rev.set('tipo', 'entrada')
            rev.set('valor', valor)
            rev.set('data', dataIso)
            rev.set('descricao', descricao)
            rev.set('extrato_fingerprint', fingerprint)
            rev.set('status', 'pendente')
            rev.set('motivo_revisao', classificacao === 'incerta' ? 'incerta' : 'nao_identificada')
            if (Array.isArray(item.candidatos) && item.candidatos.length > 0) {
              rev.set('candidatos_json', item.candidatos)
            }
            $app.save(rev)

            revisoesCriadasCount++
            aplicadasCount++
          }
        }
      }
    }

    return e.json(200, {
      success: true,
      message: `Importação processada com sucesso: ${aplicadasCount} movimentações processadas (${mensalidadesBaixadasCount} competências quitadas, ${despesasPendentesCount} despesas para classificação, ${herdadasCount} entradas herdadas de lançamentos anteriores, ${revisoesCriadasCount} entradas na fila de revisão, ${duplicadasPuladasCount} duplicadas ignoradas).`,
      aplicadasCount: aplicadasCount,
      mensalidadesBaixadasCount: mensalidadesBaixadasCount,
      despesasPendentesCount: despesasPendentesCount,
      revisoesCriadasCount: revisoesCriadasCount,
      herdadasCount: herdadasCount,
      duplicadasPuladasCount: duplicadasPuladasCount,
    })
  },
  $apis.requireAuth(),
)

// 3. RESOLVER ITEM DA FILA DE REVISÃO DO EXTRATO
// 0.0.376 — suporte a lote: body.aplicar_todas_iguais = true aplica a mesma resolução
// às demais linhas pendentes idênticas (mesma descrição normalizada, valor e tipo).
routerAdd(
  'POST',
  '/backend/v1/finance/extrato/revisao/resolver',
  (e) => {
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
    const revisaoId = String(body.revisao_id || '').trim()
    const acao = String(body.acao || '').trim() // 'baixar_mensalidade', 'classificar_despesa', 'classificar_receita', 'descartar'
    const authRecord = e.auth

    if (!revisaoId || !acao) {
      return e.json(400, { success: false, error: 'O ID do item e a ação são obrigatórios.' })
    }

    let revRec = null
    try {
      revRec = $app.findRecordById('finance_extrato_revisao', revisaoId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Item de revisão não encontrado.' })
    }

    if (revRec.getString('status') !== 'pendente') {
      return e.json(400, {
        success: false,
        error: 'Este item de extrato já foi resolvido ou descartado.',
      })
    }

    const userName = authRecord
      ? authRecord.getString('nome_completo') || authRecord.getString('name') || authRecord.email
      : 'Operador'

    const txCol = $app.findCollectionByNameOrId('finance_transactions')
    const paymentsCol = $app.findCollectionByNameOrId('payments')

    // Normalização de descrição p/ comparar linhas idênticas (mesma usada no preview do extrato)
    const normalizeTextLote = (str) => {
      if (!str) return ''
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    // Outras linhas PENDENTES idênticas (mesma descrição normalizada, valor e tipo), exceto a própria
    const findLinhasIguais = (revBase) => {
      const descNorm = normalizeTextLote(revBase.getString('descricao')).substring(0, 40)
      const valorCents = Math.round(Math.abs(revBase.getFloat('valor')) * 100)
      const tipoBase = revBase.getString('tipo')
      try {
        const todas = $app.findRecordsByFilter(
          'finance_extrato_revisao',
          'status = "pendente"',
          'data',
          5000,
          0,
        )
        const iguais = []
        for (let i = 0; i < todas.length; i++) {
          const r = todas[i]
          if (r.id === revBase.id) continue
          if (r.getString('tipo') !== tipoBase) continue
          if (Math.round(Math.abs(r.getFloat('valor')) * 100) !== valorCents) continue
          if (normalizeTextLote(r.getString('descricao')).substring(0, 40) !== descNorm) continue
          iguais.push(r)
        }
        return iguais
      } catch (_) {
        return []
      }
    }

    // Resolve UMA linha (a principal ou uma idêntica do lote).
    const processarLinha = (revLinha, bodyLinha) => {
      const acaoL = String(bodyLinha.acao || acao).trim()
      const contaIdL = revLinha.getString('conta')
      const valorL = revLinha.getFloat('valor')
      const dataIsoL = revLinha.getString('data') || new Date().toISOString()
      const descricaoL = revLinha.getString('descricao')
      const fingerprintL = revLinha.getString('extrato_fingerprint')

      if (acaoL === 'descartar') {
        revLinha.set('status', 'descartado')
        revLinha.set('resolvido_em', new Date().toISOString())
        revLinha.set('resolvido_por', userName)
        revLinha.set(
          'detalhes_resolucao',
          `Descartado por ${userName}: ${bodyLinha.motivo || 'Sem lançamento'}`,
        )
        $app.save(revLinha)

        return { ok: true, message: 'Item descartado com sucesso.' }
      }

      if (acaoL === 'baixar_mensalidade') {
        const memberId = String(bodyLinha.member_id || '').trim()
        if (!memberId) {
          return {
            ok: false,
            status: 400,
            error: 'O associado é obrigatório para baixa de mensalidade.',
          }
        }

        let mRec = null
        try {
          mRec = $app.findRecordById('members', memberId)
        } catch (_) {
          return { ok: false, status: 404, error: 'Associado não encontrado.' }
        }

        const memberNome = mRec.getString('nome')
        const memberCpf = mRec.getString('cpf')
        const baseMensalidade = mRec.getFloat('valormensal') || 105.0

        // Baixa FIFO
        let existingPayments = []
        try {
          const filterStr = memberCpf
            ? "member = '" + mRec.id + "' || cpf = '" + memberCpf + "'"
            : "member = '" + mRec.id + "'"
          existingPayments = $app.findRecordsByFilter(
            'payments',
            filterStr,
            'mes_referencia',
            500,
            0,
          )
        } catch (_) {}

        const paidMonths = {}
        const openPaymentsMap = {}

        for (let pIdx = 0; pIdx < existingPayments.length; pIdx++) {
          const p = existingPayments[pIdx]
          const mesRefStr = p.getString('mes_referencia') || ''
          if (!mesRefStr) continue
          const yyyyMm = mesRefStr.substring(0, 7)
          const st = p.getString('status')
          if (st === 'pago') paidMonths[yyyyMm] = true
          else if (st === 'pendente' || st === 'atrasado') {
            if (!openPaymentsMap[yyyyMm]) openPaymentsMap[yyyyMm] = p
          }
        }

        let oldestOpenInDb = ''
        const openKeys = Object.keys(openPaymentsMap).sort()
        if (openKeys.length > 0) oldestOpenInDb = openKeys[0]

        let latestPaid = ''
        const paidKeys = Object.keys(paidMonths).sort()
        if (paidKeys.length > 0) latestPaid = paidKeys[paidKeys.length - 1]

        let candidateFromPaid = ''
        if (latestPaid) {
          candidateFromPaid = addMonthsYyyyMm(latestPaid, 1)
        } else {
          const adesao = mRec.getString('adesao') || mRec.getString('data_inclusao') || ''
          candidateFromPaid = adesao
            ? adesao.substring(0, 7)
            : new Date().toISOString().substring(0, 7)
        }

        let oldestUnpaid =
          oldestOpenInDb && candidateFromPaid
            ? oldestOpenInDb < candidateFromPaid
              ? oldestOpenInDb
              : candidateFromPaid
            : oldestOpenInDb || candidateFromPaid

        let safety = 0
        while (paidMonths[oldestUnpaid] && safety < 120) {
          oldestUnpaid = addMonthsYyyyMm(oldestUnpaid, 1)
          safety++
        }

        let qtdQuitadas = 1
        if (baseMensalidade > 0 && valorL >= baseMensalidade * 1.5) {
          qtdQuitadas = Math.max(1, Math.round(valorL / baseMensalidade))
        }

        let lastPaymentId = ''
        let compAtiva = oldestUnpaid
        const quitadasNomes = []

        for (let q = 0; q < qtdQuitadas; q++) {
          let sCount = 0
          while (paidMonths[compAtiva] && sCount < 120) {
            compAtiva = addMonthsYyyyMm(compAtiva, 1)
            sCount++
          }

          const refDateIso = `${compAtiva}-01 00:00:00.000Z`
          let payRec = openPaymentsMap[compAtiva] || null
          const obsBaixa = `Baixa manual via extrato (revisão) por ${userName}`

          if (payRec) {
            payRec.set('status', 'pago')
            payRec.set('data_pagamento', dataIsoL)
            payRec.set('forma_cobranca', 'debito')
            payRec.set('operador', userName)
            payRec.set('origem', 'extrato')
            payRec.set('observacao', obsBaixa)
            payRec.set('valor_total_pago', baseMensalidade)
            if (!payRec.getString('cpf') && memberCpf) payRec.set('cpf', memberCpf)
            if (!payRec.getString('nome') && memberNome) payRec.set('nome', memberNome)
            $app.save(payRec)
          } else {
            const newPay = new Record(paymentsCol)
            newPay.set('member', mRec.id)
            newPay.set('cpf', memberCpf)
            newPay.set('nome', memberNome)
            newPay.set('mes_referencia', refDateIso)
            newPay.set('valor', baseMensalidade)
            newPay.set('desconto', 0)
            newPay.set('status', 'pago')
            newPay.set('forma_cobranca', 'debito')
            newPay.set('data_pagamento', dataIsoL)
            newPay.set('operador', userName)
            newPay.set('origem', 'extrato')
            newPay.set('observacao', obsBaixa)
            newPay.set('valor_total_pago', baseMensalidade)
            $app.save(newPay)
            payRec = newPay
          }

          lastPaymentId = payRec.id
          paidMonths[compAtiva] = true
          quitadasNomes.push(compAtiva)
          compAtiva = addMonthsYyyyMm(compAtiva, 1)
        }

        // Criar transação financeira
        const ftx = new Record(txCol)
        ftx.set('conta', contaIdL)
        ftx.set('tipo', 'entrada')
        ftx.set('valor', valorL)
        ftx.set('data', dataIsoL)
        ftx.set('descricao', `Mensalidade(s) ${quitadasNomes.join(', ')} - ${memberNome}`)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprintL)
        if (lastPaymentId) ftx.set('mensalidade', lastPaymentId)

        // Categoria Receitas / Mensalidades
        try {
          const catRec = $app.findFirstRecordByFilter('finance_categories', 'nome ~ "Receitas"')
          if (catRec) {
            ftx.set('categoria_rel', catRec.id)
            const subRec = $app.findFirstRecordByFilter(
              'finance_subcategories',
              `categoria = "${catRec.id}" && nome ~ "Mensalidades"`,
            )
            if (subRec) ftx.set('subcategoria_rel', subRec.id)
          }
        } catch (_) {}
        ftx.set('categoria', 'Receitas / Mensalidades')
        $app.save(ftx)

        revLinha.set('status', 'resolvido')
        revLinha.set('resolvido_em', new Date().toISOString())
        revLinha.set('resolvido_por', userName)
        revLinha.set(
          'detalhes_resolucao',
          `Baixado para ${memberNome} (${quitadasNomes.join(', ')})`,
        )
        $app.save(revLinha)

        return {
          ok: true,
          message: `Mensalidade baixada com sucesso para ${memberNome}: competência(s) ${quitadasNomes.join(', ')}.`,
        }
      }

      if (acaoL === 'classificar_despesa' || acaoL === 'classificar_receita') {
        const tipoTx = acaoL === 'classificar_despesa' ? 'saida' : 'entrada'
        const categoriaId = String(bodyLinha.categoria_id || '').trim()
        const subcategoriaId = String(bodyLinha.subcategoria_id || '').trim()
        const fornecedor = String(bodyLinha.fornecedor || '').trim()
        const historico = String(bodyLinha.descricao || descricaoL || '').trim()
        const obs = String(bodyLinha.observacao || '').trim()

        let catNome = ''
        let subNome = ''
        if (categoriaId) {
          try {
            const cRec = $app.findRecordById('finance_categories', categoriaId)
            catNome = cRec.getString('nome')
          } catch (_) {}
        }
        if (subcategoriaId) {
          try {
            const sRec = $app.findRecordById('finance_subcategories', subcategoriaId)
            subNome = sRec.getString('nome')
          } catch (_) {}
        }

        const ftx = new Record(txCol)
        ftx.set('conta', contaIdL)
        ftx.set('tipo', tipoTx)
        ftx.set('valor', valorL)
        ftx.set('data', dataIsoL)
        ftx.set('descricao', historico)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprintL)
        if (categoriaId) ftx.set('categoria_rel', categoriaId)
        if (subcategoriaId) ftx.set('subcategoria_rel', subcategoriaId)
        ftx.set('categoria', subNome ? `${catNome} / ${subNome}` : catNome)
        if (fornecedor) ftx.set('fornecedor', fornecedor)
        if (obs) ftx.set('observacao', obs)
        $app.save(ftx)

        revLinha.set('status', 'resolvido')
        revLinha.set('resolvido_em', new Date().toISOString())
        revLinha.set('resolvido_por', userName)
        revLinha.set('detalhes_resolucao', `Classificado em ${catNome} / ${subNome}`)
        $app.save(revLinha)

        return {
          ok: true,
          message: 'Lançamento financeiro classificado e registrado com sucesso na conta!',
        }
      }

      return { ok: false, status: 400, error: 'Ação não reconhecida.' }
    }

    // 1) Linha principal
    const resPrincipal = processarLinha(revRec, body)
    if (!resPrincipal.ok) {
      return e.json(resPrincipal.status || 400, {
        success: false,
        error: resPrincipal.error || 'Erro ao resolver pendência.',
      })
    }

    // 2) Lote (0.0.376): aplicar a mesma resolução às demais linhas pendentes idênticas
    let loteOk = 0
    let loteErro = 0
    if (body.aplicar_todas_iguais === true) {
      const iguais = findLinhasIguais(revRec)
      for (let i = 0; i < iguais.length; i++) {
        try {
          const r = processarLinha(iguais[i], body)
          if (r.ok) {
            loteOk++
          } else {
            loteErro++
          }
        } catch (_) {
          loteErro++
        }
      }
    }

    let message = resPrincipal.message
    if (body.aplicar_todas_iguais === true) {
      const total = loteOk + 1
      const sufixo =
        loteErro > 0 ? ` ${loteErro} linha(s) idêntica(s) não puderam ser processadas.` : ''
      if (acao === 'descartar') {
        message = `Lote aplicado: ${total} linha(s) descartada(s).${sufixo}`
      } else if (acao === 'baixar_mensalidade') {
        message = `Lote aplicado: ${total} linha(s) com mensalidade baixada.${sufixo}`
      } else {
        message = `Lote aplicado: ${total} linha(s) classificada(s).${sufixo}`
      }
    }

    return e.json(200, {
      success: true,
      message: message,
      lote: body.aplicar_todas_iguais === true,
      aplicadasCount: loteOk + 1,
      erroCount: loteErro,
    })
  },
  $apis.requireAuth(),
)

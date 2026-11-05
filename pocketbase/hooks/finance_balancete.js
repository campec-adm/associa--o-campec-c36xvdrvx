// Hook para Importação de Balancete do Sistema Antigo
// Suporta múltiplas contas e múltiplos meses no mesmo arquivo
// Rota registrada: POST /backend/v1/finance/balancete/executar

routerAdd(
  'POST',
  '/backend/v1/finance/balancete/executar',
  (e) => {
    // Normalização robusta de texto legado para encoding corrompido (CP1252 / ISO-8859-1 / CP437 lido como UTF-8)
    const normalizeLegacyEncoding = (str) => {
      if (!str) return ''
      let s = String(str)

      // 1. Entidades HTML
      s = s
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")

      // Casos específicos conhecidos
      s = s.replace(/DI-PLUSáAGIL/gi, 'DI-PLUS AGIL')

      // 2. Sequências compostas de mojibake DOS/CP437
      s = s.replace(/Ã├/g, 'Ç')

      // Mapeamento de CP437 box drawing characters:
      // '├' -> 'Ã', '┴' -> 'Á', '╔' -> 'É', '╩' -> 'Ê', '╙' -> 'Ó', '║' -> 'º'
      s = s
        .replace(/├/g, 'Ã')
        .replace(/┴/g, 'Á')
        .replace(/╔/g, 'É')
        .replace(/╩/g, 'Ê')
        .replace(/╙/g, 'Ó')
        .replace(/║/g, 'º')

      // Mapeamento geral de caracteres mojibake comuns UTF-8 / Windows-1252
      s = s
        .replace(/Ã¡/g, 'á')
        .replace(/Ã©/g, 'é')
        .replace(/Ã­/g, 'í')
        .replace(/Ã³/g, 'ó')
        .replace(/Ãº/g, 'ú')
        .replace(/Ã£/g, 'ã')
        .replace(/Ãµ/g, 'õ')
        .replace(/Ã¢/g, 'â')
        .replace(/Ãª/g, 'ê')
        .replace(/Ã´/g, 'ô')
        .replace(/Ã§/g, 'ç')
        .replace(/Ã/g, 'Á')
        .replace(/Ã‰/g, 'É')
        .replace(/Ã/g, 'Í')
        .replace(/Ã“/g, 'Ó')
        .replace(/Ãš/g, 'Ú')
        .replace(/Ãƒ/g, 'Ã')
        .replace(/Ã•/g, 'Õ')
        .replace(/Ã‚/g, 'Â')
        .replace(/ÃŠ/g, 'Ê')
        .replace(/Ã”/g, 'Ô')
        .replace(/Ã‡/g, 'Ç')

      // Palavras conhecidas com 'Ã' isolado que é 'Ç'
      s = s.replace(/GONÃALVES/g, 'GONÇALVES')
      s = s.replace(/SERVIÃOS/g, 'SERVIÇOS')
      s = s.replace(/SERVIÃO/g, 'SERVIÇO')
      s = s.replace(/FRANÃA/g, 'FRANÇA')
      s = s.replace(/POUPANÃA/g, 'POUPANÇA')
      s = s.replace(/GRAÃA/g, 'GRAÇA')

      // 'Ã' entre maiúsculas que não seja terminação ÃO/ÃE
      s = s.replace(/([A-Z])Ã([A-Z])/g, (match, p1, p2) => {
        if (p2 === 'O' || p2 === 'E') {
          return `${p1}Ã${p2}`
        }
        return `${p1}Ç${p2}`
      })

      // Vogais acentuadas minúsculas dentro de texto todo-em-maiúsculas
      const hasLowerPlainLetters = /[a-z]/.test(s.replace(/[áàãâéêíóõôúç]/g, ''))
      if (!hasLowerPlainLetters) {
        s = s
          .replace(/á/g, 'Á')
          .replace(/à/g, 'À')
          .replace(/ã/g, 'Ã')
          .replace(/â/g, 'Â')
          .replace(/é/g, 'É')
          .replace(/ê/g, 'Ê')
          .replace(/í/g, 'Í')
          .replace(/ó/g, 'Ó')
          .replace(/õ/g, 'Õ')
          .replace(/ô/g, 'Ô')
          .replace(/ú/g, 'Ú')
          .replace(/ç/g, 'Ç')
      }

      return s.replace(/\s+/g, ' ').trim()
    }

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

    // Carregar mapa de contas existentes (NUNCA alterar accounts.saldo_inicial)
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
    const memberById = {}
    for (let i = 0; i < members.length; i++) {
      const m = members[i]
      const nomeNorm = normalizeTextComp(m.getString('nome'))
      const parts = nomeNorm.split(' ').filter((p) => p.length >= 3)
      const item = {
        record: m,
        id: m.id,
        nomeNorm: nomeNorm,
        parts: parts,
        valormensal: m.getFloat('valormensal') || 105.0,
      }
      memberNameIndex.push(item)
      memberById[m.id] = item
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
        20000,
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
    let totalMensalidadesSemCompetencia = 0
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
      const mesPagamento = rawData.substring(0, 7) // AAAA-MM

      // Normalizar texto de descrição e favorecido para evitar caracteres corrompidos
      const rawDescricao = String(item.descricao || item.favorecido || '').trim()
      const descricao = normalizeLegacyEncoding(rawDescricao)
      const rawFornecedor = String(item.fornecedor || item.favorecido || '').trim()
      const fornecedor = normalizeLegacyEncoding(rawFornecedor)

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

      // 2. Se for PAGAMENTO (saída): tentar casar com despesa recorrente prevista antes de criar nova
      if (tipo === 'saida') {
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
          const fornNormLinha = normalizeTextComp(fornecedor || '')

          for (let cIdx = 0; cIdx < candidatasPrevistas.length; cIdx++) {
            const cand = candidatasPrevistas[cIdx]
            const candValor = cand.getFloat('valor')
            const candForn = normalizeTextComp(cand.getString('fornecedor') || '')
            const candDesc = normalizeTextComp(cand.getString('descricao') || '')

            const valorMatch = Math.abs(candValor - valor) < 0.05
            const textoMatch =
              (candForn &&
                (descNormLinha.includes(candForn) ||
                  fornNormLinha.includes(candForn) ||
                  candForn.includes(fornNormLinha))) ||
              (candDesc && (descNormLinha.includes(candDesc) || candDesc.includes(descNormLinha)))

            if (valorMatch && textoMatch) {
              txPrevistaCasada = cand
              break
            }
            if (!txPrevistaCasada && textoMatch && candForn.length >= 4) {
              txPrevistaCasada = cand
            }
            if (!txPrevistaCasada && valorMatch && candidatasPrevistas.length === 1) {
              txPrevistaCasada = cand
            }
          }
        } catch (eMatch) {
          console.warn('[finance_balancete] Erro ao buscar previsão para saída:', eMatch)
        }

        if (txPrevistaCasada) {
          // BAIXA AUTOMÁTICA NA PREVISTA
          txPrevistaCasada.set('status_pagamento', 'pago')
          txPrevistaCasada.set('data_pagamento_efetiva', dataIso)
          txPrevistaCasada.set('valor', valor)
          txPrevistaCasada.set('extrato_fingerprint', fingerprint)
          if (fornecedor && !txPrevistaCasada.getString('fornecedor')) {
            txPrevistaCasada.set('fornecedor', fornecedor)
          }
          if (item.categoria_rel_id) txPrevistaCasada.set('categoria_rel', item.categoria_rel_id)
          if (item.subcategoria_rel_id)
            txPrevistaCasada.set('subcategoria_rel', item.subcategoria_rel_id)
          txPrevistaCasada.set(
            'observacao',
            `${txPrevistaCasada.getString('observacao') || ''} [Baixado via balancete em ${dataIso.substring(0, 10)}]`.trim(),
          )
          $app.save(txPrevistaCasada)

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

          existingFingerprints[fingerprint] = true
          totalImportadas++
          totalDespesasClassificadas++
          continue
        }

        // Sem prevista para casar -> cria lançamento normal
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', 'saida')
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        ftx.set('descricao', descricao)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprint)
        ftx.set('fornecedor', fornecedor)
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
      // Se a categoria for Mensalidades / Sócios, tentar casar com associado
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
        const mId = memberCasado.id
        const mNome = memberCasado.getString('nome')
        const mCpf = memberCasado.getString('cpf')

        // Carregar mensalidades PENDENTES do associado ordenadas por mes_referencia ASC
        // REGRA FIFO REAL: só considerar competências com mes_referencia <= mês da data do pagamento
        let openPayments = []
        try {
          const allPays = $app.findRecordsByFilter(
            'payments',
            `member = "${mId}" && status = "pendente"`,
            'mes_referencia',
            500,
            0,
          )
          for (let p = 0; p < allPays.length; p++) {
            const pRec = allPays[p]
            const mesRef = (pRec.getString('mes_referencia') || '').substring(0, 7)
            if (mesRef && mesRef <= mesPagamento) {
              openPayments.push({ rec: pRec, mesRef: mesRef })
            }
          }
        } catch (_) {}

        // Se não houver pendente em aberto com competência <= mês do pagamento:
        // NUNCA criar payment novo com competência inventada!
        // Nesse caso, grava como entrada "outra receita" e conta em totalMensalidadesSemCompetencia.
        if (openPayments.length === 0) {
          const ftx = new Record(txCol)
          ftx.set('conta', contaId)
          ftx.set('tipo', 'entrada')
          ftx.set('valor', valor)
          ftx.set('data', dataIso)
          ftx.set('descricao', descricao || `Mensalidade ${mNome} (sem competência em aberto)`)
          ftx.set('fornecedor', fornecedor || mNome)
          ftx.set('origem', 'extrato')
          ftx.set('extrato_fingerprint', fingerprint)
          if (item.categoria_rel_id) ftx.set('categoria_rel', item.categoria_rel_id)
          if (item.subcategoria_rel_id) ftx.set('subcategoria_rel', item.subcategoria_rel_id)
          ftx.set('categoria', item.categoria_nome || item.categoria_original || 'Outras Receitas')
          $app.save(ftx)

          existingFingerprints[fingerprint] = true
          totalImportadas++
          totalOutrasReceitas++
          totalMensalidadesSemCompetencia++
          continue
        }

        // FIFO REAL: distribuir o valor pago nas competências pendentes
        // Enquanto o restante cobre a mensalidade da competência, baixe-a inteira;
        // se sobrar menos que a próxima mensalidade, baixe-a com valor_total_pago = restante.
        let restante = valor
        let ultimoPaymentId = ''
        const quitadasComps = []

        for (let p = 0; p < openPayments.length; p++) {
          if (restante <= 0.001) break

          const op = openPayments[p]
          const pRec = op.rec
          const valorCobrado =
            pRec.getFloat('valor') || memberCasado.getFloat('valormensal') || 105.0

          let valorBaixadoNesta = 0
          if (restante >= valorCobrado - 0.009) {
            valorBaixadoNesta = valorCobrado
            restante = Math.max(0, restante - valorCobrado)
          } else {
            valorBaixadoNesta = restante
            restante = 0
          }

          const obsBaixa = `Baixa via balancete antigo (${item.conta_nome || 'Conta'}) por ${userName}`
          pRec.set('status', 'pago')
          pRec.set('data_pagamento', dataIso)
          pRec.set('forma_cobranca', 'debito')
          pRec.set('operador', userName)
          pRec.set('origem', 'extrato')
          pRec.set('observacao', obsBaixa)
          pRec.set('valor_total_pago', valorBaixadoNesta)
          if (!pRec.getString('cpf') && mCpf) pRec.set('cpf', mCpf)
          if (!pRec.getString('nome') && mNome) pRec.set('nome', mNome)
          $app.save(pRec)

          ultimoPaymentId = pRec.id
          quitadasComps.push(op.mesRef)
          totalMensalidadesBaixadas++
        }

        // Lançamento financeiro da entrada
        const ftx = new Record(txCol)
        ftx.set('conta', contaId)
        ftx.set('tipo', 'entrada')
        ftx.set('valor', valor)
        ftx.set('data', dataIso)
        const compsStr = quitadasComps.length > 0 ? quitadasComps.join(', ') : mesPagamento
        ftx.set('descricao', `Mensalidade ${compsStr} - ${mNome}`)
        ftx.set('fornecedor', fornecedor || mNome)
        ftx.set('origem', 'extrato')
        ftx.set('extrato_fingerprint', fingerprint)
        if (ultimoPaymentId) ftx.set('mensalidade', ultimoPaymentId)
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
        ftx.set('fornecedor', fornecedor)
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
        totalMensalidadesSemCompetencia,
        totalDespesasClassificadas,
        totalOutrasReceitas,
      },
      avisosDataCorte,
    })
  },
  $apis.requireAuth(),
)

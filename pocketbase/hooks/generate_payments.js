// pocketbase/hooks/generate_payments.js
// Rotina centralizada de geração de mensalidades (usada pelo endpoint HTTP manual e pelo cron job automático)

// 1. Cron Job: Todo dia 1º do mês às 06:00 (horário de Brasília / São Paulo, ~09:00 UTC)
// Executado com cronAdd no pb_hooks
cronAdd('automacao_mensal_mensalidades', '0 9 1 * *', () => {
  console.log(
    '[Cron] Iniciando job agendado de automação mensal de mensalidades (dia 1º do mês)...',
  )
  try {
    const nowUtc = new Date()
    const spOffsetMs = -3 * 60 * 60 * 1000
    const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
    const d = new Date(Date.UTC(nowSp.getUTCFullYear(), nowSp.getUTCMonth(), 1, 0, 0, 0, 0))

    const ano = d.getUTCFullYear()
    const mes = String(d.getUTCMonth() + 1).padStart(2, '0')
    const refDateStr = ano + '-' + mes + '-01 00:00:00.000Z'
    const mesFormatado = mes + '/' + ano
    const operadorNome = 'sistema (automático)'

    const paymentsCol = $app.findCollectionByNameOrId('payments')
    // Isentos por vínculo (funcionario/diretoria/isencao_adm) ficam fora da geração:
    // só vinculo = 'associado' recebe mensalidade.
    let eligibleMembers = []
    let page = 0
    const pageSize = 500
    while (true) {
      const batch = $app.findRecordsByFilter(
        'members',
        "vinculo = 'associado'",
        'nome',
        pageSize,
        page * pageSize,
      )
      if (!batch || batch.length === 0) break
      eligibleMembers = eligibleMembers.concat(batch)
      if (batch.length < pageSize) break
      page++
    }

    let createdCount = 0
    let skippedCount = 0
    let totalValor = 0

    for (let i = 0; i < eligibleMembers.length; i++) {
      const m = eligibleMembers[i]
      const mid = m.id

      // FRENTE 1: Regra da adesão (vigente a partir de 01/11/2026, não retroativa)
      // Se a adesão for a partir de 01/11/2026:
      // - Adesões do dia 16 em diante no mês M NUNCA recebem cobrança no mês M (primeira competência é M+1).
      // - Para competências anteriores ao mês da adesão, associado nunca recebe cobrança.
      const rawAdesao = m.getString('adesao') || m.getString('data_inclusao') || ''
      if (rawAdesao) {
        const adMatch = rawAdesao.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/)
        if (adMatch) {
          const adAno = parseInt(adMatch[1], 10)
          const adMes = parseInt(adMatch[2], 10)
          const adDia = adMatch[3] ? parseInt(adMatch[3], 10) : 1
          const adYmd =
            adAno + '-' + String(adMes).padStart(2, '0') + '-' + String(adDia).padStart(2, '0')

          // Regra geral de não cobrança de competências anteriores à adesão
          const compYm = ano + '-' + mes
          const adYm = adAno + '-' + String(adMes).padStart(2, '0')
          if (compYm < adYm) {
            skippedCount++
            continue
          }

          // Regra específica vigente a partir de 01/11/2026:
          // Se adesao >= 2026-11-01 e dia > 15: NENHUMA cobrança no mês M de adesão
          if (adYmd >= '2026-11-01' && adDia > 15 && compYm === adYm) {
            skippedCount++
            continue
          }
        }
      }

      // Checar se já existe competência daquele mês (pago, pendente ou atrasado) para o associado
      // Pular associado que já tem a competência registrada (por ID do membro ou CPF)
      const mCpfClean = (m.getString('cpf') || '').replace(/\D/g, '').trim()
      let checkFilter = "member = '" + mid + "' && mes_referencia ~ '" + ano + '-' + mes + "'"
      if (mCpfClean) {
        checkFilter =
          "(member = '" +
          mid +
          "' || cpf = '" +
          mCpfClean +
          "') && mes_referencia ~ '" +
          ano +
          '-' +
          mes +
          "' && duplicado != true"
      }
      let existing = []
      try {
        existing = $app.findRecordsByFilter('payments', checkFilter, '', 1, 0)
      } catch (_) {}

      if (existing && existing.length > 0) {
        skippedCount++
        continue
      }

      let formaAssociado = 'holerite'
      const fd = m.getInt('formadesconto')
      if (fd === 1) formaAssociado = 'holerite'
      else if (fd === 2) formaAssociado = 'debito'
      else if (fd === 3) formaAssociado = 'boleto'

      const valorMensal = m.getFloat('valormensal') || 105.0

      // Copia cpf/nome do associado vinculado para o lançamento (0.0.258):
      // sem isso o CSV da exportação de mensalidades sai com CPF/nome vazios.
      const mCpf = (m.getString('cpf') || '').replace(/\D/g, '').trim()
      const mNome = m.getString('nome') || ''

      const payment = new Record(paymentsCol)
      payment.set('member', mid)
      payment.set('cpf', mCpf)
      payment.set('nome', mNome)
      payment.set('mes_referencia', refDateStr)
      payment.set('valor', valorMensal)
      payment.set('desconto', 0)
      payment.set('status', 'pendente')
      payment.set('forma_cobranca', formaAssociado)
      payment.set('origem', 'lote')
      payment.set('operador', operadorNome)
      payment.set('observacao', 'Gerado automaticamente pelo sistema (automação mensal)')

      $app.save(payment)
      createdCount++
      totalValor += valorMensal
    }

    console.log(
      '[Cron] Job de mensalidades finalizado com sucesso: ' +
        createdCount +
        ' criadas, ' +
        skippedCount +
        ' puladas',
    )
  } catch (err) {
    console.error('[Cron] Erro fatal no job de mensalidades:', err)
  }
})

// 1b. Etapa Asaas do cron mensal (0.0.399): boletos reais para associados formadesconto = 3.
// Extraída para pocketbase/hooks/asaas_boleto_mensal.js (cron 'asaas_boleto_mensal',
// 20 9 1 * *) para manter este arquivo intacto — roda logo após a geração local das
// mensalidades pendentes (0 9 1 * *) e é idempotente por asaas_payment_id.

// 2. Rota custom para geração manual (botão "Gerar Mensalidades" ou teste de automação)
routerAdd(
  'POST',
  '/backend/v1/mensalidades/gerar',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Acesso não autorizado. Faça login.' })
    }

    // Validação de perfil (apenas admin e analista podem gerar mensalidades em lote)
    const userPerfil = (authRecord.getString('perfil') || '').toLowerCase().trim()
    if (userPerfil && userPerfil !== 'admin' && userPerfil !== 'analista') {
      return e.json(403, {
        success: false,
        message: 'Apenas administradores e analistas podem gerar mensalidades em lote.',
      })
    }

    const body = e.requestInfo().body || {}
    const mesReferencia = body.mes_referencia // e.g. "2026-10-01" ou timestamp ISO
    const formaCobranca = body.forma_cobranca || 'holerite'
    const memberId = body.member_id // opcional

    if (!mesReferencia) {
      return e.json(400, { message: 'O campo mes_referencia é obrigatório.' })
    }

    // Identificar operador autenticado
    let operadorNome = 'sistema'
    if (authRecord) {
      operadorNome =
        authRecord.getString('nome_completo') ||
        authRecord.getString('name') ||
        authRecord.email ||
        'Administrador'
    }

    try {
      const d = new Date(mesReferencia)
      const ano = d.getUTCFullYear()
      const mes = String(d.getUTCMonth() + 1).padStart(2, '0')
      const refDateStr = ano + '-' + mes + '-01 00:00:00.000Z'
      const mesFormatado = mes + '/' + ano

      const paymentsCol = $app.findCollectionByNameOrId('payments')
      let filter = "vinculo = 'associado'"
      if (memberId) {
        filter += " && id = '" + memberId.replace(/'/g, '') + "'"
      }

      // Isentos por vínculo (funcionario/diretoria/isencao_adm) ficam fora da geração:
      // só vinculo = 'associado' recebe mensalidade.
      let eligibleMembers = []
      let page = 0
      const pageSize = 500
      while (true) {
        const batch = $app.findRecordsByFilter('members', filter, 'nome', pageSize, page * pageSize)
        if (!batch || batch.length === 0) break
        eligibleMembers = eligibleMembers.concat(batch)
        if (batch.length < pageSize) break
        page++
      }

      let createdCount = 0
      let skippedCount = 0
      let totalValor = 0

      for (let i = 0; i < eligibleMembers.length; i++) {
        const m = eligibleMembers[i]
        const mid = m.id

        // FRENTE 1: Regra da adesão (vigente a partir de 01/11/2026, não retroativa)
        const rawAdesao = m.getString('adesao') || m.getString('data_inclusao') || ''
        if (rawAdesao) {
          const adMatch = rawAdesao.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/)
          if (adMatch) {
            const adAno = parseInt(adMatch[1], 10)
            const adMes = parseInt(adMatch[2], 10)
            const adDia = adMatch[3] ? parseInt(adMatch[3], 10) : 1
            const adYmd =
              adAno + '-' + String(adMes).padStart(2, '0') + '-' + String(adDia).padStart(2, '0')

            const compYm = ano + '-' + mes
            const adYm = adAno + '-' + String(adMes).padStart(2, '0')
            if (compYm < adYm) {
              skippedCount++
              continue
            }

            // Se adesao >= 2026-11-01 e dia > 15: NENHUMA cobrança no mês M de adesão
            if (adYmd >= '2026-11-01' && adDia > 15 && compYm === adYm) {
              skippedCount++
              continue
            }
          }
        }

        // Checar se já existe competência daquele mês (pago, pendente ou atrasado) para o associado
        // Pular associado que já tem a competência registrada (por ID do membro ou CPF)
        const mCpfClean = (m.getString('cpf') || '').replace(/\D/g, '').trim()
        let checkFilter =
          "member = '" +
          mid +
          "' && mes_referencia ~ '" +
          ano +
          '-' +
          mes +
          "' && duplicado != true"
        if (mCpfClean) {
          checkFilter =
            "(member = '" +
            mid +
            "' || cpf = '" +
            mCpfClean +
            "') && mes_referencia ~ '" +
            ano +
            '-' +
            mes +
            "' && duplicado != true"
        }
        let existing = []
        try {
          existing = $app.findRecordsByFilter('payments', checkFilter, '', 1, 0)
        } catch (_) {}

        if (existing && existing.length > 0) {
          skippedCount++
          continue
        }

        let formaAssociado = formaCobranca
        const fd = m.getInt('formadesconto')
        if (fd === 1) formaAssociado = 'holerite'
        else if (fd === 2) formaAssociado = 'debito'
        else if (fd === 3) formaAssociado = 'boleto'

        const valorMensal = m.getFloat('valormensal') || 105.0

        // Copia cpf/nome do associado vinculado para o lançamento (0.0.258):
        // sem isso o CSV da exportação de mensalidades sai com CPF/nome vazios.
        const mCpf = (m.getString('cpf') || '').replace(/\D/g, '').trim()
        const mNome = m.getString('nome') || ''

        const payment = new Record(paymentsCol)
        payment.set('member', mid)
        payment.set('cpf', mCpf)
        payment.set('nome', mNome)
        payment.set('mes_referencia', refDateStr)
        payment.set('valor', valorMensal)
        payment.set('desconto', 0)
        payment.set('status', 'pendente')
        payment.set('forma_cobranca', formaAssociado)
        payment.set('origem', 'lote')
        payment.set('operador', operadorNome)
        payment.set(
          'observacao',
          operadorNome === 'sistema (automático)'
            ? 'Gerado automaticamente pelo sistema (automação mensal)'
            : 'Gerado manualmente em lote por ' + operadorNome,
        )

        $app.save(payment)
        createdCount++
        totalValor += valorMensal
      }

      return e.json(200, {
        success: true,
        created: createdCount,
        skipped: skippedCount,
        total_eligible: eligibleMembers.length,
        mes_referencia: refDateStr,
        operador: operadorNome,
      })
    } catch (err) {
      console.error('[Mensalidades] Erro na rota de geração:', err)
      return e.json(500, {
        success: false,
        message: 'Erro ao gerar mensalidades: ' + (err.message || String(err)),
      })
    }
  },
  $apis.requireAuth(),
)

// Endpoint autenticado para Registro Manual de Pagamento de Mensalidade com FIFO
// POST /backend/v1/mensalidades/registrar-manual
routerAdd(
  'POST',
  '/backend/v1/mensalidades/registrar-manual',
  (e) => {
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const authRecord = e.auth

    const memberId = String(body.member_id || '').trim()
    const rawValor = parseFloat(body.valor)
    const rawJuros = parseFloat(body.juros_multa || 0)
    const dataPagamentoRaw = String(body.data_pagamento || '').trim()
    const formaCobranca = String(body.forma_cobranca || 'boleto')
      .toLowerCase()
      .trim()
    const mesReferenciaAlvo = String(body.mes_referencia || '').trim() // ex.: '2026-09' ou 'auto'
    const observacao = String(body.observacao || '').trim()

    if (!memberId) {
      return e.json(400, { success: false, error: 'O associado (member_id) é obrigatório.' })
    }

    let memberRec = null
    try {
      memberRec = $app.findRecordById('members', memberId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Associado não encontrado no sistema.' })
    }

    const memberNome = memberRec.getString('nome') || 'Associado'
    const memberCpf = memberRec.getString('cpf') || ''
    const baseMensalidade = memberRec.getFloat('valormensal') || 105.0
    const valorPago = !isNaN(rawValor) && rawValor > 0 ? rawValor : baseMensalidade
    const jurosMulta = !isNaN(rawJuros) && rawJuros >= 0 ? rawJuros : 0

    const userName = authRecord
      ? authRecord.getString('nome_completo') || authRecord.getString('name') || authRecord.email
      : 'Operador'

    // Data de pagamento efetiva
    let dataPagamentoIso = new Date().toISOString()
    if (dataPagamentoRaw) {
      try {
        const d = new Date(dataPagamentoRaw)
        if (!isNaN(d.getTime())) {
          dataPagamentoIso = d.toISOString()
        }
      } catch (_) {}
    }

    // Buscar todos os pagamentos existentes do associado (por ID ou CPF)
    let existingPayments = []
    try {
      const filterStr = memberCpf
        ? "member = '" + memberRec.id + "' || cpf = '" + memberCpf + "'"
        : "member = '" + memberRec.id + "'"
      existingPayments = $app.findRecordsByFilter('payments', filterStr, 'mes_referencia', 500, 0)
    } catch (_) {}

    // Separar os meses já pagos e os em aberto
    const paidMonths = {} // YYYY-MM -> true
    const openPaymentsMap = {} // YYYY-MM -> Record

    for (let i = 0; i < existingPayments.length; i++) {
      const p = existingPayments[i]
      const mesRefStr = p.getString('mes_referencia') || ''
      if (!mesRefStr) continue
      const yyyyMm = mesRefStr.substring(0, 7)
      const st = p.getString('status')
      if (st === 'pago') {
        paidMonths[yyyyMm] = true
      } else if (st === 'pendente' || st === 'atrasado') {
        if (!openPaymentsMap[yyyyMm]) {
          openPaymentsMap[yyyyMm] = p
        }
      }
    }

    // Função auxiliar para manipular competências (YYYY-MM)
    const addMonths = (yyyyMm, count) => {
      const parts = yyyyMm.split('-')
      let y = parseInt(parts[0], 10)
      let m = parseInt(parts[1], 10) - 1 + count
      const d = new Date(Date.UTC(y, m, 1))
      const ny = d.getUTCFullYear()
      const nm = String(d.getUTCMonth() + 1).padStart(2, '0')
      return `${ny}-${nm}`
    }

    // FIFO ESTRITO: Encontrar a competência mais antiga não quitada
    // 1. Menor mês em aberto já registrado no banco (pendente/atrasado)
    let oldestOpenInDb = ''
    const openKeys = Object.keys(openPaymentsMap).sort()
    if (openKeys.length > 0) {
      oldestOpenInDb = openKeys[0]
    }

    // 2. Próximo mês imediatamente após a última competência paga
    let latestPaid = ''
    const paidKeys = Object.keys(paidMonths).sort()
    if (paidKeys.length > 0) {
      latestPaid = paidKeys[paidKeys.length - 1]
    }

    let candidateFromPaid = ''
    if (latestPaid) {
      candidateFromPaid = addMonths(latestPaid, 1)
    } else {
      const adesao = memberRec.getString('adesao') || memberRec.getString('data_inclusao') || ''
      if (adesao) {
        candidateFromPaid = adesao.substring(0, 7)
      } else {
        const now = new Date()
        candidateFromPaid = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      }
    }

    let oldestUnpaid = ''
    if (oldestOpenInDb && candidateFromPaid) {
      oldestUnpaid = oldestOpenInDb < candidateFromPaid ? oldestOpenInDb : candidateFromPaid
    } else {
      oldestUnpaid = oldestOpenInDb || candidateFromPaid
    }

    // Avançar se porventura estiver marcada como paga
    let iter = 0
    while (paidMonths[oldestUnpaid] && iter < 120) {
      oldestUnpaid = addMonths(oldestUnpaid, 1)
      iter++
    }

    // Regra FIFO: Quitar primeiro a competência mais antiga em aberto (09/2026 antes de 10/2026)
    // Se for enviado mes_referencia específico que seja mais antigo que oldestUnpaid (e não pago), respeita;
    // caso contrário, a regra FIFO obriga a começar pela mais antiga em aberto (oldestUnpaid).
    const isExplicitComp = mesReferenciaAlvo && mesReferenciaAlvo !== 'auto'
    let startMonth = oldestUnpaid
    if (isExplicitComp) {
      const expMonth = mesReferenciaAlvo.substring(0, 7)
      if (expMonth < oldestUnpaid && !paidMonths[expMonth]) {
        startMonth = expMonth
      }
    }

    // Calcular quantas competências o valor pago cobre (ou se qtd_competencias for enviada)
    const valorPrincipal = Math.max(0, valorPago - jurosMulta)
    let qtdCompetencias = 1
    if (body.qtd_competencias && parseInt(body.qtd_competencias, 10) > 0) {
      qtdCompetencias = parseInt(body.qtd_competencias, 10)
    } else if (baseMensalidade > 0 && valorPrincipal >= baseMensalidade * 1.5) {
      qtdCompetencias = Math.max(1, Math.round(valorPrincipal / baseMensalidade))
    }

    const quitadasList = []
    let currentComp = startMonth
    const paymentsCol = $app.findCollectionByNameOrId('payments')

    // Número sequencial do recibo (RC-0001, RC-0002, ...) — UM número por emissão
    // de recibo, mesmo quando a baixa quita várias competências de uma vez.
    // Persistido em app_counters (chave 'recibo_pagamento') e gravado em cada
    // pagamento quitado (campo numero_recibo) para que a reimpressão mantenha
    // exatamente o mesmo número.
    let numeroRecibo = ''
    let contadorTentativas = 0
    while (!numeroRecibo && contadorTentativas < 5) {
      contadorTentativas++
      try {
        let counterRec = null
        try {
          counterRec = $app.findFirstRecordByFilter('app_counters', "chave = 'recibo_pagamento'")
        } catch (nf) {
          counterRec = null
        }
        let novoValor = 1
        if (counterRec) {
          novoValor = (counterRec.getInt('valor') || 0) + 1
          counterRec.set('valor', novoValor)
          $app.save(counterRec)
        } else {
          const countersCol = $app.findCollectionByNameOrId('app_counters')
          counterRec = new Record(countersCol)
          counterRec.set('chave', 'recibo_pagamento')
          counterRec.set('valor', 1)
          $app.save(counterRec)
        }
        numeroRecibo = 'RC-' + String(novoValor).padStart(4, '0')
      } catch (ctrErr) {
        console.log(
          '[RECIBO] Erro ao incrementar contador (tentativa ' + contadorTentativas + '):',
          ctrErr,
        )
      }
    }

    for (let c = 0; c < qtdCompetencias; c++) {
      let safetyCounter = 0
      while (paidMonths[currentComp] && safetyCounter < 120) {
        currentComp = addMonths(currentComp, 1)
        safetyCounter++
      }

      const refDateIso = `${currentComp}-01 00:00:00.000Z`
      let recToSave = openPaymentsMap[currentComp] || null

      const isFirst = c === 0
      const encargoParcela = isFirst ? jurosMulta : 0
      const totalPagoParcela = baseMensalidade + encargoParcela

      let obsFinal = observacao
        ? `Baixa manual por ${userName}: ${observacao}`
        : `Baixa manual de mensalidade por ${userName}`

      if (encargoParcela > 0.009) {
        const jurosFmt = encargoParcela.toFixed(2).replace('.', ',')
        obsFinal += ` (juros/multa R$ ${jurosFmt})`
      }

      if (recToSave) {
        recToSave.set('status', 'pago')
        recToSave.set('data_pagamento', dataPagamentoIso)
        recToSave.set('forma_cobranca', formaCobranca)
        recToSave.set('operador', userName)
        recToSave.set('origem', 'manual')
        recToSave.set('observacao', obsFinal)
        recToSave.set('valor', baseMensalidade)
        recToSave.set('juros_multa', encargoParcela)
        recToSave.set('valor_total_pago', totalPagoParcela)
        if (numeroRecibo) recToSave.set('numero_recibo', numeroRecibo)
        // Regra (0.0.257): preencher também quando o registro antigo tinha cpf/nome
        // vazios mas member preenchido (conciliações Asaas anteriores a essa gravação)
        if (!recToSave.getString('cpf') && memberCpf) recToSave.set('cpf', memberCpf)
        if (!recToSave.getString('nome') && memberNome) recToSave.set('nome', memberNome)
        if (!recToSave.getString('member') && memberRec.id) recToSave.set('member', memberRec.id)
        if (!recToSave.getString('cpf') && memberRec.getString('cpf'))
          recToSave.set('cpf', memberRec.getString('cpf'))
        if (!recToSave.getString('nome') && memberRec.getString('nome'))
          recToSave.set('nome', memberRec.getString('nome'))
        $app.save(recToSave)
      } else {
        const newPay = new Record(paymentsCol)
        newPay.set('member', memberRec.id)
        newPay.set('cpf', memberCpf)
        newPay.set('nome', memberNome)
        newPay.set('mes_referencia', refDateIso)
        newPay.set('valor', baseMensalidade)
        newPay.set('desconto', 0)
        newPay.set('status', 'pago')
        newPay.set('forma_cobranca', formaCobranca)
        newPay.set('data_pagamento', dataPagamentoIso)
        newPay.set('operador', userName)
        newPay.set('origem', 'manual')
        newPay.set('observacao', obsFinal)
        newPay.set('juros_multa', encargoParcela)
        newPay.set('valor_total_pago', totalPagoParcela)
        if (numeroRecibo) newPay.set('numero_recibo', numeroRecibo)
        $app.save(newPay)
        recToSave = newPay
      }

      paidMonths[currentComp] = true
      delete openPaymentsMap[currentComp]
      quitadasList.push({
        id: recToSave.id,
        mes_referencia: currentComp,
        valor: baseMensalidade,
        valor_total_pago: totalPagoParcela,
        juros_multa: encargoParcela,
        numero_recibo: numeroRecibo,
      })

      // Se a forma de cobrança for Dinheiro / Espécie, lançar automaticamente no Financeiro na conta Caixa
      if (formaCobranca === 'dinheiro' && totalPagoParcela > 0) {
        try {
          // Buscar conta do tipo caixa ativa
          let caixaAccount = null
          try {
            caixaAccount = $app.findFirstRecordByFilter(
              'accounts',
              "tipo = 'caixa' && ativa = true",
            )
          } catch (_) {
            try {
              caixaAccount = $app.findFirstRecordByFilter('accounts', "tipo = 'caixa'")
            } catch (_) {}
          }

          if (caixaAccount) {
            const ftxCol = $app.findCollectionByNameOrId('finance_transactions')
            const ftx = new Record(ftxCol)
            ftx.set('conta', caixaAccount.id)
            ftx.set('tipo', 'entrada')
            ftx.set('valor', totalPagoParcela)
            ftx.set('data', dataPagamentoIso)
            ftx.set('descricao', `Mensalidade ${currentComp} - ${memberNome} (dinheiro/espécie)`)
            ftx.set('origem', 'mensalidade')
            ftx.set('mensalidade', recToSave.id)
            $app.save(ftx)
          }
        } catch (errTx) {
          console.log('[FINANCE_TX] Erro ao registrar entrada no caixa:', errTx)
        }
      }

      currentComp = addMonths(currentComp, 1)
    }

    const remanescentesAbertas = Object.keys(openPaymentsMap).sort()

    const formatCompPt = (compStr) => {
      const parts = compStr.split('-')
      if (parts.length === 2) {
        return `${parts[1]}/${parts[0]}`
      }
      return compStr
    }

    const quitadasNomes = quitadasList.map((q) => formatCompPt(q.mes_referencia)).join(', ')
    let msgRetorno = `Pagamento registrado com sucesso! Competência(s) quitada(s): ${quitadasNomes}.`
    if (remanescentesAbertas.length > 0) {
      const abertasNomes = remanescentesAbertas.map(formatCompPt).join(', ')
      msgRetorno += ` Permanece(m) em aberto: ${abertasNomes}.`
    }

    return e.json(200, {
      success: true,
      message: msgRetorno,
      numero_recibo: numeroRecibo,
      quitadas: quitadasList,
      em_aberto: remanescentesAbertas.map((c) => ({
        mes_referencia: c,
        payment_id: openPaymentsMap[c] ? openPaymentsMap[c].id : null,
      })),
      member: {
        id: memberRec.id,
        nome: memberNome,
        cpf: memberCpf,
      },
    })
  },
  $apis.requireAuth(),
)

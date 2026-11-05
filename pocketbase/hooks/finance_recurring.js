/**
 * pocketbase/hooks/finance_recurring.js
 *
 * Módulo de Despesas Recorrentes:
 * 1. Cron noturno (diário às 03:30) para gerar lançamentos previstos das despesas ativas do mês cuja data chegou
 * 2. Endpoint POST /backend/v1/financeiro/recorrentes/gerar para geração manual/sob demanda (idempotente)
 * 3. Endpoint POST /backend/v1/financeiro/recorrentes/baixar para marcar transação recorrente como paga
 *
 * NOTA DE ESCOPO: Todas as funções utilitárias devem ser declaradas dentro do escopo de cada callback
 * para compatibilidade estrita com a pool de VMs do PocketBase JSVM v0.23+.
 */

// 1. Cron noturno às 03:30 da madrugada
cronAdd('finance_recurring_nightly', '30 3 * * *', () => {
  try {
    const formatCompetencia = (year, month) => {
      const m = String(month).padStart(2, '0')
      return `${year}-${m}`
    }

    const getCompetenciaDate = (year, month, day) => {
      const maxDay = new Date(year, month, 0).getDate()
      const actualDay = Math.min(day, maxDay)
      const dStr = String(actualDay).padStart(2, '0')
      const mStr = String(month).padStart(2, '0')
      return `${year}-${mStr}-${dStr} 00:00:00.000Z`
    }

    const now = new Date()
    const targetYear = now.getFullYear()
    const targetMonth = now.getMonth() + 1
    const todayDay = now.getDate()
    const compStr = formatCompetencia(targetYear, targetMonth)

    const recorrentes = $app.findRecordsByFilter(
      'finance_recurring_expenses',
      'ativa = true',
      'dia_vencimento',
      1000,
      0,
    )

    const txCol = $app.findCollectionByNameOrId('finance_transactions')
    let criados = 0
    let ignorados = 0
    let puladosPorData = 0

    for (let i = 0; i < recorrentes.length; i++) {
      const rec = recorrentes[i]
      const recId = rec.id
      const diaVenc = rec.getInt('dia_vencimento') || 10
      const descricao = rec.getString('descricao')
      const tipoValor = rec.getString('tipo_valor')
      const valorBase = rec.getFloat('valor_base') || 0
      const ultimoValor = rec.getFloat('ultimo_valor_efetivado') || 0
      const contaId = rec.getString('conta')
      const catId = rec.getString('categoria_rel')
      const subId = rec.getString('subcategoria_rel')
      const favorecido = rec.getString('favorecido')
      const dataInicio = rec.getString('data_inicio')
      const dataFim = rec.getString('data_fim')

      if (dataInicio && dataInicio.substring(0, 7) > compStr) {
        puladosPorData++
        continue
      }
      if (dataFim && dataFim.substring(0, 7) < compStr) {
        puladosPorData++
        continue
      }

      // No cron noturno, só gera se o dia do vencimento já chegou
      if (diaVenc > todayDay) {
        puladosPorData++
        continue
      }

      const existing = $app.findRecordsByFilter(
        'finance_transactions',
        `recorrente = "${recId}" && competencia = "${compStr}"`,
        '-created',
        1,
        0,
      )

      if (existing && existing.length > 0) {
        ignorados++
        continue
      }

      let valorLancamento = valorBase
      if (tipoValor === 'variavel') {
        valorLancamento = ultimoValor > 0 ? ultimoValor : valorBase
      }

      const dataVencIso = getCompetenciaDate(targetYear, targetMonth, diaVenc)

      const novaTx = new Record(txCol)
      novaTx.set('conta', contaId)
      novaTx.set('tipo', 'saida')
      novaTx.set('valor', valorLancamento)
      novaTx.set('data', dataVencIso)
      novaTx.set('descricao', `${descricao} (Ref. ${compStr})`)
      if (catId) novaTx.set('categoria_rel', catId)
      if (subId) novaTx.set('subcategoria_rel', subId)
      if (favorecido) novaTx.set('fornecedor', favorecido)
      novaTx.set('origem', 'despesa')
      novaTx.set('recorrente', recId)
      novaTx.set('competencia', compStr)
      novaTx.set('status_pagamento', 'pendente')
      novaTx.set(
        'observacao',
        `Despesa recorrente mensal gerada automaticamente (${tipoValor === 'fixo' ? 'valor fixo' : 'valor variável projetado'}). Vencimento dia ${diaVenc}.`,
      )

      $app.save(novaTx)
      criados++
    }

    console.log(
      `[finance_recurring] Cron executado para ${compStr}: ${criados} criados, ${ignorados} já existiam, ${puladosPorData} pulados`,
    )
  } catch (err) {
    console.error(`[finance_recurring] Erro no cron noturno:`, err)
  }
})

// 2. Endpoint manual de geração (admin/analista)
routerAdd('POST', '/backend/v1/financeiro/recorrentes/gerar', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { error: 'Não autorizado' })
  }
  const perfil = auth.getString('perfil')
  if (perfil !== 'admin' && perfil !== 'analista') {
    return e.json(403, { error: 'Acesso restrito a administradores e analistas' })
  }

  try {
    const formatCompetencia = (year, month) => {
      const m = String(month).padStart(2, '0')
      return `${year}-${m}`
    }

    const getCompetenciaDate = (year, month, day) => {
      const maxDay = new Date(year, month, 0).getDate()
      const actualDay = Math.min(day, maxDay)
      const dStr = String(actualDay).padStart(2, '0')
      const mStr = String(month).padStart(2, '0')
      return `${year}-${mStr}-${dStr} 00:00:00.000Z`
    }

    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const competencia = body.competencia || null
    const recorrenteId = body.recorrenteId || null
    const apenasAteHoje = body.apenasAteHoje === true

    const now = new Date()
    let targetYear = now.getFullYear()
    let targetMonth = now.getMonth() + 1
    const todayDay = now.getDate()

    if (competencia) {
      const parts = competencia.split('-')
      if (parts.length === 2) {
        targetYear = parseInt(parts[0], 10)
        targetMonth = parseInt(parts[1], 10)
      }
    }

    const compStr = formatCompetencia(targetYear, targetMonth)

    let filter = 'ativa = true'
    if (recorrenteId) {
      filter += ` && id = "${recorrenteId}"`
    }

    const recorrentes = $app.findRecordsByFilter(
      'finance_recurring_expenses',
      filter,
      'dia_vencimento',
      1000,
      0,
    )

    const txCol = $app.findCollectionByNameOrId('finance_transactions')
    let criados = 0
    let ignorados = 0
    let puladosPorData = 0
    const detalhes = []

    for (let i = 0; i < recorrentes.length; i++) {
      const rec = recorrentes[i]
      const recId = rec.id
      const diaVenc = rec.getInt('dia_vencimento') || 10
      const descricao = rec.getString('descricao')
      const tipoValor = rec.getString('tipo_valor')
      const valorBase = rec.getFloat('valor_base') || 0
      const ultimoValor = rec.getFloat('ultimo_valor_efetivado') || 0
      const contaId = rec.getString('conta')
      const catId = rec.getString('categoria_rel')
      const subId = rec.getString('subcategoria_rel')
      const favorecido = rec.getString('favorecido')
      const dataInicio = rec.getString('data_inicio')
      const dataFim = rec.getString('data_fim')

      if (dataInicio && dataInicio.substring(0, 7) > compStr) {
        puladosPorData++
        continue
      }
      if (dataFim && dataFim.substring(0, 7) < compStr) {
        puladosPorData++
        continue
      }

      const isCurrentMonth = targetYear === now.getFullYear() && targetMonth === now.getMonth() + 1
      if (apenasAteHoje && isCurrentMonth && diaVenc > todayDay) {
        puladosPorData++
        continue
      }

      const existing = $app.findRecordsByFilter(
        'finance_transactions',
        `recorrente = "${recId}" && competencia = "${compStr}"`,
        '-created',
        1,
        0,
      )

      if (existing && existing.length > 0) {
        ignorados++
        detalhes.push({
          recorrenteId: recId,
          descricao,
          competencia: compStr,
          status: 'ja_existente',
          txId: existing[0].id,
          valor: existing[0].getFloat('valor'),
          status_pagamento: existing[0].getString('status_pagamento'),
        })
        continue
      }

      let valorLancamento = valorBase
      if (tipoValor === 'variavel') {
        valorLancamento = ultimoValor > 0 ? ultimoValor : valorBase
      }

      const dataVencIso = getCompetenciaDate(targetYear, targetMonth, diaVenc)

      const novaTx = new Record(txCol)
      novaTx.set('conta', contaId)
      novaTx.set('tipo', 'saida')
      novaTx.set('valor', valorLancamento)
      novaTx.set('data', dataVencIso)
      novaTx.set('descricao', `${descricao} (Ref. ${compStr})`)
      if (catId) novaTx.set('categoria_rel', catId)
      if (subId) novaTx.set('subcategoria_rel', subId)
      if (favorecido) novaTx.set('fornecedor', favorecido)
      novaTx.set('origem', 'despesa')
      novaTx.set('recorrente', recId)
      novaTx.set('competencia', compStr)
      novaTx.set('status_pagamento', 'pendente')
      novaTx.set(
        'observacao',
        `Despesa recorrente mensal gerada (${tipoValor === 'fixo' ? 'valor fixo' : 'valor variável projetado'}). Vencimento dia ${diaVenc}.`,
      )

      $app.save(novaTx)
      criados++
      detalhes.push({
        recorrenteId: recId,
        descricao,
        competencia: compStr,
        status: 'criado',
        txId: novaTx.id,
        valor: valorLancamento,
        status_pagamento: 'pendente',
      })
    }

    return e.json(200, {
      success: true,
      resultado: {
        competencia: compStr,
        totalRecorrentes: recorrentes.length,
        criados,
        ignorados,
        puladosPorData,
        detalhes,
      },
    })
  } catch (err) {
    console.error('[finance_recurring] Erro ao gerar recorrentes:', err)
    return e.json(500, { error: err.message || 'Erro ao gerar lançamentos' })
  }
})

// 3. Endpoint para marcar transação recorrente como paga (baixa manual)
routerAdd('POST', '/backend/v1/financeiro/recorrentes/baixar', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { error: 'Não autorizado' })
  }
  const perfil = auth.getString('perfil')
  if (perfil !== 'admin' && perfil !== 'analista') {
    return e.json(403, { error: 'Acesso restrito a administradores e analistas' })
  }

  try {
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const transactionId = body.transactionId
    const dataPagamento = body.dataPagamento || new Date().toISOString().substring(0, 10)
    const valorEfetivo =
      body.valor !== undefined && body.valor !== null ? parseFloat(body.valor) : null

    if (!transactionId) {
      return e.json(400, { error: 'transactionId obrigatório' })
    }

    const tx = $app.findRecordById('finance_transactions', transactionId)
    if (!tx) {
      return e.json(404, { error: 'Transação não encontrada' })
    }

    tx.set('status_pagamento', 'pago')
    tx.set('data_pagamento_efetiva', `${dataPagamento} 00:00:00.000Z`)
    if (valorEfetivo !== null && !isNaN(valorEfetivo) && valorEfetivo > 0) {
      tx.set('valor', valorEfetivo)
    }
    $app.save(tx)

    // Se ligada a recorrente, atualizar ultimo_valor_efetivado da recorrente
    const recId = tx.getString('recorrente')
    if (recId) {
      try {
        const rec = $app.findRecordById('finance_recurring_expenses', recId)
        if (rec) {
          const valorPago =
            valorEfetivo !== null && valorEfetivo > 0 ? valorEfetivo : tx.getFloat('valor')
          rec.set('ultimo_valor_efetivado', valorPago)
          $app.save(rec)
        }
      } catch (eRec) {
        console.warn('[finance_recurring] Erro ao atualizar recorrente:', eRec)
      }
    }

    return e.json(200, {
      success: true,
      transactionId: tx.id,
      status: 'pago',
      valor: tx.getFloat('valor'),
      dataPagamento,
    })
  } catch (err) {
    console.error('[finance_recurring] Erro ao baixar transação:', err)
    return e.json(500, { error: err.message || 'Erro ao realizar baixa da despesa' })
  }
})

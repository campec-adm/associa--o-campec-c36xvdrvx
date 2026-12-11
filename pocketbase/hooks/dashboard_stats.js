// Endpoint otimizado para o dashboard da tela inicial (Index)
// GET /backend/v1/dashboard/stats
// Executa agregações SQLite diretas em vez de trafegar 4.300+ associados, mensalidades e excluídos

// Handler compartilhado: registrado em /backend/v1/dashboard-stats (rota oficial do frontend)
// e mantido em /backend/v1/dashboard/stats por compatibilidade.
const dashboardStatsHandler = (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login.',
    })
  }

  try {
    // 1. Total de associados na coleção members
    const totalMembersRow = new DynamicModel({ total: 0 })
    $app.db().newQuery('SELECT COUNT(*) AS total FROM members').one(totalMembersRow)
    const totalAssociados = Number(totalMembersRow.total) || 0

    // 2. Isentos: vinculo IN ('funcionario', 'diretoria')
    const isentosRow = new DynamicModel({ total: 0 })
    $app
      .db()
      .newQuery(
        "SELECT COUNT(*) AS total FROM members WHERE vinculo IN ('funcionario', 'diretoria', 'isencao_adm')",
      )
      .one(isentosRow)
    const isentosCount = Number(isentosRow.total) || 0

    // 3. Meios de pagamento (base: associados ativos que NÃO são isentos e data_exclusao vazia/nula)
    // Agrupamento por formadesconto
    const meiosRows = arrayOf(new DynamicModel({ formadesconto: 0, count: 0 }))
    $app
      .db()
      .newQuery(`
          SELECT formadesconto, COUNT(*) AS count
          FROM members
          WHERE (data_exclusao IS NULL OR data_exclusao = '')
            AND (vinculo IS NULL OR (vinculo != 'funcionario' AND vinculo != 'diretoria' AND vinculo != 'isencao_adm'))
          GROUP BY formadesconto
        `)
      .all(meiosRows)

    let holeriteCount = 0
    let debitoCount = 0
    let boletoCount = 0
    let naoDefinidoCount = 0
    let totalElegiveis = 0

    for (let i = 0; i < meiosRows.length; i++) {
      const r = meiosRows[i]
      const count = Number(r.count) || 0
      const forma = Number(r.formadesconto)
      totalElegiveis += count

      if (forma === 1) {
        holeriteCount += count
      } else if (forma === 2) {
        debitoCount += count
      } else if (forma === 3) {
        boletoCount += count
      } else {
        naoDefinidoCount += count
      }
    }

    const baseCalculo = totalElegiveis > 0 ? totalElegiveis : 1
    const totalBaseAssociados = totalAssociados > 0 ? totalAssociados : 1

    const meiosPagamento = {
      totalElegiveis,
      isentosCount,
      isentosPct: Math.round((isentosCount / totalBaseAssociados) * 100),
      holerite: {
        count: holeriteCount,
        pct: Math.round((holeriteCount / baseCalculo) * 100),
      },
      debito: {
        count: debitoCount,
        pct: Math.round((debitoCount / baseCalculo) * 100),
      },
      boleto: {
        count: boletoCount,
        pct: Math.round((boletoCount / baseCalculo) * 100),
      },
      naoDefinido: {
        count: naoDefinidoCount,
        pct: Math.round((naoDefinidoCount / baseCalculo) * 100),
      },
    }

    // 4. Distribuição por categoria (agrupado no banco)
    const catRows = arrayOf(new DynamicModel({ categoria: '', count: 0 }))
    $app
      .db()
      .newQuery(`
          SELECT categoria, COUNT(*) AS count
          FROM members
          GROUP BY categoria
        `)
      .all(catRows)

    const rawCategoriaCounts = {}
    for (let i = 0; i < catRows.length; i++) {
      const catKey =
        catRows[i].categoria !== null && catRows[i].categoria !== undefined
          ? String(catRows[i].categoria)
          : 'sem_categoria'
      rawCategoriaCounts[catKey] = Number(catRows[i].count) || 0
    }

    // 5. Aniversariantes do mês atual
    // Extrair mês com strftime('%m', dtanasc) ou substr(dtanasc, 6, 2)
    const currentMonthNum = new Date().getMonth() + 1 // 1..12
    const currentMonthStr = String(currentMonthNum).padStart(2, '0')

    const anivRows = arrayOf(
      new DynamicModel({
        id: '',
        nome: '',
        dtanasc: '',
        telefone: '',
      }),
    )
    // Evitar .bind({ m: ... }) no JSVM do PocketBase que pode falhar com GoError: Invalid variable type: must be a NullStringMap
    // currentMonthStr é sempre 2 dígitos validados (01..12)
    const safeMonthLiteral = `'${currentMonthStr.replace(/[^0-9]/g, '')}'`
    $app
      .db()
      .newQuery(`
          SELECT id, nome, dtanasc, telefone
          FROM members
          WHERE dtanasc IS NOT NULL AND dtanasc != ''
            AND (strftime('%m', dtanasc) = ${safeMonthLiteral} OR substr(dtanasc, 6, 2) = ${safeMonthLiteral})
          ORDER BY substr(dtanasc, 9, 2) ASC, nome ASC
        `)
      .all(anivRows)
    const aniversariantes = anivRows.map((r) => ({
      id: String(r.id),
      nome: String(r.nome || ''),
      dtanasc: String(r.dtanasc || ''),
      telefone: String(r.telefone || ''),
    }))

    // 5b. Aniversariantes do mês atual — apenas Diretoria e Funcionários (ativos)
    const anivDirRows = arrayOf(
      new DynamicModel({
        id: '',
        nome: '',
        dtanasc: '',
        telefone: '',
        vinculo: '',
      }),
    )
    $app
      .db()
      .newQuery(`
          SELECT id, nome, dtanasc, telefone, vinculo
          FROM members
          WHERE dtanasc IS NOT NULL AND dtanasc != ''
            AND vinculo IN ('diretoria', 'funcionario')
            AND (data_exclusao IS NULL OR data_exclusao = '')
            AND (strftime('%m', dtanasc) = ${safeMonthLiteral} OR substr(dtanasc, 6, 2) = ${safeMonthLiteral})
          ORDER BY substr(dtanasc, 9, 2) ASC, nome ASC
        `)
      .all(anivDirRows)
    const aniversariantesDiretoria = anivDirRows.map((r) => ({
      id: String(r.id),
      nome: String(r.nome || ''),
      dtanasc: String(r.dtanasc || ''),
      telefone: String(r.telefone || ''),
      vinculo: String(r.vinculo || ''),
    }))

    // 6. Pagamentos: contagem emDia (status='pago') e top 5 atrasados com join para obter nome do associado
    const emDiaRow = new DynamicModel({ total: 0 })
    $app
      .db()
      .newQuery(
        "SELECT COUNT(*) AS total FROM payments WHERE status = 'pago' AND (duplicado IS NULL OR duplicado = 0 OR duplicado = '')",
      )
      .one(emDiaRow)
    const emDiaCount = Number(emDiaRow.total) || 0

    // 6b. "Pagas no mês": mensalidades com status='pago' cuja data_pagamento cai no mês corrente
    // (inclui baixa manual em dinheiro e conciliação Asaas/Stripe — mesma regra da tela /mensalidades)
    // + % da competência corrente já quitada (pagas da competência / cobradas da competência, por mes_referencia)
    const nowStats = new Date()
    const statsYear = nowStats.getFullYear()
    const statsMonthIdx = nowStats.getMonth() // 0..11
    const mesInicio = `${statsYear}-${String(statsMonthIdx + 1).padStart(2, '0')}-01 00:00:00.000Z`
    const proximoMesDate = new Date(statsYear, statsMonthIdx + 1, 1)
    const mesFim = `${proximoMesDate.getFullYear()}-${String(
      proximoMesDate.getMonth() + 1,
    ).padStart(2, '0')}-01 00:00:00.000Z`

    // valor_total começa como string para o scan aceitar SUM com decimais (float) sem erro de tipo
    const pagasNoMesRow = new DynamicModel({ total: 0, valor_total: '' })
    $app
      .db()
      .newQuery(
        `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN valor_total_pago > 0 THEN valor_total_pago ELSE COALESCE(valor, 0) END - COALESCE(desconto, 0)), 0) AS valor_total
             FROM payments
            WHERE status = 'pago'
              AND (duplicado IS NULL OR duplicado = 0 OR duplicado = '')
              AND data_pagamento IS NOT NULL AND data_pagamento != ''
              AND data_pagamento >= '${mesInicio}'
              AND data_pagamento < '${mesFim}'`,
      )
      .one(pagasNoMesRow)

    const competenciaAtual = `${statsYear}-${String(statsMonthIdx + 1).padStart(2, '0')}-01 00:00:00.000Z`
    const cobradasCompRow = new DynamicModel({ total: 0 })
    $app
      .db()
      .newQuery(
        `SELECT COUNT(*) AS total FROM payments WHERE mes_referencia = '${competenciaAtual}' AND (duplicado IS NULL OR duplicado = 0 OR duplicado = '')`,
      )
      .one(cobradasCompRow)
    const pagasCompRow = new DynamicModel({ total: 0 })
    $app
      .db()
      .newQuery(
        `SELECT COUNT(*) AS total FROM payments WHERE mes_referencia = '${competenciaAtual}' AND status = 'pago' AND (duplicado IS NULL OR duplicado = 0 OR duplicado = '')`,
      )
      .one(pagasCompRow)

    const cobradasCompetencia = Number(cobradasCompRow.total) || 0
    const pagasCompetencia = Number(pagasCompRow.total) || 0
    const pctCompetenciaQuitada =
      cobradasCompetencia > 0 ? Math.round((pagasCompetencia / cobradasCompetencia) * 100) : 0

    const atrasadosRows = arrayOf(
      new DynamicModel({
        id: '',
        valor: 0,
        desconto: 0,
        status: '',
        forma_cobranca: '',
        mes_referencia: '',
        member_id: '',
        member_nome: '',
      }),
    )
    $app
      .db()
      .newQuery(`
          SELECT 
            p.id, p.valor, p.desconto, p.status, p.forma_cobranca, p.mes_referencia,
            m.id AS member_id, m.nome AS member_nome
          FROM payments p
          LEFT JOIN members m ON p.member = m.id
          WHERE p.status = 'atrasado'
            AND (p.duplicado IS NULL OR p.duplicado = 0 OR p.duplicado = '')
          ORDER BY p.mes_referencia DESC, p.created DESC
          LIMIT 5
        `)
      .all(atrasadosRows)

    const atrasados = atrasadosRows.map((r) => ({
      id: String(r.id),
      valor: Number(r.valor) || 0,
      desconto: Number(r.desconto) || 0,
      status: String(r.status || 'atrasado'),
      forma_cobranca: String(r.forma_cobranca || 'boleto'),
      mes_referencia: String(r.mes_referencia || ''),
      expand: {
        member: {
          id: String(r.member_id || ''),
          nome: String(r.member_nome || 'Associado'),
        },
      },
    }))

    // 7. Métricas de Exclusões da coleção `excluidos`
    const totalExcluidosRow = new DynamicModel({ total: 0 })
    try {
      $app.db().newQuery('SELECT COUNT(*) AS total FROM excluidos').one(totalExcluidosRow)
    } catch (_) {}
    const exclusoesTotalGeral = Number(totalExcluidosRow.total) || 0

    // Construir 12 meses retroativos
    const nowDate = new Date()
    const currentYear = nowDate.getFullYear()
    const currentMonthIdx = nowDate.getMonth() // 0..11

    const mesesShort = [
      'Jan',
      'Fev',
      'Mar',
      'Abr',
      'Mai',
      'Jun',
      'Jul',
      'Ago',
      'Set',
      'Out',
      'Nov',
      'Dez',
    ]
    const last12Months = []
    const bucketMap = {}

    for (let i = 11; i >= 0; i--) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1)
      const y = d.getFullYear()
      const m = d.getMonth()
      const key = `${y}-${String(m + 1).padStart(2, '0')}`
      const label = `${mesesShort[m]}/${String(y).slice(2)}`
      last12Months.push({ key, label, total: 0, year: y, month: m })
      bucketMap[key] = 0
    }

    let exclusoesMesAtual = 0
    let exclusoesAnoAtual = 0

    try {
      const excluidosDates = arrayOf(new DynamicModel({ data_exclusao: '' }))
      $app
        .db()
        .newQuery(
          'SELECT data_exclusao FROM excluidos WHERE data_exclusao IS NOT NULL AND data_exclusao != ""',
        )
        .all(excluidosDates)

      for (let i = 0; i < excluidosDates.length; i++) {
        const raw = String(excluidosDates[i].data_exclusao || '').trim()
        if (!raw) continue

        let y = 0
        let mIdx = -1

        if (/^\d{4}-\d{2}/.test(raw)) {
          y = parseInt(raw.substring(0, 4), 10)
          mIdx = parseInt(raw.substring(5, 7), 10) - 1
        } else if (/^\d{8}$/.test(raw)) {
          y = parseInt(raw.substring(0, 4), 10)
          mIdx = parseInt(raw.substring(4, 6), 10) - 1
        } else {
          const parsed = new Date(raw)
          if (!isNaN(parsed.getTime())) {
            y = parsed.getUTCFullYear()
            mIdx = parsed.getUTCMonth()
          }
        }

        if (y > 0 && mIdx >= 0 && mIdx <= 11) {
          if (y === currentYear) {
            exclusoesAnoAtual++
            if (mIdx === currentMonthIdx) {
              exclusoesMesAtual++
            }
          }

          const key = `${y}-${String(mIdx + 1).padStart(2, '0')}`
          if (bucketMap[key] !== undefined) {
            bucketMap[key]++
          }
        }
      }
    } catch (exclErr) {
      console.warn('[Dashboard Stats] Erro ao agregar exclusões:', exclErr)
    }

    const historico12Meses = last12Months.map((item) => ({
      mesAno: item.key,
      label: item.label,
      total: bucketMap[item.key] || 0,
    }))

    const payload = {
      totalAssociados,
      emDia: emDiaCount,
      pagasNoMes: {
        quantidade: Number(pagasNoMesRow.total) || 0,
        valorTotal: Number(pagasNoMesRow.valor_total) || 0,
        competencia: competenciaAtual,
        competenciaCobradas: cobradasCompetencia,
        competenciaPagas: pagasCompetencia,
        pctCompetenciaQuitada,
      },
      meiosPagamento,
      rawCategoriaCounts,
      aniversariantes,
      aniversariantesDiretoria,
      atrasados,
      exclusoes: {
        mesAtual: exclusoesMesAtual,
        anoAtual: exclusoesAnoAtual,
        totalGeral: exclusoesTotalGeral,
        historico12Meses,
      },
    }

    payload.success = true
    return e.json(200, payload)
  } catch (err) {
    console.error('[Dashboard Stats] Erro ao calcular estatísticas:', err)
    return e.json(500, {
      success: false,
      error: 'Falha ao processar estatísticas do dashboard: ' + (err.message || String(err)),
    })
  }
}

routerAdd('GET', '/backend/v1/dashboard-stats', dashboardStatsHandler, $apis.requireAuth())
routerAdd('GET', '/backend/v1/dashboard/stats', dashboardStatsHandler, $apis.requireAuth())

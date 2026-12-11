// pocketbase/hooks/raissa_baixa_fix_oneshot.js — 0.0.441 (oneshot pontual, auto-remove; versão do rodapé)
//
// CASO: Raissa Aparecida Moreira dos Santos (CPF 48886069863, member vm7s36g45f8qlnd,
// controle 51853) — exclusão revertida em 0.0.433 (6 payments 2026-07..12 × R$ 105,
// origem raissa_reverter). O boleto AGRUPADO R$ 630 (pay_0_qnc3ikt99mr7j4) foi pago em
// 10/12/2026 via baixa Asaas Sync, mas o rateio casou com o boleto individual CANCELADO
// (pay_0_r1y507ih8ni1xh, vinculado por uma rodada anterior como "agrupado") e creditou
// APENAS dez/2026 — jul a nov seguiram pendentes — e criou um lançamento indevido de
// jan/2027 via rateio FIFO.
//
// Estado verificado na base antes do fix (db_query 11/12/2026):
//   2026-07 (gfahgptxy1ppw6h) pendente, asaas_payment_id pay_0_r1y507ih8ni1xh
//   2026-08 (ouqt24v24dc4qp2) pendente, asaas_payment_id pay_0_r1y507ih8ni1xh
//   2026-09 (q7pdvhmdu95cd57) pendente, asaas_payment_id pay_0_r1y507ih8ni1xh
//   2026-10 (wvpf7x7ai4i4bpv) pendente, asaas_payment_id pay_0_r1y507ih8ni1xh
//   2026-11 (j53ig6c6pg0z1k1) pendente, asaas_payment_id pay_0_r1y507ih8ni1xh
//   2026-12 (d9xgdqfzbe6zny8) pago 10/12, valor_total_pago 630,
//            asaas_payment_id pay_0_r1y507ih8ni1xh, asaas_grouped_payment_id pay_0_qnc3ikt99mr7j4
//   2027-01 (ykjm8sc0lqnjype) pendente, origem asaas, "Lançamento criado via rateio FIFO..."
//   2025: 4 payments pagos (fev/mar/set/out) — NÃO TOCAR
//
// O QUE ESTE ONESHOT FAZ (idempotente, flag raissa_baixa_fix_2026):
//   1. Marca os 5 payments de 2026-07..2026-11 (origem raissa_reverter, pendente) como
//      PAGO: data_pagamento 2026-12-10, valor_total_pago 105, observação no padrão da
//      baixa Asaas Sync, operador "Baixa Asaas Sync". SEM numero_recibo (o payment de
//      dez ficou sem; não incrementa app_counters de payments.numero_recibo).
//   2. Remove o payment pendente de 2027-01 (ykjm8sc0lqnjype) criado indevidamente pelo
//      rateio FIFO — só se status pendente E sem data_pagamento (proteção).
//   3. Corrige asaas_grouped_payment_id → pay_0_qnc3ikt99mr7j4 nos 6 payments de 2026
//      (os de jul–nov hoje apontam para o individual cancelado pay_0_r1y507ih8ni1xh).
//      NÃO altera asaas_payment_id (histórico da baixa) nem asaas_canceled_payment_id.
//   4. NÃO toca nos 4 payments pagos de 2025 nem em mais nada.
//   5. Trilha em system_notifications (tipo 'migracao', lida=false) com o resumo do que
//      alterou; flag em app_counters; cron se auto-remove (cronRemove).
//
// Padrões obrigatórios do JSVM respeitados: lógica 100% INLINE dentro de cada callback
// (cron e rota — nada de símbolo de outro arquivo, sem require, sem globalThis entre
// callbacks); apenas record API ($app.findRecordsByFilter/app.save/app.delete); SQL cru
// e migrate() nunca. Cron '*/5 * * * *' + rota POST /backend/v1/oneshot/raissa-baixa-fix.
// =====================================================================

// ---- Cron: executa a correção 1x e remove-se ----
cronAdd('raissa_baixa_fix', '*/5 * * * *', () => {
  const TAG = '[Raissa Baixa Fix]'
  const CHAVE_FLAG = 'raissa_baixa_fix_2026'
  const RAISSA_CPF = '48886069863'
  const AGRUPADO = 'pay_0_qnc3ikt99mr7j4'
  const COMPETENCIAS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  const DATA_PAGAMENTO = '2026-12-10 00:00:00.000Z'
  const OPERADOR = 'Baixa Asaas Sync'

  try {
    // Já executou? → remove-se (idempotência do agendador)
    try {
      const flagExec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
      if (flagExec && flagExec.getInt('valor') === 1) {
        cronRemove('raissa_baixa_fix')
        return
      }
    } catch (_) {}

    const r = raissaBaixaFixExec()
    console.log(TAG + '/cron exec resultado: ' + JSON.stringify(r))
    if (r && r.success) {
      try {
        const col = $app.findCollectionByNameOrId('app_counters')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', CHAVE_FLAG)
        }
        rec.set('valor', 1)
        $app.save(rec)
      } catch (errFlag) {
        console.error(TAG + ' falha ao gravar flag: ' + errFlag)
      }
      cronRemove('raissa_baixa_fix')
    } else {
      console.error(
        TAG + ' exec falhou: ' + (r && r.error ? r.error : '?') + ' — reintenta no próximo tick',
      )
    }
  } catch (errCron) {
    console.error(TAG + ' erro no tick: ' + errCron)
  }

  // ---- Núcleo INLINE (visível apenas dentro deste callback) ----
  function raissaBaixaFixExec() {
    const alterados = []
    const erros = []

    // 1. Os 5 payments pendentes de 2026-07..2026-11 (origem raissa_reverter) → pago
    for (let c = 0; c < COMPETENCIAS.length; c++) {
      const ym = COMPETENCIAS[c]
      let rec = null
      try {
        const encontrados = $app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            RAISSA_CPF +
            "' && mes_referencia >= '" +
            ym +
            "-01 00:00:00.000Z' && mes_referencia < '" +
            ym +
            "-28 00:00:00.000Z' && status = 'pendente'",
          '-created',
          50,
          0,
        )
        if (encontrados.length === 0) {
          continue
        }
        rec = encontrados[0]
      } catch (eFind) {
        erros.push(ym + ': falha ao consultar (' + eFind + ')')
        continue
      }
      // Proteções: só toca em payment da reversão de exclusão, pendente e sem data_pagamento
      if (rec.getString('origem') !== 'raissa_reverter') {
        erros.push(
          ym +
            ': payment ' +
            rec.id +
            ' origem inesperada (' +
            rec.getString('origem') +
            ') — não tocado',
        )
        continue
      }
      if (rec.getString('data_pagamento')) {
        erros.push(ym + ': payment ' + rec.id + ' pendente COM data_pagamento — não tocado')
        continue
      }
      try {
        rec.set('status', 'pago')
        rec.set('data_pagamento', DATA_PAGAMENTO)
        rec.set('valor_total_pago', 105.0)
        rec.set(
          'observacao',
          rec.getString('observacao') +
            ' | Baixa automática via Asaas Sync (Boleto) - Cobrança: ' +
            AGRUPADO +
            ' por Gilberto A Villas Boas',
        )
        rec.set('operador', OPERADOR)
        // SEM numero_recibo: o payment de dez ficou sem; não incrementa contador de recibos
        $app.save(rec)
        alterados.push(rec.id + ' (' + ym.replace('-', '/') + ' → pago 10/12/2026)')
      } catch (errPay) {
        erros.push(ym + ': falha ao salvar (' + errPay + ')')
      }
    }

    // 2. Remover o lançamento indevido de 2027-01 (rateio FIFO)
    let jan2027 = []
    try {
      jan2027 = $app.findRecordsByFilter(
        'payments',
        "cpf = '" +
          RAISSA_CPF +
          "' && mes_referencia >= '2027-01-01 00:00:00.000Z' && mes_referencia < '2027-02-01 00:00:00.000Z'",
        '-created',
        100,
        0,
      )
    } catch (eJan) {
      erros.push('2027-01: falha ao consultar (' + eJan + ')')
    }
    const janRemovidos = []
    for (let j = 0; j < jan2027.length; j++) {
      const p = jan2027[j]
      if (p.getString('status') !== 'pendente' || p.getString('data_pagamento')) {
        erros.push(
          '2027-01: payment ' +
            p.id +
            ' (' +
            p.getString('status') +
            ') não é pendente sem data — não tocado',
        )
        continue
      }
      try {
        console.log(
          TAG + ' removendo 2027-01 indevido: ' + p.id + ' (' + p.getString('observacao') + ')',
        )
        $app.delete(p)
        janRemovidos.push(p.id + ' (' + p.getString('observacao') + ')')
      } catch (errDel) {
        erros.push('2027-01: falha ao remover ' + p.id + ' (' + errDel + ')')
      }
    }

    // 3. Corrigir asaas_grouped_payment_id nos 6 payments de 2026 (jul..dez)
    let pagos2026 = []
    try {
      pagos2026 = $app.findRecordsByFilter(
        'payments',
        "cpf = '" +
          RAISSA_CPF +
          "' && mes_referencia >= '2026-07-01 00:00:00.000Z' && mes_referencia < '2027-01-01 00:00:00.000Z'",
        'mes_referencia',
        100,
        0,
      )
    } catch (eGrupo) {
      erros.push('grouped: falha ao consultar payments 2026-07..12 (' + eGrupo + ')')
    }
    const groupedCorrigidos = []
    for (let g = 0; g < pagos2026.length; g++) {
      const p = pagos2026[g]
      const atual = p.getString('asaas_grouped_payment_id')
      if (atual === AGRUPADO) {
        continue
      }
      try {
        p.set('asaas_grouped_payment_id', AGRUPADO)
        $app.save(p)
        groupedCorrigidos.push(p.id + ' (' + p.getString('mes_referencia').slice(0, 7) + ')')
      } catch (errG) {
        erros.push('grouped: falha ao corrigir ' + p.id + ' (' + errG + ')')
      }
    }

    // Resumo + trilha no sino (tipo 'migracao')
    const success = erros.length === 0
    const resumo =
      'Competências marcadas como pago (10/12/2026, R$ 105 cada): ' +
      (alterados.length > 0 ? alterados.length : '0') +
      '. Lançamentos 2027-01 removidos: ' +
      janRemovidos.length +
      '. asaas_grouped_payment_id corrigido para ' +
      AGRUPADO +
      ': ' +
      groupedCorrigidos.length +
      '. Erros: ' +
      erros.length +
      '.'
    console.log(TAG + ' resumo: ' + resumo)

    try {
      const colN = $app.findCollectionByNameOrId('system_notifications')
      const n = new Record(colN)
      n.set('tipo', 'migracao')
      n.set('titulo', 'Raissa — baixa do boleto agrupado corrigida (0.0.441)')
      n.set('mensagem', resumo)
      n.set('detalhe', alterados.concat(janRemovidos).join(' | '))
      n.set('link', '/financeiro')
      n.set('lida', false)
      n.set('destinatario_perfil', 'admin')
      n.set('dados_json', {
        chave_idempotencia: CHAVE_FLAG,
        cpf: RAISSA_CPF,
        member_id: 'vm7s36g45f8qlnd',
        agrupado: AGRUPADO,
        alterados: alterados,
        jan2027_removidos: janRemovidos,
        grouped_corrigidos: groupedCorrigidos,
        erros: erros,
      })
      $app.save(n)
    } catch (errN) {
      console.warn(TAG + ' falha ao gravar trilha: ' + errN)
    }

    return {
      success: success,
      resumo: resumo,
      alterados: alterados,
      jan2027_removidos: janRemovidos,
      grouped_corrigidos: groupedCorrigidos,
      erros: erros,
    }
  }
})

// ---- Rota oneshot: executa a correção (autenticada) ----
routerAdd('POST', '/backend/v1/oneshot/raissa-baixa-fix', (e) => {
  const TAG = '[Raissa Baixa Fix/rota]'
  const CHAVE_FLAG = 'raissa_baixa_fix_2026'
  const RAISSA_CPF = '48886069863'
  const AGRUPADO = 'pay_0_qnc3ikt99mr7j4'
  const COMPETENCIAS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  const DATA_PAGAMENTO = '2026-12-10 00:00:00.000Z'
  const OPERADOR = 'Baixa Asaas Sync'

  if (!e.auth) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }
  try {
    // ---- Núcleo INLINE (idêntico ao do cron — pool de VM separado) ----
    function raissaBaixaFixExec() {
      const alterados = []
      const erros = []

      for (let c = 0; c < COMPETENCIAS.length; c++) {
        const ym = COMPETENCIAS[c]
        let rec = null
        try {
          const encontrados = $app.findRecordsByFilter(
            'payments',
            "cpf = '" +
              RAISSA_CPF +
              "' && mes_referencia >= '" +
              ym +
              "-01 00:00:00.000Z' && mes_referencia < '" +
              ym +
              "-28 00:00:00.000Z' && status = 'pendente'",
            '-created',
            50,
            0,
          )
          if (encontrados.length === 0) {
            continue
          }
          rec = encontrados[0]
        } catch (eFind) {
          erros.push(ym + ': falha ao consultar (' + eFind + ')')
          continue
        }
        if (rec.getString('origem') !== 'raissa_reverter') {
          erros.push(
            ym +
              ': payment ' +
              rec.id +
              ' origem inesperada (' +
              rec.getString('origem') +
              ') — não tocado',
          )
          continue
        }
        if (rec.getString('data_pagamento')) {
          erros.push(ym + ': payment ' + rec.id + ' pendente COM data_pagamento — não tocado')
          continue
        }
        try {
          rec.set('status', 'pago')
          rec.set('data_pagamento', DATA_PAGAMENTO)
          rec.set('valor_total_pago', 105.0)
          rec.set(
            'observacao',
            rec.getString('observacao') +
              ' | Baixa automática via Asaas Sync (Boleto) - Cobrança: ' +
              AGRUPADO +
              ' por Gilberto A Villas Boas',
          )
          rec.set('operador', OPERADOR)
          $app.save(rec)
          alterados.push(rec.id + ' (' + ym.replace('-', '/') + ' → pago 10/12/2026)')
        } catch (errPay) {
          erros.push(ym + ': falha ao salvar (' + errPay + ')')
        }
      }

      let jan2027 = []
      try {
        jan2027 = $app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            RAISSA_CPF +
            "' && mes_referencia >= '2027-01-01 00:00:00.000Z' && mes_referencia < '2027-02-01 00:00:00.000Z'",
          '-created',
          100,
          0,
        )
      } catch (eJan) {
        erros.push('2027-01: falha ao consultar (' + eJan + ')')
      }
      const janRemovidos = []
      for (let j = 0; j < jan2027.length; j++) {
        const p = jan2027[j]
        if (p.getString('status') !== 'pendente' || p.getString('data_pagamento')) {
          erros.push(
            '2027-01: payment ' +
              p.id +
              ' (' +
              p.getString('status') +
              ') não é pendente sem data — não tocado',
          )
          continue
        }
        try {
          console.log(
            TAG + ' removendo 2027-01 indevido: ' + p.id + ' (' + p.getString('observacao') + ')',
          )
          $app.delete(p)
          janRemovidos.push(p.id + ' (' + p.getString('observacao') + ')')
        } catch (errDel) {
          erros.push('2027-01: falha ao remover ' + p.id + ' (' + errDel + ')')
        }
      }

      let pagos2026 = []
      try {
        pagos2026 = $app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            RAISSA_CPF +
            "' && mes_referencia >= '2026-07-01 00:00:00.000Z' && mes_referencia < '2027-01-01 00:00:00.000Z'",
          'mes_referencia',
          100,
          0,
        )
      } catch (eGrupo) {
        erros.push('grouped: falha ao consultar payments 2026-07..12 (' + eGrupo + ')')
      }
      const groupedCorrigidos = []
      for (let g = 0; g < pagos2026.length; g++) {
        const p = pagos2026[g]
        const atual = p.getString('asaas_grouped_payment_id')
        if (atual === AGRUPADO) {
          continue
        }
        try {
          p.set('asaas_grouped_payment_id', AGRUPADO)
          $app.save(p)
          groupedCorrigidos.push(p.id + ' (' + p.getString('mes_referencia').slice(0, 7) + ')')
        } catch (errG) {
          erros.push('grouped: falha ao corrigir ' + p.id + ' (' + errG + ')')
        }
      }

      const success = erros.length === 0
      const resumo =
        'Competências marcadas como pago (10/12/2026, R$ 105 cada): ' +
        alterados.length +
        '. Lançamentos 2027-01 removidos: ' +
        janRemovidos.length +
        '. asaas_grouped_payment_id corrigido para ' +
        AGRUPADO +
        ': ' +
        groupedCorrigidos.length +
        '. Erros: ' +
        erros.length +
        '.'
      console.log(TAG + ' resumo: ' + resumo)

      try {
        const colN = $app.findCollectionByNameOrId('system_notifications')
        const n = new Record(colN)
        n.set('tipo', 'migracao')
        n.set('titulo', 'Raissa — baixa do boleto agrupado corrigida (0.0.441)')
        n.set('mensagem', resumo)
        n.set('detalhe', alterados.concat(janRemovidos).join(' | '))
        n.set('link', '/financeiro')
        n.set('lida', false)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', {
          chave_idempotencia: CHAVE_FLAG,
          cpf: RAISSA_CPF,
          member_id: 'vm7s36g45f8qlnd',
          agrupado: AGRUPADO,
          alterados: alterados,
          jan2027_removidos: janRemovidos,
          grouped_corrigidos: groupedCorrigidos,
          erros: erros,
        })
        $app.save(n)
      } catch (errN) {
        console.warn(TAG + ' falha ao gravar trilha: ' + errN)
      }

      return {
        success: success,
        resumo: resumo,
        alterados: alterados,
        jan2027_removidos: janRemovidos,
        grouped_corrigidos: groupedCorrigidos,
        erros: erros,
      }
    }

    const r = raissaBaixaFixExec()
    console.log(TAG + ' resultado: ' + JSON.stringify(r))
    return e.json(r.success ? 200 : 400, r)
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    console.error(TAG + ' erro: ' + msg)
    return e.json(500, { success: false, error: msg })
  }
})

// Migration 0159 (one-shot idempotente) — Backfill de estorno_snapshot para
// estornos ANTIGOS (gravados antes da migration 0158, quando o estorno não
// registrava o snapshot {status_anterior, data_pagamento, valor_total_pago}).
//
// Estratégia: para todo payments.status='estornado' sem estorno_snapshot,
// reconstituimos o snapshot a partir do histórico real:
//   - status_anterior = 'pago' (o estorno só existe sobre uma baixa);
//   - valor_total_pago = soma do que o associado efetivamente pagou na
//     cobrança, reconstruída do Asaas: unmatched_asaas_payments.valor das
//     pendências com o mesmo asaas_payment_id (crédito rateado da cobrança
//     agrupada), completando com payments.valor + juros_multa quando não há
//     registro no Asaas (baixa manual/holerite);
//   - data_pagamento = payment_date da cobrança no Asaas (data do crédito
//     real) quando existir; sem registro no Asaas, fica vazio.
//
// Registros cujo valor/data não puderam ser reconstruídos ficam SEM snapshot:
// o botão "Desfazer estorno" avisa que data/valor precisarão ser informados
// manualmente.
//
// IDEMPOTÊNCIA: chave registrada em system_notifications (dados_json) ao
// final — em replays a migration vira no-op. Lembretes do ambiente (goja):
// sem $app, require nem __hooks — usar o parâmetro `app` da migrate().
migrate(
  (app) => {
    const chave = 'backfill_estorno_snapshot_0159'

    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0159] já aplicada, no-op')
        return
      }
    } catch (_) {}

    // Pagamentos estornados ainda sem snapshot
    let estornados = []
    try {
      estornados = app.findRecordsByFilter('payments', "status = 'estornado'", '-updated', 0, 0)
    } catch (err) {
      console.log('[0159] falha ao buscar pagamentos estornados: ' + err)
      return
    }

    // Índice de pendências Asaas por asaas_payment_id (valor real + data do crédito)
    const asaasInfo = {}
    try {
      const un = app.findRecordsByFilter('unmatched_asaas_payments', '', '-created', 0, 0)
      for (let i = 0; i < un.length; i++) {
        const pid = un[i].getString('asaas_payment_id') || ''
        if (!pid) continue
        if (!asaasInfo[pid]) asaasInfo[pid] = { valor: 0, paymentDate: '' }
        asaasInfo[pid].valor += un[i].getFloat('valor')
        const pd = un[i].getDateTime('payment_date') // DateTime
        if (pd && !asaasInfo[pid].paymentDate && pd.string()) {
          asaasInfo[pid].paymentDate = pd.string().slice(0, 10)
        }
      }
    } catch (err) {
      console.log('[0159] falha ao indexar unmatched_asaas_payments: ' + err)
    }

    let preenchidos = 0
    let semDados = 0

    for (let i = 0; i < estornados.length; i++) {
      const p = estornados[i]
      if (p.get('estorno_snapshot')) continue // já tem snapshot — não toca

      const asaasId = p.getString('asaas_payment_id') || ''
      const valor = p.getFloat('valor') + p.getFloat('juros_multa')

      let valorReconstruido = 0
      let dataReconstruida = ''

      if (asaasId && asaasInfo[asaasId]) {
        valorReconstruido = asaasInfo[asaasId].valor > 0 ? asaasInfo[asaasId].valor : valor
        dataReconstruida = asaasInfo[asaasId].paymentDate
      } else {
        // Baixa manual / holerite: valor esperado da competência (juros incluídos)
        valorReconstruido = valor
      }

      // Sem valor nenhum reconstruível — deixa sem snapshot (aviso manual no botão)
      if (!valorReconstruido && !dataReconstruida) {
        semDados++
        continue
      }

      const snapshot = {
        status_anterior: 'pago',
        data_pagamento: dataReconstruida,
        valor_total_pago: valorReconstruido,
      }

      try {
        const raw = app
          .db()
          .newQuery("UPDATE payments SET estorno_snapshot = {:snap} WHERE id = '" + p.id + "'")
          .bind({ snap: JSON.stringify(snapshot) })
          .execute()
        console.log('[0159] snapshot gravado p/ payment ' + p.id + ' rows=' + raw.rowsAffected)
        preenchidos++
      } catch (saveErr) {
        console.log('[0159] erro ao salvar payment ' + p.id + ':', saveErr)
      }
    }

    console.log(
      '[0159] Backfill concluído: ' +
        preenchidos +
        ' snapshot(s) reconstruído(s), ' +
        semDados +
        ' sem dados (ficam sem snapshot)',
    )

    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill de estorno_snapshot concluído')
      notif.set(
        'mensagem',
        'Estornos antigos: ' +
          preenchidos +
          ' snapshot(s) reconstruído(s) e ' +
          semDados +
          ' sem dados reconstruíveis (informar data/valor manualmente ao desfazer).',
      )
      notif.set('detalhe', 'Migration 0159 (idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0159',
        preenchidos: preenchidos,
        sem_dados: semDados,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0159] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0159] down: no-op')
  },
)

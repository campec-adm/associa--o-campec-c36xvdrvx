// Migration 0162 (one-shot idempotente) — CORRETIVA da 0159/0161.
// As corretivas anteriores rodaram com preenchidos=0: o findRecordsByFilter
// sobre 'payments' no goja retornou vazio. Aqui usamos SQL cru
// (app.db().newQuery(...).all()) para ler os estornados e UPDATE parametrizado
// para gravar o snapshot — caminho comprovado pela migration 0152.
//
// Mesma regra de reconstrução: valor/data do crédito real vindos de
// unmatched_asaas_payments (mesmo asaas_payment_id), completando com
// payments.valor + juros_multa quando não há registro no Asaas.
migrate(
  (app) => {
    const chave = 'backfill_estorno_snapshot_0162'

    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0162] já aplicada, no-op')
        return
      }
    } catch (_) {}

    // 1) Ler estornados sem snapshot via SQL cru
    let rows = []
    try {
      rows = app
        .db()
        .newQuery(
          "SELECT id, asaas_payment_id, valor, juros_multa, estorno_snapshot FROM payments WHERE status = 'estornado'",
        )
        .all()
    } catch (err) {
      console.log('[0162] falha ao consultar payments estornados: ' + err)
      return
    }
    console.log('[0162] payments estornados encontrados: ' + rows.length)

    // 2) Índice Asaas (valor real + data do crédito) via SQL cru
    const asaasInfo = {}
    try {
      const un = app
        .db()
        .newQuery(
          "SELECT asaas_payment_id, valor, payment_date FROM unmatched_asaas_payments WHERE asaas_payment_id != ''",
        )
        .all()
      for (let i = 0; i < un.length; i++) {
        const pid = un[i].asaas_payment_id || ''
        if (!pid) continue
        if (!asaasInfo[pid]) asaasInfo[pid] = { valor: 0, paymentDate: '' }
        asaasInfo[pid].valor += Number(un[i].valor || 0)
        if (!asaasInfo[pid].paymentDate && un[i].payment_date) {
          asaasInfo[pid].paymentDate = String(un[i].payment_date).slice(0, 10)
        }
      }
    } catch (err) {
      console.log('[0162] falha ao indexar unmatched_asaas_payments: ' + err)
    }

    let preenchidos = 0
    let semDados = 0

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const atual = row.estorno_snapshot
      if (atual && atual !== 'null' && atual !== '[]' && atual !== '') continue

      const asaasId = row.asaas_payment_id || ''
      const valor = Number(row.valor || 0) + Number(row.juros_multa || 0)

      let valorReconstruido = 0
      let dataReconstruida = ''

      if (asaasId && asaasInfo[asaasId]) {
        valorReconstruido = asaasInfo[asaasId].valor > 0 ? asaasInfo[asaasId].valor : valor
        dataReconstruida = asaasInfo[asaasId].paymentDate
      } else {
        // Baixa manual / holerite: valor esperado da competência (juros incluídos)
        valorReconstruido = valor
      }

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
          .newQuery('UPDATE payments SET estorno_snapshot = {:snap} WHERE id = {:id}')
          .bind({ snap: JSON.stringify(snapshot), id: row.id })
          .execute()
        console.log('[0162] snapshot gravado p/ payment ' + row.id + ' rows=' + raw.rowsAffected)
        if (raw.rowsAffected > 0) preenchidos++
        else semDados++
      } catch (saveErr) {
        console.log('[0162] erro ao gravar snapshot do payment ' + row.id + ':', saveErr)
        semDados++
      }
    }

    console.log(
      '[0162] Backfill concluído: ' +
        preenchidos +
        ' snapshot(s) gravado(s), ' +
        semDados +
        ' sem dados',
    )

    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill de estorno_snapshot concluído (corretiva 0162)')
      notif.set(
        'mensagem',
        'Estornos antigos: ' +
          preenchidos +
          ' snapshot(s) gravado(s) e ' +
          semDados +
          ' sem dados reconstruíveis (informar data/valor manualmente ao desfazer).',
      )
      notif.set('detalhe', 'Migration 0162 (corretiva da 0159/0161, idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0162',
        preenchidos: preenchidos,
        sem_dados: semDados,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0162] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0162] down: no-op')
  },
)

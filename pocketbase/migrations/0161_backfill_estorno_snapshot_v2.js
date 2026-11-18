// Migration 0161 (one-shot idempotente) — CORRETIVA da 0159.
// A 0159 rodou antes de o campo estorno_snapshot (migration 0158) ser visível
// para o Record.save do goja (o campo foi criado na MESMA execução de
// migrations), e gravou 0 snapshots. Aqui refazemos o backfill com o caminho
// de escrita por SQL UPDATE, que não depende do cache de fields da coleção.
//
// Mesma lógica da 0159: para todo payments.status='estornado' SEM
// estorno_snapshot, reconstrói {status_anterior, data_pagamento,
// valor_total_pago} — valor/data do crédito real vindos de
// unmatched_asaas_payments (mesmo asaas_payment_id, crédito rateado da
// cobrança agrupada), completando com payments.valor + juros_multa quando não
// há registro no Asaas (baixa manual/holerite). Registros sem dado
// reconstruível ficam SEM snapshot (o botão avisa que data/valor serão
// informados manualmente).
//
// IDEMPOTÊNCIA: chave própria em system_notifications (dados_json) — a chave
// da 0159 já foi gravada, então usamos outra aqui.
migrate(
  (app) => {
    const chave = 'backfill_estorno_snapshot_0161'

    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0161] já aplicada, no-op')
        return
      }
    } catch (_) {}

    let estornados = []
    try {
      estornados = app.findRecordsByFilter('payments', "status = 'estornado'", '-updated', 0, 0)
    } catch (err) {
      console.log('[0161] falha ao buscar pagamentos estornados: ' + err)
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
        const pd = un[i].getDateTime('payment_date')
        if (pd && !asaasInfo[pid].paymentDate && pd.string()) {
          asaasInfo[pid].paymentDate = pd.string().slice(0, 10)
        }
      }
    } catch (err) {
      console.log('[0161] falha ao indexar unmatched_asaas_payments: ' + err)
    }

    let preenchidos = 0
    let semDados = 0

    for (let i = 0; i < estornados.length; i++) {
      const p = estornados[i]
      const atual = p.get('estorno_snapshot')
      if (atual && atual !== 'null' && atual !== '[]') continue // já tem snapshot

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
        console.log('[0161] snapshot gravado p/ payment ' + p.id + ' rows=' + raw.rowsAffected)
        if (raw.rowsAffected > 0) preenchidos++
        else semDados++
      } catch (saveErr) {
        console.log('[0161] erro ao gravar snapshot do payment ' + p.id + ':', saveErr)
        semDados++
      }
    }

    console.log(
      '[0161] Backfill concluído: ' +
        preenchidos +
        ' snapshot(s) gravado(s), ' +
        semDados +
        ' sem dados',
    )

    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill de estorno_snapshot concluído (corretiva 0161)')
      notif.set(
        'mensagem',
        'Estornos antigos: ' +
          preenchidos +
          ' snapshot(s) gravado(s) e ' +
          semDados +
          ' sem dados reconstruíveis (informar data/valor manualmente ao desfazer).',
      )
      notif.set('detalhe', 'Migration 0161 (corretiva da 0159, idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0161',
        preenchidos: preenchidos,
        sem_dados: semDados,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0161] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0161] down: no-op')
  },
)

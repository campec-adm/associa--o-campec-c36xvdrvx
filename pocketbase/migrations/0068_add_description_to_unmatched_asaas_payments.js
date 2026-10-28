migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('unmatched_asaas_payments')
    if (!col.fields.getByName('description')) {
      col.fields.add(
        new TextField({
          name: 'description',
          required: false,
        }),
      )
      app.save(col)
    }

    // Backfill defensivo: preencher description a partir de raw_payload existente se houver
    try {
      const records = app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "description = '' || description = null",
        '-created',
        200,
        0,
      )
      for (let i = 0; i < records.length; i++) {
        const rec = records[i]
        const rawPayloadStr = rec.getString('raw_payload')
        if (rawPayloadStr) {
          try {
            const raw = JSON.parse(rawPayloadStr)
            const desc =
              (raw && (raw.description || (raw.payment && raw.payment.description))) || ''
            if (desc) {
              rec.set('description', String(desc).trim())
              app.save(rec)
            }
          } catch (_) {}
        }
      }
    } catch (e) {
      console.warn('[Migration 0068] Erro no backfill de description:', e)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('unmatched_asaas_payments')
      const field = col.fields.getByName('description')
      if (field) {
        col.fields.removeByName('description')
        app.save(col)
      }
    } catch (_) {}
  },
)

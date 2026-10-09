migrate(
  (app) => {
    try {
      const record = app.findFirstRecordByData('adhesion_requests', 'id', 'aphnmss73jufy98')
      record.set('status', 'pendente')
      record.set('decidido_por', '')
      record.set('motivo_rejeicao', '')
      app.save(record)
    } catch (err) {
      console.log('Migration 0035 error:', err)
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByData('adhesion_requests', 'id', 'aphnmss73jufy98')
      record.set('status', 'aprovada')
      app.save(record)
    } catch (_) {}
  },
)

migrate(
  (app) => {
    try {
      const record = app.findFirstRecordByData('appointments', 'id', 'xrxp1o2bvyau18z')
      app.delete(record)
    } catch (_) {
      // Registro já não existe ou foi excluído
    }
  },
  (app) => {},
)

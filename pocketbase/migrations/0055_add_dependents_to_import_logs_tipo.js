migrate(
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('import_logs')
      const tipoField = col.fields.getByName('tipo')
      if (tipoField) {
        tipoField.values = ['members', 'excluidos', 'payments', 'dependents']
        app.save(col)
      }
    } catch (err) {
      console.warn('Falha ao atualizar campo tipo na coleção import_logs:', err)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('import_logs')
      const tipoField = col.fields.getByName('tipo')
      if (tipoField) {
        tipoField.values = ['members', 'excluidos', 'payments']
        app.save(col)
      }
    } catch (_) {}
  },
)

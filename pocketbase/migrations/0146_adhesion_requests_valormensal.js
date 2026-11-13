migrate(
  (app) => {
    // Campo valormensal na ficha de adesão: permite ao atendente do balcão
    // ajustar o valor mensal a gravar no cadastro na homologação (padrão 105).
    const col = app.findCollectionByNameOrId('adhesion_requests')
    if (!col.fields.getByName('valormensal')) {
      col.fields.add(new NumberField({ name: 'valormensal', onlyInt: false }))
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('adhesion_requests')
    if (col.fields.getByName('valormensal')) {
      col.fields.removeByName('valormensal')
      app.save(col)
    }
  },
)

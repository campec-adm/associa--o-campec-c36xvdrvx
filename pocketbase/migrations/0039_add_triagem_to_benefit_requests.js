migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')

    if (!col.fields.getByName('triagem_status')) {
      col.fields.add(
        new SelectField({
          name: 'triagem_status',
          values: ['pendente', 'aprovada', 'reprovada'],
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('triagem_realizada_por')) {
      col.fields.add(
        new TextField({
          name: 'triagem_realizada_por',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('triagem_data')) {
      col.fields.add(
        new DateField({
          name: 'triagem_data',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('triagem_pendencias')) {
      col.fields.add(
        new TextField({
          name: 'triagem_pendencias',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('triagem_checklist_json')) {
      col.fields.add(
        new JSONField({
          name: 'triagem_checklist_json',
          required: false,
        }),
      )
    }

    app.save(col)

    // Adiciona índice para consultas rápidas de triagem
    try {
      col.addIndex('idx_benefit_req_triagem_status', false, 'triagem_status', '')
      app.save(col)
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('benefit_requests')
      try {
        col.removeIndex('idx_benefit_req_triagem_status')
      } catch (_) {}
      col.fields.removeByName('triagem_status')
      col.fields.removeByName('triagem_realizada_por')
      col.fields.removeByName('triagem_data')
      col.fields.removeByName('triagem_pendencias')
      col.fields.removeByName('triagem_checklist_json')
      app.save(col)
    } catch (_) {}
  },
)

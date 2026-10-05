migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')

    // 1. Atualizar select 'tipo' para incluir 'funeral_titular'
    const tipoField = col.fields.getByName('tipo')
    if (tipoField) {
      tipoField.values = ['funeral_conjuge', 'natalidade', 'solidariedade', 'funeral_titular']
    }

    // 2. Adicionar campos específicos para os 3 formulários Icatu se não existirem
    if (!col.fields.getByName('icatu_dados_json')) {
      col.fields.add(
        new JSONField({
          name: 'icatu_dados_json',
          required: false,
          maxSize: 2097152, // 2 MB para payload JSON estruturado dos formulários
        }),
      )
    }

    if (!col.fields.getByName('email_enviado_seguradora')) {
      col.fields.add(
        new BoolField({
          name: 'email_enviado_seguradora',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('email_enviado_em')) {
      col.fields.add(
        new DateField({
          name: 'email_enviado_em',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('email_destinatario')) {
      col.fields.add(
        new TextField({
          name: 'email_destinatario',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('email_log')) {
      col.fields.add(
        new TextField({
          name: 'email_log',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')
    const tipoField = col.fields.getByName('tipo')
    if (tipoField) {
      tipoField.values = ['funeral_conjuge', 'natalidade', 'solidariedade']
    }
    try {
      col.fields.removeByName('icatu_dados_json')
      col.fields.removeByName('email_enviado_seguradora')
      col.fields.removeByName('email_enviado_em')
      col.fields.removeByName('email_destinatario')
      col.fields.removeByName('email_log')
    } catch (_) {}
    app.save(col)
  },
)

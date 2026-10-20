migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('benefit_requests')

    // 1. Campo valor_aprovado (o valor_solicitado já existe como number)
    if (!col.fields.getByName('valor_aprovado')) {
      col.fields.add(
        new NumberField({
          name: 'valor_aprovado',
          required: false,
        }),
      )
    }

    // 2. Assinatura desenhada do solicitante (arquivo PNG/JPEG)
    if (!col.fields.getByName('assinatura_solicitante')) {
      col.fields.add(
        new FileField({
          name: 'assinatura_solicitante',
          required: false,
          maxSelect: 1,
          maxSize: 5242880, // 5MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        }),
      )
    }

    // 3. Campos da 1ª Aprovação (qq diretor)
    if (!col.fields.getByName('aprovacao1_status')) {
      col.fields.add(
        new SelectField({
          name: 'aprovacao1_status',
          values: ['pendente', 'aprovada', 'reprovada'],
          maxSelect: 1,
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_diretor_cpf')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao1_diretor_cpf',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_diretor_nome')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao1_diretor_nome',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_diretor_cargo')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao1_diretor_cargo',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_data')) {
      col.fields.add(
        new DateField({
          name: 'aprovacao1_data',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_observacao')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao1_observacao',
          required: false,
        }),
      )
    }

    // 4. Campos da 2ª Aprovação (qq diretor)
    if (!col.fields.getByName('aprovacao2_status')) {
      col.fields.add(
        new SelectField({
          name: 'aprovacao2_status',
          values: ['pendente', 'aprovada', 'reprovada'],
          maxSelect: 1,
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_diretor_cpf')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao2_diretor_cpf',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_diretor_nome')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao2_diretor_nome',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_diretor_cargo')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao2_diretor_cargo',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_data')) {
      col.fields.add(
        new DateField({
          name: 'aprovacao2_data',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_observacao')) {
      col.fields.add(
        new TextField({
          name: 'aprovacao2_observacao',
          required: false,
        }),
      )
    }

    app.save(col)

    // Índices auxiliares para consultas por fila de aprovação
    try {
      col.addIndex('idx_benefit_req_aprov1_status', false, 'aprovacao1_status', '')
      app.save(col)
    } catch (_) {}

    try {
      col.addIndex('idx_benefit_req_aprov2_status', false, 'aprovacao2_status', '')
      app.save(col)
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('benefit_requests')
      try {
        col.removeIndex('idx_benefit_req_aprov1_status')
      } catch (_) {}
      try {
        col.removeIndex('idx_benefit_req_aprov2_status')
      } catch (_) {}

      col.fields.removeByName('valor_aprovado')
      col.fields.removeByName('assinatura_solicitante')
      col.fields.removeByName('aprovacao1_status')
      col.fields.removeByName('aprovacao1_diretor_cpf')
      col.fields.removeByName('aprovacao1_diretor_nome')
      col.fields.removeByName('aprovacao1_diretor_cargo')
      col.fields.removeByName('aprovacao1_data')
      col.fields.removeByName('aprovacao1_observacao')
      col.fields.removeByName('aprovacao2_status')
      col.fields.removeByName('aprovacao2_diretor_cpf')
      col.fields.removeByName('aprovacao2_diretor_nome')
      col.fields.removeByName('aprovacao2_diretor_cargo')
      col.fields.removeByName('aprovacao2_data')
      col.fields.removeByName('aprovacao2_observacao')
      app.save(col)
    } catch (_) {}
  },
)

// Adiciona à coleção solicitacoes_exclusao os campos do fluxo em estágios
// (Revisão → 1ª Aprovação → 2ª Aprovação → Efetivação), espelhando o padrão
// já usado em adhesion_requests/benefit_requests.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('solicitacoes_exclusao')

    // 1. Ampliar o select de status com os novos estágios
    const statusField = col.fields.getByName('status')
    const novos = ['em_revisao', 'aprovada_1', 'aprovada_2']
    const valoresAtuais = statusField.values || []
    for (const v of novos) {
      if (valoresAtuais.indexOf(v) === -1) {
        valoresAtuais.push(v)
      }
    }
    statusField.values = valoresAtuais

    // 2. Campos do estágio de Revisão
    if (!col.fields.getByName('revisado_por')) {
      col.fields.add(new TextField({ name: 'revisado_por' }))
    }
    if (!col.fields.getByName('data_revisao')) {
      col.fields.add(new DateField({ name: 'data_revisao' }))
    }
    if (!col.fields.getByName('revisao_observacao')) {
      col.fields.add(new TextField({ name: 'revisao_observacao' }))
    }

    // 3. Campos da 1ª Aprovação
    if (!col.fields.getByName('aprovacao1_status')) {
      col.fields.add(
        new SelectField({
          name: 'aprovacao1_status',
          values: ['aprovada', 'reprovada'],
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao1_por')) {
      col.fields.add(new TextField({ name: 'aprovacao1_por' }))
    }
    if (!col.fields.getByName('aprovacao1_data')) {
      col.fields.add(new DateField({ name: 'aprovacao1_data' }))
    }
    if (!col.fields.getByName('aprovacao1_observacao')) {
      col.fields.add(new TextField({ name: 'aprovacao1_observacao' }))
    }

    // 4. Campos da 2ª Aprovação
    if (!col.fields.getByName('aprovacao2_status')) {
      col.fields.add(
        new SelectField({
          name: 'aprovacao2_status',
          values: ['aprovada', 'reprovada'],
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('aprovacao2_por')) {
      col.fields.add(new TextField({ name: 'aprovacao2_por' }))
    }
    if (!col.fields.getByName('aprovacao2_data')) {
      col.fields.add(new DateField({ name: 'aprovacao2_data' }))
    }
    if (!col.fields.getByName('aprovacao2_observacao')) {
      col.fields.add(new TextField({ name: 'aprovacao2_observacao' }))
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('solicitacoes_exclusao')

    const statusField = col.fields.getByName('status')
    statusField.values = ['pendente', 'atendida', 'recusada']

    const paraRemover = [
      'revisado_por',
      'data_revisao',
      'revisao_observacao',
      'aprovacao1_status',
      'aprovacao1_por',
      'aprovacao1_data',
      'aprovacao1_observacao',
      'aprovacao2_status',
      'aprovacao2_por',
      'aprovacao2_data',
      'aprovacao2_observacao',
    ]
    for (const nome of paraRemover) {
      const f = col.fields.getByName(nome)
      if (f) {
        col.fields.removeByName(nome)
      }
    }

    app.save(col)
  },
)

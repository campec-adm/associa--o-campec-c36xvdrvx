// Migration 0181 — Lista de espera do Pilates aberta a pretendentes NÃO sócios.
//
// A coleção pilates_espera (criada na 0148) exigia relation 'member' obrigatória.
// Agora o pretendente pode não ser sócio: o member vira opcional e o registro
// carrega os próprios dados de contato + status do interessado.
//
// Regra de negócio acordada: ao abrir vaga, o não sócio entra com pedido de
// adesão ANTES de iniciar o pilates; sócio continua promovido direto à matrícula.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pilates_espera')

    // 1. member (relation → members) deixa de ser obrigatório
    const memberField = col.fields.getByName('member')
    if (memberField) {
      memberField.required = false
    }

    // 2. Novos campos do pretendente não sócio
    if (!col.fields.getByName('telefone')) {
      col.fields.add(
        new TextField({
          name: 'telefone',
          required: false,
          max: 30,
        }),
      )
    }
    if (!col.fields.getByName('email')) {
      col.fields.add(
        new EmailField({
          name: 'email',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('status_interessado')) {
      col.fields.add(
        new SelectField({
          name: 'status_interessado',
          required: true,
          maxSelect: 1,
          values: ['nao_associado', 'aguardando_associacao', 'aguardando_exclusao', 'excluido'],
        }),
      )
    }

    // 3. Registros legados (todos sócios) recebem o status neutro 'nao_associado'
    //    para satisfazer o required do novo select.
    let lista = []
    try {
      lista = app.findRecordsByFilter('pilates_espera', 'status_interessado = ""', '', 500, 0)
    } catch (_) {
      lista = []
    }
    for (const rec of lista) {
      rec.set('status_interessado', 'nao_associado')
      app.save(rec)
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('pilates_espera')
      for (const name of ['telefone', 'email', 'status_interessado']) {
        const f = col.fields.getByName(name)
        if (f) col.fields.removeByName(name)
      }
      const memberField = col.fields.getByName('member')
      if (memberField) memberField.required = true
      app.save(col)
    } catch (_) {}
  },
)

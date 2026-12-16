migrate(
  (app) => {
    // 1. Campo lida_por (select múltiplo): perfis que JÁ leram a notificação.
    //    Estado vazio = lida por todos (comportamento seguro — preserva o estado
    //    atual: tudo que está lida=true permanece lida para qualquer perfil).
    const col = app.findCollectionByNameOrId('system_notifications')
    if (!col.fields.getByName('lida_por')) {
      col.fields.add(
        new SelectField({
          name: 'lida_por',
          maxSelect: 4,
          values: ['admin', 'analista', 'atendente', 'diretoria'],
          required: false,
        }),
      )
      app.save(col)
      console.log('[0189] Campo lida_por adicionado a system_notifications.')
    } else {
      console.log('[0189] Campo lida_por já existe — nada a fazer.')
    }

    // 2. Backfill idempotente: notificações lidas=true sem nenhum leitor registrado
    //    recebem os perfis de staff como leitores (lidas por todos), preservando
    //    o estado atual. Notificações lidas=true com leitor já registrado ficam como estão.
    const alvo = ['admin', 'analista', 'atendente', 'diretoria']
    let atualizadas = 0
    let jaMigradas = 0
    try {
      const lidas = app.findRecordsByFilter(col, 'lida = true', '-created', 2000, 0)
      for (let i = 0; i < lidas.length; i++) {
        const n = lidas[i]
        const jaTem = n.get('lida_por') || []
        if (jaTem && jaTem.length > 0) {
          jaMigradas++
          continue
        }
        n.set('lida_por', alvo)
        try {
          app.save(n)
          atualizadas++
        } catch (err) {
          console.log('[0189] Falha ao migrar notificação ' + n.id + ':', err)
        }
      }
    } catch (err) {
      console.log('[0189] Falha ao buscar notificações lidas para o backfill:', err)
    }
    console.log(
      '[0189] Backfill concluído: ' +
        atualizadas +
        ' marcada(s) como lida por todos; ' +
        jaMigradas +
        ' já possuíam leitor registrado.',
    )
  },
  (app) => {
    // down: apenas remove o campo (o backfill de dados é reversível por natureza —
    // sem o campo, o comportamento volta ao global 'lida' que já existia).
    try {
      const col = app.findCollectionByNameOrId('system_notifications')
      if (col.fields.getByName('lida_por')) {
        col.fields.removeByName('lida_por')
        app.save(col)
      }
    } catch (_) {}
  },
)

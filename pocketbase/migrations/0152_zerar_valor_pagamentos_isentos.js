// One-shot idempotente: isento (members.valormensal = 0) não "paga".
// Os lançamentos de payments de isentos gerados pela importação mensal (origem
// holerite) foram gravados com o valor cheio (96/105), inflando o total recebido
// do dashboard. Aqui zeramos APENAS o campo `valor` desses lançamentos.
// Status 'pago' e demais campos permanecem intactos (histórico "em dia").
//
// IDEMPOTÊNCIA: a chave é registrada em system_notifications (dados_json) ao final.
// Em replays a migration vira no-op.
migrate(
  (app) => {
    const chave = 'zerar_valor_pagamentos_isentos_0152'

    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0152_zerar_valor_pagamentos_isentos] já aplicada, no-op')
        return
      }
    } catch (_) {}

    const r = app
      .db()
      .newQuery(
        "UPDATE payments SET valor = 0 WHERE valor > 0 AND member IS NOT NULL AND member != '' AND member IN (SELECT m.id FROM members m WHERE m.valormensal = 0)",
      )
      .execute()

    console.log(
      '[0152_zerar_valor_pagamentos_isentos]',
      'lançamentos de isentos zerados:',
      r.rowsAffected,
    )

    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Isentos: valor de lançamentos zerado')
      notif.set(
        'mensagem',
        'Lançamentos de pagamento de associados isentos (valormensal 0) foram zerados. Linhas afetadas: ' +
          r.rowsAffected +
          '.',
      )
      notif.set('detalhe', 'Migration 0152 (idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0152',
        linhas_afetadas: r.rowsAffected,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0152_zerar_valor_pagamentos_isentos] log save error', logErr)
    }
  },
  (app) => {
    // Reversão não aplicável: os valores originais não são preservados.
    console.log('[0152_zerar_valor_pagamentos_isentos] down: no-op')
  },
)

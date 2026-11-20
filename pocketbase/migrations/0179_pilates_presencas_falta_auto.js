// Migration 0179 — adiciona 'falta_auto' ao select 'origem' de pilates_presencas.
//
// O hook pilates_ausencia_automatica.js grava ausências automáticas com
// origem='falta_auto', mas a coleção criada pela migration 0148 só aceita
// 'acesso' | 'manual' | 'falta_manual' — todo app.save do hook falhava na
// validação e a ausência automática nunca era persistida.
// (Efeito colateral da descoberta: migration 0178 não encontrou registros
// falta_auto para limpar, porque nenhum foi gravado.)
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pilates_presencas')
    const field = col.fields.getByName('origem')
    if (field) {
      field.values = ['acesso', 'manual', 'falta_manual', 'falta_auto']
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('pilates_presencas')
    const field = col.fields.getByName('origem')
    if (field) {
      field.values = ['acesso', 'manual', 'falta_manual']
      app.save(col)
    }
  },
)

// pocketbase/migrations/0102_save_obs_to_member_compl.js
migrate(
  (app) => {
    try {
      const p09 = app.findRecordById('payments', 'batrnh61o7jthsf')
      const mem = app.findFirstRecordByData('members', 'cpf', '25455622897')
      if (p09 && mem) {
        mem.set('compl', p09.getString('observacao').slice(-150))
        app.save(mem)
      }
    } catch (_) {}
  },
  (app) => {},
)

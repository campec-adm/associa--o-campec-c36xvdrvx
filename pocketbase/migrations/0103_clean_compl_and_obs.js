// pocketbase/migrations/0103_clean_compl_and_obs.js
migrate(
  (app) => {
    try {
      const mem = app.findFirstRecordByData('members', 'cpf', '25455622897')
      if (mem) {
        mem.set('compl', '')
        app.save(mem)
      }
    } catch (_) {}

    try {
      const p09 = app.findRecordById('payments', 'batrnh61o7jthsf')
      if (p09) {
        p09.set(
          'observacao',
          'Gerado retroativamente pelo sistema (automação mensal 09/2026) | Incluída na cobrança agrupada Asaas pay_kaz1a4bpcwypijev (cancelada) | Pagamento R$ 214,20 em 20/10/2026 (origem 99) — rateio FIFO: 09/2026 R$ 105,00; 10/2026 R$ 105,00; juros/multa R$ 4,20',
        )
        app.save(p09)
      }
    } catch (_) {}
  },
  (app) => {},
)

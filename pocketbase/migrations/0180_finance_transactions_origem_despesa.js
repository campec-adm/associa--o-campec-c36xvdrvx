// Migration 0180 — adiciona 'despesa' ao select 'origem' de finance_transactions.
//
// O cron noturno finance_recurring_nightly (pocketbase/hooks/finance_recurring.js)
// grava os lançamentos gerados das despesas recorrentes com origem='despesa',
// mas a coleção criada pela migration 0126 só aceita
// 'mensalidade' | 'transferencia' | 'manual' | 'extrato' — o app.save do cron
// falhava na validação ("origem: Invalid value despesa; valor: cannot be blank")
// e nenhum lançamento recorrente era persistido.
//
// 'despesa' é o valor usado pelo próprio sistema no frontend (tipado em
// FinanceTransactionOrigem em src/types/association.ts, com badge/filter no
// FinanceiroPage e financeService) — não há registros legados com outro valor.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('finance_transactions')
    const field = col.fields.getByName('origem')
    if (field) {
      field.values = ['mensalidade', 'transferencia', 'manual', 'extrato', 'despesa']
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('finance_transactions')
    const field = col.fields.getByName('origem')
    if (field) {
      field.values = ['mensalidade', 'transferencia', 'manual', 'extrato']
      app.save(col)
    }
  },
)

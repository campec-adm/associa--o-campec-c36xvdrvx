/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0136 — Marcação de pagamentos duplicados (SEM apagar registros).
 *
 * Decisão do usuário: exclusão de registros NÃO é permitida. Os pagamentos
 * duplicados da importação do arquivo mensal permanecem na base, marcados com
 * o novo campo booleano `duplicado = true` e com a observação
 * "REGISTRO DUPLICADO - não contar" no campo `observacao` (texto, já existente).
 * Registros marcados NUNCA são somados/listados como válidos — apenas podem
 * aparecer em histórico com badge "Duplicado" (trilha de auditoria).
 *
 * Caso concreto: competência 10/2026 da associada Jaqueline Missio Martins
 * (CPF 456.747.718-98, controle 52042) — R$ 836,02 pago em 21/10/2026, gravado
 * 3 vezes pela importação:
 *   - ybwx6o7sj9agmru (linha 141, importado 24/10)  -> duplicado
 *   - 1s9zoi0cm40vkn0 (linha 141, importado 26/10)  -> duplicado
 *   - jx5gadvtcm3l5wr (linha 4001, importado 05/11) -> VÁLIDO, permanece normal
 *
 * Idempotente: aplicar de novo não muda nada (campo só é criado se faltar;
 * observação só recebe o marcador se ainda não contiver "REGISTRO DUPLICADO").
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('payments')

    // 1. Campo booleano `duplicado` (default false em registros existentes).
    let hasField = false
    try {
      col.fields.getByName('duplicado')
      hasField = true
    } catch (_) {
      hasField = false
    }
    if (!hasField) {
      col.fields.add(new BoolField({ name: 'duplicado' }))
      app.save(col)
    }

    // 2. Marcar os registros duplicados conhecidos (por ID).
    const duplicadosIds = ['ybwx6o7sj9agmru', '1s9zoi0cm40vkn0']
    for (let i = 0; i < duplicadosIds.length; i++) {
      let rec = null
      try {
        rec = app.findRecordById('payments', duplicadosIds[i])
      } catch (_) {
        // Registro não existe (já tratado em outra cópia do projeto): pular.
        continue
      }
      rec.set('duplicado', true)
      let obs = ''
      try {
        obs = rec.getString('observacao') || ''
      } catch (_) {
        obs = ''
      }
      if (obs.indexOf('REGISTRO DUPLICADO') === -1) {
        rec.set('observacao', (obs ? obs + ' | ' : '') + 'REGISTRO DUPLICADO - não contar')
      }
      app.save(rec)
    }
  },
  (app) => {
    // Rollback: remove apenas o campo; os registros continuam existindo.
    const col = app.findCollectionByNameOrId('payments')
    try {
      col.fields.removeByName('duplicado')
      app.save(col)
    } catch (_) {}
  },
)

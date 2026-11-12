/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0140 — Backfill de cpf/nome vazios em payments a partir do member.
 *
 * A geração automática mensal (hook generate_payments.js) gravava lançamentos
 * com cpf/nome vazios — primeira execução real em 01/11/2026 (competência
 * 11/2026). Isso fazia o CSV da Exportação de Dados (/exportacao, card
 * Mensalidades) sair sem CPF e nome para os lançamentos pendentes.
 *
 * Aqui os registros antigos são PREENCHIDOS (nunca apagados nem reescritos em
 * outros campos): para cada payment sem cpf ou sem nome que tenha member
 * vinculado, copia-se cpf (só dígitos) e nome do associado. Registros que já
 * têm cpf/nome não são tocados. Idempotente: rodar de novo não muda nada.
 *
 * A partir de 0.0.258 o hook também grava cpf/nome na criação, então novos
 * lançamentos já nascem corretos e esta migration torna-se no-op.
 */

migrate(
  (app) => {
    // Pagamentos com member vinculado e cpf ou nome vazios.
    const records = app.findRecordsByFilter(
      'payments',
      "member != '' && (cpf = '' || nome = '')",
      '',
      0,
      0,
    )

    let preenchidos = 0
    let semMember = 0
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const memberId = rec.getString('member') || ''
      if (!memberId) {
        semMember++
        continue
      }

      let member = null
      try {
        member = app.findRecordById('members', memberId)
      } catch (_) {
        semMember++
        continue
      }

      const precisaCpf = (rec.getString('cpf') || '').trim() === ''
      const precisaNome = (rec.getString('nome') || '').trim() === ''
      if (!precisaCpf && !precisaNome) continue

      if (precisaCpf) {
        const cpfDigits = (member.getString('cpf') || '').replace(/\D/g, '').trim()
        if (cpfDigits) rec.set('cpf', cpfDigits)
      }
      if (precisaNome) {
        const nome = member.getString('nome') || ''
        if (nome) rec.set('nome', nome)
      }
      app.save(rec)
      preenchidos++
    }

    console.log(
      'Migration 0140: payments preenchidos com cpf/nome do member = ' +
        preenchidos +
        ' (sem member/member inexistente: ' +
        semMember +
        ')',
    )
  },
  (app) => {
    // Rollback: não há como restaurar o vazio original de forma confiável —
    // a operação é apenas aditiva (preencher campos vazios), nada foi apagado.
    console.log('Migration 0140 rollback: no-op (backfill apenas preenche campos vazios)')
  },
)

/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // Excluir de forma idempotente APENAS o caso de teste do associado Gilberto Antonio Villas Boas
    // (CPF 65042204849, assunto "teste", sem eventos)
    try {
      const records = app.findRecordsByFilter(
        'legal_cases',
        "member_cpf = '65042204849' && (assunto = 'teste' || assunto = 'TESTE')",
        '-created',
        50,
        0,
      )

      for (let i = 0; i < records.length; i++) {
        const caseRecord = records[i]
        // Verificar se tem eventos associados
        const events = app.findRecordsByFilter(
          'legal_case_events',
          `case = '${caseRecord.id}'`,
          '-created',
          10,
          0,
        )

        // Excluir se não tiver eventos e o assunto for 'teste'
        if (
          events.length === 0 &&
          (caseRecord.getString('assunto') || '').trim().toLowerCase() === 'teste'
        ) {
          app.delete(caseRecord)
        }
      }
    } catch (err) {
      console.log(
        'Erro ou nenhum registro para excluir em 0066_delete_gilberto_test_legal_case:',
        err,
      )
    }
  },
  () => {
    // No-op rollback
  },
)

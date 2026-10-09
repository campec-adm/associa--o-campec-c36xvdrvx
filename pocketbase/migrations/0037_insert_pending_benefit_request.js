migrate(
  (app) => {
    try {
      const member = app.findFirstRecordByData('members', 'cpf', '24738509845')
      const benefitReqCol = app.findCollectionByNameOrId('benefit_requests')

      // Inserir registro com raw SQL para não disparar validação de arquivo multipart do hook de upload
      app
        .db()
        .newQuery(`
      INSERT INTO benefit_requests (
        id, tipo, status, member, member_cpf, member_nome, member_adesao,
        member_telefone, member_email, member_categoria, nome_filho, nome_mae,
        data_nascimento_filho, data_fato, valor_solicitado, carencia_valida,
        carencia_dias_cumpridos, prescricao_valida, prescricao_dias_decorridos,
        solicitado_por, doc_solicitante, doc_nascimento, created, updated
      ) VALUES (
        'req_natalidade_sample', 'natalidade', 'pendente', {:memberId}, '24738509845',
        'MARIA GRACINEIDE BARBOSA', '2008-09-01 00:00:00.000Z', '(011)979960445',
        'm.gracineide@campec.com.br', 10, 'LUCAS BARBOSA ALMEIDA', 'MARIA GRACINEIDE BARBOSA',
        '2026-09-20 00:00:00.000Z', '2026-09-20 00:00:00.000Z', 500, 1, 1800, 1, 19,
        'MARIA GRACINEIDE BARBOSA', 'doc_solicitante_sample.jpg', 'doc_nascimento_sample.jpg',
        '2026-10-09 10:00:00.000Z', '2026-10-09 10:00:00.000Z'
      )
    `)
        .bind({ memberId: member.id })
        .execute()
    } catch (err) {
      console.log('Migration 0037 error:', err)
    }
  },
  (app) => {
    try {
      app.db().newQuery("DELETE FROM benefit_requests WHERE id = 'req_natalidade_sample'").execute()
    } catch (_) {}
  },
)

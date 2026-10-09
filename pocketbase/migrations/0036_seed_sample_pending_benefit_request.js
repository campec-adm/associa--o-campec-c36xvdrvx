migrate(
  (app) => {
    try {
      const member = app.findFirstRecordByData('members', 'cpf', '24738509845')
      const benefitReqCol = app.findCollectionByNameOrId('benefit_requests')

      // Verificar se já existe requerimento pendente de teste
      try {
        const existing = app.findFirstRecordByData('benefit_requests', 'member_cpf', '24738509845')
        if (existing) return
      } catch (_) {}

      const req = new Record(benefitReqCol)
      req.set('tipo', 'natalidade')
      req.set('status', 'pendente')
      req.set('member', member.id)
      req.set('member_cpf', member.getString('cpf'))
      req.set('member_nome', member.getString('nome'))
      req.set('member_adesao', member.getString('adesao') || '2020-01-15')
      req.set('member_telefone', member.getString('telefone'))
      req.set('member_email', member.getString('email'))
      req.set('member_categoria', member.getInt('categoria') || 10)
      req.set('nome_filho', 'LUCAS BARBOSA ALMEIDA')
      req.set('nome_mae', 'MARIA GRACINEIDE BARBOSA')
      req.set('data_nascimento_filho', '2026-09-20')
      req.set('data_fato', '2026-09-20')
      req.set('valor_solicitado', 500)
      req.set('carencia_valida', true)
      req.set('carencia_dias_cumpridos', 1800)
      req.set('prescricao_valida', true)
      req.set('prescricao_dias_decorridos', 19)
      req.set('solicitado_por', member.getString('nome'))
      app.save(req)
    } catch (err) {
      console.log('Migration 0036 error:', err)
    }
  },
  (app) => {
    try {
      const req = app.findFirstRecordByData('benefit_requests', 'member_cpf', '24738509845')
      app.delete(req)
    } catch (_) {}
  },
)

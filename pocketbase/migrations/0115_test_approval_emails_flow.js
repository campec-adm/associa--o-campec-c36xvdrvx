/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // Teste 1: Criar pedido de adesão para validar disparo na 1ª aprovação e homologação
    const adhesionCol = app.findCollectionByNameOrId('adhesion_requests')

    // Criar registro de adesão pendente com e-mail de teste
    const testAdhesion = new Record(adhesionCol)
    testAdhesion.set('nome', 'Associado Teste Aprovações E-mail')
    testAdhesion.set('cpf', '99988877766')
    testAdhesion.set('email', 'gilbertoboas@gmail.com')
    testAdhesion.set('telefone', '11999998888')
    testAdhesion.set('rg', '123456789')
    testAdhesion.set('status', 'pendente')
    testAdhesion.set('modo', 'adesao')
    testAdhesion.set('origem', 'Teste Automático')
    testAdhesion.set('valor_mensalidade', 105.0)
    testAdhesion.set('categoria', 'efetivo')
    app.save(testAdhesion)

    // Transição 1: Triagem concluída (revisada) -> Dispara "Adesão registrada — em análise"
    testAdhesion.set('status', 'revisada')
    testAdhesion.set('revisado_por', 'Atendente Teste QA')
    testAdhesion.set('revisado_em', new Date().toISOString())
    app.save(testAdhesion)

    // Transição 2: 1ª Aprovação (aprovada_1) -> Dispara "Adesão aprovada — aguarde o boleto de adesão"
    testAdhesion.set('status', 'aprovada_1')
    testAdhesion.set('aprovacao1_por', 'Analista Diretor QA')
    testAdhesion.set('aprovacao1_em', new Date().toISOString())
    app.save(testAdhesion)

    // Transição 3: Homologação final (aprovada) -> Dispara "Adesão confirmada — bem-vindo à associação"
    testAdhesion.set('status', 'aprovada')
    testAdhesion.set('aprovado_por', 'Presidente QA')
    testAdhesion.set('aprovado_em', new Date().toISOString())
    app.save(testAdhesion)

    // Teste 2: Criar requerimento de benefício (funeral_titular não exige upload prévio em validate_benefit_documents)
    const benefitCol = app.findCollectionByNameOrId('benefit_requests')
    const testBenefit = new Record(benefitCol)
    testBenefit.set('tipo', 'funeral_titular')
    testBenefit.set('member_nome', 'Associado Teste Benefício E-mail')
    testBenefit.set('member_cpf', '99988877766')
    testBenefit.set('member_email', 'gilbertoboas@gmail.com')
    testBenefit.set('data_fato', '2026-10-15 12:00:00.000Z')
    testBenefit.set('status', 'pendente')
    testBenefit.set('triagem_status', 'pendente')
    testBenefit.set('aprovacao1_status', 'pendente')
    testBenefit.set('valor_solicitado', 500.0)
    testBenefit.set('origem', 'Teste Automático')
    app.save(testBenefit)

    // Transição Benefício 1: Triagem aprovada -> Dispara "Requerimento recebido — em análise"
    testBenefit.set('triagem_status', 'aprovada')
    testBenefit.set('triagem_realizada_por', 'Atendente QA')
    testBenefit.set('triagem_data', new Date().toISOString())
    app.save(testBenefit)

    // Transição Benefício 2: 1ª Aprovação aprovada -> Dispara "Benefício deferido — aguarde o pagamento"
    testBenefit.set('aprovacao1_status', 'aprovada')
    testBenefit.set('valor_aprovado', 500.0)
    testBenefit.set('aprovacao1_diretor_nome', 'Diretor Financeiro QA')
    testBenefit.set('aprovacao1_data', new Date().toISOString())
    app.save(testBenefit)

    // Transição Benefício 3: Homologação / 2ª Aprovação -> Dispara "Benefício concedido"
    testBenefit.set('status', 'aprovada')
    testBenefit.set('aprovacao2_status', 'aprovada')
    testBenefit.set('aprovacao2_diretor_nome', 'Presidente QA')
    testBenefit.set('aprovacao2_data', new Date().toISOString())
    app.save(testBenefit)

    // Teste 4: Indeferimento com motivo registrado
    const rejectBenefit = new Record(benefitCol)
    rejectBenefit.set('tipo', 'funeral_titular')
    rejectBenefit.set('member_nome', 'Associado Teste Indeferimento')
    rejectBenefit.set('member_cpf', '99988877766')
    rejectBenefit.set('member_email', 'gilbertoboas@gmail.com')
    rejectBenefit.set('data_fato', '2026-10-20 12:00:00.000Z')
    rejectBenefit.set('status', 'pendente')
    app.save(rejectBenefit)

    rejectBenefit.set('status', 'rejeitada')
    rejectBenefit.set(
      'motivo_decisao',
      'Carência regulamentar de 180 dias não cumprida conforme Artigo 14 do Estatuto.',
    )
    app.save(rejectBenefit)

    // Teste 5: Fallback gracioso com solicitante sem e-mail (não deve lançar exceção)
    const noEmailAdhesion = new Record(adhesionCol)
    noEmailAdhesion.set('nome', 'Associado Sem Email Teste')
    noEmailAdhesion.set('cpf', '88877766655')
    noEmailAdhesion.set('email', '') // Sem e-mail
    noEmailAdhesion.set('status', 'pendente')
    noEmailAdhesion.set('modo', 'adesao')
    app.save(noEmailAdhesion)

    noEmailAdhesion.set('status', 'aprovada_1')
    app.save(noEmailAdhesion)

    console.log('[Migration 0115] Testes de aprovações e envio de e-mails concluídos com sucesso.')
  },
  (app) => {
    // down migration
  },
)

/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const benefitCol = app.findCollectionByNameOrId('benefit_requests')
    const testBenefit = new Record(benefitCol)
    testBenefit.set('tipo', 'funeral_titular')
    testBenefit.set('member_nome', 'Associado Teste Estágios')
    testBenefit.set('member_cpf', '11122233344')
    testBenefit.set('member_email', 'gilbertoboas@gmail.com')
    testBenefit.set('data_fato', '2026-10-15 12:00:00.000Z')
    testBenefit.set('status', 'pendente')
    testBenefit.set('triagem_status', 'pendente')
    testBenefit.set('aprovacao1_status', 'pendente')
    testBenefit.set('valor_solicitado', 600.0)
    testBenefit.set('origem', 'Teste Automático 0116')
    app.save(testBenefit)

    // 1. Triagem
    testBenefit.set('triagem_status', 'aprovada')
    testBenefit.set('triagem_realizada_por', 'Atendente QA')
    testBenefit.set('triagem_data', new Date().toISOString())
    app.save(testBenefit)

    // 2. 1ª Aprovação (valor)
    testBenefit.set('aprovacao1_status', 'aprovada')
    testBenefit.set('valor_aprovado', 600.0)
    testBenefit.set('aprovacao1_diretor_nome', 'Diretor Financeiro QA')
    testBenefit.set('aprovacao1_data', new Date().toISOString())
    app.save(testBenefit)

    // 3. 2ª Aprovação / Homologação
    testBenefit.set('status', 'aprovada')
    testBenefit.set('aprovacao2_status', 'aprovada')
    testBenefit.set('aprovacao2_diretor_nome', 'Presidente QA')
    testBenefit.set('aprovacao2_data', new Date().toISOString())
    app.save(testBenefit)

    // Teste Adicional: Nova Adesão - 1ª Aprovação isolada
    const adhesionCol = app.findCollectionByNameOrId('adhesion_requests')
    const testAdh = new Record(adhesionCol)
    testAdh.set('nome', 'Associado Teste 1a Aprovacao')
    testAdh.set('cpf', '22233344455')
    testAdh.set('email', 'gilbertoboas@gmail.com')
    testAdh.set('telefone', '11988887777')
    testAdh.set('status', 'pendente')
    testAdh.set('modo', 'adesao')
    testAdh.set('valor_mensalidade', 105.0)
    app.save(testAdh)

    // Triagem concluída
    testAdh.set('status', 'revisada')
    testAdh.set('revisado_por', 'Atendente QA')
    app.save(testAdh)

    // 1ª Aprovação
    testAdh.set('status', 'aprovada_1')
    testAdh.set('aprovacao1_por', 'Diretor QA')
    app.save(testAdh)

    console.log('[Migration 0116] Estágios sequenciais executados.')
  },
  (app) => {
    // down
  },
)

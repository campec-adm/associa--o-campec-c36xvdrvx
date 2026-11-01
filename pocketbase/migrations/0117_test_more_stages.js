/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const benefitCol = app.findCollectionByNameOrId('benefit_requests')

    // Teste A: Triagem de Benefício isolada
    const reqTriagem = new Record(benefitCol)
    reqTriagem.set('tipo', 'funeral_titular')
    reqTriagem.set('member_nome', 'Associado Teste Triagem')
    reqTriagem.set('member_cpf', '33344455566')
    reqTriagem.set('member_email', 'gilbertoboas@gmail.com')
    reqTriagem.set('data_fato', '2026-10-15 12:00:00.000Z')
    reqTriagem.set('status', 'pendente')
    reqTriagem.set('triagem_status', 'pendente')
    reqTriagem.set('valor_solicitado', 500.0)
    app.save(reqTriagem)

    reqTriagem.set('triagem_status', 'aprovada')
    reqTriagem.set('triagem_realizada_por', 'Atendente QA Triagem')
    reqTriagem.set('triagem_data', new Date().toISOString())
    app.save(reqTriagem)

    // Teste B: 1ª Aprovação de Benefício isolada (sem aprovação 2)
    const reqAprov1 = new Record(benefitCol)
    reqAprov1.set('tipo', 'funeral_titular')
    reqAprov1.set('member_nome', 'Associado Teste 1a Aprov Beneficio')
    reqAprov1.set('member_cpf', '44455566677')
    reqAprov1.set('member_email', 'gilbertoboas@gmail.com')
    reqAprov1.set('data_fato', '2026-10-15 12:00:00.000Z')
    reqAprov1.set('status', 'pendente')
    reqAprov1.set('triagem_status', 'aprovada')
    reqAprov1.set('aprovacao1_status', 'pendente')
    reqAprov1.set('valor_solicitado', 800.0)
    app.save(reqAprov1)

    reqAprov1.set('aprovacao1_status', 'aprovada')
    reqAprov1.set('valor_aprovado', 800.0)
    reqAprov1.set('aprovacao1_diretor_nome', 'Diretor Financeiro QA')
    reqAprov1.set('aprovacao1_data', new Date().toISOString())
    app.save(reqAprov1)

    // Teste C: Atualização Cadastral criada via formulário
    const adhesionCol = app.findCollectionByNameOrId('adhesion_requests')
    const reqAtualizacao = new Record(adhesionCol)
    reqAtualizacao.set('nome', 'Associado Teste Atualizacao')
    reqAtualizacao.set('cpf', '55566677788')
    reqAtualizacao.set('email', 'gilbertoboas@gmail.com')
    reqAtualizacao.set('status', 'pendente')
    reqAtualizacao.set('modo', 'recadastramento')
    app.save(reqAtualizacao)

    console.log('[Migration 0117] Testes adicionais de estágios isolados concluídos.')
  },
  (app) => {
    // down
  },
)

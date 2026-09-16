migrate(
  (app) => {
    // 1. Seed Admin User
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    try {
      const admin = app.findAuthRecordByEmail('_pb_users_auth_', 'saccampec@gmail.com')
      admin.set('nome_completo', 'Administrador do Sistema')
      admin.set('perfil', 'admin')
      admin.set('usuario_sistema', true)
      app.save(admin)
    } catch (_) {
      const admin = new Record(users)
      admin.setEmail('saccampec@gmail.com')
      admin.setPassword('Skip@Pass')
      admin.setVerified(true)
      admin.set('name', 'Admin')
      admin.set('nome_completo', 'Administrador do Sistema')
      admin.set('perfil', 'admin')
      admin.set('usuario_sistema', true)
      app.save(admin)
    }

    // 2. Seed 4 Fictitious Members (NOT from CSV!)
    const members = app.findCollectionByNameOrId('members')
    const demoMembers = [
      {
        controle: 1001,
        categoria: 1,
        cpf: '11122233344',
        nome: 'Carlos Eduardo Silveira',
        dtanasc: '1980-05-14 00:00:00.000Z',
        endereco: 'Rua das Flores',
        numero: '120',
        bairro: 'Jardim Paulista',
        compl: 'Apto 42',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '01415000',
        telefone: '11987654321',
        email: 'carlos.silveira.demo@associacao.org.br',
        formadesconto: 1,
        banco: '001',
        agencia: '1234',
        dgagen: '5',
        conta: '54321',
        dgconta: '0',
        valormensal: 85.0,
        adesao: '2023-01-10 00:00:00.000Z',
        direito_seguro: 'S',
        vinculo: 'associado',
        usuario_sistema: false,
      },
      {
        controle: 1002,
        categoria: 1,
        cpf: '22233344455',
        nome: 'Mariana Duarte Mendes',
        dtanasc: '1985-09-21 00:00:00.000Z',
        endereco: 'Avenida Paulista',
        numero: '1500',
        bairro: 'Bela Vista',
        compl: '',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '01310100',
        telefone: '11976543210',
        email: 'mariana.mendes.demo@associacao.org.br',
        formadesconto: 2,
        banco: '237',
        agencia: '4321',
        dgagen: '',
        conta: '98765',
        dgconta: '1',
        valormensal: 0,
        adesao: '2022-06-15 00:00:00.000Z',
        direito_seguro: 'S',
        vinculo: 'funcionario',
        usuario_sistema: true,
        perfil: 'atendente',
      },
      {
        controle: 1003,
        categoria: 2,
        cpf: '33344455566',
        nome: 'Roberto Antunes Ramos',
        dtanasc: '1975-11-30 00:00:00.000Z',
        endereco: 'Rua Bela Cintra',
        numero: '780',
        bairro: 'Consolação',
        compl: 'Sala 12',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '01415001',
        telefone: '11965432109',
        email: 'roberto.ramos.demo@associacao.org.br',
        formadesconto: 3,
        banco: '341',
        agencia: '0456',
        dgagen: '',
        conta: '12398',
        dgconta: '7',
        valormensal: 0,
        adesao: '2021-03-01 00:00:00.000Z',
        direito_seguro: 'S',
        vinculo: 'diretoria',
        usuario_sistema: true,
        perfil: 'analista',
      },
      {
        controle: 1004,
        categoria: 1,
        cpf: '44455566677',
        nome: 'Juliana Beatriz Fontes',
        dtanasc: '1992-03-18 00:00:00.000Z',
        endereco: 'Rua Augusta',
        numero: '2100',
        bairro: 'Cerqueira César',
        compl: 'Apto 101',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '01412000',
        telefone: '11954321098',
        email: 'juliana.fontes.demo@associacao.org.br',
        formadesconto: 1,
        banco: '033',
        agencia: '0987',
        dgagen: '',
        conta: '45678',
        dgconta: '9',
        valormensal: 85.0,
        adesao: '2023-08-20 00:00:00.000Z',
        direito_seguro: 'N',
        vinculo: 'associado',
        usuario_sistema: false,
      },
    ]

    for (let i = 0; i < demoMembers.length; i++) {
      const item = demoMembers[i]
      try {
        app.findFirstRecordByData('members', 'cpf', item.cpf)
      } catch (_) {
        const rec = new Record(members)
        for (const key in item) {
          rec.set(key, item[key])
        }
        app.save(rec)
      }
    }

    // 3. Seed 3 Benefits
    const benefits = app.findCollectionByNameOrId('benefits')
    const demoBenefits = [
      {
        nome: 'Assistência Odontológica',
        descricao: 'Consultas de rotina, profilaxia e descontos em tratamentos especializados.',
        icone: 'ShieldCheck',
        situacao: 'ativo',
      },
      {
        nome: 'Seguro de Vida Coletivo',
        descricao: 'Apólice de cobertura em grupo para associados ativos com direito a seguro.',
        icone: 'HeartHandshake',
        situacao: 'ativo',
      },
      {
        nome: 'Convênio Farmácia',
        descricao:
          'Descontos de até 40% em medicamentos genéricos e 20% em medicamentos de referência.',
        icone: 'Percent',
        situacao: 'ativo',
      },
    ]

    for (let i = 0; i < demoBenefits.length; i++) {
      const item = demoBenefits[i]
      try {
        app.findFirstRecordByData('benefits', 'nome', item.nome)
      } catch (_) {
        const rec = new Record(benefits)
        rec.set('nome', item.nome)
        rec.set('descricao', item.descricao)
        rec.set('icone', item.icone)
        rec.set('situacao', item.situacao)
        app.save(rec)
      }
    }

    // 4. Seed 3 Services
    const services = app.findCollectionByNameOrId('services')
    const demoServices = [
      {
        tipo: 'advogado',
        prestador: 'Dra. Claudia Regina Santos',
        descricao: 'Consultoria jurídica cível, previdenciária e trabalhista para associados.',
        dias_semana: 'Segunda e Quarta',
        horario: '09:00 às 17:00',
      },
      {
        tipo: 'pilates',
        prestador: 'Prof. Lucas Prado',
        descricao: 'Aulas de pilates solo e reabilitação postural em turmas reduzidas.',
        dias_semana: 'Terça e Quinta',
        horario: '08:00 às 12:00',
      },
      {
        tipo: 'massagista',
        prestador: 'Terapeuta Elaine Moreira',
        descricao: 'Massoterapia relaxante e alívio de dores musculares (sessões de 45 min).',
        dias_semana: 'Sexta-feira',
        horario: '13:00 às 18:00',
      },
    ]

    for (let i = 0; i < demoServices.length; i++) {
      const item = demoServices[i]
      try {
        app.findFirstRecordByData('services', 'prestador', item.prestador)
      } catch (_) {
        const rec = new Record(services)
        rec.set('tipo', item.tipo)
        rec.set('prestador', item.prestador)
        rec.set('descricao', item.descricao)
        rec.set('dias_semana', item.dias_semana)
        rec.set('horario', item.horario)
        app.save(rec)
      }
    }
  },
  (app) => {
    // down logic is optional/safe
  },
)

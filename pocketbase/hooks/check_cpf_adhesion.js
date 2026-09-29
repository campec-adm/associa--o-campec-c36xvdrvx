routerAdd('GET', '/backend/v1/adhesions/check-cpf', (e) => {
  const reqInfo = e.requestInfo()
  const rawCpf = (reqInfo.query && reqInfo.query['cpf']) || ''
  const cleanCpf = String(rawCpf).replace(/\D/g, '').trim()

  if (!cleanCpf || cleanCpf.length < 11) {
    return e.json(400, {
      status: 'error',
      error: 'CPF inválido ou incompleto. Informe os 11 dígitos do CPF.',
    })
  }

  // 1. Verificar se há solicitação pendente para este CPF
  let pendingRecord = null
  try {
    const pendings = $app.findRecordsByFilter(
      'adhesion_requests',
      "cpf = '" + cleanCpf + "' && status = 'pendente'",
      '-created',
      1,
      0,
    )
    if (pendings && pendings.length > 0) {
      pendingRecord = pendings[0]
      return e.json(200, {
        status: 'pending_analysis',
        message: 'Já existe uma ficha de adesão/recadastramento em análise para este CPF.',
        requestId: pendingRecord.id,
        created: pendingRecord.getString('created'),
      })
    }
  } catch (_) {}

  // 2. Verificar se o associado já existe em members
  let memberRecord = null
  try {
    memberRecord = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    // Tentar com pontuação se existir salvo assim
    try {
      const records = $app.findRecordsByFilter(
        'members',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (records && records.length > 0) {
        memberRecord = records[0]
      }
    } catch (_) {}
  }

  if (memberRecord) {
    // Buscar dependentes já cadastrados do titular para facilitar conferência
    let dependentsList = []
    try {
      const deps = $app.findRecordsByFilter(
        'dependents',
        "cpf_titular ~ '" + cleanCpf + "'",
        'nome',
        50,
        0,
      )
      if (deps && deps.length > 0) {
        for (let i = 0; i < deps.length; i++) {
          const d = deps[i]
          dependentsList.push({
            id: d.id,
            nome: d.getString('nome'),
            cpf_dep: d.getString('cpf_dep'),
            grau_parentesco: d.getString('grau_parentesco'),
            situacao: d.getString('situacao'),
            email: d.getString('email'),
            telefone: d.getString('telefone'),
          })
        }
      }
    } catch (_) {}

    return e.json(200, {
      status: 'existing_member',
      mode: 'recadastramento',
      member: {
        id: memberRecord.id,
        controle: memberRecord.getInt('controle'),
        categoria: memberRecord.getInt('categoria'),
        cpf: cleanCpf,
        nome: memberRecord.getString('nome'),
        dtanasc: memberRecord.getString('dtanasc'),
        endereco: memberRecord.getString('endereco'),
        numero: memberRecord.getString('numero'),
        compl: memberRecord.getString('compl'),
        bairro: memberRecord.getString('bairro'),
        cidade: memberRecord.getString('cidade'),
        estado: memberRecord.getString('estado'),
        cep: memberRecord.getString('cep'),
        telefone: memberRecord.getString('telefone'),
        email: memberRecord.getString('email'),
        formadesconto: memberRecord.getInt('formadesconto'),
        banco: memberRecord.getString('banco'),
        agencia: memberRecord.getString('agencia'),
        dgagen: memberRecord.getString('dgagen'),
        conta: memberRecord.getString('conta'),
        dgconta: memberRecord.getString('dgconta'),
        direito_seguro: memberRecord.getString('direito_seguro'),
      },
      dependents: dependentsList,
    })
  }

  // 3. Verificar se o CPF existe na coleção excluidos
  let excluidoRecord = null
  try {
    excluidoRecord = $app.findFirstRecordByData('excluidos', 'cpf', cleanCpf)
  } catch (_) {
    try {
      const records = $app.findRecordsByFilter(
        'excluidos',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (records && records.length > 0) {
        excluidoRecord = records[0]
      }
    } catch (_) {}
  }

  if (excluidoRecord) {
    return e.json(200, {
      status: 'excluded_member',
      mode: 'adesao',
      origin: 'excluidos',
      message:
        'Cadastro anterior localizado na base de associados desativados/excluídos. Seus dados foram recuperados para facilitar a solicitação de uma nova adesão.',
      member: {
        id: excluidoRecord.id,
        controle: excluidoRecord.getInt('controle'),
        categoria: excluidoRecord.getInt('categoria') || 6,
        cpf: cleanCpf,
        nome: excluidoRecord.getString('nome'),
        dtanasc: excluidoRecord.getString('dtanasc'),
        endereco: excluidoRecord.getString('endereco'),
        numero: excluidoRecord.getString('numero'),
        compl: excluidoRecord.getString('compl'),
        bairro: excluidoRecord.getString('bairro'),
        cidade: excluidoRecord.getString('cidade'),
        estado: excluidoRecord.getString('estado'),
        cep: excluidoRecord.getString('cep'),
        telefone: excluidoRecord.getString('telefone'),
        email: excluidoRecord.getString('email'),
        formadesconto: excluidoRecord.getInt('formadesconto') || 3,
        banco: excluidoRecord.getString('banco'),
        agencia: excluidoRecord.getString('agencia'),
        dgagen: excluidoRecord.getString('dgagen'),
        conta: excluidoRecord.getString('conta'),
        dgconta: excluidoRecord.getString('dgconta'),
      },
      dependents: [],
    })
  }

  // 4. CPF não encontrado em nenhuma das duas bases: nova adesão do zero
  return e.json(200, {
    status: 'new_applicant',
    mode: 'adesao',
    cpf: cleanCpf,
  })
})

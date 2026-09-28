// Endpoint auxiliar público para consultar associado e suas mensalidades em aberto antes do checkout
// GET /backend/v1/checkout/consultar?cpf=...
routerAdd('GET', '/backend/v1/checkout/consultar', (e) => {
  const reqInfo = e.requestInfo()
  const rawCpf = (reqInfo.query && reqInfo.query['cpf']) || ''
  const cleanCpf = String(rawCpf).replace(/\D/g, '').trim()

  if (!cleanCpf || cleanCpf.length !== 11) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Informe um CPF com 11 dígitos.',
    })
  }

  // Localizar associado na coleção members
  let memberRecord = null
  try {
    memberRecord = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    try {
      const found = $app.findRecordsByFilter(
        'members',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (found && found.length > 0) {
        memberRecord = found[0]
      }
    } catch (_) {}
  }

  if (!memberRecord) {
    return e.json(404, {
      success: false,
      error:
        'Associado não localizado com o CPF informado. Verifique os dados ou contate a secretaria da SACCAMPEC.',
    })
  }

  // Buscar mensalidades pendentes ou atrasadas do associado
  let openPayments = []
  try {
    const list = $app.findRecordsByFilter(
      'payments',
      "member = '" + memberRecord.id + "' && (status = 'pendente' || status = 'atrasado')",
      'mes_referencia',
      50,
      0,
    )
    if (list && list.length > 0) {
      for (let i = 0; i < list.length; i++) {
        const item = list[i]
        openPayments.push({
          id: item.id,
          mes_referencia: item.getString('mes_referencia'),
          valor: item.getFloat('valor'),
          desconto: item.getFloat('desconto') || 0,
          valorFinal: Math.max(0, item.getFloat('valor') - (item.getFloat('desconto') || 0)),
          status: item.getString('status'),
          forma_cobranca: item.getString('forma_cobranca'),
          asaas_payment_id: item.getString('asaas_payment_id'),
          stripe_session_id: item.getString('stripe_session_id'),
          origem: item.getString('origem'),
        })
      }
    }
  } catch (err) {
    console.error('[Checkout Consultar] Erro ao buscar mensalidades:', err)
  }

  // Se não houver mensalidades abertas, calcular estimativa da mensalidade do mês atual
  const valorPadrao = memberRecord.getFloat('valormensal') || 105

  const rawMotivo = memberRecord.getString('motivo_exclusao') || ''
  const dataExclusao = memberRecord.getString('data_exclusao') || ''
  const isExcluido = rawMotivo !== '' || dataExclusao !== ''

  // Se motivoExclusao for data de 8 dígitos ou vazio, expõe motivo formatado amigável
  let motivoExclusao = rawMotivo
  if (/^\d{8}$/.test(rawMotivo.trim())) {
    motivoExclusao = ''
  }

  return e.json(200, {
    success: true,
    excluido: isExcluido,
    motivo_exclusao: motivoExclusao,
    data_exclusao: dataExclusao,
    member: {
      id: memberRecord.id,
      nome: memberRecord.getString('nome'),
      cpf: cleanCpf,
      email: memberRecord.getString('email'),
      telefone: memberRecord.getString('telefone'),
      endereco: memberRecord.getString('endereco'),
      numero: memberRecord.getString('numero'),
      compl: memberRecord.getString('compl'),
      bairro: memberRecord.getString('bairro'),
      cidade: memberRecord.getString('cidade'),
      estado: memberRecord.getString('estado'),
      cep: memberRecord.getString('cep'),
      valormensal: valorPadrao,
      vinculo: memberRecord.getString('vinculo') || 'associado',
      motivo_exclusao: motivoExclusao,
      data_exclusao: dataExclusao,
    },
    openPayments: openPayments,
    defaultMonthlyValue: valorPadrao,
  })
})

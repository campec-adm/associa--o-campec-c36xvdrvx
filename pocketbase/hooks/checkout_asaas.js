// Endpoint público para fluxo de checkout de mensalidades via Asaas
// POST /backend/v1/checkout/asaas
// Valida CPF, identifica associado, localiza ou gera a mensalidade correspondente,
// sincroniza customer e payment no Asaas, e devolve Pix Copia e Cola / QR Code ou Boleto.
routerAdd('POST', '/backend/v1/checkout/asaas', (e) => {
  const reqInfo = e.requestInfo()
  const body = reqInfo.body || {}

  // 1. Validar CPF obrigatório
  const rawCpf = body.cpf || ''
  const cleanCpf = String(rawCpf).replace(/\D/g, '').trim()

  if (!cleanCpf || cleanCpf.length !== 11) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Informe um CPF válido com 11 dígitos.',
    })
  }

  // Validação dos dígitos verificadores do CPF inline (dentro do handler)
  let isAllSame = true
  for (let i = 1; i < 11; i++) {
    if (cleanCpf[i] !== cleanCpf[0]) {
      isAllSame = false
      break
    }
  }
  if (isAllSame) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Verifique os dígitos informados.',
    })
  }

  let sum1 = 0
  for (let i = 0; i < 9; i++) {
    sum1 += parseInt(cleanCpf.charAt(i), 10) * (10 - i)
  }
  let rev1 = 11 - (sum1 % 11)
  if (rev1 === 10 || rev1 === 11) rev1 = 0
  if (rev1 !== parseInt(cleanCpf.charAt(9), 10)) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Dígito verificador não confere.',
    })
  }

  let sum2 = 0
  for (let i = 0; i < 10; i++) {
    sum2 += parseInt(cleanCpf.charAt(i), 10) * (11 - i)
  }
  let rev2 = 11 - (sum2 % 11)
  if (rev2 === 10 || rev2 === 11) rev2 = 0
  if (rev2 !== parseInt(cleanCpf.charAt(10), 10)) {
    return e.json(400, {
      success: false,
      error: 'CPF inválido. Dígito verificador não confere.',
    })
  }

  // 2. Validar forma desejada: PIX ou BOLETO
  const billingType = String(body.forma || 'PIX').toUpperCase()
  if (billingType !== 'PIX' && billingType !== 'BOLETO') {
    return e.json(400, {
      success: false,
      error: "Forma de pagamento inválida. Escolha 'PIX' ou 'BOLETO'.",
    })
  }

  // 3. Localizar associado na coleção members
  let memberRecord = null
  try {
    memberRecord = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    try {
      const foundMembers = $app.findRecordsByFilter(
        'members',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (foundMembers && foundMembers.length > 0) {
        memberRecord = foundMembers[0]
      }
    } catch (_) {}
  }

  if (!memberRecord) {
    return e.json(404, {
      success: false,
      error:
        'Associado não localizado com o CPF informado. Verifique seus dados ou entre em contato com a secretaria da SACCAMPEC.',
    })
  }

  // Dados do associado (com fallback nos dados enviados no body)
  const memberNome = String(body.nome || memberRecord.getString('nome') || '').trim()
  const memberEmail = String(body.email || memberRecord.getString('email') || '').trim()
  const memberTelefone = String(body.telefone || memberRecord.getString('telefone') || '')
    .replace(/\D/g, '')
    .trim()
  const memberEndereco = String(memberRecord.getString('endereco') || '').trim()
  const memberNumero = String(memberRecord.getString('numero') || '').trim()
  const memberCompl = String(memberRecord.getString('compl') || '').trim()
  const memberBairro = String(memberRecord.getString('bairro') || '').trim()
  const memberCep = String(memberRecord.getString('cep') || '')
    .replace(/\D/g, '')
    .trim()

  if (!memberNome) {
    return e.json(400, {
      success: false,
      error: 'Nome do pagador é obrigatório para emissão da cobrança.',
    })
  }

  // 4. Localizar ou preparar mensalidade a ser paga
  const specificPaymentId = String(body.paymentId || '').trim()
  const reqMesReferencia = String(body.mes_referencia || '').trim()
  let matchedPayment = null

  if (specificPaymentId) {
    try {
      const directPay = $app.findRecordById('payments', specificPaymentId)
      if (directPay && directPay.getString('member') === memberRecord.id) {
        matchedPayment = directPay
      }
    } catch (_) {}
  }

  if (!matchedPayment && reqMesReferencia) {
    try {
      const byMonth = $app.findRecordsByFilter(
        'payments',
        "member = '" +
          memberRecord.id +
          "' && mes_referencia ~ '" +
          reqMesReferencia.replace(/'/g, '') +
          "'",
        '-created',
        1,
        0,
      )
      if (byMonth && byMonth.length > 0) {
        matchedPayment = byMonth[0]
      }
    } catch (_) {}
  }

  // Se não foi encontrada, buscar a mensalidade pendente ou atrasada mais antiga
  if (!matchedPayment) {
    try {
      const pendings = $app.findRecordsByFilter(
        'payments',
        "member = '" + memberRecord.id + "' && (status = 'pendente' || status = 'atrasado')",
        'mes_referencia',
        1,
        0,
      )
      if (pendings && pendings.length > 0) {
        matchedPayment = pendings[0]
      }
    } catch (_) {}
  }

  // Se o associado não tiver nenhuma mensalidade pendente, criar a do mês corrente (ou do mês informado)
  if (!matchedPayment) {
    try {
      const now = new Date()
      const year = now.getFullYear()
      const month = String(now.getMonth() + 1).padStart(2, '0')
      const targetMesRef = reqMesReferencia
        ? reqMesReferencia.length === 7
          ? reqMesReferencia + '-01 00:00:00.000Z'
          : reqMesReferencia
        : `${year}-${month}-01 00:00:00.000Z`

      const paymentsCol = $app.findCollectionByNameOrId('payments')
      const newPay = new Record(paymentsCol)
      newPay.set('member', memberRecord.id)
      newPay.set('mes_referencia', targetMesRef)

      const valPadrao =
        memberRecord.getFloat('valormensal') || (body.valor ? parseFloat(body.valor) : 105)
      newPay.set('valor', valPadrao > 0 ? valPadrao : 105)
      newPay.set('desconto', 0)
      newPay.set('status', 'pendente')
      newPay.set('forma_cobranca', billingType === 'PIX' ? 'boleto' : 'boleto')
      newPay.set('observacao', 'Mensalidade gerada no checkout online Asaas')
      $app.save(newPay)
      matchedPayment = newPay
    } catch (createErr) {
      console.error('[Checkout Asaas] Erro ao criar registro de mensalidade:', createErr)
      return e.json(500, {
        success: false,
        error: 'Não foi possível registrar a cobrança da mensalidade no momento.',
      })
    }
  }

  // Se a mensalidade já estiver paga
  if (matchedPayment.getString('status') === 'pago') {
    return e.json(400, {
      success: false,
      error:
        'Esta mensalidade já consta como PAGA no sistema. Nenhuma cobrança pendente para este registro.',
    })
  }

  // Determinar valor final da cobrança
  let finalValue = matchedPayment.getFloat('valor')
  const desconto = matchedPayment.getFloat('desconto') || 0
  finalValue = finalValue - desconto
  if (body.valor && parseFloat(body.valor) > 0) {
    finalValue = parseFloat(body.valor)
  }
  if (!finalValue || finalValue <= 0) {
    finalValue = memberRecord.getFloat('valormensal') || 105
  }

  // Determinar data de vencimento (dueDate no formato YYYY-MM-DD)
  // Padrão: 3 dias úteis para Pix/Boleto, ou dia 10 do mês, ou data futura válida
  const today = new Date()
  let dueDateStr = ''
  if (billingType === 'PIX') {
    // Para Pix checkout imediato: vencimento em 3 dias
    const due = new Date(today.getTime() + 3 * 24 * 60 * 60 * 1000)
    dueDateStr = due.toISOString().split('T')[0]
  } else {
    // Para Boleto: vencimento em 5 dias ou vencimento da mensalidade se futuro
    const due = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000)
    dueDateStr = due.toISOString().split('T')[0]
  }

  // Descrição amigável da cobrança
  let mesDesc = ''
  try {
    const rawMes = matchedPayment.getString('mes_referencia')
    if (rawMes) {
      const d = new Date(rawMes)
      const mesNum = d.getUTCMonth() + 1
      const anoNum = d.getUTCFullYear()
      const meses = [
        'Jan',
        'Fev',
        'Mar',
        'Abr',
        'Mai',
        'Jun',
        'Jul',
        'Ago',
        'Set',
        'Out',
        'Nov',
        'Dez',
      ]
      mesDesc = meses[mesNum - 1] + '/' + anoNum
    }
  } catch (_) {}
  const paymentDescription = mesDesc ? 'Mensalidade SACCAMPEC ' + mesDesc : 'Mensalidade SACCAMPEC'

  // 5. Configurar chamadas para a API do Asaas
  // Prioriza ASAAS_SECRET_KEY com fallback em ASAAS_API_KEY
  const secretKey = String($os.getenv('ASAAS_SECRET_KEY') || '').trim()
  const apiKey = String($os.getenv('ASAAS_API_KEY') || '').trim()
  const apiAccessToken = secretKey || apiKey

  if (!apiAccessToken) {
    console.error(
      '[Checkout Asaas] Chave de API não configurada no servidor (ASAAS_SECRET_KEY / ASAAS_API_KEY ausente).',
    )
    return e.json(500, {
      success: false,
      error:
        'O serviço de pagamentos online não está configurado. Entre em contato com a administração.',
    })
  }

  // URL base configurável por variável ASAAS_BASE_URL com fallback para https://api.asaas.com
  const rawBaseUrl = String($os.getenv('ASAAS_BASE_URL') || '').trim()
  let asaasBaseUrl = 'https://api.asaas.com'
  if (rawBaseUrl) {
    asaasBaseUrl = rawBaseUrl.replace(/\/+$/, '')
  }

  const asaasHeaders = {
    'Content-Type': 'application/json',
    access_token: apiAccessToken,
    'User-Agent': 'SACCAMPEC-Checkout/1.0',
  }

  // 6. Criar ou Reutilizar Customer no Asaas
  let asaasCustomerId = matchedPayment.getString('asaas_customer_id') || ''

  // Tentar buscar customer existente no Asaas pelo CPF se ainda não temos ID
  if (!asaasCustomerId) {
    try {
      const searchRes = $http.send({
        url: asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(cleanCpf),
        method: 'GET',
        headers: asaasHeaders,
        timeout: 12,
      })
      if (searchRes && searchRes.json && searchRes.json.data && searchRes.json.data.length > 0) {
        asaasCustomerId = searchRes.json.data[0].id
        console.log('[Checkout Asaas] Cliente existente localizado no Asaas:', asaasCustomerId)
      }
    } catch (searchErr) {
      console.warn('[Checkout Asaas] Erro ao buscar cliente por CPF no Asaas:', searchErr)
    }
  }

  // Se ainda não temos o customerId, criar cliente na API do Asaas
  if (!asaasCustomerId) {
    const customerPayload = {
      name: memberNome,
      cpfCnpj: cleanCpf,
      email: memberEmail || undefined,
      phone: memberTelefone || undefined,
      mobilePhone: memberTelefone || undefined,
      address: memberEndereco || undefined,
      addressNumber: memberNumero || undefined,
      complement: memberCompl || undefined,
      province: memberBairro || undefined,
      postalCode: memberCep || undefined,
      externalReference: memberRecord.id,
      notificationDisabled: false,
    }

    try {
      const createCustRes = $http.send({
        url: asaasBaseUrl + '/v3/customers',
        method: 'POST',
        headers: asaasHeaders,
        body: JSON.stringify(customerPayload),
        timeout: 15,
      })

      const custStatusCode =
        createCustRes && createCustRes.statusCode !== undefined
          ? createCustRes.statusCode
          : createCustRes && createCustRes.status !== undefined
            ? createCustRes.status
            : 'n/d'

      if (createCustRes && createCustRes.json && createCustRes.json.id) {
        asaasCustomerId = createCustRes.json.id
        console.log('[Checkout Asaas] Novo cliente criado no Asaas:', asaasCustomerId)
      } else {
        const errDetail =
          (createCustRes &&
            createCustRes.json &&
            createCustRes.json.errors &&
            createCustRes.json.errors[0]?.description) ||
          'Falha ao cadastrar cliente no Asaas.'
        console.error(
          '[Checkout Asaas] Resposta de erro ao criar cliente:',
          custStatusCode,
          createCustRes && createCustRes.raw ? createCustRes.raw : '',
        )
        return e.json(400, {
          success: false,
          error: 'Falha ao preparar dados do cliente para o pagamento: ' + errDetail,
        })
      }
    } catch (custPostErr) {
      console.error('[Checkout Asaas] Exceção ao cadastrar cliente no Asaas:', custPostErr)
      return e.json(500, {
        success: false,
        error:
          'Erro de comunicação temporário com a operadora de pagamentos. Tente novamente em instantes.',
      })
    }
  }

  // 7. Criar Cobrança (/v3/payments) no Asaas
  // externalReference = ID da mensalidade no PocketBase para conciliação direta no webhook
  const paymentPayload = {
    customer: asaasCustomerId,
    billingType: billingType,
    value: Math.round(finalValue * 100) / 100,
    dueDate: dueDateStr,
    description: paymentDescription,
    externalReference: matchedPayment.id,
  }

  let createdPaymentData = null
  try {
    const payRes = $http.send({
      url: asaasBaseUrl + '/v3/payments',
      method: 'POST',
      headers: asaasHeaders,
      body: JSON.stringify(paymentPayload),
      timeout: 15,
    })

    const payStatusCode =
      payRes && payRes.statusCode !== undefined
        ? payRes.statusCode
        : payRes && payRes.status !== undefined
          ? payRes.status
          : 'n/d'

    if (payRes && payRes.json && payRes.json.id) {
      createdPaymentData = payRes.json
      console.log(
        '[Checkout Asaas] Cobrança criada no Asaas:',
        createdPaymentData.id,
        'Tipo:',
        billingType,
      )
    } else {
      console.error(
        '[Checkout Asaas] Erro ao criar cobrança:',
        payStatusCode,
        payRes && payRes.raw ? payRes.raw : '',
      )
      let userMsg = 'Não foi possível gerar a cobrança.'
      if (payStatusCode === 429) {
        userMsg =
          'Muitas tentativas em pouco tempo. Por favor, aguarde alguns minutos e tente novamente.'
      } else if (payRes && payRes.json && payRes.json.errors && payRes.json.errors.length > 0) {
        userMsg = payRes.json.errors
          .map(function (it) {
            return it.description
          })
          .join('; ')
      }
      return e.json(400, {
        success: false,
        error: userMsg,
      })
    }
  } catch (payReqErr) {
    console.error('[Checkout Asaas] Exceção ao chamar /v3/payments:', payReqErr)
    return e.json(500, {
      success: false,
      error: 'Falha de conexão com a operadora de cobrança. Tente novamente.',
    })
  }

  const asaasPaymentId = createdPaymentData.id

  // 8. Se PIX: obter QR Code e Copia e Cola via GET /v3/payments/{id}/pixQrCode
  let pixCopiaECola = ''
  let pixQrCodeBase64 = ''
  let pixExpirationDate = ''

  if (billingType === 'PIX') {
    try {
      const pixRes = $http.send({
        url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPaymentId) + '/pixQrCode',
        method: 'GET',
        headers: asaasHeaders,
        timeout: 12,
      })

      const pixStatusCode =
        pixRes && pixRes.statusCode !== undefined
          ? pixRes.statusCode
          : pixRes && pixRes.status !== undefined
            ? pixRes.status
            : 'n/d'

      if (pixRes && pixRes.json) {
        pixCopiaECola = pixRes.json.payload || ''
        pixQrCodeBase64 = pixRes.json.encodedImage || ''
        pixExpirationDate = pixRes.json.expirationDate || ''
      } else {
        console.warn(
          '[Checkout Asaas] Retorno inesperado ao obter pixQrCode:',
          pixStatusCode,
          pixRes && pixRes.raw ? pixRes.raw : '',
        )
      }
    } catch (pixErr) {
      console.error('[Checkout Asaas] Erro ao buscar QR Code Pix:', pixErr)
    }
  }

  // 9. Se BOLETO: obter URL do boleto e linha digitável
  let boletoUrl = createdPaymentData.bankSlipUrl || createdPaymentData.invoiceUrl || ''
  let linhaDigitavel = ''
  let codigoBarras = ''

  if (billingType === 'BOLETO') {
    try {
      const idFieldRes = $http.send({
        url:
          asaasBaseUrl +
          '/v3/payments/' +
          encodeURIComponent(asaasPaymentId) +
          '/identificationField',
        method: 'GET',
        headers: asaasHeaders,
        timeout: 12,
      })

      const idStatusCode =
        idFieldRes && idFieldRes.statusCode !== undefined
          ? idFieldRes.statusCode
          : idFieldRes && idFieldRes.status !== undefined
            ? idFieldRes.status
            : 'n/d'

      if (idFieldRes && idFieldRes.json) {
        linhaDigitavel = idFieldRes.json.identificationField || ''
        codigoBarras = idFieldRes.json.barCode || ''
      } else {
        console.warn(
          '[Checkout Asaas] Retorno inesperado ao obter identificationField:',
          idStatusCode,
          idFieldRes && idFieldRes.raw ? idFieldRes.raw : '',
        )
      }
    } catch (idErr) {
      console.warn('[Checkout Asaas] Erro ao buscar linha digitável do boleto:', idErr)
    }
  }

  // 10. Atualizar o registro da mensalidade local com os IDs do Asaas
  try {
    matchedPayment.set('asaas_payment_id', asaasPaymentId)
    if (asaasCustomerId) {
      matchedPayment.set('asaas_customer_id', asaasCustomerId)
    }
    matchedPayment.set('forma_cobranca', 'boleto')
    matchedPayment.set(
      'observacao',
      'Checkout ' + billingType + ' gerado no Asaas (' + asaasPaymentId + ')',
    )
    $app.save(matchedPayment)
  } catch (saveErr) {
    console.error('[Checkout Asaas] Falha ao salvar asaas_payment_id no PocketBase:', saveErr)
  }

  // 11. Devolver payload unificado para o frontend
  return e.json(200, {
    success: true,
    billingType: billingType,
    paymentId: asaasPaymentId,
    localPaymentId: matchedPayment.id,
    member: {
      id: memberRecord.id,
      nome: memberRecord.getString('nome'),
      cpf: cleanCpf,
      email: memberRecord.getString('email'),
    },
    valor: finalValue,
    dueDate: dueDateStr,
    description: paymentDescription,
    mesReferencia: matchedPayment.getString('mes_referencia'),
    // Dados Pix
    pixCopiaECola: pixCopiaECola,
    pixQrCode: pixQrCodeBase64,
    pixExpirationDate: pixExpirationDate,
    // Dados Boleto
    boletoUrl: boletoUrl,
    linhaDigitavel: linhaDigitavel,
    codigoBarras: codigoBarras,
    invoiceUrl: createdPaymentData.invoiceUrl || '',
  })
})

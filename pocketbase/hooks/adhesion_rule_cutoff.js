// pocketbase/hooks/adhesion_rule_cutoff.js
// Regra da Adesão — vigente a partir de 01/11/2026 (NÃO RETROATIVA)
//
// Para associados com adesao a partir de 01/11/2026:
// - Adesão do dia 1 ao 15 do mês M:
//   -> Asaas gera imediatamente o boleto da competência M (mês de adesão) com vencimento em 3 DIAS a partir da adesão.
//   -> Lançamento local da competência M criado com status 'pendente', forma_cobranca 'boleto', vinculado ao asaas_payment_id.
//   -> Boleto normal (não agrupado), criado no fluxo de adesão/aprovação sem esperar a geração mensal.
//   -> Se o associado tiver e-mail cadastrado, envia o boleto por e-mail com a linha digitável e link da fatura/boleto.
// - Adesão do dia 16 em diante:
//   -> NENHUMA cobrança no mês M; primeira competência é M+1, pela geração mensal normal.
//
// Para adesão ANTERIOR a 01/11/2026:
// - Comportamento atual intocado (sem mudança retroativa).

routerAdd(
  'POST',
  '/backend/v1/adhesions/process-adhesion-billing',
  (e) => {
    const reqInfo = e.requestInfo()
    const body = reqInfo.body || {}
    const memberId = String(body.member_id || '').trim()

    if (!memberId) {
      return e.json(400, { success: false, error: 'O member_id é obrigatório.' })
    }

    let memberRec = null
    try {
      memberRec = $app.findRecordById('members', memberId)
    } catch (_) {
      return e.json(404, { success: false, error: 'Associado não encontrado.' })
    }

    const memberCpf = (memberRec.getString('cpf') || '').replace(/\D/g, '').trim()
    const memberNome = memberRec.getString('nome') || 'Novo Associado'
    const memberEmail = memberRec.getString('email') || ''
    const memberTelefone = memberRec.getString('telefone') || ''
    const memberFormaDesconto = memberRec.getInt('formadesconto')
    const rawAdesao = memberRec.getString('adesao') || memberRec.getString('data_inclusao') || ''

    if (!rawAdesao) {
      return e.json(200, {
        success: true,
        action: 'ignored_no_adesao_date',
        message: 'Associado sem data de adesão definida.',
      })
    }

    // Parse da data de adesão (formato YYYY-MM-DD...)
    const adMatch = rawAdesao.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
    if (!adMatch) {
      return e.json(200, {
        success: true,
        action: 'ignored_invalid_adesao_date',
        message: 'Data de adesão em formato não reconhecido: ' + rawAdesao,
      })
    }

    const adesaoAno = parseInt(adMatch[1], 10)
    const adesaoMes = parseInt(adMatch[2], 10)
    const adesaoDia = parseInt(adMatch[3], 10)

    const adesaoYmd =
      adesaoAno +
      '-' +
      String(adesaoMes).padStart(2, '0') +
      '-' +
      String(adesaoDia).padStart(2, '0')

    // REGRA DE NÃO RETROATIVIDADE:
    // Vigente estritamente a partir de 01/11/2026.
    // Adesões anteriores a 2026-11-01 permanecem intocadas!
    if (adesaoYmd < '2026-11-01') {
      return e.json(200, {
        success: true,
        action: 'ignored_prior_to_cutoff',
        message:
          'Data de adesão anterior a 01/11/2026 (' +
          adesaoYmd +
          '). Comportamento retroativo preservado intocado.',
      })
    }

    // REGRA DO CORTE:
    // Adesão do dia 16 em diante -> NENHUMA cobrança no mês M; primeira competência é M+1
    if (adesaoDia > 15) {
      console.log(
        '[Adhesion Billing] Adesão após o dia 15 (' +
          adesaoYmd +
          ') para ' +
          memberNome +
          '. Nenhuma cobrança no mês de adesão. Primeira competência será M+1 pela geração mensal.',
      )
      return e.json(200, {
        success: true,
        action: 'no_charge_after_day_15',
        adesaoDate: adesaoYmd,
        message:
          'Adesão após o dia 15. Nenhuma cobrança gerada para o mês de adesão. Primeira mensalidade será gerada para o mês seguinte.',
      })
    }

    // Se chegou aqui: adesao >= 2026-11-01 E dia <= 15
    // Só gera cobrança no Asaas se a forma for BOLETO (formadesconto = 3)
    // Holerite (1) e Débito (2) nunca recebem cobrança Asaas
    if (memberFormaDesconto !== 3) {
      console.log(
        '[Adhesion Billing] Associado ' +
          memberNome +
          ' possui forma de desconto ' +
          memberFormaDesconto +
          ' (não é boleto). Não gera cobrança no Asaas.',
      )
      return e.json(200, {
        success: true,
        action: 'ignored_non_boleto',
        message: 'Associado não cadastrado com pagamento via boleto.',
      })
    }

    // Competência M do mês de adesão
    const compMesStr = String(adesaoMes).padStart(2, '0')
    const compRefDateStr = adesaoAno + '-' + compMesStr + '-01 00:00:00.000Z'
    const compMmYyyy = compMesStr + '/' + adesaoAno

    // Verificar idempotência: se já existe lançamento local para esta competência
    let existingPayment = null
    try {
      const pList = $app.findRecordsByFilter(
        'payments',
        "member = '" +
          memberRec.id +
          "' && mes_referencia ~ '" +
          adesaoAno +
          '-' +
          compMesStr +
          "'",
        '-created',
        1,
        0,
      )
      if (pList && pList.length > 0) {
        existingPayment = pList[0]
      }
    } catch (_) {}

    // Se já existe e já tem asaas_payment_id, não recria
    if (existingPayment && existingPayment.getString('asaas_payment_id')) {
      return e.json(200, {
        success: true,
        action: 'already_generated',
        paymentId: existingPayment.id,
        asaasPaymentId: existingPayment.getString('asaas_payment_id'),
        message: 'Boleto da competência de adesão já gerado anteriormente.',
      })
    }

    // Obter credenciais do Asaas
    const apiKey =
      $os.getenv('ASAAS_API_KEY') ||
      $os.getenv('ASAAS_ACCESS_TOKEN') ||
      $os.getenv('ASAAS_TOKEN') ||
      ''
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'

    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-AdhesionBilling/1.0',
    }

    // Calcular data de vencimento: adesao + 3 DIAS
    const dtAdesaoObj = new Date(Date.UTC(adesaoAno, adesaoMes - 1, adesaoDia))
    dtAdesaoObj.setUTCDate(dtAdesaoObj.getUTCDate() + 3)
    const dueYear = dtAdesaoObj.getUTCFullYear()
    const dueMonth = String(dtAdesaoObj.getUTCMonth() + 1).padStart(2, '0')
    const dueDay = String(dtAdesaoObj.getUTCDate()).padStart(2, '0')
    const dueDateStr = dueYear + '-' + dueMonth + '-' + dueDay

    const valorMensalidade = memberRec.getFloat('valormensal') || 105.0

    // Localizar ou Criar Customer no Asaas
    let asaasCustomerId = ''
    if (apiKey && memberCpf) {
      try {
        const searchRes = $http.send({
          url: asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(memberCpf),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 12,
        })
        if (searchRes && searchRes.json && searchRes.json.data && searchRes.json.data.length > 0) {
          asaasCustomerId = searchRes.json.data[0].id
        }
      } catch (sErr) {
        console.warn('[Adhesion Billing] Erro ao buscar customer no Asaas:', sErr)
      }

      if (!asaasCustomerId) {
        try {
          const createCustRes = $http.send({
            url: asaasBaseUrl + '/v3/customers',
            method: 'POST',
            headers: asaasHeaders,
            body: JSON.stringify({
              name: memberNome,
              cpfCnpj: memberCpf,
              email: memberEmail || undefined,
              phone: memberTelefone || undefined,
              mobilePhone: memberTelefone || undefined,
              externalReference: memberRec.id,
              notificationDisabled: false,
            }),
            timeout: 15,
          })
          if (createCustRes && createCustRes.json && createCustRes.json.id) {
            asaasCustomerId = createCustRes.json.id
          }
        } catch (cErr) {
          console.error('[Adhesion Billing] Erro ao criar customer no Asaas:', cErr)
        }
      }
    }

    // Criar ou atualizar lançamento local na coleção `payments`
    const paymentsCol = $app.findCollectionByNameOrId('payments')
    let paymentRecord = existingPayment
    if (!paymentRecord) {
      paymentRecord = new Record(paymentsCol)
      paymentRecord.set('member', memberRec.id)
      paymentRecord.set('cpf', memberCpf)
      paymentRecord.set('nome', memberNome)
      paymentRecord.set('mes_referencia', compRefDateStr)
      paymentRecord.set('valor', valorMensalidade)
      paymentRecord.set('desconto', 0)
      paymentRecord.set('status', 'pendente')
      paymentRecord.set('forma_cobranca', 'boleto')
      paymentRecord.set('origem', 'adesao')
      paymentRecord.set('operador', 'sistema (adesão imediata)')
      paymentRecord.set(
        'observacao',
        'Mensalidade da competência de adesão (' +
          compMmYyyy +
          ') — vencimento em 3 dias após adesão',
      )
      $app.save(paymentRecord)
    }

    // Criar cobrança de boleto no Asaas com vencimento em adesão + 3 dias
    let asaasPaymentId = ''
    let bankSlipUrl = ''
    let invoiceUrl = ''
    let identificationField = ''

    if (apiKey && asaasCustomerId) {
      const description =
        'Mensalidade Associativa referente ao mês ' + compMmYyyy + ' (Adesão SACCAMPEC)'

      try {
        const createPayRes = $http.send({
          url: asaasBaseUrl + '/v3/payments',
          method: 'POST',
          headers: asaasHeaders,
          body: JSON.stringify({
            customer: asaasCustomerId,
            billingType: 'BOLETO',
            value: valorMensalidade,
            dueDate: dueDateStr,
            description: description,
            externalReference: paymentRecord.id,
            postalService: false,
          }),
          timeout: 15,
        })

        if (createPayRes && createPayRes.json && createPayRes.json.id) {
          const payJson = createPayRes.json
          asaasPaymentId = payJson.id
          bankSlipUrl = payJson.bankSlipUrl || ''
          invoiceUrl = payJson.invoiceUrl || ''

          paymentRecord.set('asaas_payment_id', asaasPaymentId)
          paymentRecord.set('asaas_customer_id', asaasCustomerId)
          paymentRecord.set(
            'observacao',
            'Mensalidade de adesão (' +
              compMmYyyy +
              ') gerada no Asaas (' +
              asaasPaymentId +
              ') — vencimento em ' +
              dueDateStr,
          )
          $app.save(paymentRecord)

          console.log(
            '[Adhesion Billing] Boleto de adesão gerado com sucesso no Asaas:',
            asaasPaymentId,
            'para associado:',
            memberNome,
            'vencimento:',
            dueDateStr,
          )

          // Obter linha digitável
          try {
            const idfRes = $http.send({
              url:
                asaasBaseUrl +
                '/v3/payments/' +
                encodeURIComponent(asaasPaymentId) +
                '/identificationField',
              method: 'GET',
              headers: asaasHeaders,
              timeout: 10,
            })
            if (idfRes && idfRes.json && idfRes.json.identificationField) {
              identificationField = idfRes.json.identificationField
            }
          } catch (_) {}

          // Enviar e-mail com o boleto se o associado possuir e-mail
          if (memberEmail && memberEmail.indexOf('@') > 0) {
            try {
              const mailClient = $app.newMailClient()
              const emailHtml = `
                <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
                  <h2 style="color: #0f766e; margin-top: 0;">Bem-vindo(a) à SACCAMPEC!</h2>
                  <p>Olá, <strong>${memberNome}</strong>,</p>
                  <p>Sua adesão foi homologada com sucesso. Conforme o estatuto, foi gerado o boleto bancário referente à competência de adesão (<strong>${compMmYyyy}</strong>) com vencimento em 3 dias (<strong>${dueDay}/${dueMonth}/${dueYear}</strong>).</p>
                  <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 15px; margin: 20px 0;">
                    <p style="margin: 0 0 10px 0;"><strong>Valor:</strong> R$ ${valorMensalidade.toFixed(2).replace('.', ',')}</p>
                    <p style="margin: 0 0 10px 0;"><strong>Vencimento:</strong> ${dueDay}/${dueMonth}/${dueYear}</p>
                    ${
                      identificationField
                        ? `<p style="margin: 0 0 10px 0;"><strong>Linha Digitável:</strong><br><code style="background: #e2e8f0; padding: 4px 8px; border-radius: 4px; font-size: 13px;">${identificationField}</code></p>`
                        : ''
                    }
                  </div>
                  <div style="text-align: center; margin: 25px 0;">
                    <a href="${bankSlipUrl || invoiceUrl}" target="_blank" style="background-color: #0f766e; color: #fff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; display: inline-block;">
                      Visualizar e Imprimir Boleto
                    </a>
                  </div>
                  <p style="font-size: 12px; color: #64748b;">Em caso de dúvidas, entre em contato com a secretaria da SACCAMPEC.</p>
                </div>
              `
              mailClient.send({
                from: {
                  address: $os.getenv('SMTP_FROM') || 'contato@saccampec.com.br',
                  name: 'SACCAMPEC — Gestão de Associação',
                },
                to: [{ address: memberEmail, name: memberNome }],
                subject: 'SACCAMPEC — Boleto de Mensalidade de Adesão (' + compMmYyyy + ')',
                html: emailHtml,
              })
              console.log('[Adhesion Billing] E-mail com boleto enviado para:', memberEmail)
            } catch (mailErr) {
              console.warn('[Adhesion Billing] Falha ao enviar e-mail com boleto:', mailErr)
            }
          }
        }
      } catch (payPostErr) {
        console.error('[Adhesion Billing] Erro ao criar boleto no Asaas:', payPostErr)
      }
    }

    return e.json(200, {
      success: true,
      action: 'billed_on_adhesion',
      adesaoDate: adesaoYmd,
      competencia: compMmYyyy,
      dueDate: dueDateStr,
      valor: valorMensalidade,
      paymentId: paymentRecord.id,
      asaasPaymentId: asaasPaymentId,
      bankSlipUrl: bankSlipUrl,
      invoiceUrl: invoiceUrl,
      identificationField: identificationField,
    })
  },
  $apis.requireAuth(),
)

// pocketbase/hooks/asaas_boleto_mensal.js — 0.0.399
//
// Boleto Asaas para associados de BOLETO (formadesconto = 3) gerados pelo cron mensal.
//
// Fluxo do cron (generate_payments.js, 'automacao_mensal_mensalidades', 0 9 1 * *):
// 1. Gera todas as mensalidades pendentes da competência corrente localmente (payments.status='pendente');
// 2. Em seguida esta etapa percorre as mensalidades PENDENTES da competência corrente com forma_cobranca='boleto'
//    e cria o boleto real no Asaas (POST /v3/payments), gravando asaas_payment_id / asaas_customer_id.
//
// Requisitos atendidos:
// - Erro do Asaas NÃO interrompe a geração das demais mensalidades/boletos (logar e continuar).
// - IDEMPOTENTE: mensalidade que já tem asaas_payment_id não é recriada (segunda execução = no-op).
// - Autenticação igual às demais integrações Asaas do projeto (adhesion_rule_cutoff.js, asaas_webhook.js):
//   $os.getenv('ASAAS_API_KEY') + ambiente via $os.getenv('ASAAS_ENV') (sandbox|homologacao → sandbox.asaas.com).
// - Trilha de auditoria em system_notifications (tipo 'asaas_boleto_mensal') com o resumo do run.

cronAdd('asaas_boleto_mensal', '20 9 1 * *', () => {
  const TAG = '[Asaas Boleto Mensal]'
  try {
    // ---- Competência corrente (horário de Brasília, mesmo padrão do generate_payments.js) ----
    const nowUtc = new Date()
    const spOffsetMs = -3 * 60 * 60 * 1000
    const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
    const ano = nowSp.getUTCFullYear()
    const mes = String(nowSp.getUTCMonth() + 1).padStart(2, '0')
    const compYm = ano + '-' + mes
    const mesFormatado = mes + '/' + ano

    // ---- Credenciais Asaas (mesmo padrão das outras integrações Asaas do projeto) ----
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
      'User-Agent': 'SACCAMPEC-BoletoMensal/1.0',
    }

    // ---- Idempotência: mensalidades pendentes de BOLETO da competência corrente ----
    let pagamentos = []
    let page = 0
    const pageSize = 500
    while (true) {
      const batch = $app.findRecordsByFilter(
        'payments',
        "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia ~ '" +
          compYm +
          "' && asaas_payment_id = ''",
        '-created',
        pageSize,
        page * pageSize,
      )
      if (!batch || batch.length === 0) break
      pagamentos = pagamentos.concat(batch)
      if (batch.length < pageSize) break
      page++
    }

    let criados = 0
    let erros = 0
    const errosDetalhe = []

    // Cache de customer por CPF (uma consulta ao Asaas por CPF no run)
    const customerCache = {}

    for (let i = 0; i < pagamentos.length; i++) {
      const paymentRec = pagamentos[i]

      // ---- Idempotência defensiva por registro (caso o run anterior tenha gravado depois do fetch) ----
      if (paymentRec.getString('asaas_payment_id')) continue

      const memberRec = paymentRec.getString('member') || ''
      if (!memberRec) continue

      let m = null
      try {
        m = $app.findRecordById('members', memberRec)
      } catch (_) {
        continue
      }

      const memberNome = m.getString('nome') || paymentRec.getString('nome') || 'Associado'
      const memberCpf = String(m.getString('cpf') || paymentRec.getString('cpf') || '')
        .replace(/\D/g, '')
        .trim()
      if (!memberCpf || memberCpf.length < 11) {
        erros++
        errosDetalhe.push(paymentRec.id + ': cpf inválido/ausente para ' + memberNome)
        console.error(
          TAG + ' Mensalidade ' + paymentRec.id + ' (' + memberNome + '): CPF inválido/ausente.',
        )
        continue
      }

      // ---- (1) Localizar ou criar customer no Asaas por CPF ----
      let asaasCustomerId = customerCache[memberCpf] || ''
      if (!asaasCustomerId) {
        try {
          const searchRes = $http.send({
            url: asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(memberCpf),
            method: 'GET',
            headers: asaasHeaders,
            timeout: 12,
          })
          if (
            searchRes &&
            searchRes.json &&
            searchRes.json.data &&
            searchRes.json.data.length > 0
          ) {
            asaasCustomerId = searchRes.json.data[0].id
          }
        } catch (sErr) {
          console.warn(TAG + ' Erro ao buscar customer no Asaas p/ CPF ' + memberCpf + ':', sErr)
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
                email: m.getString('email') || undefined,
                phone: m.getString('telefone') || undefined,
                mobilePhone: m.getString('telefone') || undefined,
                externalReference: m.id,
                notificationDisabled: false,
              }),
              timeout: 15,
            })
            if (createCustRes && createCustRes.json && createCustRes.json.id) {
              asaasCustomerId = createCustRes.json.id
            }
          } catch (cErr) {
            console.error(TAG + ' Erro ao criar customer no Asaas p/ CPF ' + memberCpf + ':', cErr)
          }
        }

        if (asaasCustomerId) customerCache[memberCpf] = asaasCustomerId
      }

      if (!asaasCustomerId) {
        erros++
        errosDetalhe.push(paymentRec.id + ': sem customer Asaas para ' + memberNome)
        continue
      }

      // ---- (2) Criar cobrança POST /v3/payments (BOLETO) — vencimento dia 10 da competência (UTC) ----
      const valorMensal = m.getFloat('valormensal') || paymentRec.getFloat('valor') || 105.0
      const dueDateStr = ano + '-' + mes + '-10'

      let asaasPaymentId = ''
      try {
        const createPayRes = $http.send({
          url: asaasBaseUrl + '/v3/payments',
          method: 'POST',
          headers: asaasHeaders,
          body: JSON.stringify({
            customer: asaasCustomerId,
            billingType: 'BOLETO',
            value: valorMensal,
            dueDate: dueDateStr,
            description:
              'Mensalidade Associativa referente ao mês ' + mesFormatado + ' (SACCAMPEC)',
            externalReference: paymentRec.id,
            postalService: false,
          }),
          timeout: 15,
        })

        if (createPayRes && createPayRes.json && createPayRes.json.id) {
          asaasPaymentId = createPayRes.json.id
        }
      } catch (payErr) {
        console.error(
          TAG + ' Erro ao criar boleto Asaas p/ mensalidade ' + paymentRec.id + ':',
          payErr,
        )
      }

      // ---- (3) Gravar asaas_payment_id / asaas_customer_id na mensalidade ----
      if (!asaasPaymentId) {
        erros++
        errosDetalhe.push(paymentRec.id + ': sem boleto Asaas para ' + memberNome)
        continue
      }

      paymentRec.set('asaas_payment_id', asaasPaymentId)
      paymentRec.set('asaas_customer_id', asaasCustomerId)
      paymentRec.set(
        'observacao',
        'Mensalidade ' +
          mesFormatado +
          ' — boleto Asaas gerado automaticamente pelo cron (venc. ' +
          dueDateStr +
          ')',
      )
      $app.save(paymentRec)
      criados++

      console.log(
        TAG +
          ' Boleto Asaas criado p/ ' +
          memberNome +
          ': ' +
          asaasPaymentId +
          ' venc. ' +
          dueDateStr,
      )
    }

    // ---- Trilha em system_notifications (tipo 'asaas_boleto_mensal') com o resumo do run ----
    try {
      const sysCol = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'asaas_boleto_mensal')
      notif.set('titulo', 'Boletos Asaas — mensalidades ' + mesFormatado)
      notif.set(
        'mensagem',
        'Run do cron asaas_boleto_mensal: ' +
          criados +
          ' boleto(s) criado(s), ' +
          erros +
          ' erro(s) na competência ' +
          mesFormatado +
          '.',
      )
      notif.set('detalhe', errosDetalhe.join(' | '))
      notif.set('link', '/financeiro')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: 'asaas_boleto_mensal_' + compYm,
        origem_entidade: 'payments',
        competencia: compYm,
        criados: criados,
        erros: erros,
        erros_detalhe: errosDetalhe,
      })
      $app.save(notif)
    } catch (notifErr) {
      console.warn(TAG + ' Falha ao gravar trilha system_notifications:', notifErr)
    }

    console.log(
      TAG + ' Run finalizado (' + compYm + '): ' + criados + ' criado(s), ' + erros + ' erro(s).',
    )
  } catch (err) {
    console.error(TAG + ' Erro fatal no run do cron:', err)
  }
})

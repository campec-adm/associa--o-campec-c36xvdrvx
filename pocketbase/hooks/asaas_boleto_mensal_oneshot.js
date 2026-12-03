// pocketbase/hooks/asaas_boleto_mensal_oneshot.js — 0.0.401
//
// Execução ÚNICA (uma vez, agora) do fluxo do boleto mensal Asaas, para não
// esperar a próxima virada de mês. Este hook é um onBootstrap IDEMPOTENTE
// (mesmo padrão dos one-shots anteriores: clementino_oneshot.js, liduina_oneshot.js):
//   - Roda automaticamente a cada bootstrap de deploy, mas só age UMA vez
//     (trilha idempotência em system_notifications, tipo 'migracao',
//     chave 'asaas_boleto_mensal_oneshot_0.0.401').
//   - Usa a MESMA lógica/fluxo do cron asaas_boleto_mensal.js (v0.0.401):
//     mensalidades pendentes de BOLETO (formadesconto=3 → forma_cobranca='boleto')
//     da competência corrente, customer por CPF (cria se não existir),
//     billingType BOLETO, valor = valormensal, vencimento dia 10 da competência,
//     externalReference = payment id, gravação de asaas_payment_id/asaas_customer_id.
//   - Idempotente TAMBÉM por estado real: mensalidade com asaas_payment_id
//     preenchido nunca é recriada. Segunda execução = no-op.
//   - Falha de um associado não interrompe os demais (erro isolado por registro).
//   - Trilha de resultado em system_notifications tipo 'asaas_boleto_mensal'
//     (mesma trilha que o cron usa) com criados/erros/erros_detalhe.
//
// A rota POST /backend/v1/asaas/boleto-mensal (admin-only, asaas_boleto_mensal.js)
// continua existindo como ferramenta de re-execução manual pelo usuário.
//
// PADRÕES JSVM OBRIGATÓRIOS (goja): em hooks, declarações de nível-topo NÃO são
// visíveis dentro de callbacks (pool de VMs separado) — TUDO INLINE aqui.
// onBootstrap exige e.next() na 1ª linha. system_notifications exige 'tipo'.

onBootstrap((e) => {
  try {
    e.next()

    const CHAVE = 'asaas_boleto_mensal_oneshot_0.0.401'
  try {
    // ---- Idempotência: trilha em system_notifications (tipo 'migracao') ----
    let jaRodou = false
    try {
      const existing = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) jaRodou = true
    } catch (fErr) {
      console.warn(TAG + ' falha ao consultar trilha de idempotência: ' + fErr)
      jaRodou = true // em caso de falha de leitura, NÃO rodar (mais seguro)
    }

    if (jaRodou) {
      console.log(TAG + ' já executado — ignorando (idempotente).')
      return
    }

    console.log(TAG + ' iniciando execução única do fluxo do boleto mensal Asaas...')

    // ---- Competência corrente (Brasília) ----
    const nowUtc = new Date()
    const spOffsetMs = -3 * 60 * 60 * 1000
    const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
    const ano = nowSp.getUTCFullYear()
    const mes = String(nowSp.getUTCMonth() + 1).padStart(2, '0')
    const compYm = ano + '-' + mes
    const mesFormatado = mes + '/' + ano

    // ---- Credenciais Asaas (mesmo padrão das outras integrações Asaas do projeto) ----
    const apiKey = String($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = String($os.getenv('ASAAS_ENV') || '').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-BoletoMensal/1.0',
    }

    let criados = 0
    let erros = 0
    const errosDetalhe = []

    if (!apiKey) {
      const msg = 'ASAAS_API_KEY ausente no servidor — nenhum boleto pode ser criado.'
      console.error(TAG + ' ' + msg)
      errosDetalhe.push('config: ' + msg)
      erros++
    } else {
      // ---- Mensalidades pendentes de BOLETO da competência corrente, sem asaas_payment_id ----
      let pagamentos = []
      let page = 0
      const pageSize = 500
      let goOn = true
      while (goOn) {
        const batch = $app.findRecordsByFilter(
          'payments',
          "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia ~ '" +
            compYm +
            "' && asaas_payment_id = ''",
          '-created',
          pageSize,
          page * pageSize,
        )
        if (!batch || batch.length === 0) {
          goOn = false
        } else {
          pagamentos = pagamentos.concat(batch)
          if (batch.length < pageSize) {
            goOn = false
          } else {
            page++
          }
        }
      }

      console.log(TAG + ' mensalidades alvo: ' + pagamentos.length + ' (' + compYm + ')')

      const customerCache = {}

      for (let i = 0; i < pagamentos.length; i++) {
        const paymentRec = pagamentos[i]

        // Idempotência defensiva por registro
        if (paymentRec.getString('asaas_payment_id')) continue

        const memberRec = paymentRec.getString('member') || ''
        if (!memberRec) {
          erros++
          errosDetalhe.push(paymentRec.id + ': mensalidade sem member vinculado')
          continue
        }

        let m = null
        try {
          m = $app.findRecordById('members', memberRec)
        } catch (_) {
          erros++
          errosDetalhe.push(paymentRec.id + ': member não encontrado (' + memberRec + ')')
          continue
        }

        const memberNome = m.getString('nome') || paymentRec.getString('nome') || 'Associado'
        const memberCpf = String(m.getString('cpf') || paymentRec.getString('cpf') || '')
          .replace(/\D/g, '')
          .trim()
        if (!memberCpf || memberCpf.length < 11) {
          erros++
          errosDetalhe.push(paymentRec.id + ': cpf inválido/ausente para ' + memberNome)
          console.error(TAG + ' Mensalidade ' + paymentRec.id + ' (' + memberNome + '): CPF inválido/ausente.')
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

        // ---- (2) Criar cobrança POST /v3/payments (BOLETO) — venc. dia 10 da competência ----
        const valorMensal = m.getFloat('valormensal') || paymentRec.getFloat('valor') || 105.0
        const dueDateStr = ano + '-' + mes + '-10'
        let asaasPaymentId = ''
        let payErrMsg = ''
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
              description: 'Mensalidade Associativa referente ao mês ' + mesFormatado + ' (SACCAMPEC)',
              externalReference: paymentRec.id,
              postalService: false,
            }),
            timeout: 15,
          })
          if (createPayRes && createPayRes.json && createPayRes.json.id) {
            asaasPaymentId = createPayRes.json.id
          } else if (createPayRes && createPayRes.json) {
            payErrMsg =
              createPayRes.json.message ||
              createPayRes.json.error ||
              (createPayRes.json.errors && createPayRes.json.errors.length
                ? createPayRes.json.errors[0].description || createPayRes.json.errors[0].code
                : '')
            console.error(
              TAG + ' Asaas recusou boleto p/ mensalidade ' + paymentRec.id + ':',
              JSON.stringify(createPayRes.json),
            )
          }
        } catch (payErr) {
          payErrMsg = String(payErr && payErr.message ? payErr.message : payErr)
          console.error(
            TAG + ' Erro ao criar boleto Asaas p/ mensalidade ' + paymentRec.id + ':',
            payErr,
          )
        }

        // ---- (3) Gravar asaas_payment_id / asaas_customer_id na mensalidade ----
        if (!asaasPaymentId) {
          erros++
          errosDetalhe.push(
            paymentRec.id +
              ': sem boleto Asaas para ' +
              memberNome +
              (payErrMsg ? ' — ' + payErrMsg : ''),
          )
          continue
        }

        paymentRec.set('asaas_payment_id', asaasPaymentId)
        paymentRec.set('asaas_customer_id', asaasCustomerId)
        paymentRec.set(
          'observacao',
          'Mensalidade ' +
            mesFormatado +
            ' — boleto Asaas gerado (venc. ' +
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
    }

    // ---- Trilhas em system_notifications ----
    // (1) Marca de idempotência (tipo 'migracao', chave do one-shot)
    try {
      const sysCol = $app.findCollectionByNameOrId('system_notifications')
      const marca = new Record(sysCol)
      marca.set('tipo', 'migracao')
      marca.set('titulo', 'One-shot asaas_boleto_mensal executado (v0.0.401)')
      marca.set(
        'mensagem',
        'Execução única do fluxo do boleto mensal Asaas: ' +
          criados +
          ' boleto(s) criado(s), ' +
          erros +
          ' erro(s) na competência ' +
          mesFormatado +
          '.',
      )
      marca.set('detalhe', errosDetalhe.join(' | '))
      marca.set('link', '/financeiro')
      marca.set('lida', false)
      marca.set('destinatario_perfil', 'admin')
      marca.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'payments',
      })
      $app.save(marca)
    } catch (marcaErr) {
      console.warn(TAG + ' Falha ao gravar marca de idempotência:', marcaErr)
    }

    // (2) Trilha de resultado (mesma trilha que o cron usa: tipo 'asaas_boleto_mensal')
    try {
      const sysCol2 = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol2)
      notif.set('tipo', 'asaas_boleto_mensal')
      notif.set('titulo', 'Boletos Asaas — mensalidades ' + mesFormatado)
      notif.set(
        'mensagem',
        'Run one-shot (execução única v0.0.401): ' +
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
      console.warn(TAG + ' Falha ao gravar trilha asaas_boleto_mensal:', notifErr)
    }

    console.log(TAG + ' Run finalizado (' + compYm + '): ' + criados + ' criado(s), ' + erros + ' erro(s).')
  } catch (err) {
    console.error(TAG + ' Erro fatal no one-shot:', err)
    try {
      const sysCol3 = $app.findCollectionByNameOrId('system_notifications')
      const errNotif = new Record(sysCol3)
      errNotif.set('tipo', 'migracao')
      errNotif.set('titulo', 'One-shot asaas_boleto_mensal FALHOU (v0.0.401)')
      errNotif.set('mensagem', 'Erro fatal: ' + String(err && err.message ? err.message : err))
      errNotif.set('link', '/financeiro')
      errNotif.set('lida', false)
      errNotif.set('destinatario_perfil', 'admin')
      errNotif.set('dados_json', {
        chave_idempotencia: CHAVE + '_erro',
      })
      $app.save(errNotif)
    } catch (_) {
      // Sem trilha disponível — apenas log
    }
  }
})

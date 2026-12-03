// pocketbase/hooks/asaas_boleto_mensal.js — 0.0.401
//
// Boleto Asaas para associados de BOLETO (formadesconto = 3) gerados pelo cron mensal.
//
// Fluxo do cron (generate_payments.js, 'automacao_mensal_mensalidades', 0 9 1 * *):
// 1. Gera todas as mensalidades pendentes da competência corrente localmente (payments.status='pendente');
// 2. Em seguida esta etapa percorre as mensalidades PENDENTES da competência corrente com forma_cobranca='boleto'
//    e cria o boleto real no Asaas (POST /v3/payments), gravando asaas_payment_id / asaas_customer_id.
//
// 0.0.401: MESMA lógica exposta também em rota de execução única manual (POST /backend/v1/asaas/boleto-mensal),
// admin-only (mesma guarda de exigirAdmin do seguranca.js), para re-execução manual idempotente
// pelo usuário. O cron NÃO mudou: continua 20 9 1 * *.
//
// Requisitos atendidos:
// - Erro do Asaas NÃO interrompe a geração das demais mensalidades/boletos (logar e continuar).
// - IDEMPOTENTE: mensalidade que já tem asaas_payment_id não é recriada (segunda execução = no-op).
// - Autenticação igual às demais integrações Asaas do projeto (adhesion_rule_cutoff.js, asaas_webhook.js):
//   $os.getenv('ASAAS_API_KEY') + ambiente via $os.getenv('ASAAS_ENV') (sandbox|homologacao → sandbox.asaas.com).
// - Trilha de auditoria em system_notifications (tipo 'asaas_boleto_mensal') com o resumo do run.
//
// JSVM (Goja): callbacks de cronAdd e routerAdd rodam num pool de VM separado — TUDO
// (fluxo completo, credenciais, guarda admin, rate limit) vive DENTRO de cada callback,
// declarado como função local construirExecucao() no topo do corpo do callback.
//
// Observação 0.0.401: o texto da trilha diferencia origem do run: cron → "Run do cron
// asaas_boleto_mensal: ..."; rota manual → "Run manual (POST /backend/v1/asaas/boleto-mensal): ...".
// O filtro de idempotência é o mesmo para ambas as entradas: asaas_payment_id vazio.
// Contadores de rate limit NÃO são compartilhados entre a rota e o cron (rota tem limite próprio).
// O body da rota manual é lido com e.requestInfo() — nunca via reqInfo (não existe).

// ---- Cron mensal: dia 1º às 09:20 UTC (unchanged de 0.0.399) ----
cronAdd('asaas_boleto_mensal', '20 9 1 * *', () => {
  const TAG = '[Asaas Boleto Mensal]'
  function construirExecucao() {
    return function executar(competenciaYm) {
      // Fluxo completo idêntico ao da rota manual (ver abaixo)
      const nowUtc = new Date()
      const spOffsetMs = -3 * 60 * 60 * 1000
      const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
      const ano = nowSp.getUTCFullYear()
      const mes = String(nowSp.getUTCMonth() + 1).padStart(2, '0')
      const compYm = ano + '-' + mes
      const mesFormatado = mes + '/' + ano

      const apiKey = $os.getenv('ASAAS_API_KEY') || ''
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
      if (!apiKey) {
        console.error(TAG + ' ASAAS_API_KEY ausente — nenhum boleto pode ser criado.')
        return {
          competencia: compYm,
          mes_formatado: mesFormatado,
          total_alvo: 0,
          criados: 0,
          erros: 0,
          erros_detalhe: ['config: ASAAS_API_KEY ausente no servidor'],
          fatal: 'ASAAS_API_KEY ausente no servidor.',
        }
      }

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
      const customerCache = {}

      for (let i = 0; i < pagamentos.length; i++) {
        const paymentRec = pagamentos[i]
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
              console.error(
                TAG + ' Erro ao criar customer no Asaas p/ CPF ' + memberCpf + ':',
                cErr,
              )
            }
          }
          if (asaasCustomerId) customerCache[memberCpf] = asaasCustomerId
        }
        if (!asaasCustomerId) {
          erros++
          errosDetalhe.push(paymentRec.id + ': sem customer Asaas para ' + memberNome)
          continue
        }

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
              description:
                'Mensalidade Associativa referente ao mês ' + mesFormatado + ' (SACCAMPEC)',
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
          'Mensalidade ' + mesFormatado + ' — boleto Asaas gerado (venc. ' + dueDateStr + ')',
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
      return {
        competencia: compYm,
        mes_formatado: mesFormatado,
        total_alvo: pagamentos.length,
        criados: criados,
        erros: erros,
        erros_detalhe: errosDetalhe,
        fatal: '',
      }
    }
  }
  try {
    construirExecucao()('')
  } catch (err) {
    console.error(TAG + ' Erro fatal no run do cron:', err)
  }
})

// ---- Rota de execução única manual (0.0.401) — admin-only, idempotente ----
// POST /backend/v1/asaas/boleto-mensal
// body opcional: { competencia: 'YYYY-MM' } (padrão: competência corrente em Brasília)
routerAdd('POST', '/backend/v1/asaas/boleto-mensal', (e) => {
  const TAG = '[Asaas Boleto Mensal]'
  function construirExecucao() {
    return function executar(competenciaYm) {
      // Fluxo completo idêntico ao do cron (ver acima), com competência opcional
      const nowUtc = new Date()
      const spOffsetMs = -3 * 60 * 60 * 1000
      const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
      const ano = competenciaYm
        ? parseInt(String(competenciaYm).split('-')[0], 10)
        : nowSp.getUTCFullYear()
      const mesNum = competenciaYm
        ? parseInt(String(competenciaYm).split('-')[1], 10)
        : nowSp.getUTCMonth() + 1
      const mes = String(mesNum).padStart(2, '0')
      const compYm = ano + '-' + mes
      const mesFormatado = mes + '/' + ano

      const apiKey = $os.getenv('ASAAS_API_KEY') || ''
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
      if (!apiKey) {
        console.error(TAG + ' ASAAS_API_KEY ausente — nenhum boleto pode ser criado.')
        return {
          competencia: compYm,
          mes_formatado: mesFormatado,
          total_alvo: 0,
          criados: 0,
          erros: 0,
          erros_detalhe: ['config: ASAAS_API_KEY ausente no servidor'],
          fatal: 'ASAAS_API_KEY ausente no servidor.',
        }
      }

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
      const customerCache = {}

      for (let i = 0; i < pagamentos.length; i++) {
        const paymentRec = pagamentos[i]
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
              console.error(
                TAG + ' Erro ao criar customer no Asaas p/ CPF ' + memberCpf + ':',
                cErr,
              )
            }
          }
          if (asaasCustomerId) customerCache[memberCpf] = asaasCustomerId
        }
        if (!asaasCustomerId) {
          erros++
          errosDetalhe.push(paymentRec.id + ': sem customer Asaas para ' + memberNome)
          continue
        }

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
              description:
                'Mensalidade Associativa referente ao mês ' + mesFormatado + ' (SACCAMPEC)',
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
          'Mensalidade ' + mesFormatado + ' — boleto Asaas gerado (venc. ' + dueDateStr + ')',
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

      try {
        const sysCol = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'asaas_boleto_mensal')
        notif.set('titulo', 'Boletos Asaas — mensalidades ' + mesFormatado)
        notif.set(
          'mensagem',
          'Run manual (POST /backend/v1/asaas/boleto-mensal): ' +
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
      return {
        competencia: compYm,
        mes_formatado: mesFormatado,
        total_alvo: pagamentos.length,
        criados: criados,
        erros: erros,
        erros_detalhe: errosDetalhe,
        fatal: '',
      }
    }
  }

  try {
    // Mesma guarda de exigirAdmin (seguranca.js), refeita inline: helper de outro
    // arquivo de hook não é visível dentro deste callback no pool de VM do JSVM.
    const auth = e.auth
    if (!auth) {
      return e.json(401, {
        success: false,
        error: 'Acesso não autorizado. Faça login para continuar.',
      })
    }
    let isSuperuser = false
    if (typeof e.hasSuperuserAuth === 'function') {
      try {
        isSuperuser = !!e.hasSuperuserAuth()
      } catch (_) {
        isSuperuser = false
      }
    }
    const perfil = String(auth.getString('perfil') || '').trim()
    if (perfil !== 'admin' && !isSuperuser) {
      return e.json(403, {
        success: false,
        error: 'Permissão negada. Esta operação exige perfil administrador.',
      })
    }

    // Rate limit simples em memória por usuário: 3 execuções a cada 10 minutos.
    const rlKey = 'asaas_boleto_mensal_manual|' + (auth.id || 'anon')
    if (typeof globalThis.__asaasBoletoRl === 'undefined') globalThis.__asaasBoletoRl = {}
    const nowTs = Date.now()
    const bucket = globalThis.__asaasBoletoRl[rlKey]
    if (!bucket || bucket.resetAt <= nowTs) {
      globalThis.__asaasBoletoRl[rlKey] = { count: 1, resetAt: nowTs + 600000 }
    } else {
      bucket.count++
      if (bucket.count > 3) {
        return e.json(429, {
          success: false,
          error: 'Muitas execuções em pouco tempo. Aguarde alguns minutos e tente novamente.',
        })
      }
    }

    const body = (e.requestInfo() && e.requestInfo().body) || {}
    const competencia = String(body.competencia || '').trim()
    const operador =
      auth.getString('nome_completo') || auth.getString('name') || auth.email || 'admin'

    console.log(
      TAG +
        ' Execução manual solicitada por ' +
        operador +
        (competencia ? ' (competência ' + competencia + ')' : ' (competência corrente)'),
    )

    const resumo = construirExecucao()(competencia)

    if (resumo.fatal) {
      return e.json(500, { success: false, error: resumo.fatal, resumo: resumo })
    }

    return e.json(200, { success: true, resumo: resumo })
  } catch (err) {
    console.error(TAG + ' Erro fatal na rota manual:', err)
    return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
  }
})

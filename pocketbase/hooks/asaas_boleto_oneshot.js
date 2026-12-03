// pocketbase/hooks/asaas_boleto_oneshot.js — 0.0.407
//
// EXECUÇÃO ÚNICA (one-shot) do fluxo de boletos Asaas do cron asaas_boleto_mensal
// (mesmas regras: mensalidades de BOLETO pendentes da competência, venc. dia 10,
// valor = valormensal, grava asaas_payment_id/asaas_customer_id, erro por boleto
// isolado, trilha em system_notifications tipo 'asaas_boleto_mensal').
//
// Por que um hook separado em vez de chamar a rota manual: a rota exige token admin
// (que o backend não tem de si mesmo) e o JSVM (Goja) não compartilha declarações
// de nível-topo entre arquivos/callbacks — o mesmo motivo pelo qual os one-shots
// existentes do projeto (liduina_oneshot, clementino_oneshot) repetem o fluxo inline.
//
// Design:
// - Roda em background via cron '*/5 * * * *' (não bloqueia o bootstrap e, se morrer
//   no meio — ex. redeploy —, o próximo tick retoma de onde parou).
// - ESCOPO FIXO na competência '2026-12' (execução única solicitada em 03/12/2026):
//   assim ele NUNCA disputa com o cron mensal real (asaas_boleto_mensal, 20 9 1 * *),
//   que segue cuidando das competências futuras. Após concluir, vira no-op permanente.
// - IDEMPOTENTE por ESTADO REAL: só toca em mensalidade com asaas_payment_id vazio;
//   rodar duas vezes (ou dois ticks seguidos) não duplica boleto.
// - Registros que falharam ficam em erros_detalhe (prefixados pelo id do payment) e
//   NÃO são re-tentados nos ticks seguintes — isso garante terminação; a rota manual
//   admin (POST /backend/v1/asaas/boleto-mensal) pode re-tentá-los depois, se quiser.
// - Trilha única (upsert) em system_notifications: tipo 'asaas_boleto_mensal',
//   dados_json.chave_idempotencia = 'asaas_boleto_oneshot_2026-12', origem 'oneshot',
//   com contagem cumulativa de criados/erros e flag concluido.
// - Desvio consciente do cron: mensalidade sem member (ou member inexistente) é
//   contada como ERRO (no cron ela é pulada em silêncio) — aqui o silêncio impediria
//   a terminação do loop de ticks.
// - 0.0.402: flag de sobreposição (__asaasBoletoOneshotRunning) é SEMPRE liberada
//   em finally — antes, os return precoces deixavam a flag true para permanecer e o
//   one-shot morria silenciosamente após o primeiro tick com saída precoce.
// - 0.0.407: PARADA PERMANENTE por flag em system_notifications (chave
//   'asaas_boleto_oneshot_desativado', tipo 'asaas_boleto_mensal', concluido=true),
//   checada PRIMEIRA COISA em cada tick: presente → return imediato (sem tocar em
//   payments/access_logs/Asaas). Todo caminho terminal grava essa flag antes de
//   sair (antes, o caso "nada pendente, sem trilha ainda" saía em silêncio e o
//   cron voltava a rodar no tick seguinte).
//
// Este arquivo é TEMPORÁRIO: pode ser removido em versão futura após verificação.

cronAdd('asaas_boleto_oneshot', '*/5 * * * *', () => {
  const TAG = '[Asaas Boleto One-Shot]'

  if (globalThis.__asaasBoletoOneshotRunning) {
    return // tick anterior ainda rodando — não sobrepor
  }
  globalThis.__asaasBoletoOneshotRunning = true

  try {
    const compYm = '2026-12' // ESCOPO FIXO da execução única (competência corrente em 03/12/2026)
    // (os return precoces saem pelo finally, que sempre libera a flag de sobreposição)
    const ano = '2026'
    const mes = '12'
    const mesFormatado = '12/2026'
    const chave = 'asaas_boleto_oneshot_' + compYm
    const chaveDesativado = 'asaas_boleto_oneshot_desativado'

    // ---- 0. Flag permanente de desativação (condição de parada do one-shot) ----
    // Consulta por tipo + prefixo da chave, SEM espaços ao redor dos operadores
    // (consultas válidas na record API; 'concluido' não é um campo, por isso o
    // teste final é feito no JSON já carregado).
    try {
      const flags = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'asaas_boleto_mensal' && dados_json ~ '" + chaveDesativado + "'",
        '-created',
        1,
        0,
      )
      if (flags.length > 0) {
        return // DESATIVADO PERMANENTEMENTE — sem mais execução
      }
    } catch (fErr) {
      console.warn(TAG + ' Erro ao checar flag de desativação:', fErr)
    }

    // ---- 1. Trilha existente? (idempotência de nível de execão) ----
    let trilha = null
    let criadosAcum = 0
    let detalheAnterior = []
    try {
      const trilhas = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'asaas_boleto_mensal'",
        '-created',
        10,
        0,
      )
      for (let t = 0; t < trilhas.length; t++) {
        const dj = String(trilhas[t].getString('dados_json') || '')
        if (dj.indexOf(chave) !== -1) {
          trilha = trilhas[t]
          try {
            const parsed = JSON.parse(dj)
            criadosAcum = Number(parsed.criados_total) || 0
            if (Array.isArray(parsed.erros_detalhe)) detalheAnterior = parsed.erros_detalhe
            if (parsed.concluido) {
              // já concluído — grava a flag de desativação (idempotente) e sai
              gravarTrilha(true, criadosAcum, detalheAnterior, 0)
              return
            }
          } catch (_) {}
          break
        }
      }
    } catch (tErr) {
      console.warn(TAG + ' Erro ao consultar trilha anterior:', tErr)
    }

    const idsTentados = {}
    for (let d = 0; d < detalheAnterior.length; d++) {
      const idParte = String(detalheAnterior[d]).split(':')[0].trim()
      if (idParte) idsTentados[idParte] = true
    }

    // ---- 2. Alvo: mensalidades de boleto pendentes da competência fixa sem boleto ----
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
      if (page > 20) break // trava de segurança (máx. ~10k registros)
    }

    // Separa os que já falharam antes (não re-tentar) dos novos
    const alvo = []
    for (let i = 0; i < pagamentos.length; i++) {
      if (!idsTentados[pagamentos[i].id]) alvo.push(pagamentos[i])
    }

    if (alvo.length === 0 && criadosAcum > 0) {
      // Só sobraram falhas anteriores → concluir
      gravarTrilha(true, criadosAcum, detalheAnterior, 0)
      return
    }
    if (alvo.length === 0 && criadosAcum === 0 && pagamentos.length === 0 && trilha) {
      // Nada a fazer e nada feito (caso raro: trilha intermediária sem criações)
      gravarTrilha(true, 0, detalheAnterior, 0)
      return
    }
    if (alvo.length === 0) {
      // Nada pendente e nenhuma trilha ainda — nada a fazer de fato (ex.: boletos
      // todos criados pelo run de 01:09). Grava a trilha conclusiva zerada para
      // que o próximo tick caia na checagem de concluído e pare permanentemente.
      gravarTrilha(true, 0, [], 0)
      return
    }

    // ---- 3. Fluxo idêntico ao do cron asaas_boleto_mensal ----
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
      detalheAnterior.push('config: ASAAS_API_KEY ausente no servidor')
      gravarTrilha(true, criadosAcum, detalheAnterior, alvo.length)
      return
    }

    let criadosTick = 0
    const errosTick = []
    const customerCache = {}

    for (let i = 0; i < alvo.length; i++) {
      const paymentRec = alvo[i]
      if (paymentRec.getString('asaas_payment_id')) continue // guard por registro
      const memberRec = paymentRec.getString('member') || ''
      if (!memberRec) {
        errosTick.push(
          paymentRec.id + ': sem member vinculado (' + paymentRec.getString('nome') + ')',
        )
        continue
      }
      let m = null
      try {
        m = $app.findRecordById('members', memberRec)
      } catch (_) {
        errosTick.push(
          paymentRec.id + ': member não encontrado (' + paymentRec.getString('nome') + ')',
        )
        continue
      }
      const memberNome = m.getString('nome') || paymentRec.getString('nome') || 'Associado'
      const memberCpf = String(m.getString('cpf') || paymentRec.getString('cpf') || '')
        .replace(/\D/g, '')
        .trim()
      if (!memberCpf || memberCpf.length < 11) {
        errosTick.push(paymentRec.id + ': cpf inválido/ausente para ' + memberNome)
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
            console.error(TAG + ' Erro ao criar customer no Asaas p/ CPF ' + memberCpf + ':', cErr)
          }
        }
        if (asaasCustomerId) customerCache[memberCpf] = asaasCustomerId
      }
      if (!asaasCustomerId) {
        errosTick.push(paymentRec.id + ': sem customer Asaas para ' + memberNome)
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
        errosTick.push(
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
          ') — execução manual one-shot',
      )
      $app.save(paymentRec)
      criadosTick++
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

    // ---- 4. Trilha (upsert) — conclusão quando este tick não criou nada novo ----
    const detalheFinal = detalheAnterior.concat(errosTick)
    const criadosTotal = criadosAcum + criadosTick
    const concluido = criadosTick === 0 // nada novo criado → não há mais o que criar
    gravarTrilha(concluido, criadosTotal, detalheFinal, 0)

    function gravarTrilha(concluidoFlag, criados, detalhe, pendentesIgnorados) {
      try {
        const mensagem = concluidoFlag
          ? 'Execução manual one-shot CONCLUÍDA (competência ' +
            mesFormatado +
            '): ' +
            criados +
            ' boleto(s) criado(s), ' +
            detalhe.length +
            ' erro(s).' +
            (pendentesIgnorados > 0
              ? ' ' + pendentesIgnorados + ' registro(s) já falhados antes não foram re-tentados.'
              : '')
          : 'Execução manual one-shot em andamento (competência ' +
            mesFormatado +
            '): ' +
            criados +
            ' boleto(s) criado(s) até o momento, ' +
            detalhe.length +
            ' erro(s).'
        if (trilha) {
          trilha.set('mensagem', mensagem)
          trilha.set('detalhe', detalhe.join(' | '))
          trilha.set('dados_json', {
            chave_idempotencia: chave,
            origem: 'oneshot',
            origem_entidade: 'payments',
            competencia: compYm,
            criados_total: criados,
            erros_total: concluidoFlag ? detalhe.length : undefined,
            erros_detalhe: detalhe,
            concluido: !!concluidoFlag,
          })
          $app.save(trilha)
        } else {
          const sysCol = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(sysCol)
          notif.set('tipo', 'asaas_boleto_mensal')
          notif.set('titulo', 'Boletos Asaas — mensalidades ' + mesFormatado + ' (execução manual)')
          notif.set('mensagem', mensagem)
          notif.set('detalhe', detalhe.join(' | '))
          notif.set('link', '/financeiro')
          notif.set('lida', false)
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem: 'oneshot',
            origem_entidade: 'payments',
            competencia: compYm,
            criados_total: criados,
            erros_total: concluidoFlag ? detalhe.length : undefined,
            erros_detalhe: detalhe,
            concluido: !!concluidoFlag,
          })
          $app.save(notif)
        }
        // Flag PERMANENTE de desativação: quando concluído, grava (idempotente) o
        // registro com a chave de desativação — os ticks seguintes caem na checagem
        // do passo 0 e retornam sem fazer nada, encerrando o cron de vez.
        if (concluidoFlag) {
          try {
            const flagsDesat = $app.findRecordsByFilter(
              'system_notifications',
              "tipo = 'asaas_boleto_mensal' && dados_json ~ '" + chaveDesativado + "'",
              '-created',
              1,
              0,
            )
            if (flagsDesat.length === 0) {
              const sysCol2 = $app.findCollectionByNameOrId('system_notifications')
              const flagRec = new Record(sysCol2)
              flagRec.set('tipo', 'asaas_boleto_mensal')
              flagRec.set('titulo', 'Boletos Asaas — one-shot desativado (' + mesFormatado + ')')
              flagRec.set(
                'mensagem',
                'Execução única concluída — cron asaas_boleto_oneshot desativado permanentemente.',
              )
              flagRec.set('link', '/financeiro')
              flagRec.set('lida', true)
              flagRec.set('destinatario_perfil', 'admin')
              flagRec.set('dados_json', {
                chave_idempotencia: chaveDesativado,
                origem: 'oneshot',
                competencia: compYm,
                desativado: true,
              })
              $app.save(flagRec)
            }
          } catch (flagErr) {
            console.warn(TAG + ' Falha ao gravar flag de desativação:', flagErr)
          }
        }
      } catch (notifErr) {
        console.warn(TAG + ' Falha ao gravar trilha system_notifications:', notifErr)
      }
      console.log(
        TAG +
          ' Tick finalizado (' +
          compYm +
          '): ' +
          criados +
          ' criado(s) acumulado(s), ' +
          detalhe.length +
          ' erro(s), concluido=' +
          !!concluidoFlag,
      )
    }
  } catch (err) {
    console.error(TAG + ' Erro fatal no tick one-shot:', err)
  } finally {
    // LIBERA a flag em TODAS as saídas (return precoces, erros, conclusão):
    // sem este finally, um único return precoce deixava __asaasBoletoOneshotRunning
    // true para sempre e todos os ticks seguintes morriam no guard de sobreposição.
    globalThis.__asaasBoletoOneshotRunning = false
  }
})

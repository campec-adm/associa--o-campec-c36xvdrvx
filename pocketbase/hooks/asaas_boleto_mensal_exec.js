// pocketbase/hooks/asaas_boleto_mensal_exec.js — 0.0.425
//
// Núcleo compartilhado do gerador mensal de boletos Asaas — chamado por
// pocketbase/hooks/asaas_boleto_mensal.js (cron 'asaas_boleto_mensal' dia 1º 09:20 UTC
// + rota manual admin-only POST /backend/v1/asaas/boleto-mensal).
//
// 0.0.425 — BLINDAGEM anti-duplicação (pedido: "Blindar e nada além").
// Em 12/2026 dezenas de boletos duplicados foram criados porque a idempotência
// dependia só do asaas_payment_id local (payments recriados sem id, POST succeede +
// save falha, corrida cron×manual). Esta versão consulta o ASAAS antes de cada POST e:
//   1. 1 cobrança PENDING igual (mesmo customer + mesmo dueDate + BOLETO) → NÃO cria:
//      VINCULA ao payment local (asaas_payment_id / asaas_customer_id) e segue;
//   2. 2+ cobranças PENDING iguais → vincula a MAIS RECENTE e CANCELA (DELETE) as demais
//      com PROTEÇÃO ABSOLUTA (reavalia status atual no Asaas antes de cada DELETE —
//      cobrança RECEIVED/CONFIRMED nunca é cancelada; mesma regra da reconciliação 0.0.424);
//   3. após POST com sucesso, o payment local é salvo IMEDIATAMENTE; se o save falhar,
//      o asaas_payment_id criado vai para erros_detalhe (prefixo SAVE_FALHOU:) — o
//      vínculo nunca se perde silenciosamente.
// Regras preservadas: 1 associado de boleto = 1 boleto ativo por competência (venc. dia 10);
// idempotência local (asaas_payment_id preenchido = no-op); erro do Asaas não interrompe o run.
//
// JSVM (Goja): helpers precisam ficar no GLOBAL deste pool de VM para serem visíveis nos
// callbacks do cron e da rota (declarações de nível-topo de OUTRO arquivo não são visíveis).
// `__executarRunBoletoMensal` é registrado no global AQUI e invocado dentro dos callbacks
// de asaas_boleto_mensal.js. Nenhuma dependência externa além dos globals do JSVM.
//
// 0.0.466 (01/01/2027): CORREÇÃO DO RUN VAZIO — o cron das 09:20 rodou "ok" sem criar nem
// vincular NENHUM boleto (prova em system_notifications: nenhum registro da competência
// 2027-01 foi gravado; provará em payments também). Causa raiz em log de hook
// "09:20:00.391Z [Asaas Boleto Mensal] Erro fatal no run do cron: ReferenceError:
// __executarRunBoletoMensal is not defined": o registro no global era feito via
// `this.__executarRunBoletoMensal = ...`, que NÃO vira global no pool de VM do Goja
// (callbacks de cronAdd/routerAdd não enxergam `this`). Corrigido para
// `globalThis.__executarRunBoletoMensal = ...` (mesma convenção de raissa_reverter_exec.js).
// Também reforçado o consumo no lado de quem chama (asaas_boleto_mensal.js) para
// globalThis.__executarRunBoletoMensal, e o guard do cron loga erro claro quando o núcleo
// não está registrado (fail-fast no log de hooks, sem silêncio).

;(function () {
  function __executarRunBoletoMensal(origem, competenciaYm, TAG) {
    TAG = TAG || '[Asaas Boleto Mensal]'

    // ---- Competência: padrão = corrente em Brasília (UTC-3); manual aceita override ----
    var nowUtc = new Date()
    var spOffsetMs = -3 * 60 * 60 * 1000
    var nowSp = new Date(nowUtc.getTime() + spOffsetMs)
    var ano = nowSp.getUTCFullYear()
    var mesNum = nowSp.getUTCMonth() + 1
    if (origem === 'manual' && competenciaYm) {
      var partes = String(competenciaYm).split('-')
      var a = parseInt(partes[0], 10)
      var mNum = parseInt(partes[1], 10)
      if (a && mNum >= 1 && mNum <= 12) {
        ano = a
        mesNum = mNum
      } else {
        return {
          competencia: '',
          mes_formatado: '',
          total_alvo: 0,
          criados: 0,
          vinculados: 0,
          cancelados_duplicado: 0,
          save_falhou: 0,
          erros: 0,
          erros_detalhe: ['competência inválida: ' + competenciaYm],
          fatal: 'Competência inválida. Use o formato YYYY-MM.',
        }
      }
    }
    var mes = String(mesNum).padStart(2, '0')
    var compYm = ano + '-' + mes
    var mesFormatado = mes + '/' + ano
    var dueDateStr = ano + '-' + mes + '-10' // regra: boleto mensal vence dia 10

    // ---- Credenciais Asaas (mesmas das demais integrações do projeto) ----
    var apiKey = $os.getenv('ASAAS_API_KEY') || ''
    var asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    var asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    var asaasHeaders = {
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
        vinculados: 0,
        cancelados_duplicado: 0,
        save_falhou: 0,
        erros: 0,
        erros_detalhe: ['config: ASAAS_API_KEY ausente no servidor'],
        fatal: 'ASAAS_API_KEY ausente no servidor.',
      }
    }

    // ---- Alvo: mensalidades PENDENTES da competência com forma_cobranca='boleto' e sem vínculo ----
    var pagamentos = []
    var page = 0
    var pageSize = 500
    while (true) {
      var batch = $app.findRecordsByFilter(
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

    var criados = 0
    var vinculados = 0
    var canceladosDuplicado = 0
    var saveFalhou = 0
    var erros = 0
    var errosDetalhe = []
    var customerCache = {}

    // 0.0.466 — PAGANTES ESPERADOS da competência ("verificar quantos pagantes por boleto"):
    // TODAS as mensalidades pendentes de boleto da competência, com ou sem vínculo Asaas.
    // `baseJavinculadas` = as que JÁ tinham asaas_payment_id no início do run (ex.:
    // pagamento antecipado via conciliação, caso Roseli) — elas não entram no loop, mas
    // contam no total final. Para 2027-01 o esperado é ~276.
    var totalEsperado = 0
    var baseJavinculadas = 0
    try {
      var todosPendentes = []
      var tpage = 0
      while (true) {
        var tbatch = $app.findRecordsByFilter(
          'payments',
          "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia ~ '" + compYm + "'",
          '-created',
          pageSize,
          tpage * pageSize,
        )
        if (!tbatch || tbatch.length === 0) break
        todosPendentes = todosPendentes.concat(tbatch)
        if (tbatch.length < pageSize) break
        tpage++
      }
      totalEsperado = todosPendentes.length
      for (var t = 0; t < todosPendentes.length; t++) {
        if (todosPendentes[t].getString('asaas_payment_id')) baseJavinculadas++
      }
    } catch (cntErr) {
      console.warn(TAG + ' Falha ao contar pagantes esperados da competência:', cntErr)
      totalEsperado = pagamentos.length // fallback conservador (só os sem vínculo)
    }

    // ---- Helpers locais ----
    function httpStatus(res) {
      if (!res) return 0
      if (res.statusCode !== undefined && res.statusCode !== null) return res.statusCode
      if (res.status !== undefined && res.status !== null) return res.status
      return 0
    }

    // PROTEÇÃO ABSOLUTA: reavalia o status ATUAL da cobrança no Asaas antes de qualquer
    // cancelamento — cobrança RECEIVED/CONFIRMED (dinheiro movimentado) nunca é tocada.
    function cobrancaFoiPaga(asaasPayId) {
      try {
        var res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPayId),
          method: 'GET',
          headers: asaasHeaders,
          timeout: 15,
        })
        var st = httpStatus(res)
        if (st === 429) {
          errosDetalhe.push('cota excedida (429) ao consultar ' + asaasPayId)
          return true // prudência: em dúvida, NÃO cancela
        }
        if (st === 200 && res.json && res.json.status) {
          var s = String(res.json.status).toUpperCase()
          return s === 'RECEIVED' || s === 'CONFIRMED'
        }
      } catch (_) {
        return true // em caso de erro de rede: prudência, não cancela
      }
      return true // em caso de resposta inesperada: prudência, não cancela
    }

    function cancelarCobranca(asaasPayId, paymentRec, memberNome) {
      var st = 0
      var ok = false
      try {
        var res = $http.send({
          url: asaasBaseUrl + '/v3/payments/' + encodeURIComponent(asaasPayId),
          method: 'DELETE',
          headers: asaasHeaders,
          timeout: 20,
        })
        st = httpStatus(res)
        ok = st === 200 && res.json && res.json.deleted
        if (!ok) {
          errosDetalhe.push(
            paymentRec.id + ': falha ao cancelar duplicado ' + asaasPayId + ' (HTTP ' + st + ')',
          )
          console.error(
            TAG +
              ' falha ao cancelar duplicado ' +
              asaasPayId +
              ' do payment ' +
              paymentRec.id +
              ' (HTTP ' +
              st +
              ')',
          )
        }
      } catch (errDel) {
        errosDetalhe.push(
          paymentRec.id + ': erro de rede ao cancelar duplicado ' + asaasPayId + ' — ' + errDel,
        )
        console.error(TAG + ' erro de rede ao cancelar duplicado ' + asaasPayId + ':', errDel)
      }
      if (ok) {
        canceladosDuplicado++
        console.log(TAG + ' duplicado cancelado no Asaas: ' + asaasPayId + ' (' + memberNome + ')')
      }
      return ok
    }

    // Consulta cobranças PENDING de BOLETO do customer com o dueDate exato desta competência.
    function buscarPendentesIguais(customerId) {
      try {
        var res = $http.send({
          url:
            asaasBaseUrl +
            '/v3/payments?customer=' +
            encodeURIComponent(customerId) +
            '&status=PENDING&dueDate=' +
            encodeURIComponent(dueDateStr) +
            '&billingType=BOLETO&limit=100',
          method: 'GET',
          headers: asaasHeaders,
          timeout: 15,
        })
        var st = httpStatus(res)
        if (st === 200 && res.json && res.json.data) return res.json.data
        errosDetalhe.push(
          paymentLocalId +
            ': falha ao consultar pendentes no Asaas (HTTP ' +
            st +
            ') — boleto NÃO criado por segurança',
        )
      } catch (errQ) {
        errosDetalhe.push(
          paymentLocalId + ': erro de rede ao consultar pendentes no Asaas — ' + errQ,
        )
      }
      return null // falhou a consulta — chamador não cria boleto (fail-closed)
    }

    var paymentLocalId = ''

    // ---- Loop principal ----
    for (var i = 0; i < pagamentos.length; i++) {
      var paymentRec = pagamentos[i]
      paymentLocalId = paymentRec.id
      if (paymentRec.getString('asaas_payment_id')) continue
      var memberRecId = paymentRec.getString('member') || ''
      if (!memberRecId) continue
      var m = null
      try {
        m = $app.findRecordById('members', memberRecId)
      } catch (_) {
        continue
      }
      var memberNome = m.getString('nome') || paymentRec.getString('nome') || 'Associado'
      var memberCpf = String(m.getString('cpf') || paymentRec.getString('cpf') || '')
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

      var asaasCustomerId = customerCache[memberCpf] || ''
      if (!asaasCustomerId) {
        try {
          var searchRes = $http.send({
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
            var createCustRes = $http.send({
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

      // ===== BLINDAGEM: consultar PENDENTES iguais ANTES do POST =====
      // (paymentLocalId já é setado no topo do loop — é usado nos erros de busca)
      var pendentes = buscarPendentesIguais(asaasCustomerId)
      if (pendentes === null) {
        // Falha na consulta: fail-closed (não cria boleto — evita duplicar em caso de corrida)
        erros++
        continue
      }
      if (pendentes.length > 0) {
        // Já existe cobrança pendente igual no Asaas → NÃO cria; vincula a mais recente.
        // (mais recente = maior position na listagem retornada, que o Asaas traz decrescente)
        var maisRecente = pendentes[0]
        var resto = []
        for (var p = 1; p < pendentes.length; p++) resto.push(pendentes[p])
        // Proteção ABSOLUTA: se o mais recente ficou PAGO, vincula a ele e não cancela nada.
        if (cobrancaFoiPaga(maisRecente.id)) {
          if (
            vincularPaymentLocal(
              paymentRec,
              maisRecente.id,
              asaasCustomerId,
              'pago no Asaas',
              mesFormatado,
              dueDateStr,
            )
          ) {
            vinculados++
            console.log(
              TAG +
                ' vínculo a cobrança PAGA no Asaas: ' +
                maisRecente.id +
                ' (' +
                memberNome +
                ')',
            )
          } else {
            erros++
          }
          // Demais pendentes seguem intocadas neste run (proteção absoluta: o run não
          // cancela nada quando a cobrança vinculada já foi paga — reconciliação resolve).
          continue
        }
        var vinculoOk = vincularPaymentLocal(
          paymentRec,
          maisRecente.id,
          asaasCustomerId,
          'existente',
          mesFormatado,
          dueDateStr,
        )
        if (vinculoOk) {
          vinculados++
          console.log(
            TAG +
              ' vínculo a cobrança pendente existente: ' +
              maisRecente.id +
              ' (' +
              memberNome +
              ')',
          )
        } else {
          erros++
          continue
        }
        // Cancela as demais pendentes iguais (2+ caso) com proteção absoluta.
        for (var d = 0; d < resto.length; d++) {
          var dup = resto[d]
          if (cobrancaFoiPaga(dup.id)) {
            errosDetalhe.push(
              paymentRec.id +
                ': duplicado ' +
                dup.id +
                ' está PAGO no Asaas — NÃO cancelado (proteção absoluta), investigar manualmente',
            )
            continue
          }
          cancelarCobranca(dup.id, paymentRec, memberNome)
        }
        continue
      }

      // ===== Nenhuma pendente igual: cria o boleto (fluxo 0.0.401, agora blindado) =====
      var valorMensal = m.getFloat('valormensal') || paymentRec.getFloat('valor') || 105.0
      var asaasPaymentId = ''
      var payErrMsg = ''
      try {
        var createPayRes = $http.send({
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

      // ===== POST succeede → salvar IMEDIATAMENTE; se o save falhar, registrar p/ recuperação =====
      if (
        salvarPaymentLocal(
          paymentRec,
          asaasPaymentId,
          asaasCustomerId,
          mesFormatado,
          dueDateStr,
          TAG,
        )
      ) {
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
      } else {
        saveFalhou++
        errosDetalhe.push(
          'SAVE_FALHOU: payment local ' +
            paymentRec.id +
            ' (' +
            memberNome +
            ') NÃO recebeu o vínculo — boleto Asaas CRIADO com sucesso: ' +
            asaasPaymentId +
            ' (customer ' +
            asaasCustomerId +
            ', venc. ' +
            dueDateStr +
            ') — recuperar vínculo manualmente',
        )
        console.error(
          TAG +
            ' SAVE_FALHOU payment ' +
            paymentRec.id +
            ' — boleto ' +
            asaasPaymentId +
            ' criado no Asaas mas vínculo local falhou (recuperação manual)',
        )
      }
    }

    // ---- Trilha de auditoria em system_notifications ----
    // 0.0.466: resumo com ESPERADOS × TOTAL FINAL (pedido do usuário: "no final deve ter
    // 276 boletos"). Esperados = mensalidades pendentes de boleto da competência no início
    // do run (inclusive as já vinculadas, ex. Roseli). Total final = payments da
    // competência com asaas_payment_id preenchido ao fim do run.
    var totalFinal = 0
    var totalFinalRecs = null
    var faltantes = []
    var qtdFaltam = 0
    try {
      // Faltantes calculados PRIMEIRO, a partir da lista de abertura do run
      // (todosPendentes − os que ficaram com vínculo ao fim), com nome + controle:
      // nunca depende de uma segunda varredura grande que possa falhar.
      var vinculadosIds = {}
      try {
        var vpage = 0
        while (true) {
          var vbatch = $app.findRecordsByFilter(
            'payments',
            "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia ~ '" +
              compYm +
              "' && asaas_payment_id != ''",
            '-created',
            pageSize,
            vpage * pageSize,
          )
          if (!vbatch || vbatch.length === 0) break
          for (var v2 = 0; v2 < vbatch.length; v2++) vinculadosIds[vbatch[v2].id] = true
          if (vbatch.length < pageSize) break
          vpage++
        }
        totalFinalRecs = vinculadosIds
        totalFinal = 0
        for (var vk in vinculadosIds) totalFinal++
      } catch (fErr) {
        console.warn(TAG + ' Falha ao conferir total final da competência:', fErr)
        totalFinal = -1 // desconhecido
      }
      if (totalFinal >= 0 && totalEsperado > totalFinal) {
        qtdFaltam = totalEsperado - totalFinal
        for (var t2 = 0; t2 < todosPendentes.length && faltantes.length < 60; t2++) {
          var p2 = todosPendentes[t2]
          if (vinculadosIds[p2.id]) continue
          var nomeF = p2.getString('nome') || 'Associado'
          var controleF = ''
          try {
            var mF = $app.findRecordById('members', p2.getString('member') || '')
            controleF = mF ? String(mF.getInt('controle') || '') : ''
          } catch (_) {}
          faltantes.push(nomeF + (controleF ? ' (ctl ' + controleF + ')' : ''))
        }
      }
    } catch (fErr2) {
      console.warn(TAG + ' Falha ao montar resumo de faltantes:', fErr2)
    }

    var alertaFaltam = ''
    if (qtdFaltam > 0) {
      alertaFaltam =
        ' ⚠️ ATENÇÃO: faltam ' +
        qtdFaltam +
        ' boleto(s) para atingir o esperado (' +
        totalEsperado +
        '). Sem vínculo: ' +
        faltantes.join('; ') +
        (faltantes.length >= 60 ? ' … (lista truncada em 60; ver payments da competência)' : '')
    }

    try {
      var sysCol = $app.findCollectionByNameOrId('system_notifications')
      var notif = new Record(sysCol)
      var origemTexto =
        origem === 'manual'
          ? 'Run manual (POST /backend/v1/asaas/boleto-mensal)'
          : 'Run do cron asaas_boleto_mensal'
      notif.set('tipo', 'asaas_boleto_mensal')
      notif.set('titulo', 'Boletos Asaas — mensalidades ' + mesFormatado)
      notif.set(
        'mensagem',
        origemTexto +
          ' — competência ' +
          mesFormatado +
          ': esperados ' +
          totalEsperado +
          ', criados ' +
          criados +
          ', vinculados ' +
          vinculados +
          ', cancelados ' +
          canceladosDuplicado +
          ', falhas ' +
          (erros + saveFalhou) +
          ', total final ' +
          (totalFinal < 0 ? 'desconhecido' : totalFinal) +
          ' boleto(s) na competência.' +
          alertaFaltam,
      )
      notif.set('detalhe', errosDetalhe.join(' | '))
      notif.set('link', '/financeiro')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: 'asaas_boleto_mensal_' + compYm,
        origem_entidade: 'payments',
        competencia: compYm,
        origem: origem,
        esperados: totalEsperado,
        criados: criados,
        vinculados: vinculados,
        cancelados_duplicado: canceladosDuplicado,
        falhas: erros + saveFalhou,
        save_falhou: saveFalhou,
        erros: erros,
        total_final: totalFinal,
        faltam: qtdFaltam,
        faltantes: faltantes,
        erros_detalhe: errosDetalhe,
      })
      $app.save(notif)
    } catch (notifErr) {
      console.warn(TAG + ' Falha ao gravar trilha system_notifications:', notifErr)
    }

    console.log(
      TAG +
        ' Run finalizado (' +
        compYm +
        '): esperados ' +
        totalEsperado +
        ', criados ' +
        criados +
        ', vinculados ' +
        vinculados +
        ', cancelados ' +
        canceladosDuplicado +
        ', save_falhou ' +
        saveFalhou +
        ', erros ' +
        erros +
        ', total final ' +
        (totalFinal < 0 ? 'desconhecido' : totalFinal) +
        '.' +
        (qtdFaltam > 0 ? ' ALERTA: faltam ' + qtdFaltam + '.' : ''),
    )
    return {
      competencia: compYm,
      mes_formatado: mesFormatado,
      total_esperado: totalEsperado,
      total_alvo: pagamentos.length,
      total_final: totalFinal,
      faltam: qtdFaltam,
      criados: criados,
      vinculados: vinculados,
      cancelados_duplicado: canceladosDuplicado,
      save_falhou: saveFalhou,
      erros: erros,
      erros_detalhe: errosDetalhe,
      fatal: '',
    }
  }

  // ---- Salva o vínculo no payment local; retorna false se o save falhar ----
  // (função separada para reuso no caminho de vínculo e no caminho pós-POST)
  function salvarPaymentLocal(rec, asaasPaymentId, asaasCustomerId, mesFormatado, dueDateStr, TAG) {
    try {
      rec.set('asaas_payment_id', asaasPaymentId)
      rec.set('asaas_customer_id', asaasCustomerId)
      rec.set(
        'observacao',
        'Mensalidade ' + mesFormatado + ' — boleto Asaas gerado (venc. ' + dueDateStr + ')',
      )
      $app.save(rec)
      return true
    } catch (saveErr) {
      console.error(TAG + ' Falha ao salvar payment local ' + rec.id + ':', saveErr)
      return false
    }
  }

  // ---- Vincula o payment local a uma cobrança Asaas EXISTENTE (sem POST) ----
  // Grava asaas_payment_id / asaas_customer_id e anota o motivo do vínculo na observação.
  function vincularPaymentLocal(
    rec,
    asaasPaymentId,
    asaasCustomerId,
    motivo,
    mesFormatado,
    dueDateStr,
  ) {
    try {
      rec.set('asaas_payment_id', asaasPaymentId)
      rec.set('asaas_customer_id', asaasCustomerId)
      var sufixo = motivo === 'pago no Asaas' ? ' — vínculo a cobrança já PAGA no Asaas' : ''
      rec.set(
        'observacao',
        'Mensalidade ' +
          mesFormatado +
          ' — boleto Asaas vinculado a cobrança existente (venc. ' +
          dueDateStr +
          ')' +
          sufixo,
      )
      $app.save(rec)
      return true
    } catch (errVinc) {
      console.error(
        TAG + ' Falha ao vincular payment local ' + rec.id + ' à cobrança ' + asaasPaymentId + ':',
        errVinc,
      )
      errosDetalhe.push(
        rec.id + ': falha ao vincular cobrança existente ' + asaasPaymentId + ' — ' + errVinc,
      )
      return false
    }
  }

  // ---- Registra no global do pool de VM (visível nos callbacks de asaas_boleto_mensal.js) ----
  // 0.0.466: ANTES era `this.__executarRunBoletoMensal = ...` — `this` no nível de módulo
  // NÃO vira propriedade global acessível nos callbacks do cron/rota no JSVM (Goja roda cada
  // callback num pool separado; o bug do run vazio de 01/01/2027 veio daqui).
  globalThis.__executarRunBoletoMensal = __executarRunBoletoMensal
})()

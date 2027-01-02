// pocketbase/hooks/asaas_boleto_mensal.js — 0.0.470
//
// Boleto Asaas para associados de BOLETO (formadesconto = 3) gerados pelo cron mensal.
//
// Fluxo do cron (generate_payments.js, 'automacao_mensal_mensalidades', 0 9 1 * *):
// 1. Gera todas as mensalidades pendentes da competência corrente localmente (payments.status='pendente');
// 2. Em seguida este hook percorre as mensalidades PENDENTES da competência corrente com
//    forma_cobranca='boleto' e cria o boleto real no Asaas (POST /v3/payments), gravando
//    asaas_payment_id / asaas_customer_id.
//
// 0.0.401: MESMA lógica exposta também em rota de execução única manual (POST /backend/v1/asaas/boleto-mensal),
// admin-only, para re-execução manual idempotente pelo usuário. O cron NÃO mudou: continua 20 9 1 * *.
//
// 0.0.425: BLINDAGEM anti-duplicação (idempotência REAL, além do asaas_payment_id local):
// - ANTES de qualquer POST /v3/payments (cron E rota manual): GET /v3/payments?customer={id}&status=PENDING
//   &dueDate={dueDate}&billingType=BOLETO. Se já existe cobrança pendente igual (mesmo customer +
//   mesmo dueDate + BOLETO), NÃO cria: VINCULA (grava asaas_payment_id / asaas_customer_id no
//   payment local) e segue. Se existirem 2+ pendentes iguais, vincula a mais recente e CANCELA
//   (DELETE /v3/payments/{id}) as demais.
// - PROTEÇÃO ABSOLUTA (mesma da reconciliação 0.0.424): antes de cada DELETE o status ATUAL da
//   cobrança é reavaliado no Asaas — cobrança RECEIVED/CONFIRMED nunca é cancelada; se algum
//   duplicado ficou pago, o pagamento local é vinculado a ele e o run para de mexer naquele CPF.
// - PÓS-POST: o payment local é salvo IMEDIATAMENTE após o POST suceder; se o save falhar,
//   o asaas_payment_id criado vai para erros_detalhe (prefixo SAVE_FALHOU:) para recuperação
//   manual — o vínculo nunca se perde silenciosamente.
// - Origem do run (cron|manual) segue na trilha system_notifications e no retorno JSON.
// - Contadores: vinculado=0.0.425, cancelado_duplicado=0.0.425, save_falhou=0.0.425.
//
// Requisitos mantidos:
// - Erro do Asaas NÃO interrompe a geração das demais mensalidades/boletos (logar e continuar).
// - IDEMPOTENTE: mensalidade que já tem asaas_payment_id não é recriada (segunda execução = no-op).
// - Autenticação igual às demais integrações Asaas do projeto (adhesion_rule_cutoff.js, asaas_webhook.js):
//   $os.getenv('ASAAS_API_KEY') + ambiente via $os.getenv('ASAAS_ENV') (sandbox|homologacao → sandbox.asaas.com).
// - Trilha de auditoria em system_notifications (tipo 'asaas_boleto_mensal') com o resumo do run.
//
// JSVM (Goja) — PADRÃO 0.0.469 (corrige a rota manual; é a mesma classe do bug 0.0.467 do cron
// e do caso Raissa 0.0.430→0.0.432): NENHUM símbolo fora do corpo do callback é visível dentro
// dele — nem `this.xxx`, nem função de nível-topo do próprio arquivo, nem globalThis publicado
// por OUTRO arquivo (falha real 22:18 UTC 01/01/2027 na rota manual: "Núcleo
// __executarRunBoletoMensal não registrado no globalThis"; o linter de deploy do Skip Cloud
// passou a bloquear estaticamente referência a declaração de topo dentro de callback).
// PADRÃO COMPROVADO EM PRODUÇÃO: núcleo inteiro INLINE dentro de cada callback — por isso o
// corpo abaixo aparece DUAS VEZES (uma no cron, uma na rota), idêntico, sem dependência de
// símbolo externo. asaas_boleto_mensal_exec.js foi APAGADO (núcleo duplicado podia divergir).
// O rate limit da rota usa globalThis dentro do próprio callback (inicializado lá), padrão 0.0.466.
//
// O texto da trilha diferencia origem do run: cron → "Run do cron asaas_boleto_mensal: ...";
// rota manual → "Run manual (POST /backend/v1/asaas/boleto-mensal): ...". O filtro de
// idempotência é o mesmo para ambas as entradas: asaas_payment_id vazio.
//
// 0.0.470: TRAVA anti-paralelismo em app_counters (chave 'asaas_boleto_run_lock', campo
// valor = epoch ms do início do run). ANTES de iniciar o núcleo — cron E rota manual —
// tenta adquirir a trava: se existir trava com MENOS DE 30 MIN, recusa com a mensagem
// "Já existe execução em andamento (iniciada HH:MM). Aguarde."; se a trava tem 30 min ou
// mais (run morto/crashado), assume-a (stale lock). A trava é LIBERADA ao final do run
// (sucesso OU erro) via try/finally. As duas funções de trava são 100% inline em CADA
// callback (padrão 0.0.469 — nada de símbolo externo). A aquisição é atômica o bastante:
// gravação em app_counters com índice único em 'chave' (idx_app_counters_chave) — em
// colisão de corrida, o perdedor relê e reavalia. Blindagem 0.0.425, resumo e trilha
// permanecem INTACTOS.
//
// Constantes da trava: CHAVE_LOCK='asaas_boleto_run_lock', TTL=30*60*1000 ms.

// ---- Cron mensal: dia 1º às 09:20 UTC (unchanged de 0.0.399) ----
cronAdd('asaas_boleto_mensal', '20 9 1 * *', () => {
  const TAG = '[Asaas Boleto Mensal]'
  try {
    // ===== NÚCLEO INLINE (cópia idêntica da rota manual — nada vem de fora do callback) =====
    function executarRunBoletoMensal(origem, competenciaYm, TAG) {
      TAG = TAG || '[Asaas Boleto Mensal]'

      // ---- Helpers de vínculo local (autocontidos no núcleo) ----
      // Salva o vínculo no payment local; retorna false se o save falhar.
      function salvarPaymentLocal(rec, asaasPaymentId, asaasCustomerId, mesFormatado, dueDateStr) {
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

      // Vincula o payment local a uma cobrança Asaas EXISTENTE (sem POST).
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
            TAG +
              ' Falha ao vincular payment local ' +
              rec.id +
              ' à cobrança ' +
              asaasPaymentId +
              ':',
            errVinc,
          )
          errosDetalhe.push(
            rec.id + ': falha ao vincular cobrança existente ' + asaasPaymentId + ' — ' + errVinc,
          )
          return false
        }
      }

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
            total_esperado: 0,
            total_alvo: 0,
            total_final: -1,
            faltam: 0,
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

      // ---- errosDetalhe precisa existir ANTES de qualquer helper usá-lo ----
      var errosDetalhe = []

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
          total_esperado: 0,
          total_alvo: 0,
          total_final: -1,
          faltam: 0,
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
      var customerCache = {}

      // 0.0.466 — PAGANTES ESPERADOS da competência ("verificar quantos pagantes por boleto"):
      // TODAS as mensalidades pendentes de boleto da competência, com ou sem vínculo Asaas.
      // `baseJaVinculadas` = as que JÁ tinham asaas_payment_id no início do run (ex.:
      // pagamento antecipado via conciliação, caso Roseli) — elas não entram no loop, mas
      // contam no total final. Para 2027-01 o esperado é ~276.
      var totalEsperado = 0
      var baseJaVinculadas = 0
      var todosPendentes = []
      try {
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
          if (todosPendentes[t].getString('asaas_payment_id')) baseJaVinculadas++
        }
      } catch (cntErr) {
        console.warn(TAG + ' Falha ao contar pagantes esperados da competência:', cntErr)
        totalEsperado = pagamentos.length // fallback conservador (só os sem vínculo)
      }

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
          return true // erro de rede: prudência, não cancela
        }
        return true // resposta inesperada: prudência, não cancela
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
          console.log(
            TAG + ' duplicado cancelado no Asaas: ' + asaasPayId + ' (' + memberNome + ')',
          )
        }
        return ok
      }

      var paymentLocalId = ''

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

        // ===== BLINDAGEM: consultar PENDENTES iguais ANTES do POST =====
        var pendentes = buscarPendentesIguais(asaasCustomerId)
        if (pendentes === null) {
          // Falha na consulta: fail-closed (não cria boleto — evita duplicar em caso de corrida)
          erros++
          continue
        }
        if (pendentes.length > 0) {
          // Já existe cobrança pendente igual no Asaas → NÃO cria; vincula a mais recente.
          // (mais recente = primeira posição da listagem, que o Asaas traz decrescente)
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
          // Cancela as demais pendentes iguais (caso 2+) com proteção absoluta.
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

        // ===== POST sucedeu → salvar IMEDIATAMENTE; se o save falhar, registrar p/ recuperação =====
        if (
          salvarPaymentLocal(paymentRec, asaasPaymentId, asaasCustomerId, mesFormatado, dueDateStr)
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
      var totalFinal = -1
      var faltantes = []
      var qtdFaltam = 0
      try {
        // Faltantes calculados a partir da lista de abertura do run (todosPendentes − os
        // que ficaram com vínculo ao fim), com nome + controle:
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

    // ===== TRAVA anti-paralelismo (0.0.470) — 100% inline neste callback =====
    const LOCK_KEY = 'asaas_boleto_run_lock'
    const LOCK_TTL_MS = 30 * 60 * 1000 // 30 minutos

    function horasMinutosStr(epochMs) {
      var d = new Date(epochMs)
      function pad(n) {
        return String(n).padStart(2, '0')
      }
      return pad(d.getHours()) + ':' + pad(d.getMinutes())
    }

    // Tenta adquirir a trava. Retorna { ok: true } ou { ok: false, msg: '...' }.
    function adquirirTravaBoleto() {
      var agoraMs = Date.now()
      var rec = null
      try {
        rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
          chave: LOCK_KEY,
        })
      } catch (_) {
        rec = null
      }
      if (rec && rec.id) {
        var inicioMs = rec.getInt('valor') || 0
        if (agoraMs - inicioMs < LOCK_TTL_MS && inicioMs > 0) {
          return {
            ok: false,
            msg:
              'Já existe execução em andamento (iniciada ' +
              horasMinutosStr(inicioMs) +
              '). Aguarde.',
          }
        }
        // Trava expirada (run morto/crashado) → assume.
        rec.set('valor', agoraMs)
        try {
          $app.save(rec)
          return { ok: true }
        } catch (errUpd) {
          return {
            ok: false,
            msg:
              'Já existe execução em andamento (iniciada ' +
              horasMinutosStr(inicioMs) +
              '). Aguarde.',
          }
        }
      }
      // Sem trava: cria (índice único em 'chave' evita duas crias em corrida).
      try {
        var col = $app.findCollectionByNameOrId('app_counters')
        var novo = new Record(col)
        novo.set('chave', LOCK_KEY)
        novo.set('valor', agoraMs)
        $app.save(novo)
        return { ok: true }
      } catch (errCreate) {
        // Colisão de corrida: relê e reavalia.
        try {
          rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
            chave: LOCK_KEY,
          })
        } catch (_e2) {
          rec = null
        }
        if (rec && rec.id) {
          var inicioMs2 = rec.getInt('valor') || 0
          if (agoraMs - inicioMs2 < LOCK_TTL_MS && inicioMs2 > 0) {
            return {
              ok: false,
              msg:
                'Já existe execução em andamento (iniciada ' +
                horasMinutosStr(inicioMs2) +
                '). Aguarde.',
            }
          }
          rec.set('valor', agoraMs)
          try {
            $app.save(rec)
            return { ok: true }
          } catch (_) {
            return {
              ok: false,
              msg:
                'Já existe execução em andamento (iniciada ' +
                horasMinutosStr(inicioMs2) +
                '). Aguarde.',
            }
          }
        }
        return {
          ok: false,
          msg: 'Não foi possível registrar a trava de execução. Tente novamente.',
        }
      }
    }

    // Libera a trava ao final do run (sucesso ou erro). Best-effort: só loga falha.
    function liberarTravaBoleto() {
      try {
        var rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
          chave: LOCK_KEY,
        })
        if (rec && rec.id) $app.delete(rec)
      } catch (errDel) {
        console.warn(TAG + ' Falha ao liberar trava ' + LOCK_KEY + ':', errDel)
      }
    }

    // Run do cron: competência corrente em Brasília, sem override — com trava.
    var trav = adquirirTravaBoleto()
    if (!trav.ok) {
      console.warn(TAG + ' Run recusado: ' + trav.msg)
      return
    }
    try {
      executarRunBoletoMensal('cron', '', TAG)
    } finally {
      liberarTravaBoleto()
    }
  } catch (err) {
    console.error(TAG + ' Erro fatal no run do cron:', err)
  }
})

// ---- Rota de execução única manual — admin-only, idempotente ----
// POST /backend/v1/asaas/boleto-mensal
// body opcional: { competencia: 'YYYY-MM' } (padrão: competência corrente em Brasília)
routerAdd('POST', '/backend/v1/asaas/boleto-mensal', (e) => {
  const TAG = '[Asaas Boleto Mensal Manual]'

  try {
    // Guarda admin refeita inline: helper de outro arquivo de hook (seguranca.js)
    // não é visível dentro deste callback no pool de VM do JSVM.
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

    // Rate limit simples em memória por usuário: 3 execuções a cada 10 minutos
    // (globalThis inicializado e consumido DENTRO do callback — padrão 0.0.466).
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

    // ===== TRAVA anti-paralelismo (0.0.470) — 100% inline neste callback =====
    const LOCK_KEY = 'asaas_boleto_run_lock'
    const LOCK_TTL_MS = 30 * 60 * 1000 // 30 minutos

    function horasMinutosStr(epochMs) {
      var d = new Date(epochMs)
      function pad(n) {
        return String(n).padStart(2, '0')
      }
      return pad(d.getHours()) + ':' + pad(d.getMinutes())
    }

    // Tenta adquirir a trava. Retorna { ok: true } ou { ok: false, msg: '...' }.
    function adquirirTravaBoleto() {
      var agoraMs = Date.now()
      var rec = null
      try {
        rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
          chave: LOCK_KEY,
        })
      } catch (_) {
        rec = null
      }
      if (rec && rec.id) {
        var inicioMs = rec.getInt('valor') || 0
        if (agoraMs - inicioMs < LOCK_TTL_MS && inicioMs > 0) {
          return {
            ok: false,
            msg:
              'Já existe execução em andamento (iniciada ' +
              horasMinutosStr(inicioMs) +
              '). Aguarde.',
          }
        }
        // Trava expirada (run morto/crashado) → assume.
        rec.set('valor', agoraMs)
        try {
          $app.save(rec)
          return { ok: true }
        } catch (errUpd) {
          return {
            ok: false,
            msg:
              'Já existe execução em andamento (iniciada ' +
              horasMinutosStr(inicioMs) +
              '). Aguarde.',
          }
        }
      }
      // Sem trava: cria (índice único em 'chave' evita duas crias em corrida).
      try {
        var col = $app.findCollectionByNameOrId('app_counters')
        var novo = new Record(col)
        novo.set('chave', LOCK_KEY)
        novo.set('valor', agoraMs)
        $app.save(novo)
        return { ok: true }
      } catch (errCreate) {
        // Colisão de corrida: relê e reavalia.
        try {
          rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
            chave: LOCK_KEY,
          })
        } catch (_e2) {
          rec = null
        }
        if (rec && rec.id) {
          var inicioMs2 = rec.getInt('valor') || 0
          if (agoraMs - inicioMs2 < LOCK_TTL_MS && inicioMs2 > 0) {
            return {
              ok: false,
              msg:
                'Já existe execução em andamento (iniciada ' +
                horasMinutosStr(inicioMs2) +
                '). Aguarde.',
            }
          }
          rec.set('valor', agoraMs)
          try {
            $app.save(rec)
            return { ok: true }
          } catch (_) {
            return {
              ok: false,
              msg:
                'Já existe execução em andamento (iniciada ' +
                horasMinutosStr(inicioMs2) +
                '). Aguarde.',
            }
          }
        }
        return {
          ok: false,
          msg: 'Não foi possível registrar a trava de execução. Tente novamente.',
        }
      }
    }

    // Libera a trava ao final do run (sucesso ou erro). Best-effort: só loga falha.
    function liberarTravaBoleto() {
      try {
        var rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
          chave: LOCK_KEY,
        })
        if (rec && rec.id) $app.delete(rec)
      } catch (errDel) {
        console.warn(TAG + ' Falha ao liberar trava ' + LOCK_KEY + ':', errDel)
      }
    }

    // Recusa com a trava ativa: HTTP 409 (conflict) com a mensagem pedida.
    var trav = adquirirTravaBoleto()
    if (!trav.ok) {
      console.warn(TAG + ' Run manual recusado: ' + trav.msg)
      return e.json(409, { success: false, error: trav.msg })
    }

    // ===== NÚCLEO INLINE (cópia idêntica do cron — nada vem de fora do callback) =====
    function executarRunBoletoMensal(origem, competenciaYm, TAG) {
      TAG = TAG || '[Asaas Boleto Mensal]'

      // ---- Helpers de vínculo local (autocontidos no núcleo) ----
      // Salva o vínculo no payment local; retorna false se o save falhar.
      function salvarPaymentLocal(rec, asaasPaymentId, asaasCustomerId, mesFormatado, dueDateStr) {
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

      // Vincula o payment local a uma cobrança Asaas EXISTENTE (sem POST).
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
            TAG +
              ' Falha ao vincular payment local ' +
              rec.id +
              ' à cobrança ' +
              asaasPaymentId +
              ':',
            errVinc,
          )
          errosDetalhe.push(
            rec.id + ': falha ao vincular cobrança existente ' + asaasPaymentId + ' — ' + errVinc,
          )
          return false
        }
      }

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
            total_esperado: 0,
            total_alvo: 0,
            total_final: -1,
            faltam: 0,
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

      // ---- errosDetalhe precisa existir ANTES de qualquer helper usá-lo ----
      var errosDetalhe = []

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
          total_esperado: 0,
          total_alvo: 0,
          total_final: -1,
          faltam: 0,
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
      var customerCache = {}

      // 0.0.466 — PAGANTES ESPERADOS da competência ("verificar quantos pagantes por boleto"):
      // TODAS as mensalidades pendentes de boleto da competência, com ou sem vínculo Asaas.
      // `baseJaVinculadas` = as que JÁ tinham asaas_payment_id no início do run (ex.:
      // pagamento antecipado via conciliação, caso Roseli) — elas não entram no loop, mas
      // contam no total final. Para 2027-01 o esperado é ~276.
      var totalEsperado = 0
      var baseJaVinculadas = 0
      var todosPendentes = []
      try {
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
          if (todosPendentes[t].getString('asaas_payment_id')) baseJaVinculadas++
        }
      } catch (cntErr) {
        console.warn(TAG + ' Falha ao contar pagantes esperados da competência:', cntErr)
        totalEsperado = pagamentos.length // fallback conservador (só os sem vínculo)
      }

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
          return true // erro de rede: prudência, não cancela
        }
        return true // resposta inesperada: prudência, não cancela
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
          console.log(
            TAG + ' duplicado cancelado no Asaas: ' + asaasPayId + ' (' + memberNome + ')',
          )
        }
        return ok
      }

      var paymentLocalId = ''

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

        // ===== BLINDAGEM: consultar PENDENTES iguais ANTES do POST =====
        var pendentes = buscarPendentesIguais(asaasCustomerId)
        if (pendentes === null) {
          // Falha na consulta: fail-closed (não cria boleto — evita duplicar em caso de corrida)
          erros++
          continue
        }
        if (pendentes.length > 0) {
          // Já existe cobrança pendente igual no Asaas → NÃO cria; vincula a mais recente.
          // (mais recente = primeira posição da listagem, que o Asaas traz decrescente)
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
          // Cancela as demais pendentes iguais (caso 2+) com proteção absoluta.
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

        // ===== POST sucedeu → salvar IMEDIATAMENTE; se o save falhar, registrar p/ recuperação =====
        if (
          salvarPaymentLocal(paymentRec, asaasPaymentId, asaasCustomerId, mesFormatado, dueDateStr)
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
      var totalFinal = -1
      var faltantes = []
      var qtdFaltam = 0
      try {
        // Faltantes calculados a partir da lista de abertura do run (todosPendentes − os
        // que ficaram com vínculo ao fim), com nome + controle:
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

    // 0.0.470: núcleo resolvido INLINE (definido acima, dentro deste callback) e envolto
    // em try/finally para LIBERAR a trava ao final do run — sucesso OU erro.
    try {
      const resumo = executarRunBoletoMensal('manual', competencia, TAG)

      if (resumo.fatal) {
        return e.json(500, { success: false, error: resumo.fatal, resumo: resumo })
      }

      return e.json(200, { success: true, resumo: resumo })
    } finally {
      liberarTravaBoleto()
    }
  } catch (err) {
    console.error(TAG + ' Erro fatal na rota manual:', err)
    liberarTravaBoleto()
    return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
  }
})

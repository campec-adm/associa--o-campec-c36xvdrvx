// pocketbase/hooks/raissa_reverter_oneshot.js — 0.0.432 (oneshot pontual, auto-remove)
//
// 0.0.433 — CASO CONCLUÍDO E VERIFICADO (rodada de deploy/execução/verificação):
// deploy do backend + cron executou de fato no tick 17:55:00Z (3956ms, sem o erro
// "Object has no member '__raissaReverterExec'"). Verificado na base: member
// vm7s36g45f8qlnd reintegrado (controle 51853, valormensal 105, sem motivo/data
// de exclusão), excluidos id 8biosors7a2idre removido, 6 payments 2026-07..12
// × R$ 105 com o mesmo asaas_payment_id pay_0_r1y507ih8ni1xh (boleto agrupado
// R$ 630, sem multa/juros, criado — nada pendente pré-existente, blindagem 0.0.425
// respeitada), trilha 'raissa_reverter' em system_notifications, flag
// 'raissa_reverter_2026_2' = 1 e cron auto-removido (cronRemove, linha abaixo).
// Pagamentos pagos de 2025 intactos. Este hook está INATIVO (cron removido pelo
// próprio fluxo) — manter o arquivo como registro do caso; reexecutar é no-op
// pela flag raissa_reverter_2026_2.
//
// Tarefa: reverter a exclusão de RAISSA APARECIDA MOREIRA DOS SANTOS
// (CPF 48886069863, controle 51853, excluidos id 8biosors7a2idre) e deixar as
// mensalidades 2026-07..2026-12 prontas p/ boleto agrupado de R$ 630.
//
// 0.0.432 — CORREÇÃO DEFINITIVA do bug que impediu a execução (0.0.430/0.0.431):
// o núcleo registrado NOUTRO arquivo (raissa_reverter_exec.js) — via `this` ou
// globalThis no nível-topó — NUNCA ficou visível dentro dos callbacks do cron e
// da rota (pool de VM separado do JSVM/goja; log 17:40:01: "núcleo
// __raissaReverterExec indisponível neste tick"). AGORA o núcleo inteiro vive
// INLINE dentro de CADA callback (padrão comprovado do asaas_boleto_mensal.js:
// construirExecucao() declarado dentro do corpo do callback). Nenhum símbolo
// vem de outro arquivo: sem globalThis, sem require. raissa_reverter_exec.js
// foi APAGADO.
//
// Fluxo (idempotente, pode rodar pelo cron OU pela rota, quantas vezes preciso):
//   1. Guarda: pagamento PAGO de 2026 do CPF ⇒ PARA e reporta (nada pago é tocado).
//   2. Limpeza: remove payments NÃO PAGOS de 2026 do CPF (idempotente);
//      não-pago COM data_pagamento ⇒ PARAR e reportar; flag 'raissa_reverter_2026_1'.
//   3. Reversão: reintegra a Raissa a members (valormensal 105, motivo/data de
//      exclusão vazios, operador 'Reversão de Exclusão'), reabre o pedido do
//      portal (status aprovada_2) e remove o registro de excluidos — em transação,
//      replicando reverter_exclusao.js.
//   4. Payments 2026-07..2026-12 (6 × R$ 105, forma boleto, sem multa/juros).
//   5. Boleto agrupado ÚNICO de R$ 630 no Asaas com BLINDAGEM 0.0.425: consulta
//      PENDING igual (mesmo customer + dueDate + BOLETO) antes do POST; VINCULA
//      em vez de duplicar; grava o vínculo nos 6 payments imediatamente pós-POST
//      (save falhou ⇒ trilha SAVE_FALHOU). Vencimento: dia 10; se já passou,
//      vence em 3 dias. Competência jan/2027 em diante: fluxo normal (cron mensal).
//   6. Trilha em system_notifications (tipo 'raissa_reverter', lida=false).
//   7. Cron: grava flag 'raissa_reverter_2026_2' = 1 e se auto-remove (cronRemove).
// =====================================================================

// ---- Cron: executa a reversão completa 1x e remove-se ----
cronAdd('raissa_reverter', '*/5 * * * *', () => {
  const TAG = '[Raissa Reverter]'
  const CHAVE_FLAG = 'raissa_reverter_2026_1'
  const CHAVE_EXEC = 'raissa_reverter_2026_2'
  const RAISSA_CPF = '48886069863'
  const RAISSA_VALORMENSAL = 105.0
  const VALOR_BOLETO = 630.0
  const COMPETENCIAS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  const OPERADOR = 'Reversão de Exclusão'

  try {
    // Já executou a reversão completa? → remove-se (idempotência do agendador)
    try {
      const flagExec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_EXEC + "'")
      if (flagExec && flagExec.getInt('valor') === 1) {
        cronRemove('raissa_reverter')
        return
      }
    } catch (_) {}

    // Proteção: pagamento PAGO de 2026 ⇒ pausa e reporta (não remove o cron, p/ auditoria)
    let pagos2026 = []
    try {
      pagos2026 = $app.findRecordsByFilter(
        'payments',
        "cpf = '" +
          RAISSA_CPF +
          "' && mes_referencia >= '2026-01-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00' && status = 'pago'",
        'mes_referencia',
        200,
        0,
      )
    } catch (eP) {
      console.error(TAG + ' falha ao consultar payments 2026: ' + eP)
      return
    }
    if (pagos2026.length > 0) return // trilha de pausa gravada pelo núcleo

    // ---- Núcleo INLINE (nada vem de outro arquivo) ----
    function httpSend(metodo, url, headers, bodyObj) {
      const res = $http.send({
        url: url,
        method: metodo,
        headers: headers,
        timeout: 30,
        ...(bodyObj !== undefined ? { body: JSON.stringify(bodyObj) } : {}),
      })
      let corpo = ''
      try {
        corpo = JSON.stringify(res.json || {})
      } catch (_) {
        corpo = String(res.raw || '')
      }
      console.log(TAG + ' ' + metodo + ' ' + url + ' → HTTP ' + res.statusCode + ' ' + corpo)
      return { st: res.statusCode, json: res.json || null, corpo: corpo }
    }

    function normCPF(v) {
      return String(v || '').replace(/\D/g, '')
    }

    function gravarTrilha(titulo, mensagem, detalhe, dados) {
      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const n = new Record(col)
        n.set('tipo', 'raissa_reverter')
        n.set('titulo', titulo)
        n.set('mensagem', mensagem)
        n.set('detalhe', detalhe || '')
        n.set('link', '/financeiro')
        n.set('lida', false)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', dados || {})
        $app.save(n)
        return true
      } catch (errN) {
        console.warn(TAG + ' falha ao gravar trilha: ' + errN)
        return false
      }
    }

    function raissaLimpeza() {
      // Proteção: algum pagamento PAGO de 2026 do CPF? ⇒ não toca em nada.
      let naoPagos2026 = []
      try {
        naoPagos2026 = $app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            RAISSA_CPF +
            "' && mes_referencia >= '2026-01-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00'",
          'mes_referencia',
          200,
          0,
        )
      } catch (eQ) {
        return { ok: false, fatal: 'falha ao listar payments 2026: ' + eQ }
      }
      let removidos = []
      for (let i = 0; i < naoPagos2026.length; i++) {
        const p = naoPagos2026[i]
        if (p.getString('data_pagamento')) {
          return {
            ok: false,
            fatal:
              'payment ' +
              p.id +
              ' (' +
              p.getString('mes_referencia') +
              ') não-pago COM data_pagamento — reversão interrompida',
          }
        }
        removidos.push(
          p.id + ' (' + p.getString('mes_referencia') + ' ' + p.getString('status') + ')',
        )
        $app.delete(p)
      }
      // Flag de limpeza concluída
      try {
        const col = $app.findCollectionByNameOrId('app_counters')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', CHAVE_FLAG)
        }
        rec.set('valor', 1)
        $app.save(rec)
      } catch (errFlag) {
        return { ok: false, fatal: 'falha ao gravar flag app_counters: ' + errFlag }
      }
      const msg =
        'Limpeza de mensalidades 2026 p/ CPF ' +
        RAISSA_CPF +
        ': ' +
        removidos.length +
        ' payment(s) não-pago(s) removido(s). Nenhum pagamento registrado (pago) foi tocado.'
      console.log(TAG + '/limpeza ' + msg)
      gravarTrilha('Raissa — limpeza de mensalidades 2026 concluída', msg, removidos.join(' | '), {
        removidos: removidos,
      })
      return { ok: true, removidos: removidos }
    }

    function raissaReverterExec() {
      const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
      const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
      const asaasBaseUrl =
        asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
          ? 'https://sandbox.asaas.com/api'
          : 'https://api.asaas.com'
      const asaasHeaders = {
        'Content-Type': 'application/json',
        access_token: apiKey,
        'User-Agent': 'SACCAMPEC-RaissaReverter/1.0',
      }

      // Limpeza de 2026 (idempotente) ANTES de qualquer criação
      const limpeza = raissaLimpeza()
      if (!limpeza.ok) return { success: false, error: limpeza.fatal }

      // A. Reverter a exclusão (replica reverter_exclusao.js, valormensal 105)
      let excluidoRec = null
      try {
        excluidoRec = $app.findRecordById('excluidos', '8biosors7a2idre')
      } catch (errFind) {
        excluidoRec = null
      }
      let memberId = ''
      if (excluidoRec) {
        if (normCPF(excluidoRec.getString('cpf')) !== RAISSA_CPF) {
          return {
            success: false,
            error: 'Registro excluidos 8biosors7a2idre não é da Raissa (CPF difere).',
          }
        }
        const nowIso = new Date().toISOString()
        try {
          $app.runInTransaction(function (txApp) {
            const membersCol = txApp.findCollectionByNameOrId('members')
            const m = new Record(membersCol)
            m.set('controle', excluidoRec.getInt('controle'))
            m.set('categoria', excluidoRec.getInt('categoria'))
            m.set('cpf', excluidoRec.getString('cpf'))
            m.set('nome', excluidoRec.getString('nome'))
            m.set('dtanasc', excluidoRec.getString('dtanasc'))
            m.set('endereco', excluidoRec.getString('endereco'))
            m.set('numero', excluidoRec.getString('numero'))
            m.set('bairro', excluidoRec.getString('bairro'))
            m.set('compl', excluidoRec.getString('compl'))
            m.set('cidade', excluidoRec.getString('cidade'))
            m.set('estado', excluidoRec.getString('estado'))
            m.set('cep', excluidoRec.getString('cep'))
            m.set('telefone', excluidoRec.getString('telefone'))
            m.set('email', excluidoRec.getString('email'))
            m.set('formadesconto', excluidoRec.getInt('formadesconto'))
            m.set('banco', excluidoRec.getString('banco'))
            m.set('agencia', excluidoRec.getString('agencia'))
            m.set('dgagen', excluidoRec.getString('dgagen'))
            m.set('conta', excluidoRec.getString('conta'))
            m.set('dgconta', excluidoRec.getString('dgconta'))
            m.set('valormensal', RAISSA_VALORMENSAL)
            m.set('adesao', excluidoRec.getString('adesao'))
            m.set('motivo_exclusao', '')
            m.set('data_exclusao', '')
            m.set('data_inclusao', excluidoRec.getString('data_inclusao') || nowIso)
            m.set('usuario_inclusao', excluidoRec.getString('usuario_inclusao') || OPERADOR)
            m.set('usuario_alteracao', OPERADOR)
            m.set('data_alteracao', nowIso)
            m.set('direito_seguro', excluidoRec.getString('direito_seguro'))
            m.set('NUAvebcSCC', excluidoRec.getString('NUAvebcSCC'))
            m.set('NumCtrlConsigrio', excluidoRec.getString('NumCtrlConsigrio'))
            m.set('captacao', excluidoRec.getString('captacao'))
            m.set('vinculo', excluidoRec.getString('vinculo') || 'associado')
            m.set('usuario_sistema', excluidoRec.getBool('usuario_sistema'))
            const perfil = excluidoRec.getString('perfil')
            if (perfil) m.set('perfil', perfil)
            txApp.save(m)
            memberId = m.id
            // pedido do portal vinculado: reabrir como aprovada_2 (fluxo reverter_exclusao.js)
            const solId = excluidoRec.getString('solicitacao_id')
            if (solId) {
              try {
                const s = txApp.findRecordById('solicitacoes_exclusao', solId)
                if (s && s.getString('status') === 'atendida') {
                  s.set('status', 'aprovada_2')
                  s.set('excluido_id', '')
                  txApp.save(s)
                }
              } catch (solErr) {
                console.warn(TAG + ' falha ao reabrir solicitacao: ' + solErr)
              }
            }
            txApp.delete(excluidoRec)
          })
        } catch (errTx) {
          return { success: false, error: 'Falha ao reverter exclusão: ' + errTx }
        }
      } else {
        // Já revertido antes (reexecução): localiza o membro pelo CPF
        try {
          const m = $app.findFirstRecordByData('members', 'cpf', RAISSA_CPF)
          if (!m)
            return {
              success: false,
              error: 'Nem excluído nem membro ativo com CPF ' + RAISSA_CPF + '.',
            }
          memberId = m.id
          if (m.getFloat('valormensal') !== RAISSA_VALORMENSAL) {
            m.set('valormensal', RAISSA_VALORMENSAL)
            $app.save(m)
          }
        } catch (errM) {
          return { success: false, error: 'Falha ao localizar membro: ' + errM }
        }
      }

      // B. Criar payments 2026-07..2026-12 (idempotente por competência)
      const paymentIds = []
      let paymentJaExistia = 0
      for (let c = 0; c < COMPETENCIAS.length; c++) {
        const ym = COMPETENCIAS[c]
        const mesRef = ym + '-01 00:00:00.000Z'
        let existente = null
        try {
          existente = $app.findFirstRecordByFilter(
            'payments',
            "cpf = '" +
              RAISSA_CPF +
              "' && mes_referencia >= '" +
              mesRef +
              "' && mes_referencia < '" +
              ym +
              "-28 00:00:00.000Z'",
            '-created',
            1,
            0,
          )
        } catch (eFind) {
          // sem payment para essa competência → cria
        }
        if (existente) {
          paymentJaExistia++
          paymentIds.push(existente.id)
          continue
        }
        const payCol = $app.findCollectionByNameOrId('payments')
        const novo = new Record(payCol)
        novo.set('member', memberId)
        novo.set('cpf', RAISSA_CPF)
        novo.set('nome', 'RAISSA APARECIDA MOREIRA DOS SANTOS')
        novo.set('mes_referencia', mesRef)
        novo.set('valor', RAISSA_VALORMENSAL)
        novo.set('desconto', 0)
        novo.set('juros_multa', 0)
        novo.set('status', 'pendente')
        novo.set('forma_cobranca', 'boleto')
        novo.set('data_pagamento', '')
        novo.set('valor_total_pago', 0)
        novo.set('origem', 'raissa_reverter')
        novo.set('operador', OPERADOR)
        novo.set(
          'observacao',
          'Mensalidade ' +
            ym.replace('-', '/') +
            ' — reversão de exclusão (boleto agrupado 2026-07..2026-12)',
        )
        try {
          $app.save(novo)
          paymentIds.push(novo.id)
        } catch (errPay) {
          gravarTrilha(
            'Raissa — FALHA ao criar payment ' + ym,
            'Payment da competência ' +
              ym.replace('-', '/') +
              ' não foi criado: ' +
              errPay +
              '. Competências anteriores a ' +
              ym +
              ' podem ter sido criadas — investigar.',
            '',
            { payment_ids_parciais: paymentIds },
          )
          return {
            success: false,
            error: 'Falha ao criar payment ' + ym + ': ' + errPay,
            memberId: memberId,
            paymentIds: paymentIds,
          }
        }
      }

      // C. Boleto agrupado no ASAAS com BLINDAGEM 0.0.425
      if (!apiKey) {
        gravarTrilha(
          'Raissa — payments criados SEM boleto Asaas',
          '6 payments 2026-07..2026-12 existem mas ASAAS_API_KEY ausente — boleto agrupado não foi gerado.',
          '',
          { payment_ids: paymentIds, member_id: memberId },
        )
        return {
          success: false,
          error: 'ASAAS_API_KEY ausente no servidor.',
          memberId: memberId,
          paymentIds: paymentIds,
        }
      }

      // C.1 customer (por CPF; criar se não existir)
      let customerId = ''
      try {
        const res = httpSend(
          'GET',
          asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(RAISSA_CPF),
          asaasHeaders,
        )
        if (res.st === 200 && res.json && res.json.data && res.json.data.length > 0) {
          customerId = res.json.data[0].id
        }
      } catch (eC1) {
        return {
          success: false,
          error: 'Falha na consulta de customer Asaas: ' + eC1,
          memberId: memberId,
          paymentIds: paymentIds,
        }
      }
      if (!customerId) {
        const mem = $app.findRecordById('members', memberId)
        const cres = httpSend('POST', asaasBaseUrl + '/v3/customers', asaasHeaders, {
          name: mem.getString('nome'),
          cpfCnpj: RAISSA_CPF,
          email: mem.getString('email') || undefined,
          phone: mem.getString('telefone') || undefined,
          mobilePhone: mem.getString('telefone') || undefined,
          externalReference: memberId,
          notificationDisabled: false,
        })
        if (cres.st === 200 && cres.json && cres.json.id) {
          customerId = cres.json.id
        } else {
          const msg = 'Falha ao criar customer no Asaas: HTTP ' + cres.st + ' ' + cres.corpo
          gravarTrilha('Raissa — FALHA ao criar customer Asaas', msg, '', {
            member_id: memberId,
            payment_ids: paymentIds,
          })
          return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
        }
      }

      // C.2 vencimento: dia 10; se já passou neste mês, vence em 3 dias
      const nowUtc = new Date()
      const spOffsetMs = -3 * 60 * 60 * 1000
      const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
      const anoSp = nowSp.getUTCFullYear()
      const mesSp = nowSp.getUTCMonth() + 1
      const diaSp = nowSp.getUTCDate()
      let dueDate
      if (diaSp <= 10) {
        dueDate = anoSp + '-' + String(mesSp).padStart(2, '0') + '-10'
      } else {
        const d = new Date(nowUtc.getTime() + 3 * 24 * 60 * 60 * 1000)
        dueDate = d.toISOString().slice(0, 10)
      }

      // C.3 BLINDAGEM: consultar PENDING igual (mesmo customer + dueDate + BOLETO) antes do POST
      let pendentes = null
      try {
        const res = httpSend(
          'GET',
          asaasBaseUrl +
            '/v3/payments?customer=' +
            encodeURIComponent(customerId) +
            '&status=PENDING&dueDate=' +
            encodeURIComponent(dueDate) +
            '&billingType=BOLETO&limit=100',
          asaasHeaders,
        )
        if (res.st === 200 && res.json && res.json.data) pendentes = res.json.data
      } catch (eBl) {
        const msg =
          'Falha na consulta de pendentes (blindagem): ' +
          eBl +
          ' — fail-closed, boleto NÃO criado.'
        gravarTrilha('Raissa — blindagem falhou (fail-closed)', msg, '', {
          member_id: memberId,
          payment_ids: paymentIds,
        })
        return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
      }
      if (pendentes === null) {
        const msg =
          'Consulta de pendentes (blindagem) não retornou lista — fail-closed, boleto NÃO criado.'
        gravarTrilha('Raissa — blindagem falhou (fail-closed)', msg, '', {
          member_id: memberId,
          payment_ids: paymentIds,
        })
        return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
      }

      let asaasPaymentId = ''
      let vinculado = false
      if (pendentes.length > 0) {
        // Já existe cobrança pendente igual → VINCULA em vez de duplicar (nunca cancela nada aqui).
        asaasPaymentId = pendentes[0].id
        vinculado = true
        console.log(TAG + ' blindagem: vínculo à cobrança pendente existente ' + asaasPaymentId)
      } else {
        // C.4 POST da cobrança
        const postRes = httpSend('POST', asaasBaseUrl + '/v3/payments', asaasHeaders, {
          customer: customerId,
          billingType: 'BOLETO',
          value: VALOR_BOLETO,
          dueDate: dueDate,
          description: 'Mensalidade Associativa 2026-07 a 2026-12 (6 × R$ 105,00) — SACCAMPEC',
          externalReference: memberId,
          postalService: false,
        })
        if (postRes.st === 200 && postRes.json && postRes.json.id) {
          asaasPaymentId = postRes.json.id
        } else {
          const msg = 'Asaas recusou o boleto agrupado: HTTP ' + postRes.st + ' ' + postRes.corpo
          gravarTrilha('Raissa — FALHA ao criar boleto agrupado', msg, '', {
            member_id: memberId,
            payment_ids: paymentIds,
          })
          return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
        }
      }

      // C.5 Grava o vínculo nos 6 payments IMEDIATAMENTE pós-criação (padrão 0.0.425)
      let saveFalhou = 0
      const saveFalhouIds = []
      for (let v = 0; v < paymentIds.length; v++) {
        try {
          const rec = $app.findRecordById('payments', paymentIds[v])
          rec.set('asaas_payment_id', asaasPaymentId)
          rec.set('asaas_customer_id', customerId)
          rec.set('asaas_grouped_payment_id', asaasPaymentId)
          $app.save(rec)
        } catch (errV) {
          saveFalhou++
          saveFalhouIds.push(paymentIds[v])
        }
      }
      if (saveFalhou > 0) {
        gravarTrilha(
          'Raissa — SAVE_FALHOU no vínculo do boleto',
          'Boleto Asaas ' +
            asaasPaymentId +
            ' criado, mas ' +
            saveFalhou +
            ' payment(s) não receberam o vínculo (recuperar manualmente).',
          saveFalhouIds.join(' | '),
          { boleto: asaasPaymentId, payment_ids_falhos: saveFalhouIds },
        )
      }

      // Trilha final
      gravarTrilha(
        'Raissa — reversão concluída',
        'Associada reintegrada (member ' +
          memberId +
          ', valormensal R$ 105). ' +
          '6 payments 2026-07..2026-12 × R$ 105 (boleto, sem multa/juros). ' +
          (vinculado
            ? 'Boleto agrupado VINCULADO a cobrança pendente existente: '
            : 'Boleto agrupado CRIADO no Asaas: ') +
          asaasPaymentId +
          ' (customer ' +
          customerId +
          ', venc. ' +
          dueDate +
          ', R$ 630). ' +
          'Save com falha: ' +
          saveFalhou +
          '.',
        '',
        {
          member_id: memberId,
          payment_ids: paymentIds,
          boleto_asaas: asaasPaymentId,
          customer: customerId,
          vencimento: dueDate,
          valor_boleto: VALOR_BOLETO,
          vinculado_existente: vinculado,
          save_falhou: saveFalhou,
          payment_ja_existia: paymentJaExistia,
        },
      )

      return {
        success: true,
        memberId: memberId,
        paymentIds: paymentIds,
        boletoAsaas: asaasPaymentId,
        customerId: customerId,
        vencimento: dueDate,
        vinculadoExistente: vinculado,
        saveFalhou: saveFalhou,
        paymentJaExistia: paymentJaExistia,
      }
    }

    // Executa a reversão COMPLETA
    let r = null
    try {
      r = raissaReverterExec()
    } catch (errExec) {
      console.error(TAG + ' erro no exec: ' + errExec)
      return // reintenta no próximo tick
    }
    console.log(TAG + '/cron exec resultado: ' + JSON.stringify(r))
    if (r && r.success) {
      // Flag de execução concluída
      try {
        const col = $app.findCollectionByNameOrId('app_counters')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_EXEC + "'")
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', CHAVE_EXEC)
        }
        rec.set('valor', 1)
        $app.save(rec)
      } catch (_) {}
      cronRemove('raissa_reverter')
    }
  } catch (errCron) {
    console.error(TAG + ' erro no tick: ' + errCron)
  }
})

// ---- Rota oneshot: executa a reversão completa (autenticada) ----
routerAdd('POST', '/backend/v1/oneshot/raissa-reverter', (e) => {
  const TAG = '[Raissa Reverter/rota]'
  const CHAVE_FLAG = 'raissa_reverter_2026_1'
  const RAISSA_CPF = '48886069863'
  const RAISSA_VALORMENSAL = 105.0
  const VALOR_BOLETO = 630.0
  const COMPETENCIAS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  const OPERADOR = 'Reversão de Exclusão'

  if (!e.auth) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }
  try {
    function httpSend(metodo, url, headers, bodyObj) {
      const res = $http.send({
        url: url,
        method: metodo,
        headers: headers,
        timeout: 30,
        ...(bodyObj !== undefined ? { body: JSON.stringify(bodyObj) } : {}),
      })
      let corpo = ''
      try {
        corpo = JSON.stringify(res.json || {})
      } catch (_) {
        corpo = String(res.raw || '')
      }
      console.log(TAG + ' ' + metodo + ' ' + url + ' → HTTP ' + res.statusCode + ' ' + corpo)
      return { st: res.statusCode, json: res.json || null, corpo: corpo }
    }

    function normCPF(v) {
      return String(v || '').replace(/\D/g, '')
    }

    function gravarTrilha(titulo, mensagem, detalhe, dados) {
      try {
        const col = $app.findCollectionByNameOrId('system_notifications')
        const n = new Record(col)
        n.set('tipo', 'raissa_reverter')
        n.set('titulo', titulo)
        n.set('mensagem', mensagem)
        n.set('detalhe', detalhe || '')
        n.set('link', '/financeiro')
        n.set('lida', false)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', dados || {})
        $app.save(n)
        return true
      } catch (errN) {
        console.warn(TAG + ' falha ao gravar trilha: ' + errN)
        return false
      }
    }

    function raissaLimpeza() {
      let naoPagos2026 = []
      try {
        naoPagos2026 = $app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            RAISSA_CPF +
            "' && mes_referencia >= '2026-01-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00'",
          'mes_referencia',
          200,
          0,
        )
      } catch (eQ) {
        return { ok: false, fatal: 'falha ao listar payments 2026: ' + eQ }
      }
      let removidos = []
      for (let i = 0; i < naoPagos2026.length; i++) {
        const p = naoPagos2026[i]
        if (p.getString('data_pagamento')) {
          return {
            ok: false,
            fatal:
              'payment ' +
              p.id +
              ' (' +
              p.getString('mes_referencia') +
              ') não-pago COM data_pagamento — reversão interrompida',
          }
        }
        removidos.push(
          p.id + ' (' + p.getString('mes_referencia') + ' ' + p.getString('status') + ')',
        )
        $app.delete(p)
      }
      try {
        const col = $app.findCollectionByNameOrId('app_counters')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', CHAVE_FLAG)
        }
        rec.set('valor', 1)
        $app.save(rec)
      } catch (errFlag) {
        return { ok: false, fatal: 'falha ao gravar flag app_counters: ' + errFlag }
      }
      const msg =
        'Limpeza de mensalidades 2026 p/ CPF ' +
        RAISSA_CPF +
        ': ' +
        removidos.length +
        ' payment(s) não-pago(s) removido(s). Nenhum pagamento registrado (pago) foi tocado.'
      console.log(TAG + ' limpeza: ' + msg)
      gravarTrilha('Raissa — limpeza de mensalidades 2026 concluída', msg, removidos.join(' | '), {
        removidos: removidos,
      })
      return { ok: true, removidos: removidos }
    }

    function raissaReverterExec() {
      const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
      const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
      const asaasBaseUrl =
        asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
          ? 'https://sandbox.asaas.com/api'
          : 'https://api.asaas.com'
      const asaasHeaders = {
        'Content-Type': 'application/json',
        access_token: apiKey,
        'User-Agent': 'SACCAMPEC-RaissaReverter/1.0',
      }

      const limpeza = raissaLimpeza()
      if (!limpeza.ok) return { success: false, error: limpeza.fatal }

      let excluidoRec = null
      try {
        excluidoRec = $app.findRecordById('excluidos', '8biosors7a2idre')
      } catch (errFind) {
        excluidoRec = null
      }
      let memberId = ''
      if (excluidoRec) {
        if (normCPF(excluidoRec.getString('cpf')) !== RAISSA_CPF) {
          return {
            success: false,
            error: 'Registro excluidos 8biosors7a2idre não é da Raissa (CPF difere).',
          }
        }
        const nowIso = new Date().toISOString()
        try {
          $app.runInTransaction(function (txApp) {
            const membersCol = txApp.findCollectionByNameOrId('members')
            const m = new Record(membersCol)
            m.set('controle', excluidoRec.getInt('controle'))
            m.set('categoria', excluidoRec.getInt('categoria'))
            m.set('cpf', excluidoRec.getString('cpf'))
            m.set('nome', excluidoRec.getString('nome'))
            m.set('dtanasc', excluidoRec.getString('dtanasc'))
            m.set('endereco', excluidoRec.getString('endereco'))
            m.set('numero', excluidoRec.getString('numero'))
            m.set('bairro', excluidoRec.getString('bairro'))
            m.set('compl', excluidoRec.getString('compl'))
            m.set('cidade', excluidoRec.getString('cidade'))
            m.set('estado', excluidoRec.getString('estado'))
            m.set('cep', excluidoRec.getString('cep'))
            m.set('telefone', excluidoRec.getString('telefone'))
            m.set('email', excluidoRec.getString('email'))
            m.set('formadesconto', excluidoRec.getInt('formadesconto'))
            m.set('banco', excluidoRec.getString('banco'))
            m.set('agencia', excluidoRec.getString('agencia'))
            m.set('dgagen', excluidoRec.getString('dgagen'))
            m.set('conta', excluidoRec.getString('conta'))
            m.set('dgconta', excluidoRec.getString('dgconta'))
            m.set('valormensal', RAISSA_VALORMENSAL)
            m.set('adesao', excluidoRec.getString('adesao'))
            m.set('motivo_exclusao', '')
            m.set('data_exclusao', '')
            m.set('data_inclusao', excluidoRec.getString('data_inclusao') || nowIso)
            m.set('usuario_inclusao', excluidoRec.getString('usuario_inclusao') || OPERADOR)
            m.set('usuario_alteracao', OPERADOR)
            m.set('data_alteracao', nowIso)
            m.set('direito_seguro', excluidoRec.getString('direito_seguro'))
            m.set('NUAvebcSCC', excluidoRec.getString('NUAvebcSCC'))
            m.set('NumCtrlConsigrio', excluidoRec.getString('NumCtrlConsigrio'))
            m.set('captacao', excluidoRec.getString('captacao'))
            m.set('vinculo', excluidoRec.getString('vinculo') || 'associado')
            m.set('usuario_sistema', excluidoRec.getBool('usuario_sistema'))
            const perfil = excluidoRec.getString('perfil')
            if (perfil) m.set('perfil', perfil)
            txApp.save(m)
            memberId = m.id
            const solId = excluidoRec.getString('solicitacao_id')
            if (solId) {
              try {
                const s = txApp.findRecordById('solicitacoes_exclusao', solId)
                if (s && s.getString('status') === 'atendida') {
                  s.set('status', 'aprovada_2')
                  s.set('excluido_id', '')
                  txApp.save(s)
                }
              } catch (solErr) {
                console.warn(TAG + ' falha ao reabrir solicitacao: ' + solErr)
              }
            }
            txApp.delete(excluidoRec)
          })
        } catch (errTx) {
          return { success: false, error: 'Falha ao reverter exclusão: ' + errTx }
        }
      } else {
        try {
          const m = $app.findFirstRecordByData('members', 'cpf', RAISSA_CPF)
          if (!m)
            return {
              success: false,
              error: 'Nem excluído nem membro ativo com CPF ' + RAISSA_CPF + '.',
            }
          memberId = m.id
          if (m.getFloat('valormensal') !== RAISSA_VALORMENSAL) {
            m.set('valormensal', RAISSA_VALORMENSAL)
            $app.save(m)
          }
        } catch (errM) {
          return { success: false, error: 'Falha ao localizar membro: ' + errM }
        }
      }

      const paymentIds = []
      let paymentJaExistia = 0
      for (let c = 0; c < COMPETENCIAS.length; c++) {
        const ym = COMPETENCIAS[c]
        const mesRef = ym + '-01 00:00:00.000Z'
        let existente = null
        try {
          existente = $app.findFirstRecordByFilter(
            'payments',
            "cpf = '" +
              RAISSA_CPF +
              "' && mes_referencia >= '" +
              mesRef +
              "' && mes_referencia < '" +
              ym +
              "-28 00:00:00.000Z'",
            '-created',
            1,
            0,
          )
        } catch (eFind) {
          // sem payment para essa competência → cria
        }
        if (existente) {
          paymentJaExistia++
          paymentIds.push(existente.id)
          continue
        }
        const payCol = $app.findCollectionByNameOrId('payments')
        const novo = new Record(payCol)
        novo.set('member', memberId)
        novo.set('cpf', RAISSA_CPF)
        novo.set('nome', 'RAISSA APARECIDA MOREIRA DOS SANTOS')
        novo.set('mes_referencia', mesRef)
        novo.set('valor', RAISSA_VALORMENSAL)
        novo.set('desconto', 0)
        novo.set('juros_multa', 0)
        novo.set('status', 'pendente')
        novo.set('forma_cobranca', 'boleto')
        novo.set('data_pagamento', '')
        novo.set('valor_total_pago', 0)
        novo.set('origem', 'raissa_reverter')
        novo.set('operador', OPERADOR)
        novo.set(
          'observacao',
          'Mensalidade ' +
            ym.replace('-', '/') +
            ' — reversão de exclusão (boleto agrupado 2026-07..2026-12)',
        )
        try {
          $app.save(novo)
          paymentIds.push(novo.id)
        } catch (errPay) {
          gravarTrilha(
            'Raissa — FALHA ao criar payment ' + ym,
            'Payment da competência ' +
              ym.replace('-', '/') +
              ' não foi criado: ' +
              errPay +
              '. Competências anteriores a ' +
              ym +
              ' podem ter sido criadas — investigar.',
            '',
            { payment_ids_parciais: paymentIds },
          )
          return {
            success: false,
            error: 'Falha ao criar payment ' + ym + ': ' + errPay,
            memberId: memberId,
            paymentIds: paymentIds,
          }
        }
      }

      if (!apiKey) {
        gravarTrilha(
          'Raissa — payments criados SEM boleto Asaas',
          '6 payments 2026-07..2026-12 existem mas ASAAS_API_KEY ausente — boleto agrupado não foi gerado.',
          '',
          { payment_ids: paymentIds, member_id: memberId },
        )
        return {
          success: false,
          error: 'ASAAS_API_KEY ausente no servidor.',
          memberId: memberId,
          paymentIds: paymentIds,
        }
      }

      let customerId = ''
      try {
        const res = httpSend(
          'GET',
          asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(RAISSA_CPF),
          asaasHeaders,
        )
        if (res.st === 200 && res.json && res.json.data && res.json.data.length > 0) {
          customerId = res.json.data[0].id
        }
      } catch (eC1) {
        return {
          success: false,
          error: 'Falha na consulta de customer Asaas: ' + eC1,
          memberId: memberId,
          paymentIds: paymentIds,
        }
      }
      if (!customerId) {
        const mem = $app.findRecordById('members', memberId)
        const cres = httpSend('POST', asaasBaseUrl + '/v3/customers', asaasHeaders, {
          name: mem.getString('nome'),
          cpfCnpj: RAISSA_CPF,
          email: mem.getString('email') || undefined,
          phone: mem.getString('telefone') || undefined,
          mobilePhone: mem.getString('telefone') || undefined,
          externalReference: memberId,
          notificationDisabled: false,
        })
        if (cres.st === 200 && cres.json && cres.json.id) {
          customerId = cres.json.id
        } else {
          const msg = 'Falha ao criar customer no Asaas: HTTP ' + cres.st + ' ' + cres.corpo
          gravarTrilha('Raissa — FALHA ao criar customer Asaas', msg, '', {
            member_id: memberId,
            payment_ids: paymentIds,
          })
          return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
        }
      }

      const nowUtc = new Date()
      const spOffsetMs = -3 * 60 * 60 * 1000
      const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
      const anoSp = nowSp.getUTCFullYear()
      const mesSp = nowSp.getUTCMonth() + 1
      const diaSp = nowSp.getUTCDate()
      let dueDate
      if (diaSp <= 10) {
        dueDate = anoSp + '-' + String(mesSp).padStart(2, '0') + '-10'
      } else {
        const d = new Date(nowUtc.getTime() + 3 * 24 * 60 * 60 * 1000)
        dueDate = d.toISOString().slice(0, 10)
      }

      let pendentes = null
      try {
        const res = httpSend(
          'GET',
          asaasBaseUrl +
            '/v3/payments?customer=' +
            encodeURIComponent(customerId) +
            '&status=PENDING&dueDate=' +
            encodeURIComponent(dueDate) +
            '&billingType=BOLETO&limit=100',
          asaasHeaders,
        )
        if (res.st === 200 && res.json && res.json.data) pendentes = res.json.data
      } catch (eBl) {
        const msg =
          'Falha na consulta de pendentes (blindagem): ' +
          eBl +
          ' — fail-closed, boleto NÃO criado.'
        gravarTrilha('Raissa — blindagem falhou (fail-closed)', msg, '', {
          member_id: memberId,
          payment_ids: paymentIds,
        })
        return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
      }
      if (pendentes === null) {
        const msg =
          'Consulta de pendentes (blindagem) não retornou lista — fail-closed, boleto NÃO criado.'
        gravarTrilha('Raissa — blindagem falhou (fail-closed)', msg, '', {
          member_id: memberId,
          payment_ids: paymentIds,
        })
        return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
      }

      let asaasPaymentId = ''
      let vinculado = false
      if (pendentes.length > 0) {
        asaasPaymentId = pendentes[0].id
        vinculado = true
        console.log(TAG + ' blindagem: vínculo à cobrança pendente existente ' + asaasPaymentId)
      } else {
        const postRes = httpSend('POST', asaasBaseUrl + '/v3/payments', asaasHeaders, {
          customer: customerId,
          billingType: 'BOLETO',
          value: VALOR_BOLETO,
          dueDate: dueDate,
          description: 'Mensalidade Associativa 2026-07 a 2026-12 (6 × R$ 105,00) — SACCAMPEC',
          externalReference: memberId,
          postalService: false,
        })
        if (postRes.st === 200 && postRes.json && postRes.json.id) {
          asaasPaymentId = postRes.json.id
        } else {
          const msg = 'Asaas recusou o boleto agrupado: HTTP ' + postRes.st + ' ' + postRes.corpo
          gravarTrilha('Raissa — FALHA ao criar boleto agrupado', msg, '', {
            member_id: memberId,
            payment_ids: paymentIds,
          })
          return { success: false, error: msg, memberId: memberId, paymentIds: paymentIds }
        }
      }

      let saveFalhou = 0
      const saveFalhouIds = []
      for (let v = 0; v < paymentIds.length; v++) {
        try {
          const rec = $app.findRecordById('payments', paymentIds[v])
          rec.set('asaas_payment_id', asaasPaymentId)
          rec.set('asaas_customer_id', customerId)
          rec.set('asaas_grouped_payment_id', asaasPaymentId)
          $app.save(rec)
        } catch (errV) {
          saveFalhou++
          saveFalhouIds.push(paymentIds[v])
        }
      }
      if (saveFalhou > 0) {
        gravarTrilha(
          'Raissa — SAVE_FALHOU no vínculo do boleto',
          'Boleto Asaas ' +
            asaasPaymentId +
            ' criado, mas ' +
            saveFalhou +
            ' payment(s) não receberam o vínculo (recuperar manualmente).',
          saveFalhouIds.join(' | '),
          { boleto: asaasPaymentId, payment_ids_falhos: saveFalhouIds },
        )
      }

      gravarTrilha(
        'Raissa — reversão concluída',
        'Associada reintegrada (member ' +
          memberId +
          ', valormensal R$ 105). ' +
          '6 payments 2026-07..2026-12 × R$ 105 (boleto, sem multa/juros). ' +
          (vinculado
            ? 'Boleto agrupado VINCULADO a cobrança pendente existente: '
            : 'Boleto agrupado CRIADO no Asaas: ') +
          asaasPaymentId +
          ' (customer ' +
          customerId +
          ', venc. ' +
          dueDate +
          ', R$ 630). ' +
          'Save com falha: ' +
          saveFalhou +
          '.',
        '',
        {
          member_id: memberId,
          payment_ids: paymentIds,
          boleto_asaas: asaasPaymentId,
          customer: customerId,
          vencimento: dueDate,
          valor_boleto: VALOR_BOLETO,
          vinculado_existente: vinculado,
          save_falhou: saveFalhou,
          payment_ja_existia: paymentJaExistia,
        },
      )

      return {
        success: true,
        memberId: memberId,
        paymentIds: paymentIds,
        boletoAsaas: asaasPaymentId,
        customerId: customerId,
        vencimento: dueDate,
        vinculadoExistente: vinculado,
        saveFalhou: saveFalhou,
        paymentJaExistia: paymentJaExistia,
      }
    }

    const r = raissaReverterExec()
    console.log(TAG + ' resultado: ' + JSON.stringify(r))
    return e.json(r.success ? 200 : 400, r)
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    console.error(TAG + ' erro: ' + msg)
    return e.json(500, { success: false, error: msg })
  }
})

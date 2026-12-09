/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.428 — VERIFICAÇÃO FINAL de duplicados Asaas 12/2026 cobrindo
 * CUSTOMERS DUPLICADOS (reavaliação dos 272 CPFs da competência 12/2026).
 *
 * A reconciliação anterior (0.0.423/0.0.426) listava cobranças APENAS
 * pelo customer do payment local — a órfã do CPF 27228200802 (Aline
 * Ferracciolli Villas Boas) tem OUTRO customer (cus_000053130491) e
 * escapou. Este hook, para CADA CPF:
 *   1) busca TODOS os customers no Asaas (GET /v3/customers?cpfCnpj=),
 *      não só o customer do payment local;
 *   2) lista cobranças ATIVAS (não deletadas) com dueDate=2026-12-10 e
 *      billingType=BOLETO em cada um desses customers;
 *   3) havendo 2+ ativas: mantém a vinculada ao payment local (senão a
 *      mais recente) e CANCELA (DELETE /v3/payments/{id}) as demais —
 *      APÓS cada cancelamento RECONSULTA a cobrança para confirmar que
 *      saiu de PENDING; se continuar ativa, reintenta no próximo tick e
 *      registra a falha (após 5 tentativas marca falha definitiva,
 *      visível na trilha, sem bloquear a conclusão);
 *   4) NUNCA cancela RECEIVED/RECEIVED_IN_CASH/CONFIRMED — status
 *      REAVALIADO no Asaas antes de cada DELETE.
 *
 * CONCLUSÃO: só marca concluida=true quando uma PASSADA COMPLETA pelos
 * CPFs-alvo não encontra nenhum par ativo resolvível E não faz nenhuma
 * mudança (cancelamento/vínculo). Havendo pares/mudanças, recomeça uma
 * passada de VERIFICAÇÃO (idempotente: cobrança já cancelada não está
 * mais ativa). Duplicatas protegidas (pagas) ou com falha definitiva
 * são listadas na trilha e não bloqueiam a conclusão.
 *
 * Padrão 0.0.426 preservado: cron 5 min; offset (cpfIdx) em app_counters;
 * trilha ÚNICA em system_notifications, chave 'asaas_reconcilio_2026-12'
 * (registro EXISTENTE atualizado; lida=false na conclusão, título
 * CONCLUÍDA); totais cumulativos na própria trilha; auto-remoção do cron
 * ao concluir (e em 429 / sem API key / 3 falhas de rede seguidas).
 * NÃO toca em asaas_boleto_mensal.js / asaas_boleto_mensal_exec.js.
 *
 * JSVM (goja): TODA a lógica fica INLINE no callback do cron; sleep(ms)
 * e cronRemove(jobId) são binds globais do pb_hooks.
 * =====================================================================
 */

cronAdd('asaas_reconcilio2', '*/5 * * * *', () => {
  const TAG = '[Asaas Reconcilio2]'
  const JOB_ID = 'asaas_reconcilio2'
  try {
    const CHAVE = 'asaas_reconcilio_2026-12'
    const DUE_DATE = '2026-12-10'
    const MAX_CPF_TICK = 30
    const MAX_CUST_CPF = 20
    const PAUSA_MS = 200
    const MAX_FALHAS_REDE = 3
    const MAX_RETRY_CPF = 5
    const CHAVE_CPFIDX = 'asaas_reconcilio2_cpfidx'
    const CHAVE_FALHAS = 'asaas_reconcilio2_falhas'

    // Proteção ABSOLUTA: nunca cancelar cobrança com dinheiro movimentado.
    const STATUS_PROTEGIDOS = { RECEIVED: true, RECEIVED_IN_CASH: true, CONFIRMED: true }
    const STATUS_ATIVOS = {
      PENDING: true,
      AWAITING_PAYMENT: true,
      AWAITING_CAPTURE: true,
      AUTHORIZED: true,
    }
    const STATUS_CANCELADOS = { CANCELED: true, REFUSED: true, DELETED: true }

    // ---- 0. Contadores persistidos (app_counters) ----
    const lerContador = function (chave) {
      try {
        const rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + chave + "'")
        if (!rec) return { rec: null, valor: 0 }
        return { rec: rec, valor: rec.getInt('valor') || 0 }
      } catch (_) {
        return { rec: null, valor: 0 }
      }
    }
    const gravarContador = function (rec, chave, n) {
      try {
        if (rec && rec.id) {
          rec.set('valor', n)
          $app.save(rec)
          return rec
        }
        const col = $app.findCollectionByNameOrId('app_counters')
        let existente = null
        try {
          existente = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
            chave: chave,
          })
        } catch (_) {
          existente = null
        }
        if (!existente) {
          const novo = new Record(col)
          novo.set('chave', chave)
          novo.set('valor', n)
          try {
            $app.save(novo)
            return novo
          } catch (errUniq) {
            try {
              existente = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', {
                chave: chave,
              })
            } catch (_e2) {
              existente = null
            }
            if (!existente) {
              console.warn(TAG + ' contador ' + chave + ': colisão sem registro visível.')
              return null
            }
          }
        }
        existente.set('valor', n)
        $app.save(existente)
        return existente
      } catch (errC) {
        console.warn(TAG + ' falha ao persistir contador ' + chave + ': ' + errC)
        return rec
      }
    }

    const cpfIdxState = lerContador(CHAVE_CPFIDX)
    let cpfIdx = cpfIdxState.valor
    let cpfIdxRec = cpfIdxState.rec
    const falhaState = lerContador(CHAVE_FALHAS)
    let falhaCount = falhaState.valor
    let falhaRec = falhaState.rec

    // ---- 1. Credenciais Asaas ----
    const apiKey = ($os.getenv('ASAAS_API_KEY') || '').trim()
    const asaasEnv = ($os.getenv('ASAAS_ENV') || 'production').toLowerCase().trim()
    const asaasBaseUrl =
      asaasEnv === 'sandbox' || asaasEnv === 'homologacao'
        ? 'https://sandbox.asaas.com/api'
        : 'https://api.asaas.com'
    if (!apiKey) {
      console.error(TAG + ' ASAAS_API_KEY ausente — encerrando cron.')
      cronRemove(JOB_ID)
      return
    }
    const asaasHeaders = {
      'Content-Type': 'application/json',
      access_token: apiKey,
      'User-Agent': 'SACCAMPEC-Reconcilio2/1.0',
    }

    const httpSend = function (metodo, url) {
      const res = $http.send({
        url: url,
        method: metodo,
        headers: asaasHeaders,
        timeout: 60,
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

    const normCPF = function (v) {
      return String(v || '').replace(/\D/g, '')
    }
    const agora = function () {
      return new Date().toISOString().slice(0, 19).replace('T', ' ')
    }

    // ---- 2. Índice por CPF: payments 12/2026 via boleto ----
    const cpfIndex = {}
    let offPay = 0
    for (let guardP = 0; guardP < 200; guardP++) {
      let lotePay = []
      try {
        lotePay = $app.findRecordsByFilter(
          'payments',
          "mes_referencia >= '2026-12-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00'",
          'created',
          500,
          offPay,
        )
      } catch (errPay) {
        console.error(TAG + ' falha ao listar payments 12/2026: ' + errPay)
        break
      }
      for (let i = 0; i < lotePay.length; i++) {
        const p = lotePay[i]
        const forma = String(p.getString('forma_cobranca') || '')
          .toLowerCase()
          .trim()
        if (forma !== 'boleto') continue
        const cpf = normCPF(p.getString('cpf'))
        const mem = String(p.getString('member') || '').trim()
        const chaveCPF = cpf || (mem ? 'MEM:' + mem : '')
        if (!chaveCPF) continue
        if (!cpfIndex[chaveCPF]) {
          cpfIndex[chaveCPF] = {
            nome: String(p.getString('nome') || '').trim(),
            cpf: cpf,
            customer: String(p.getString('asaas_customer_id') || '').trim(),
            payments: [],
          }
        }
        const idx = cpfIndex[chaveCPF]
        if (!idx.nome) idx.nome = String(p.getString('nome') || '').trim()
        if (!idx.customer) idx.customer = String(p.getString('asaas_customer_id') || '').trim()
        idx.payments.push({
          id: p.id,
          asaas_payment_id: String(p.getString('asaas_payment_id') || '').trim(),
        })
      }
      if (lotePay.length < 500) break
      offPay += 500
    }

    const cpfsAlvo = []
    for (const k in cpfIndex) cpfsAlvo.push(k)
    cpfsAlvo.sort()
    if (cpfsAlvo.length === 0) {
      console.error(TAG + ' nenhum payment 12/2026 via boleto — nada a verificar. Encerrando cron.')
      cronRemove(JOB_ID)
      return
    }

    // ---- 3. Trilha ÚNICA (registro existente, chave asaas_reconcilio_2026-12) ----
    const buscarTrilha = function () {
      try {
        return $app.findRecordsByFilter(
          'system_notifications',
          "dados_json ~ '" + CHAVE + "'",
          'created',
          10,
          0,
        )
      } catch (_) {
        return []
      }
    }
    const upsertTrilha = function (titulo, mensagem, dados) {
      try {
        const existentes = buscarTrilha()
        let rec = null
        if (existentes && existentes.length > 0) {
          rec = existentes[0]
          for (let d = 1; d < existentes.length; d++) {
            try {
              $app.delete(existentes[d])
            } catch (_) {}
          }
        } else {
          const col = $app.findCollectionByNameOrId('system_notifications')
          rec = new Record(col)
          rec.set('tipo', 'migracao')
        }
        rec.set('titulo', titulo)
        rec.set('mensagem', mensagem)
        rec.set('lida', false)
        rec.set('dados_json', JSON.stringify(dados))
        $app.save(rec)
      } catch (errT) {
        console.error(TAG + ' falha ao gravar trilha: ' + errT)
      }
    }

    // ---- 3b. Estado cumulativo: a própria trilha é o armazém (0.0.426) ----
    let carried = null
    try {
      const anteriores = buscarTrilha()
      if (anteriores && anteriores.length > 0) {
        carried = JSON.parse(anteriores[0].getString('dados_json') || '{}')
      }
    } catch (errCar) {
      console.warn(TAG + ' falha ao ler trilha (segue do zero): ' + errCar)
      carried = null
    }

    let totais
    if (carried && carried.chave === CHAVE && carried.fase2 === true) {
      totais = carried
      if (totais.concluida === true) {
        console.log(TAG + ' verificação de customers já CONCLUÍDA — encerrando cron.')
        cronRemove(JOB_ID)
        return
      }
      if (typeof totais.cpfs_avaliados !== 'number') totais.cpfs_avaliados = 0
      if (typeof totais.pares_passada !== 'number') totais.pares_passada = 0
      if (typeof totais.resolviveis_passada !== 'number') totais.resolviveis_passada = 0
      if (typeof totais.mudancas_passada !== 'number') totais.mudancas_passada = 0
      if (!totais.retries) totais.retries = {}
      if (!totais.definitivos) totais.definitivos = {}
      if (!totais.detalhes) totais.detalhes = []
      if (!totais.erros) totais.erros = []
    } else {
      const ant = carried && carried.chave === CHAVE ? carried : {}
      totais = {
        chave: CHAVE,
        fase2: true,
        fase: 'acao',
        concluida: false,
        passadas: 1,
        cpfs_alvo: cpfsAlvo.length,
        cpfs_avaliados: 0,
        pares_passada: 0,
        resolviveis_passada: 0,
        mudancas_passada: 0,
        mantido: 0,
        cancelado: 0,
        vinculado: 0,
        protegidas_nao_canceladas: 0,
        falhas_definitivas: 0,
        retries: {},
        definitivos: {},
        execucao_anterior: {
          fonte: '0.0.426/0.0.427 (listagem só por customer do payment local)',
          cpfs_avaliados: ant.cpfs_avaliados || 0,
          mantido: ant.mantido || 0,
          cancelado: ant.cancelado || 0,
          vinculado: ant.vinculado || 0,
          sem_boleto: ant.sem_boleto || 0,
          protegidas_nao_canceladas: ant.protegidas_nao_canceladas || 0,
          concluida: ant.concluida === true,
        },
        detalhes: [],
        erros: [],
        retomada: {
          motivo:
            'verificação final cobrindo customers duplicados — órfã do CPF 27228200802 escapou à listagem por customer',
          quando: new Date().toISOString(),
        },
        atualizado_em: agora(),
      }
      upsertTrilha(
        'Reconciliação Asaas 12/2026 — VERIFICAÇÃO de customers duplicados iniciada (0.0.428)',
        'Reavaliação dos ' +
          cpfsAlvo.length +
          ' CPFs da competência 12/2026 buscando cobranças ativas em TODOS os customers de cada CPF (não só o customer do payment local). Órfãs com customer duplicado serão canceladas com confirmação pós-DELETE.',
        totais,
      )
      console.log(TAG + ' fase 2 iniciada: ' + cpfsAlvo.length + ' CPFs-alvo.')
    }
    totais.cpfs_alvo = cpfsAlvo.length

    const pushDetalhe = function (d) {
      totais.detalhes.push(d)
      if (totais.detalhes.length > 800) totais.detalhes.shift()
    }
    const pushErro = function (e) {
      totais.erros.push(e)
      if (totais.erros.length > 400) totais.erros.shift()
    }
    const persistCpfIdx = function () {
      cpfIdxRec = gravarContador(cpfIdxRec, CHAVE_CPFIDX, cpfIdx)
    }

    // ---- 4. ETAPA por CPF (lotes por tick, offset persistido) ----
    let abortouRede = false
    const idxInicioTick = cpfIdx
    const avalInicioTick = totais.cpfs_avaliados
    const fin = Math.min(cpfIdx + MAX_CPF_TICK, cpfsAlvo.length)

    while (cpfIdx < fin) {
      const chaveCPF = cpfsAlvo[cpfIdx]
      const idx = cpfIndex[chaveCPF]
      const ehDefinitivo = !!(totais.definitivos && totais.definitivos[chaveCPF])
      cpfIdx++ // consome; caminhos de retry/pêndencia regressam

      // (1) TODOS os customers do CPF no Asaas (não só o do payment local)
      let customers = []
      if (idx.customer) customers.push(idx.customer)
      if (idx.cpf && idx.cpf.length === 11) {
        let rCust
        try {
          rCust = httpSend(
            'GET',
            asaasBaseUrl + '/v3/customers?cpfCnpj=' + encodeURIComponent(idx.cpf) + '&limit=100',
          )
        } catch (errCust) {
          cpfIdx--
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          persistCpfIdx()
          console.error(TAG + ' erro de rede no customers de ' + chaveCPF + ': ' + errCust)
          if (falhaCount >= MAX_FALHAS_REDE) {
            console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
            cronRemove(JOB_ID)
            return
          }
          abortouRede = true
          break
        }
        if (rCust.st === 429) {
          cpfIdx--
          persistCpfIdx()
          console.error(TAG + ' cota Asaas esgotada (429) — removendo o cron (protege a cota).')
          cronRemove(JOB_ID)
          return
        }
        if (rCust.st >= 200 && rCust.st < 300 && rCust.json && rCust.json.data) {
          for (let i = 0; i < rCust.json.data.length; i++) {
            const cid = String(rCust.json.data[i].id || '').trim()
            if (cid && customers.indexOf(cid) === -1) customers.push(cid)
          }
        } else if (!idx.customer) {
          // Sem customer local e busca falhou: avalia como erro (não bloqueia).
          totais.cpfs_avaliados++
          pushErro({
            cpf: idx.cpf || chaveCPF,
            id: idx.customer,
            erro: 'GET /v3/customers HTTP ' + rCust.st + ': ' + rCust.corpo.slice(0, 160),
          })
          pushDetalhe({ cpf: idx.cpf || chaveCPF, nome: idx.nome, acao: 'erro_customers' })
          persistCpfIdx()
          continue
        }
      }
      if (customers.length === 0) {
        totais.cpfs_avaliados++
        pushDetalhe({ cpf: idx.cpf || chaveCPF, nome: idx.nome, acao: 'sem_customer' })
        persistCpfIdx()
        continue
      }
      if (customers.length > MAX_CUST_CPF) {
        pushErro({
          cpf: idx.cpf || chaveCPF,
          erro: customers.length + ' customers para o CPF (limitado a ' + MAX_CUST_CPF + ')',
        })
        customers = customers.slice(0, MAX_CUST_CPF)
      }

      // (2) Cobranças ativas (dueDate=2026-12-10, BOLETO) em TODOS eles
      const ativas = []
      let erroRede = false
      for (let c = 0; c < customers.length; c++) {
        let rP
        try {
          rP = httpSend(
            'GET',
            asaasBaseUrl +
              '/v3/payments?customer=' +
              encodeURIComponent(customers[c]) +
              '&dueDate=' +
              DUE_DATE +
              '&billingType=BOLETO&limit=100&offset=0',
          )
        } catch (errP) {
          cpfIdx--
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          persistCpfIdx()
          console.error(
            TAG + ' erro de rede na listagem de ' + customers[c] + ' (' + chaveCPF + '): ' + errP,
          )
          if (falhaCount >= MAX_FALHAS_REDE) {
            console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
            cronRemove(JOB_ID)
            return
          }
          erroRede = true
          break
        }
        if (rP.st === 429) {
          cpfIdx--
          persistCpfIdx()
          console.error(TAG + ' cota Asaas esgotada (429) — removendo o cron (protege a cota).')
          cronRemove(JOB_ID)
          return
        }
        if (rP.st < 200 || rP.st >= 300) {
          // Listagem falhou: reavaliar o CPF inteiro no próximo tick.
          cpfIdx--
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          persistCpfIdx()
          pushErro({
            cpf: idx.cpf || chaveCPF,
            id: customers[c],
            erro: 'listagem HTTP ' + rP.st + ': ' + rP.corpo.slice(0, 160),
          })
          erroRede = true
          break
        }
        if (falhaCount > 0) {
          falhaCount = 0
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, 0)
        }
        if (rP.json && rP.json.hasNext) {
          pushErro({
            cpf: idx.cpf || chaveCPF,
            id: customers[c],
            erro: 'customer com mais de 100 cobranças no vencimento (não paginado aqui)',
          })
        }
        const data = rP.json && rP.json.data ? rP.json.data : []
        for (let i = 0; i < data.length; i++) {
          const cob = data[i]
          if (STATUS_ATIVOS[cob.status]) {
            ativas.push({
              id: String(cob.id || '').trim(),
              status: String(cob.status || ''),
              customer: String(cob.customer || '').trim(),
              createdDate: String(cob.createdDate || ''),
              identificationField: String(cob.identificationField || '').trim(),
            })
          }
        }
        sleep(PAUSA_MS)
      }
      if (erroRede) {
        abortouRede = true
        break
      }

      // (3) Decisão por CPF
      if (ativas.length === 0) {
        totais.cpfs_avaliados++
        pushDetalhe({ cpf: idx.cpf || chaveCPF, nome: idx.nome, acao: 'sem_boleto_ativo' })
        persistCpfIdx()
        continue
      }

      if (ativas.length === 1) {
        // Única ativa: mantém; se não vinculada e há payment local livre, VINCULA.
        const unica = ativas[0]
        let vinculada = false
        for (let j = 0; j < idx.payments.length; j++) {
          if (idx.payments[j].asaas_payment_id === unica.id) {
            vinculada = true
            break
          }
        }
        if (!vinculada) {
          let alvoPay = null
          for (let j = 0; j < idx.payments.length; j++) {
            if (!idx.payments[j].asaas_payment_id) {
              alvoPay = idx.payments[j]
              break
            }
          }
          if (alvoPay) {
            try {
              const payRec = $app.findRecordById('payments', alvoPay.id)
              payRec.set('asaas_payment_id', unica.id)
              payRec.set('asaas_customer_id', unica.customer || idx.customer)
              payRec.set('cod_barras', unica.identificationField)
              $app.save(payRec)
              totais.vinculado++
              totais.mudancas_passada++
              pushDetalhe({
                cpf: idx.cpf || chaveCPF,
                nome: idx.nome,
                acao: 'vinculado',
                id: unica.id,
                payment: alvoPay.id,
              })
            } catch (errV) {
              pushErro({
                cpf: idx.cpf || chaveCPF,
                id: unica.id,
                erro: 'falha ao vincular: ' + errV,
              })
            }
          }
        }
        totais.mantido++
        pushDetalhe({
          cpf: idx.cpf || chaveCPF,
          nome: idx.nome,
          acao: vinculada ? 'ja_vinculado' : 'unica_ativa',
          id: unica.id,
        })
        persistCpfIdx()
        continue
      }

      // (4) 2+ ativas → par duplicado.
      totais.pares_passada++
      // Manter: a vinculada ao payment local; senão a mais recente.
      let manter = null
      for (let j = 0; j < idx.payments.length; j++) {
        const pid = idx.payments[j].asaas_payment_id
        if (!pid) continue
        for (let a = 0; a < ativas.length; a++) {
          if (ativas[a].id === pid) {
            manter = ativas[a]
            break
          }
        }
        if (manter) break
      }
      if (!manter) {
        for (let a = 0; a < ativas.length; a++) {
          if (!manter || ativas[a].createdDate > manter.createdDate) manter = ativas[a]
        }
      }

      let pendenteCPF = false
      let resolvivelCPF = false
      let residualCPF = true // só protegidas/definitivas ⇒ par não resolvível
      for (let a = 0; a < ativas.length; a++) {
        const alvo = ativas[a]
        if (manter && alvo.id === manter.id) continue

        if (ehDefinitivo) {
          pushDetalhe({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'falha_definitiva_conhecida',
            id: alvo.id,
          })
          continue
        }

        // Reavalia o status ATUAL no Asaas antes de qualquer DELETE.
        let statusAtual = alvo.status
        try {
          const rGet = httpSend('GET', asaasBaseUrl + '/v3/payments/' + alvo.id)
          if (rGet.st >= 200 && rGet.st < 300 && rGet.json && rGet.json.status) {
            statusAtual = String(rGet.json.status)
          } else if (rGet.st === 404) {
            statusAtual = 'CANCELED' // cobrança não existe mais
          }
        } catch (errG) {
          console.warn(TAG + ' falha ao reavaliar ' + alvo.id + ' (segue com status listado).')
        }
        if (STATUS_PROTEGIDOS[statusAtual]) {
          totais.protegidas_nao_canceladas++
          pushDetalhe({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'protegida_nao_cancelada',
            id: alvo.id,
            status: statusAtual,
          })
          console.log(
            TAG +
              ' PROTEGIDA ' +
              alvo.id +
              ' (' +
              statusAtual +
              ') de ' +
              (idx.nome || idx.cpf) +
              ' — NÃO cancelada.',
          )
          continue
        }
        if (STATUS_CANCELADOS[statusAtual]) {
          // Já saiu de PENDING entre a listagem e agora: nada a fazer.
          pushDetalhe({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'ja_cancelada',
            id: alvo.id,
          })
          continue
        }
        residualCPF = false // existe extra cancelável de fato

        let delOk = false
        let delErro = ''
        try {
          const rDel = httpSend('DELETE', asaasBaseUrl + '/v3/payments/' + alvo.id)
          if (rDel.st >= 200 && rDel.st < 300) {
            delOk = true
          } else if (rDel.st === 429) {
            pushErro({ cpf: idx.cpf || chaveCPF, id: alvo.id, erro: '429 no DELETE' })
            persistCpfIdx()
            console.error(
              TAG + ' cota excedida (429) no DELETE — removendo o cron (protege a cota).',
            )
            cronRemove(JOB_ID)
            return
          } else {
            delErro = 'DELETE HTTP ' + rDel.st + ': ' + rDel.corpo.slice(0, 160)
          }
        } catch (errD) {
          falhaCount++
          falhaRec = gravarContador(falhaRec, CHAVE_FALHAS, falhaCount)
          delErro = 'rede no DELETE: ' + errD
          if (falhaCount >= MAX_FALHAS_REDE) {
            persistCpfIdx()
            console.error(TAG + ' ' + MAX_FALHAS_REDE + ' falhas seguidas — removendo o cron.')
            cronRemove(JOB_ID)
            return
          }
          abortouRede = true
          break
        }

        if (!delOk) {
          pushErro({ cpf: idx.cpf || chaveCPF, id: alvo.id, erro: delErro })
          pendenteCPF = true
          sleep(PAUSA_MS)
          continue
        }

        // Confirmação PÓS-DELETE: reconsulta a cobrança — saiu de PENDING?
        let statusApos = ''
        try {
          const rConf = httpSend('GET', asaasBaseUrl + '/v3/payments/' + alvo.id)
          if (rConf.st === 404) {
            statusApos = 'CANCELED'
          } else if (rConf.st >= 200 && rConf.st < 300 && rConf.json) {
            statusApos = String(rConf.json.status || '')
          } else {
            statusApos = 'HTTP_' + rConf.st
          }
        } catch (errConf) {
          statusApos = 'ERRO_REDE:' + errConf
        }
        if (statusApos === 'CANCELED' || STATUS_CANCELADOS[statusApos]) {
          totais.cancelado++
          totais.mudancas_passada++
          pushDetalhe({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'cancelado_confirmado',
            id: alvo.id,
            status_apos: statusApos,
          })
          console.log(
            TAG +
              ' CANCELADO+CONFIRMADO ' +
              alvo.id +
              ' de ' +
              (idx.nome || idx.cpf) +
              ' (mantido: ' +
              (manter ? manter.id : '-') +
              ')',
          )
        } else {
          // Ainda ativa (ou confirmação falhou): reintenta no próximo tick.
          pushErro({
            cpf: idx.cpf || chaveCPF,
            id: alvo.id,
            erro: 'cancelamento não confirmado — status pós-DELETE: ' + statusApos,
          })
          pendenteCPF = true
        }
        sleep(PAUSA_MS)
      }
      if (abortouRede) break

      if (pendenteCPF) {
        const tent = (totais.retries[chaveCPF] || 0) + 1
        if (tent >= MAX_RETRY_CPF) {
          totais.definitivos[chaveCPF] = true
          totais.falhas_definitivas++
          totais.mudancas_passada++
          totais.retries[chaveCPF] = 0
          pushDetalhe({
            cpf: idx.cpf || chaveCPF,
            nome: idx.nome,
            acao: 'falha_definitiva',
            tentativas: tent,
          })
          console.error(
            TAG +
              ' FALHA DEFINITIVA de cancelamento para ' +
              chaveCPF +
              ' após ' +
              tent +
              ' tentativas — listada na trilha, não bloqueia a conclusão.',
          )
          totais.cpfs_avaliados++
          persistCpfIdx()
          continue
        }
        totais.retries[chaveCPF] = tent
        resolvivelCPF = true
      } else {
        if (totais.retries[chaveCPF]) totais.retries[chaveCPF] = 0
      }

      if (resolvivelCPF) {
        // Par ainda com extra ativa: reintenta o CPF no próximo tick.
        totais.resolviveis_passada++
        cpfIdx--
        persistCpfIdx()
        break
      }
      // Par resvolvido/protegido/definitivo: CPF avaliado.
      totais.cpfs_avaliados++
      if (residualCPF)
        pushDetalhe({
          cpf: idx.cpf || chaveCPF,
          nome: idx.nome,
          acao: 'par_residual',
          id: manter ? manter.id : '',
        })
      persistCpfIdx()
      sleep(PAUSA_MS)
    }

    // ---- 5. Fim de passada / progresso ----
    const avancou = cpfIdx > idxInicioTick || totais.cpfs_avaliados > avalInicioTick
    const passadaCompleta =
      !abortouRede && cpfIdx >= cpfsAlvo.length && totais.cpfs_avaliados >= cpfsAlvo.length

    if (passadaCompleta) {
      if (totais.resolviveis_passada === 0 && totais.mudancas_passada === 0) {
        // Passada completa LIMPA: nenhum par ativo resolvível, nenhuma mudança.
        totais.concluida = true
        totais.fase = 'concluida'
        totais.atualizado_em = agora()
        let msg =
          'Verificação final por CPF cobrindo TODOS os customers do Asaas (GET /v3/customers?cpfCnpj=), venc. 10/12/2026: ' +
          totais.cpfs_avaliados +
          '/' +
          totais.cpfs_alvo +
          ' CPFs reavaliados em ' +
          totais.passadas +
          ' passada(s), ' +
          totais.cancelado +
          ' cancelamento(s) confirmado(s) pós-DELETE, ' +
          totais.vinculado +
          ' vinculado(s), ' +
          totais.mantido +
          ' mantido(s), ' +
          totais.protegidas_nao_canceladas +
          ' protegida(s) RECEIVED/CONFIRMED não cancelada(s)'
        if (totais.falhas_definitivas > 0) {
          msg +=
            ', ' +
            totais.falhas_definitivas +
            ' falha(s) definitiva(s) de cancelamento (ver detalhes)'
        }
        msg += '. Nenhum par ativo resolvível restante.'
        upsertTrilha('RECONCILIAÇÃO ASAAS 12/2026 — CONCLUÍDA (customers verificados)', msg, totais)
        console.log(
          TAG +
            ' CONCLUÍDA: cancelado=' +
            totais.cancelado +
            ' vinculado=' +
            totais.vinculado +
            ' protegidas=' +
            totais.protegidas_nao_canceladas +
            ' falhas_definitivas=' +
            totais.falhas_definitivas,
        )
        cronRemove(JOB_ID)
        return
      }
      // Passada completa com pares/mudanças: recomeça como VERIFICAÇÃO.
      totais.fase = 'verificacao'
      totais.passadas++
      const paresVistos = totais.pares_passada
      const mudancas = totais.mudancas_passada
      totais.cpfs_avaliados = 0
      totais.pares_passada = 0
      totais.resolviveis_passada = 0
      totais.mudancas_passada = 0
      cpfIdx = 0
      persistCpfIdx()
      totais.atualizado_em = agora()
      upsertTrilha(
        'Reconciliação Asaas 12/2026 — passada completa, VERIFICAÇÃO final (' +
          paresVistos +
          ' par(es) ativo(s), ' +
          mudancas +
          ' mudança(s))',
        'Uma passada completa foi concluída e encontrou pares ativos/mudanças; uma nova passada de verificação recomeça do CPF 0 (idempotente). Conclusão apenas com passada inteira sem pares resolvíveis e sem mudanças.',
        totais,
      )
      return
    }

    // Progresso parcial: grava a trilha apenas se houve avanço REAL.
    if (avancou) {
      totais.atualizado_em = agora()
      upsertTrilha(
        'Reconciliação Asaas 12/2026 — verificação customers (passada ' +
          totais.passadas +
          ': ' +
          totais.cpfs_avaliados +
          '/' +
          totais.cpfs_alvo +
          ' CPFs)',
        'Fase ' +
          totais.fase +
          ': ' +
          totais.cancelado +
          ' cancelamento(s) confirmado(s), ' +
          totais.vinculado +
          ' vinculado(s), ' +
          totais.protegidas_nao_canceladas +
          ' protegida(s), ' +
          totais.falhas_definitivas +
          ' falha(s) definitiva(s), ' +
          totais.pares_passada +
          ' par(es) nesta passada.',
        totais,
      )
    }
  } catch (errFatal) {
    console.error(
      '[Asaas Reconcilio2] erro fatal (cron mantido, progresso preservado): ' + errFatal,
    )
  }
})

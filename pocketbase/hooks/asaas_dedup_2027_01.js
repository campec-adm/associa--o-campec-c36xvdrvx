/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * DEDUPLICAÇÃO de boletos Asaas — competência 2027-01 (venc. 2027-01-10)
 *
 * CENÁRIO: o run manual do boleto mensal de 2027-01 rodou 2x em paralelo
 * (dia 01/01/2027, dois requests a /backend/v1/asaas/boleto-mensal). A
 * base local está CORRETA (272 pagamentos com asaas_payment_id + 4 pagos
 * antecipado sem boleto = 276 pagantes) — o risco está no Asaas: cobranças
 * PENDING órfãs (mesmo CPF, mesmo vencimento) criadas pelo run paralelo.
 * Mesmo cenário de dez/2026 (8 duplicados cancelados — ver
 * asaas_dedup_oneshot.js e asaas_reconcilio_custdup.js).
 *
 * O QUE FAZ (por CPF da competência 2027-01 via boleto):
 *   1) resolve TODOS os customers do CPF no Asaas
 *      (GET /v3/customers?cpfCnpj=) — não só o customer do payment local
 *      (lição 0.0.428: a órfã pode estar num customer duplicado);
 *   2) lista cobranças ATIVAS (dueDate=2027-01-10, billingType=BOLETO) em
 *      cada um desses customers;
 *   3) 2+ ativas → mantém a vinculada ao asaas_payment_id do payment local
 *      (senão a mais recente) e CANCELA (DELETE /v3/payments/{id}) as
 *      demais — APÓS reavaliar o status ATUAL no Asaas antes de cada
 *      DELETE, e RECONSULTANDO pós-DELETE para confirmar que saiu de
 *      PENDING (falha → reintenta em outro tick, até 5 tentativas por CPF,
 *      depois marca falha definitiva — listada na trilha, não bloqueia);
 *   4) exatamente 1 ativa não vinculada e payment local livre → VINCULA
 *      (nunca cancela a única ativa);
 *   5) NUNCA cancela RECEIVED/RECEIVED_IN_CASH/CONFIRMED (proteção
 *      absoluta, avaliada na listagem E reavaliada no status atual antes
 *      de cada DELETE). Cobrança já CANCELED/REFUSED/DELETED é pulada.
 *
 * CONCLUSÃO: só marca concluida=true numa PASSADA COMPLETA pelos CPFs
 * sem nenhum par ativo resolvível e sem nenhuma mudança. A trilha final
 * reporta os contadores de auditoria: avaliadas (Cobranças Asaas
 * examinadas), duplicadas (pares encontrados), canceladas, mantidas.
 *
 * INFRA: cron de 5 min 'asaas_reconcilio_2027_01'; progresso (cpfIdx) em
 * app_counters 'asaas_reconcilio_jan_cpfidx' (erros de rede NÃO zera o
 * progresso; 3 falhas seguidas ou 429 removem o cron — protege a cota);
 * trilha ÚNICA em system_notifications, tipo 'asaas_dedup' e chave
 * 'asaas_dedup_2027-01' (registro EXISTENTE atualizado a cada tick, nunca
 * cria novo; lida=false + título CONCLUÍDA na conclusão). Auto-remove-se
 * (cronRemove) ao concluir.
 *
 * JSVM (goja): TODA a lógica fica INLINE no callback do cron — nada de
 * declaração de nível-topo, globalThis ou closure fora do callback
 * (padrão 0.0.469). sleep(ms) e cronRemove(jobId) são binds globais.
 * =====================================================================
 */

cronAdd('asaas_reconcilio_2027_01', '*/5 * * * *', () => {
  const TAG = '[Asaas Dedup 2027-01]'
  const JOB_ID = 'asaas_reconcilio_2027_01'
  try {
    const CHAVE = 'asaas_dedup_2027-01'
    const COMP = '2027-01'
    const DUE_DATE = '2027-01-10'
    const MES_INI = '2027-01-01 00:00:00'
    const MES_FIM = '2027-02-01 00:00:00'
    const MAX_CPF_TICK = 30
    const MAX_CUST_CPF = 20
    const PAUSA_MS = 200
    const MAX_FALHAS_REDE = 3
    const MAX_RETRY_CPF = 5
    const CHAVE_CPFIDX = 'asaas_reconcilio_jan_cpfidx'
    const CHAVE_FALHAS = 'asaas_reconcilio_jan_falhas'

    // Proteção ABSOLUTA: nunca cancelar cobrança com dinheiro movimentado.
    const STATUS_PROTEGIDOS = { RECEIVED: true, RECEIVED_IN_CASH: true, CONFIRMED: true }
    // Status ainda não pagos — alvos de cancelamento/vínculo.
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
      'User-Agent': 'SACCAMPEC-DedupJan/1.0',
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

    // ---- 2. Índice por CPF: payments 2027-01 via boleto ----
    const cpfIndex = {}
    let offPay = 0
    for (let guardP = 0; guardP < 200; guardP++) {
      let lotePay = []
      try {
        lotePay = $app.findRecordsByFilter(
          'payments',
          "mes_referencia >= '" + MES_INI + "' && mes_referencia < '" + MES_FIM + "'",
          'created',
          500,
          offPay,
        )
      } catch (errPay) {
        console.error(TAG + ' falha ao listar payments 2027-01: ' + errPay)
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
      console.error(
        TAG + ' nenhum payment 2027-01 via boleto — nada a deduplicar. Encerrando cron.',
      )
      cronRemove(JOB_ID)
      return
    }

    // ---- 3. Trilha ÚNICA em system_notifications (atualiza se existir) ----
    const buscarTrilha = function () {
      try {
        return $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'asaas_dedup' && dados_json ~ '" + CHAVE + "'",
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
          rec.set('tipo', 'asaas_dedup')
        }
        rec.set('titulo', titulo)
        rec.set('mensagem', mensagem)
        rec.set('lida', false)
        rec.set('destinatario_perfil', 'admin')
        rec.set('dados_json', JSON.stringify(dados))
        $app.save(rec)
      } catch (errT) {
        console.error(TAG + ' falha ao gravar trilha: ' + errT)
      }
    }

    // ---- 3b. Estado cumulativo: a própria trilha é o armazém (padrão 0.0.426) ----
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
    if (carried && carried.chave === CHAVE && carried.concluida !== true) {
      totais = carried
      if (typeof totais.cpfs_avaliados !== 'number') totais.cpfs_avaliados = 0
      if (typeof totais.pares_passada !== 'number') totais.pares_passada = 0
      if (typeof totais.resolviveis_passada !== 'number') totais.resolviveis_passada = 0
      if (typeof totais.mudancas_passada !== 'number') totais.mudancas_passada = 0
      if (typeof totais.avaliadas !== 'number') totais.avaliadas = 0
      if (typeof totais.duplicadas !== 'number') totais.duplicadas = 0
      if (typeof totais.canceladas !== 'number') totais.canceladas = 0
      if (typeof totais.mantidas !== 'number') totais.mantidas = 0
      if (!totais.retries) totais.retries = {}
      if (!totais.definitivos) totais.definitivos = {}
      if (!totais.detalhes) totais.detalhes = []
      if (!totais.erros) totais.erros = []
    } else {
      totais = {
        chave: CHAVE,
        acao: 'deduplicacao_boletos',
        competencia: COMP,
        due_date: DUE_DATE,
        fase: 'acao',
        concluida: false,
        passadas: 1,
        cpfs_alvo: cpfsAlvo.length,
        cpfs_avaliados: 0,
        pares_passada: 0,
        resolviveis_passada: 0,
        mudancas_passada: 0,
        // Contadores de auditoria PEDIDOS (cumulativos):
        avaliadas: 0, // cobranças Asaas examinadas
        duplicadas: 0, // cobranças duplicadas encontradas (extras além da mantida)
        canceladas: 0, // órfãs canceladas com confirmação pós-DELETE
        mantidas: 0, // cobranças ativas mantidas (1 por CPF)
        vinculado: 0,
        protegidas_nao_canceladas: 0,
        falhas_definitivas: 0,
        retries: {},
        definitivos: {},
        detalhes: [],
        erros: [],
        atualizado_em: agora(),
      }
      upsertTrilha(
        'Deduplicação Asaas 2027-01 — iniciada',
        'Reavaliação dos ' +
          cpfsAlvo.length +
          ' CPFs da competência 2027-01 (venc. 10/01/2027) após o run paralelo de 01/01/2027: procurando cobranças PENDING órfãs em TODOS os customers de cada CPF. A vinculada em payments é mantida; órfãs serão canceladas com confirmação pós-DELETE. Pagas (RECEIVED/CONFIRMED) nunca são tocadas.',
        totais,
      )
      console.log(TAG + ' iniciada: ' + cpfsAlvo.length + ' CPFs-alvo.')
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

    // ---- 3c. Destrava passada presa (0.0.472) ----
    // v0.0.471 ficou com cpfIdx = fim da lista e cpfs_avaliados < total
    // (o ramo de 1 cobrança ativa não contava o CPF) — cada tick virava
    // no-op. Sem conclusão e com o índice no fim, reinicia a verificação.
    if (!totais.concluida && cpfIdx >= cpfsAlvo.length) {
      cpfIdx = 0
      totais.cpfs_avaliados = 0
      totais.pares_passada = 0
      totais.resolviveis_passada = 0
      totais.mudancas_passada = 0
      totais.passadas = (totais.passadas || 1) + 1
      totais.fase = 'verificacao'
      totais.destravada_em = agora()
      persistCpfIdx()
      console.log(TAG + ' passada presa no fim da lista — reiniciada (verificação).')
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
      cpfIdx++ // consome; caminhos de retry/pendência regressam

      // (1) TODOS os customers do CPF no Asaas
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

      // (2) Cobranças ativas (dueDate=2027-01-10, BOLETO) em TODOS eles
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
          totais.avaliadas++ // contador de auditoria: toda cobrança listada é avaliada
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
        totais.mantidas++ // auditoria: única ativa é mantida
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
        pushDetalhe({
          cpf: idx.cpf || chaveCPF,
          nome: idx.nome,
          acao: vinculada ? 'ja_vinculado' : 'unica_ativa',
          id: unica.id,
        })
        totais.cpfs_avaliados++ // 0.0.472: este ramo também conta o CPF avaliado
        persistCpfIdx()
        continue
      }

      // (4) 2+ ativas → CPF duplicado.
      totais.pares_passada++
      totais.duplicadas += ativas.length - 1 // auditoria: extras além da mantida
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
          totais.canceladas++ // auditoria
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
        // CPF ainda com extra ativa: reintenta no próximo tick.
        totais.resolviveis_passada++
        cpfIdx--
        persistCpfIdx()
        break
      }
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
        totais.data_conclusao = new Date().toISOString()
        totais.atualizado_em = agora()
        let msg =
          'Deduplicação de boletos Asaas (competência 2027-01, venc. 10/01/2027) CONCLUÍDA, cobrindo TODOS os customers do Asaas por CPF (GET /v3/customers?cpfCnpj=): ' +
          totais.cpfs_avaliados +
          '/' +
          totais.cpfs_alvo +
          ' CPFs reavaliados em ' +
          totais.passadas +
          ' passada(s). CONTADORES: ' +
          totais.avaliadas +
          ' cobrança(s) avaliada(s), ' +
          totais.duplicadas +
          ' duplicada(s) encontrada(s), ' +
          totais.canceladas +
          ' cancelada(s) com confirmação, ' +
          totais.mantidas +
          ' mantida(s), ' +
          totais.vinculado +
          ' vinculado(s), ' +
          totais.protegidas_nao_canceladas +
          ' protegida(s) RECEIVED/CONFIRMED não cancelada(s)'
        if (totais.falhas_definitivas > 0) {
          msg += ', ' + totais.falhas_definitivas + ' falha(s) definitiva(s) (ver detalhes)'
        }
        msg += '. Nenhum par ativo resolvível restante.'
        upsertTrilha('DEDUPLICAÇÃO ASAAS 2027-01 — CONCLUÍDA', msg, totais)
        console.log(
          TAG +
            ' CONCLUÍDA: avaliadas=' +
            totais.avaliadas +
            ' duplicadas=' +
            totais.duplicadas +
            ' canceladas=' +
            totais.canceladas +
            ' mantidas=' +
            totais.mantidas +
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
        'Deduplicação Asaas 2027-01 — passada completa, VERIFICAÇÃO final (' +
          paresVistos +
          ' CPF(s) duplicado(s), ' +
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
        'Deduplicação Asaas 2027-01 em andamento (passada ' +
          totais.passadas +
          ': ' +
          totais.cpfs_avaliados +
          '/' +
          totais.cpfs_alvo +
          ' CPFs)',
        'Fase ' +
          totais.fase +
          ': ' +
          totais.avaliadas +
          ' cobrança(s) avaliada(s), ' +
          totais.duplicadas +
          ' duplicada(s) encontrada(s), ' +
          totais.canceladas +
          ' cancelada(s), ' +
          totais.mantidas +
          ' mantida(s), ' +
          totais.protegidas_nao_canceladas +
          ' protegida(s), ' +
          totais.falhas_definitivas +
          ' falha(s) definitiva(s).',
        totais,
      )
    }
  } catch (errFatal) {
    console.error(
      '[Asaas Dedup 2027-01] erro fatal (cron mantido, progresso preservado): ' + errFatal,
    )
  }
})

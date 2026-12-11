/**
 * 0.0.440 — Relatório "Sem boleto ativo (dez/2026)" e regeneração de boletos.
 *
 * IMPORTANTE (JSVM/PocketBase): callbacks de rota rodam em pool de VM separado —
 * declarações de nível-topo NÃO são visíveis dentro dos callbacks e require() de
 * módulo local lança "GoError: Invalid module". Por isso TODA a lógica está
 * INLINE nos corpos das rotas abaixo, sem helpers de nível-topo.
 *
 * Rotas (autenticadas):
 *   GET  /backend/v1/mensalidades/sem-boleto-ativo
 *        → lista payments de mes_referencia=2026-12, forma_cobranca=boleto,
 *          status=pendente, SEM cobrança ativa no Asaas (mesma classificação
 *          "sem_boleto_ativo" da reconciliação asaas_reconcilio_oneshot.js):
 *          asaas_payment_id vazio OU apontando para cobrança CANCELED/REFUNDED.
 *   POST /backend/v1/mensalidades/sem-boleto-ativo/regenerar
 *        body: { payment_id?, cpf?, todos?, confirmar? }
 *        → cria/vincula cobrança no Asaas com a blindagem anti-duplicação (0.0.425):
 *          antes de criar, procura cobrança PENDING existente do mesmo
 *          customer+dueDate(+valor) e VINCULA em vez de criar outra.
 *          1 cobrança ativa por associado. NUNCA toca em RECEIVED/CONFIRMED.
 */

routerAdd('GET', '/backend/v1/mensalidades/sem-boleto-ativo', (e) => {
  if (!e.auth || !e.auth.id) {
    return e.json(401, { success: false, error: 'Não autenticado' })
  }

  const MES = '2026-12'
  const token = $os.getenv('ASAAS_API_KEY') || $os.getenv('ASAAS_TOKEN') || ''
  const base = ($os.getenv('ASAAS_BASE_URL') || 'https://api.asaas.com/v3').replace(/\/$/, '')

  const pays = $app.findRecordsByFilter(
    'payments',
    "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia >= '2026-12-01 00:00:00.000Z' && mes_referencia < '2027-01-01 00:00:00.000Z'",
    '-created',
    500,
    0,
  )

  const itens = []
  for (const pay of pays) {
    const asaasId = String(pay.get('asaas_payment_id') || '').trim()
    let semBoletoAtivo = false
    let motivo = 'sem_asaas_payment_id'
    let statusAsaas = ''

    if (!asaasId) {
      semBoletoAtivo = true
    } else {
      // Consulta a cobrança no Asaas antes de classificar
      let st = ''
      try {
        const res = $http.send({
          url: base + '/payments/' + encodeURIComponent(asaasId),
          method: 'GET',
          headers: { access_token: token, 'Content-Type': 'application/json' },
        })
        st = String((res && res.status) || '')
      } catch (err) {
        console.warn('[sem-boleto-ativo] falha ao consultar cobrança ' + asaasId + ': ' + err)
        st = ''
      }
      statusAsaas = st
      if (st === 'CANCELED' || st === 'REFUNDED') {
        semBoletoAtivo = true
        motivo = 'asaas_cancelada'
      } else if (!st) {
        // Falha de consulta/rede: NÃO classifica como sem boleto (conservador)
        semBoletoAtivo = false
      } else {
        semBoletoAtivo = false
      }
    }

    if (!semBoletoAtivo) continue

    const memberId = String(pay.get('member') || '')
    let controle = ''
    let email = ''
    let nome = String(pay.get('nome') || '')
    if (memberId) {
      try {
        const m = $app.findRecordById('members', memberId)
        if (!nome) nome = String(m.get('nome') || '')
        controle = String(m.get('controle') || '')
        email = String(m.get('email') || '')
      } catch (_) {
        // membro removido: mantém os dados do pagamento
      }
    }

    itens.push({
      payment_id: pay.id,
      member_id: memberId,
      nome: nome,
      cpf: String(pay.get('cpf') || ''),
      controle: controle,
      valor: Number(pay.get('valor') || 0),
      email: email,
      motivo: motivo,
      asaas_payment_id: asaasId || undefined,
      mes_referencia: MES,
    })
  }

  return e.json(200, { success: true, mes: MES, total: itens.length, itens: itens })
})

routerAdd('POST', '/backend/v1/mensalidades/sem-boleto-ativo/regenerar', (e) => {
  if (!e.auth || !e.auth.id) {
    return e.json(401, { success: false, error: 'Não autenticado' })
  }

  let body = {}
  try {
    body = (e.requestInfo() && e.requestInfo().body) || {}
  } catch (_) {
    body = {}
  }

  const MES = '2026-12'
  const DUE_DATE = '2026-12-10' // regra: mensalidades (não-adesão) vencem dia 10
  const token = $os.getenv('ASAAS_API_KEY') || $os.getenv('ASAAS_TOKEN') || ''
  const base = ($os.getenv('ASAAS_BASE_URL') || 'https://api.asaas.com/v3').replace(/\/$/, '')

  if (!token) {
    return e.json(500, { success: false, error: 'ASAAS_API_KEY não configurada' })
  }

  // ── Alvos: todos da competência, um pagamento ou um CPF ─────────────
  let alvos = []
  const modo = body.todos ? 'todos' : body.cpf ? 'cpf' : 'individual'

  if (body.todos) {
    alvos = $app.findRecordsByFilter(
      'payments',
      "status = 'pendente' && forma_cobranca = 'boleto' && mes_referencia >= '2026-12-01 00:00:00.000Z' && mes_referencia < '2027-01-01 00:00:00.000Z'",
      '-created',
      500,
      0,
    )
  } else if (body.payment_id) {
    try {
      alvos = [$app.findRecordById('payments', String(body.payment_id))]
    } catch (_) {
      return e.json(404, { success: false, error: 'Pagamento não encontrado' })
    }
  } else if (body.cpf) {
    alvos = $app.findRecordsByFilter(
      'payments',
      "status = 'pendente' && forma_cobranca = 'boleto' && cpf = '" +
        String(body.cpf).replace(/'/g, '') +
        "' && mes_referencia >= '2026-12-01 00:00:00.000Z' && mes_referencia < '2027-01-01 00:00:00.000Z'",
      '-created',
      10,
      0,
    )
    if (!alvos.length) {
      return e.json(404, {
        success: false,
        error: 'Nenhum pagamento pendente via boleto para este CPF na competência ' + MES,
      })
    }
  } else {
    return e.json(400, { success: false, error: 'Informe payment_id, cpf ou todos=true' })
  }

  const resultados = []
  let criados = 0
  let vinculados = 0
  let ignorados = 0
  let erros = 0

  for (const pay of alvos) {
    const item = {
      payment_id: pay.id,
      nome: String(pay.get('nome') || ''),
      cpf: String(pay.get('cpf') || ''),
      status: 'erro',
      mensagem: '',
    }

    // 1. Só mensalidade pendente via boleto
    if (
      String(pay.get('status') || '') !== 'pendente' ||
      String(pay.get('forma_cobranca') || '') !== 'boleto'
    ) {
      item.status = 'ignorado'
      item.mensagem = 'Pagamento não é mensalidade pendente via boleto'
      ignorados++
      resultados.push(item)
      continue
    }

    // 2. Revalida cobrança existente no Asaas antes de qualquer ação
    //    (cobrança paga RECEIVED/CONFIRMED NUNCA é tocada)
    const asaasIdAtual = String(pay.get('asaas_payment_id') || '').trim()
    if (asaasIdAtual) {
      let stAtual = ''
      try {
        const res = $http.send({
          url: base + '/payments/' + encodeURIComponent(asaasIdAtual),
          method: 'GET',
          headers: { access_token: token, 'Content-Type': 'application/json' },
        })
        stAtual = String((res && res.status) || '')
      } catch (err) {
        stAtual = ''
      }
      if (stAtual && stAtual !== 'CANCELED' && stAtual !== 'REFUNDED') {
        item.status = 'ignorado'
        item.asaas_payment_id = asaasIdAtual
        item.mensagem = 'Já existe cobrança ativa no Asaas (' + stAtual + ')'
        ignorados++
        resultados.push(item)
        continue
      }
    }

    // 3. Precisa do customer para criar/vincular
    const customerId = String(pay.get('asaas_customer_id') || '').trim()
    if (!customerId) {
      item.status = 'erro'
      item.mensagem = 'Pagamento sem asaas_customer_id — não é seguro criar cobrança'
      erros++
      resultados.push(item)
      continue
    }

    const valor = Number(pay.get('valor') || 0)
    const descricao = 'Mensalidade 12/2026 — SACCAMPEC (regenerado)'

    // 4. Blindagem anti-duplicação 0.0.425: procura PENDING do mesmo
    //    customer + dueDate (+valor) e VINCULA em vez de criar outra
    let existente = null
    try {
      const resPend = $http.send({
        url:
          base +
          '/payments?customer=' +
          encodeURIComponent(customerId) +
          '&status=PENDING&limit=100',
        method: 'GET',
        headers: { access_token: token, 'Content-Type': 'application/json' },
      })
      const pendentes = (resPend && resPend.data) || []
      for (let i = 0; i < pendentes.length; i++) {
        const c = pendentes[i]
        if (
          String(c.dueDate || '').slice(0, 10) === DUE_DATE &&
          Math.abs(Number(c.value || 0) - valor) < 0.01
        ) {
          existente = c
          break
        }
      }
    } catch (err) {
      console.warn('[sem-boleto-ativo] falha ao listar PENDING de ' + customerId + ': ' + err)
    }

    if (existente && existente.id) {
      pay.set('asaas_payment_id', existente.id)
      pay.set(
        'observacao',
        'Mensalidade 12/2026 — boleto regenerado e VINCULADO à cobrança existente ' +
          existente.id +
          ' (anti-duplicação 0.0.425)',
      )
      $app.save(pay)
      item.status = 'vinculado'
      item.asaas_payment_id = existente.id
      item.mensagem = 'Cobrança PENDING existente vinculada (não foi criada outra)'
      vinculados++
      resultados.push(item)
      continue
    }

    // 5. Nenhuma PENDING equivalente: cria a cobrança BOLETO no Asaas
    try {
      const resCriar = $http.send({
        url: base + '/payments',
        method: 'POST',
        headers: { access_token: token, 'Content-Type': 'application/json' },
        body: {
          customer: customerId,
          billingType: 'BOLETO',
          value: valor,
          dueDate: DUE_DATE,
          description: descricao,
        },
      })
      if (resCriar && resCriar.id) {
        pay.set('asaas_payment_id', resCriar.id)
        pay.set(
          'observacao',
          'Mensalidade 12/2026 — boleto Asaas regenerado (' +
            resCriar.id +
            ', venc. ' +
            DUE_DATE +
            ')',
        )
        $app.save(pay)
        item.status = 'criado'
        item.asaas_payment_id = resCriar.id
        item.mensagem = 'Boleto criado no Asaas (venc. ' + DUE_DATE + ')'
        criados++
      } else {
        const desc =
          (resCriar && resCriar.errors && resCriar.errors[0] && resCriar.errors[0].description) ||
          'resposta sem id'
        item.status = 'erro'
        item.mensagem = 'Falha ao criar boleto no Asaas: ' + desc
        erros++
      }
    } catch (err) {
      item.status = 'erro'
      item.mensagem = 'Falha ao criar boleto no Asaas: ' + err
      erros++
    }
    resultados.push(item)
  }

  // Notificação best-effort (apenas no modo todos)
  if (body.todos) {
    try {
      $app.collection('system_notifications').create({
        tipo: 'system',
        titulo: 'Regeneração de boletos — dez/2026',
        mensagem:
          'Regenerar todos concluído: ' +
          criados +
          ' criado(s), ' +
          vinculados +
          ' vinculado(s), ' +
          ignorados +
          ' ignorado(s), ' +
          erros +
          ' erro(s).',
        detalhe: '',
        link: '/financeiro?tab=sem-boleto',
        lida: false,
        destinatario_perfil: 'admin',
      })
    } catch (_) {
      // notificação é best-effort
    }
  }

  return e.json(200, {
    success: erros === 0,
    modo: modo,
    mes: MES,
    processados: resultados.length,
    criados: criados,
    vinculados: vinculados,
    ignorados: ignorados,
    erros: erros,
    resultados: resultados,
  })
})

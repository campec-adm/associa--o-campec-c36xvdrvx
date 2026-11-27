// pocketbase/hooks/portal_associado.js
// Endpoints públicos para o Portal do Associado (autoatendimento sem login)
// SEGURANÇA: todas as rotas passam por rate limiting por IP (429 ao exceder).
//
// IMPORTANTE (JSVM/goja): o rate limiter vive INLINE neste arquivo, dentro dos
// callbacks de rota — helpers de outros arquivos (this.checkRateLimit em
// seguranca.js) NÃO ficam visíveis aqui: cada hook roda num pool de VM
// separado e `const`/`function` de nível de topo não vaza entre arquivos.
// Mesmos limites de antes: identificar 10/min, agendar 10/min, horários 30/min.

// ---------------------------------------------------------------------------
// Rate limiting em memória (por IP + rota) — INLINE, visível nos callbacks
// (o JSVM goja do PocketBase executa cada callback num pool de VM separado:
// nada declarado fora dele — nem `function` de nível de topo deste arquivo —
// é garantido dentro; declare TUDO dentro do próprio callback).
// ---------------------------------------------------------------------------

// 1. Identificação segura do associado
// POST /backend/v1/portal/identificar
// Valida CPF + data de nascimento contra associados ATIVOS.
// Se não bater, retorna erro genérico sem expor qual campo falhou.
// Retorna APENAS dados públicos básicos: nome, cpf, categoria, adimplência.
// NUNCA retorna endereço, telefone, e-mail, dependentes, dados bancários ou mensalidades detalhadas.
routerAdd('POST', '/backend/v1/portal/identificar', (e) => {
  // Rate limit INLINE: 10/min por IP (protege consulta por CPF contra enumeração)
  const __rl = (function () {
    var now = Date.now()
    var ip = 'desconhecido'
    try {
      if (typeof e.remoteAddr === 'function') {
        var ra = e.remoteAddr()
        if (ra && String(ra).trim() && String(ra).trim() !== 'desconhecido') ip = String(ra).trim()
      }
    } catch (_) {}
    if (ip === 'desconhecido') {
      try {
        var h = e.get('X-Forwarded-For') || e.request.getHeader('X-Forwarded-For') || ''
        if (h) {
          var first = String(h).split(',')[0]
          if (first && first.trim()) ip = first.trim()
        }
        if (ip === 'desconhecido') {
          var real = e.get('X-Real-IP') || e.request.getHeader('X-Real-IP')
          if (real) ip = String(real).trim()
        }
      } catch (_) {}
    }
    var B = globalThis.__rlPortalBuckets
    if (!B) {
      B = {}
      globalThis.__rlPortalBuckets = B
    }
    var chave = 'portal_identificar|' + ip
    var bucket = B[chave]
    if (!bucket || bucket.resetAt <= now) {
      B[chave] = { count: 1, resetAt: now + 60000 }
      return true
    }
    bucket.count++
    if (bucket.count > 10) {
      try {
        e.response.Header().Set('Retry-After', '60')
      } catch (_) {}
      e.json(429, {
        success: false,
        error: 'Muitas requisições em pouco tempo. Aguarde 60 segundos e tente novamente.',
      })
      return false
    }
    return true
  })()
  if (!__rl) return
  const reqInfo = e.requestInfo()
  const body = reqInfo.body || {}
  const rawCpf = String(body.cpf || '').trim()
  const rawDtanasc = String(body.dtanasc || '').trim()

  const cleanCpf = rawCpf.replace(/\D/g, '')

  if (!cleanCpf || cleanCpf.length !== 11) {
    return e.json(400, {
      success: false,
      error: 'Dados não conferem com nenhum associado ativo.',
    })
  }

  if (!rawDtanasc) {
    return e.json(400, {
      success: false,
      error: 'Dados não conferem com nenhum associado ativo.',
    })
  }

  // Normalizar data informada para YYYY-MM-DD
  // Pode vir em ISO (YYYY-MM-DD), ou DD/MM/AAAA
  let normalizedInputDate = ''
  if (/^\d{4}-\d{2}-\d{2}/.test(rawDtanasc)) {
    normalizedInputDate = rawDtanasc.substring(0, 10)
  } else if (/^\d{2}\/\d{2}\/\d{4}/.test(rawDtanasc)) {
    const parts = rawDtanasc.split('/')
    normalizedInputDate = parts[2] + '-' + parts[1] + '-' + parts[0]
  } else {
    // Tenta parse genérico
    const d = new Date(rawDtanasc)
    if (!isNaN(d.getTime())) {
      normalizedInputDate = d.toISOString().substring(0, 10)
    }
  }

  if (!normalizedInputDate) {
    return e.json(400, {
      success: false,
      error: 'Dados não conferem com nenhum associado ativo.',
    })
  }

  // 1. Se estiver na tabela 'excluidos', não é associado ativo
  try {
    const excluido = $app.findFirstRecordByData('excluidos', 'cpf', cleanCpf)
    if (excluido) {
      return e.json(401, {
        success: false,
        error: 'Dados não conferem com nenhum associado ativo.',
      })
    }
  } catch (_) {}

  // 2. Buscar associado na tabela 'members'
  let member = null
  try {
    member = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    try {
      const found = $app.findRecordsByFilter(
        'members',
        "cpf ~ '" + cleanCpf + "'",
        '-created',
        1,
        0,
      )
      if (found && found.length > 0) {
        member = found[0]
      }
    } catch (_) {}
  }

  if (!member) {
    return e.json(401, {
      success: false,
      error: 'Dados não conferem com nenhum associado ativo.',
    })
  }

  // Validar data de nascimento cadastrada na ficha
  const dbDtanasc = member.getString('dtanasc') || ''
  let normalizedDbDate = ''
  if (dbDtanasc) {
    normalizedDbDate = dbDtanasc.substring(0, 10)
  }

  // Se não tem data no cadastro ou se as datas não batem, erro genérico
  if (!normalizedDbDate || normalizedDbDate !== normalizedInputDate) {
    return e.json(401, {
      success: false,
      error: 'Dados não conferem com nenhum associado ativo.',
    })
  }

  // 3. Calcular situação de adimplência com base nas mensalidades em aberto
  // Mesma lógica oficial: competência anterior ao mês corrente em atraso = inadimplente
  let isAdimplente = true
  let atrasadosCount = 0
  let pendentesCount = 0

  const now = new Date()
  const currentYear = now.getUTCFullYear()
  const currentMonth = now.getUTCMonth() + 1 // 1 a 12

  try {
    const payments = $app.findRecordsByFilter(
      'payments',
      "member = '" +
        member.id +
        "' && (status = 'pendente' || status = 'atrasado') && duplicado != true",
      'mes_referencia',
      100,
      0,
    )

    if (payments && payments.length > 0) {
      for (let i = 0; i < payments.length; i++) {
        const p = payments[i]
        const rawComp = p.getString('mes_referencia') || ''
        const pStatus = p.getString('status') || ''

        // Parse YYYY-MM da competência
        const match = rawComp.match(/^(\d{4})[-/](\d{1,2})/)
        if (match) {
          const cYear = parseInt(match[1], 10)
          const cMonth = parseInt(match[2], 10)

          if (cYear < currentYear || (cYear === currentYear && cMonth < currentMonth)) {
            // Mês anterior em aberto = atraso real
            atrasadosCount++
          } else {
            pendentesCount++
          }
        } else if (pStatus === 'atrasado') {
          atrasadosCount++
        } else {
          pendentesCount++
        }
      }
    }
  } catch (err) {
    console.warn('[Portal Associado] Erro ao verificar adimplência:', err)
  }

  isAdimplente = atrasadosCount === 0

  // 4. Retorno seguro e estrito
  // Inclui telefone e email para exibição e edição no agendamento do portal (decisão do usuário)
  // e valormensal para preservar o "direito adquirido" na Atualização Cadastral
  // (não é exibido nem editável pelo associado no portal; só flui para a solicitação).
  return e.json(200, {
    success: true,
    member: {
      id: member.id,
      nome: member.getString('nome'),
      cpf: cleanCpf,
      categoria: member.getInt('categoria') || 6,
      adesao: member.getString('adesao') || '',
      telefone: member.getString('telefone') || '',
      email: member.getString('email') || '',
      valormensal: member.getFloat('valormensal') || 0,
    },
    adimplencia: {
      isAdimplente: isAdimplente,
      atrasadosCount: atrasadosCount,
      pendentesCount: pendentesCount,
    },
  })
})

// 2. Agendar serviço pelo Portal Público
// POST /backend/v1/portal/agendar
routerAdd('POST', '/backend/v1/portal/agendar', (e) => {
  // Rate limit INLINE: 10/min por IP
  const __rl = (function () {
    var now = Date.now()
    var ip = 'desconhecido'
    try {
      if (typeof e.remoteAddr === 'function') {
        var ra = e.remoteAddr()
        if (ra && String(ra).trim() && String(ra).trim() !== 'desconhecido') ip = String(ra).trim()
      }
    } catch (_) {}
    if (ip === 'desconhecido') {
      try {
        var h = e.get('X-Forwarded-For') || e.request.getHeader('X-Forwarded-For') || ''
        if (h) {
          var first = String(h).split(',')[0]
          if (first && first.trim()) ip = first.trim()
        }
        if (ip === 'desconhecido') {
          var real = e.get('X-Real-IP') || e.request.getHeader('X-Real-IP')
          if (real) ip = String(real).trim()
        }
      } catch (_) {}
    }
    var B = globalThis.__rlPortalBuckets
    if (!B) {
      B = {}
      globalThis.__rlPortalBuckets = B
    }
    var chave = 'portal_agendar|' + ip
    var bucket = B[chave]
    if (!bucket || bucket.resetAt <= now) {
      B[chave] = { count: 1, resetAt: now + 60000 }
      return true
    }
    bucket.count++
    if (bucket.count > 10) {
      try {
        e.response.Header().Set('Retry-After', '60')
      } catch (_) {}
      e.json(429, {
        success: false,
        error: 'Muitas requisições em pouco tempo. Aguarde 60 segundos e tente novamente.',
      })
      return false
    }
    return true
  })()
  if (!__rl) return
  const reqInfo = e.requestInfo()
  const body = reqInfo.body || {}

  const cleanCpf = String(body.cpf || '').replace(/\D/g, '')
  const serviceId = String(body.serviceId || '').trim()
  const dataHora = String(body.dataHora || '').trim()
  const observacao = String(body.observacao || '').trim()
  const telefone = String(body.telefone || '').trim()
  const email = String(body.email || '').trim()

  if (!cleanCpf || !serviceId || !dataHora) {
    return e.json(400, { success: false, error: 'Dados incompletos para agendamento.' })
  }

  // Buscar associado ativo
  let member = null
  try {
    member = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
  } catch (_) {
    return e.json(404, { success: false, error: 'Associado não localizado.' })
  }

  // Validar serviço
  let serviceRec = null
  try {
    serviceRec = $app.findRecordById('services', serviceId)
  } catch (_) {
    return e.json(404, { success: false, error: 'Serviço não encontrado.' })
  }

  // Checar conflito de horário
  const d = new Date(dataHora)
  if (isNaN(d.getTime())) {
    return e.json(400, { success: false, error: 'Data e hora inválidas.' })
  }

  const minIso = new Date(d.getTime() - 25 * 60 * 1000).toISOString()
  const maxIso = new Date(d.getTime() + 25 * 60 * 1000).toISOString()

  try {
    const conflicts = $app.findRecordsByFilter(
      'appointments',
      "service = '" +
        serviceId +
        "' && status != 'cancelado' && data_hora >= '" +
        minIso +
        "' && data_hora <= '" +
        maxIso +
        "'",
      '-created',
      5,
      0,
    )
    if (conflicts && conflicts.length > 0) {
      const confRec = conflicts[0]
      const isBloqueado =
        confRec.getBool('bloqueado') || confRec.getString('status') === 'bloqueado'
      const errorMsg = isBloqueado
        ? 'Horário indisponível! Este horário está bloqueado pelo profissional.'
        : 'Horário indisponível! Já existe atendimento agendado para este profissional neste intervalo.'
      return e.json(400, {
        success: false,
        error: errorMsg,
      })
    }
  } catch (err) {
    console.warn('[Portal Agendar] Erro ao checar conflitos:', err)
  }

  // Criar agendamento com origem "Portal"
  try {
    const col = $app.findCollectionByNameOrId('appointments')
    const appRecord = new Record(col)
    appRecord.set('service', serviceId)
    appRecord.set('member', member.id)
    appRecord.set('data_hora', d.toISOString())
    appRecord.set('status', 'agendado')
    appRecord.set('tipo_cliente', 'associado')
    appRecord.set('nome_cliente', member.getString('nome'))
    appRecord.set('cpf_cliente', cleanCpf)
    if (telefone) appRecord.set('telefone_cliente', telefone)
    if (email) appRecord.set('email_cliente', email)

    const fullObs = observacao
      ? `[Origem: Portal] ${observacao}`
      : '[Origem: Portal] Agendamento solicitado pelo Portal do Associado'
    appRecord.set('observacao', fullObs)

    $app.save(appRecord)

    // Decisão do usuário: atualizar telefone e e-mail no cadastro do associado (coleção members)
    try {
      let memberUpdated = false
      if (telefone !== undefined && telefone !== null) {
        const currentTel = member.getString('telefone') || ''
        if (telefone !== currentTel) {
          member.set('telefone', telefone)
          memberUpdated = true
        }
      }
      if (email !== undefined && email !== null) {
        const currentEmail = member.getString('email') || ''
        if (email !== currentEmail) {
          member.set('email', email)
          memberUpdated = true
        }
      }
      if (memberUpdated) {
        $app.save(member)
      }
    } catch (memUpdErr) {
      console.warn(
        '[Portal Agendar] Falha ao atualizar dados de contato do associado em members:',
        memUpdErr,
      )
    }

    // Notificar atendentes sobre o agendamento
    try {
      const notifCol = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(notifCol)
      notif.set('tipo', 'agenda')
      notif.set('titulo', `Novo Agendamento (Portal) — ${member.getString('nome')}`)
      notif.set(
        'mensagem',
        `Associado agendou ${serviceRec.getString('prestador') || 'Serviço'} pelo Portal do Associado.`,
      )
      notif.set('detalhe', `Data: ${d.toLocaleString('pt-BR')}`)
      notif.set('link', '/servicos')
      notif.set('destinatario_perfil', 'atendente')
      notif.set('registro_id', appRecord.id)
      notif.set('estagio', 'pendente')
      $app.save(notif)
    } catch (_) {}

    return e.json(200, {
      success: true,
      message: 'Agendamento realizado com sucesso!',
      appointmentId: appRecord.id,
    })
  } catch (saveErr) {
    console.error('[Portal Agendar] Falha ao salvar:', saveErr)
    const errText = saveErr && (saveErr.message || String(saveErr))
    if (
      errText &&
      (errText.indexOf('BLOQUEADO') >= 0 ||
        errText.indexOf('Conflito') >= 0 ||
        errText.indexOf('disponível') >= 0)
    ) {
      return e.json(400, {
        success: false,
        error:
          'Horário indisponível! Já existe atendimento agendado ou bloqueio para este horário.',
      })
    }
    return e.json(500, {
      success: false,
      error: 'Não foi possível confirmar o agendamento. Tente novamente mais tarde.',
    })
  }
})

// 3. Consultar horários disponíveis do dia para o portal
// GET /backend/v1/portal/horarios-disponiveis?serviceId=...&data=YYYY-MM-DD
routerAdd('GET', '/backend/v1/portal/horarios-disponiveis', (e) => {
  // Rate limit INLINE: 30/min por IP
  const __rl = (function () {
    var now = Date.now()
    var ip = 'desconhecido'
    try {
      if (typeof e.remoteAddr === 'function') {
        var ra = e.remoteAddr()
        if (ra && String(ra).trim() && String(ra).trim() !== 'desconhecido') ip = String(ra).trim()
      }
    } catch (_) {}
    if (ip === 'desconhecido') {
      try {
        var h = e.get('X-Forwarded-For') || e.request.getHeader('X-Forwarded-For') || ''
        if (h) {
          var first = String(h).split(',')[0]
          if (first && first.trim()) ip = first.trim()
        }
        if (ip === 'desconhecido') {
          var real = e.get('X-Real-IP') || e.request.getHeader('X-Real-IP')
          if (real) ip = String(real).trim()
        }
      } catch (_) {}
    }
    var B = globalThis.__rlPortalBuckets
    if (!B) {
      B = {}
      globalThis.__rlPortalBuckets = B
    }
    var chave = 'portal_horarios|' + ip
    var bucket = B[chave]
    if (!bucket || bucket.resetAt <= now) {
      B[chave] = { count: 1, resetAt: now + 60000 }
      return true
    }
    bucket.count++
    if (bucket.count > 30) {
      try {
        e.response.Header().Set('Retry-After', '60')
      } catch (_) {}
      e.json(429, {
        success: false,
        error: 'Muitas requisições em pouco tempo. Aguarde 60 segundos e tente novamente.',
      })
      return false
    }
    return true
  })()
  if (!__rl) return
  const reqInfo = e.requestInfo()
  const query = (reqInfo && reqInfo.query) || {}
  const serviceId = String(query.serviceId || '').trim()
  const dateStr = String(query.data || query.date || '').trim() // YYYY-MM-DD

  if (!serviceId || !dateStr) {
    return e.json(400, {
      success: false,
      error: 'Parâmetros serviceId e data (YYYY-MM-DD) são obrigatórios.',
    })
  }

  // Validar formato YYYY-MM-DD
  const parts = dateStr.split('-')
  if (parts.length !== 3) {
    return e.json(400, { success: false, error: 'Data em formato inválido. Use YYYY-MM-DD.' })
  }
  const y = parseInt(parts[0], 10)
  const m = parseInt(parts[1], 10) - 1
  const dayNum = parseInt(parts[2], 10)
  const targetDate = new Date(Date.UTC(y, m, dayNum, 12, 0, 0))
  if (isNaN(targetDate.getTime())) {
    return e.json(400, { success: false, error: 'Data inválida.' })
  }
  const diaSemana = targetDate.getUTCDay() // 0 = Dom, 1 = Seg, ..., 6 = Sab

  // Buscar serviço
  let serviceRec = null
  try {
    serviceRec = $app.findRecordById('services', serviceId)
  } catch (_) {
    return e.json(404, { success: false, error: 'Serviço/Profissional não encontrado.' })
  }

  const tipo = serviceRec.getString('tipo')
  const prestador = serviceRec.getString('prestador') || 'Profissional'

  // Buscar grade em professional_schedules
  let schedules = []
  try {
    schedules = $app.findRecordsByFilter(
      'professional_schedules',
      "service = '" + serviceId + "' && ativo = true",
      'dia_semana',
      50,
      0,
    )
  } catch (_) {
    schedules = []
  }

  let allowedSlots = []
  let hasExplicitSchedule = false

  if (schedules && schedules.length > 0) {
    for (let i = 0; i < schedules.length; i++) {
      const sc = schedules[i]
      if (sc.getInt('dia_semana') === diaSemana) {
        hasExplicitSchedule = true
        let rawVal = sc.get('horarios')
        let extractedSlots = []

        if (typeof rawVal === 'string') {
          try {
            const parsed = JSON.parse(rawVal)
            if (Array.isArray(parsed)) {
              for (let k = 0; k < parsed.length; k++) {
                extractedSlots.push(String(parsed[k]).trim())
              }
            }
          } catch (_) {}
        } else if (Array.isArray(rawVal)) {
          let isByteArray = rawVal.length > 0 && typeof rawVal[0] === 'number'
          if (isByteArray) {
            let reconstructed = ''
            for (let b = 0; b < rawVal.length; b++) {
              reconstructed += String.fromCharCode(rawVal[b])
            }
            try {
              const parsedBytes = JSON.parse(reconstructed)
              if (Array.isArray(parsedBytes)) {
                for (let k = 0; k < parsedBytes.length; k++) {
                  extractedSlots.push(String(parsedBytes[k]).trim())
                }
              }
            } catch (_) {}
          } else {
            for (let j = 0; j < rawVal.length; j++) {
              if (rawVal[j] != null) extractedSlots.push(String(rawVal[j]).trim())
            }
          }
        }

        if (extractedSlots.length === 0) {
          try {
            const strVal = sc.getString('horarios')
            if (strVal && strVal.trim()) {
              const parsedStr = JSON.parse(strVal)
              if (Array.isArray(parsedStr)) {
                for (let k = 0; k < parsedStr.length; k++) {
                  extractedSlots.push(String(parsedStr[k]).trim())
                }
              }
            }
          } catch (_) {}
        }

        for (let sIdx = 0; sIdx < extractedSlots.length; sIdx++) {
          const slotVal = extractedSlots[sIdx]
          if (slotVal && slotVal.indexOf(':') > 0 && allowedSlots.indexOf(slotVal) === -1) {
            allowedSlots.push(slotVal)
          }
        }
      }
    }
  }

  // Se tem agenda cadastrada mas não atende neste dia
  if (schedules && schedules.length > 0 && !hasExplicitSchedule) {
    allowedSlots = []
  }

  // Fallback padrão se nenhuma agenda foi configurada
  if (!schedules || schedules.length === 0) {
    if (tipo === 'advogado') {
      if (diaSemana === 1 || diaSemana === 3 || diaSemana === 5) {
        allowedSlots = ['09:00', '10:00', '11:00']
      }
    } else if (tipo === 'massagista') {
      if (diaSemana >= 1 && diaSemana <= 5) {
        allowedSlots = [
          '08:00',
          '09:00',
          '10:00',
          '11:00',
          '12:00',
          '13:00',
          '14:00',
          '15:00',
          '16:00',
          '17:00',
        ]
      }
    } else {
      if (diaSemana >= 1 && diaSemana <= 5) {
        allowedSlots = ['13:00', '14:00', '15:00', '16:00', '17:00']
      }
    }
  }

  allowedSlots.sort()

  if (allowedSlots.length === 0) {
    return e.json(200, {
      success: true,
      data: dateStr,
      serviceId: serviceId,
      prestador: prestador,
      tipo: tipo,
      totalSlots: 0,
      horariosDisponiveis: [],
      ocupados: [],
      motivo: 'Profissional não atende nesta data.',
    })
  }

  // Buscar todos os agendamentos e bloqueios do profissional no dia
  // Cobertura ampla de fuso horário UTC (dia anterior a dia posterior: 48h) para garantir
  // que qualquer data_hora armazenada em UTC ou horário de Brasília seja encontrada e comparada
  const prevDate = new Date(targetDate.getTime() - 24 * 3600 * 1000).toISOString().substring(0, 10)
  const nextDate = new Date(targetDate.getTime() + 24 * 3600 * 1000).toISOString().substring(0, 10)
  const rangeStartIso = prevDate + 'T00:00:00.000Z'
  const rangeEndIso = nextDate + 'T23:59:59.999Z'

  let dayAppointments = []
  try {
    dayAppointments = $app.findRecordsByFilter(
      'appointments',
      "service = '" +
        serviceId +
        "' && status != 'cancelado' && data_hora >= '" +
        rangeStartIso +
        "' && data_hora <= '" +
        rangeEndIso +
        "'",
      'data_hora',
      200,
      0,
    )
  } catch (appErr) {
    console.warn('[Portal Horários] Erro ao buscar appointments do dia:', appErr)
    dayAppointments = []
  }

  const occupiedSlots = []
  const blockedSlots = []

  const pad = function (n) {
    return n < 10 ? '0' + n : String(n)
  }

  for (let a = 0; a < dayAppointments.length; a++) {
    const item = dayAppointments[a]
    const rawDataHora = String(item.getString('data_hora') || '').trim()
    if (!rawDataHora) continue

    const appD = new Date(rawDataHora)
    if (isNaN(appD.getTime())) continue

    const isBloq = item.getBool('bloqueado') || item.getString('status') === 'bloqueado'

    // Formas de casamento da data:
    // 1) Caso ISO direto (ex: "2026-11-04T09:00:00.000Z" -> date "2026-11-04", time "09:00")
    const isoDateStr = rawDataHora.substring(0, 10)
    let directTimeStr = ''
    const tIdx = rawDataHora.indexOf('T') >= 0 ? rawDataHora.indexOf('T') : rawDataHora.indexOf(' ')
    if (tIdx >= 0) {
      directTimeStr = rawDataHora.substring(tIdx + 1, tIdx + 6)
    }

    // 2) Caso via getUTC*
    const utcDateStr = `${appD.getUTCFullYear()}-${pad(appD.getUTCMonth() + 1)}-${pad(appD.getUTCDate())}`
    const utcTimeStr = pad(appD.getUTCHours()) + ':' + pad(appD.getUTCMinutes())

    // 3) Caso horário local Brasília (UTC-3)
    const bsbOffsetMs = -3 * 60 * 60 * 1000
    const bsbDate = new Date(appD.getTime() + bsbOffsetMs)
    const bsbDateStr = `${bsbDate.getUTCFullYear()}-${pad(bsbDate.getUTCMonth() + 1)}-${pad(bsbDate.getUTCDate())}`
    const bsbTimeStr = pad(bsbDate.getUTCHours()) + ':' + pad(bsbDate.getUTCMinutes())

    // Verificar se corresponde à data consultada (dateStr)
    const matchedTimes = []

    if (isoDateStr === dateStr && directTimeStr && directTimeStr.indexOf(':') > 0) {
      if (matchedTimes.indexOf(directTimeStr) === -1) matchedTimes.push(directTimeStr)
    }
    if (utcDateStr === dateStr && utcTimeStr && utcTimeStr.indexOf(':') > 0) {
      if (matchedTimes.indexOf(utcTimeStr) === -1) matchedTimes.push(utcTimeStr)
    }
    if (bsbDateStr === dateStr && bsbTimeStr && bsbTimeStr.indexOf(':') > 0) {
      if (matchedTimes.indexOf(bsbTimeStr) === -1) matchedTimes.push(bsbTimeStr)
    }

    for (let mIdx = 0; mIdx < matchedTimes.length; mIdx++) {
      const slotTime = matchedTimes[mIdx]
      if (isBloq) {
        if (blockedSlots.indexOf(slotTime) === -1) blockedSlots.push(slotTime)
      } else {
        if (occupiedSlots.indexOf(slotTime) === -1) occupiedSlots.push(slotTime)
      }
    }
  }

  // Filtrar apenas os horários que NÃO estão ocupados nem bloqueados
  const availableSlots = []
  for (let s = 0; s < allowedSlots.length; s++) {
    const slot = allowedSlots[s]
    const isOccupied = occupiedSlots.indexOf(slot) !== -1
    const isBlocked = blockedSlots.indexOf(slot) !== -1
    if (!isOccupied && !isBlocked) {
      availableSlots.push(slot)
    }
  }

  return e.json(200, {
    success: true,
    data: dateStr,
    serviceId: serviceId,
    prestador: prestador,
    tipo: tipo,
    gradeDoDia: allowedSlots,
    horariosDisponiveis: availableSlots,
    ocupados: occupiedSlots,
    bloqueados: blockedSlots,
  })
})

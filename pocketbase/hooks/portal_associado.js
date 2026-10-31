// pocketbase/hooks/portal_associado.js
// Endpoints públicos para o Portal do Associado (autoatendimento sem login)

// 1. Identificação segura do associado
// POST /backend/v1/portal/identificar
// Valida CPF + data de nascimento contra associados ATIVOS.
// Se não bater, retorna erro genérico sem expor qual campo falhou.
// Retorna APENAS dados públicos básicos: nome, cpf, categoria, adimplência.
// NUNCA retorna endereço, telefone, e-mail, dependentes, dados bancários ou mensalidades detalhadas.
routerAdd('POST', '/backend/v1/portal/identificar', (e) => {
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
      "member = '" + member.id + "' && (status = 'pendente' || status = 'atrasado')",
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
  return e.json(200, {
    success: true,
    member: {
      id: member.id,
      nome: member.getString('nome'),
      cpf: cleanCpf,
      categoria: member.getInt('categoria') || 6,
      adesao: member.getString('adesao') || '',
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
      return e.json(400, {
        success: false,
        error:
          'Horário indisponível! Já existe atendimento agendado para este profissional neste intervalo.',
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
    return e.json(500, {
      success: false,
      error: 'Não foi possível confirmar o agendamento. Tente novamente mais tarde.',
    })
  }
})

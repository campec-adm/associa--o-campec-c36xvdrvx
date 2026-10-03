// Validação de agendamentos e bloqueios na coleção appointments
// Garante que dia e horário sejam compatíveis com a agenda do profissional, que o slot esteja livre
// e que o mesmo CPF não agende dois profissionais no mesmo dia e horário.
onRecordValidate((e) => {
  const record = e.record
  const serviceId = record.getString('service')
  const dataHoraRaw = record.getString('data_hora')
  const status = record.getString('status')
  const isBloqueio = record.getBool('bloqueado') || status === 'bloqueado'

  // Ignorar validação estrita se o agendamento foi cancelado
  if (status === 'cancelado') {
    e.next()
    return
  }

  if (!serviceId) {
    throw new BadRequestError('O profissional/serviço deve ser informado.')
  }

  if (!dataHoraRaw) {
    throw new BadRequestError('Data e hora do agendamento são obrigatórias.')
  }

  // Obter serviço
  let serviceRecord
  try {
    serviceRecord = $app.findFirstRecordByData('services', 'id', serviceId)
  } catch (_) {
    throw new BadRequestError('Profissional/Serviço não encontrado.')
  }

  const tipo = serviceRecord.getString('tipo')
  const prestador = serviceRecord.getString('prestador') || 'Profissional'

  // Parse da data/hora (UTC no banco / ISO)
  const d = new Date(dataHoraRaw)
  if (isNaN(d.getTime())) {
    throw new BadRequestError('Data e hora inválidas.')
  }

  const diaSemana = d.getUTCDay() // 0 = Domingo, 1 = Segunda, ... 6 = Sábado
  const pad = function (n) {
    return n < 10 ? '0' + n : String(n)
  }
  const horaStr = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes())

  // Se não for bloqueio administrativo/técnico, validar se o dia/horário consta na agenda do profissional
  if (!isBloqueio) {
    // 1. Buscar configuração na coleção professional_schedules para este service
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
        const scDia = sc.getInt('dia_semana')
        if (scDia === diaSemana) {
          hasExplicitSchedule = true

          // Helper inline para extrair array de horários de forma resiliente
          // O campo 'horarios' pode vir como string JSON, array JS, byte slice (Uint8Array / number array com char codes)
          let extractedSlots = []
          let rawVal = sc.get('horarios')

          // Se for string direta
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
            // Verificar se é um array de números (bytes/char codes do JSON no Goja/PocketBase, ex: [91, 34, 48, ...])
            let isByteArray = false
            if (rawVal.length > 0 && typeof rawVal[0] === 'number') {
              isByteArray = true
            }

            if (isByteArray) {
              let reconstructedStr = ''
              for (let b = 0; b < rawVal.length; b++) {
                reconstructedStr += String.fromCharCode(rawVal[b])
              }
              try {
                const parsedBytes = JSON.parse(reconstructedStr)
                if (Array.isArray(parsedBytes)) {
                  for (let k = 0; k < parsedBytes.length; k++) {
                    extractedSlots.push(String(parsedBytes[k]).trim())
                  }
                }
              } catch (_) {}
            } else {
              // Array de strings ou objetos
              for (let j = 0; j < rawVal.length; j++) {
                const item = rawVal[j]
                if (typeof item === 'string') {
                  extractedSlots.push(item.trim())
                } else if (item != null) {
                  extractedSlots.push(String(item).trim())
                }
              }
            }
          }

          // Fallback: tentar sc.getString('horarios') caso rawVal tenha retornado vazio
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
            // Aceitar apenas strings válidas de horário (ex.: HH:mm) e nunca lixo/código de caractere
            if (slotVal && slotVal.indexOf(':') > 0 && allowedSlots.indexOf(slotVal) === -1) {
              allowedSlots.push(slotVal)
            }
          }
        }
      }
    }

    // Se o profissional tem agendas cadastradas mas NÃO para este dia da semana:
    if (schedules && schedules.length > 0 && !hasExplicitSchedule) {
      // Mensagem clara em português ao operador
      let diasPermitidos = []
      for (let i = 0; i < schedules.length; i++) {
        const dNum = schedules[i].getInt('dia_semana')
        if (dNum === 1) diasPermitidos.push('2ª')
        else if (dNum === 2) diasPermitidos.push('3ª')
        else if (dNum === 3) diasPermitidos.push('4ª')
        else if (dNum === 4) diasPermitidos.push('5ª')
        else if (dNum === 5) diasPermitidos.push('6ª')
        else if (dNum === 6) diasPermitidos.push('Sábado')
        else if (dNum === 0) diasPermitidos.push('Domingo')
      }
      const diasStr = diasPermitidos.length > 0 ? diasPermitidos.join(', ') : 'dias específicos'
      throw new BadRequestError(
        'O profissional (' +
          prestador +
          ') não atende no dia selecionado. Atendimento somente em: ' +
          diasStr +
          '. Escolha um horário disponível na agenda dele.',
      )
    }

    // Fallback para regras padrão caso nenhuma agenda tenha sido configurada na coleção:
    if (!schedules || schedules.length === 0) {
      if (tipo === 'advogado') {
        // Advogado: seg(1), qua(3), sex(5) -> 09:00, 10:00, 11:00
        if (diaSemana === 1 || diaSemana === 3 || diaSemana === 5) {
          allowedSlots = ['09:00', '10:00', '11:00']
        } else {
          throw new BadRequestError(
            'O profissional atende somente 2ª, 4ª e 6ª feiras das 09:00 às 11:00. Escolha um horário disponível na agenda dele.',
          )
        }
      } else if (tipo === 'massagista') {
        // Massagista: dias úteis 08:00–18:00 (slots 08:00 a 17:00)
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
        } else {
          throw new BadRequestError(
            'O profissional atende somente em dias úteis (08:00 às 18:00). Escolha um horário disponível na agenda dele.',
          )
        }
      } else {
        // Demais: dias úteis tarde 13:00–17:00
        if (diaSemana >= 1 && diaSemana <= 5) {
          allowedSlots = ['13:00', '14:00', '15:00', '16:00', '17:00']
        } else {
          throw new BadRequestError(
            'O profissional atende somente em dias úteis pela tarde (13:00 às 17:00). Escolha um horário disponível na agenda dele.',
          )
        }
      }
    }

    // Validar se o horário escolhido consta na lista de horários permitidos do profissional
    let horarioValido = false
    for (let k = 0; k < allowedSlots.length; k++) {
      if (allowedSlots[k] === horaStr) {
        horarioValido = true
        break
      }
    }

    if (!horarioValido) {
      const slotsStr =
        allowedSlots.length > 0 ? allowedSlots.join(', ') : 'nenhum horário cadastrado'
      throw new BadRequestError(
        'O horário ' +
          horaStr +
          ' não está disponível na agenda do profissional. Horários permitidos neste dia: ' +
          slotsStr +
          '. Escolha um horário disponível na agenda dele.',
      )
    }
  }

  // 2. Validar conflito do profissional: verificar se o slot já está ocupado por outro agendamento ativo ou bloqueio
  const targetTime = d.getTime()
  const minTime = new Date(targetTime - 25 * 60 * 1000).toISOString()
  const maxTime = new Date(targetTime + 25 * 60 * 1000).toISOString()

  let existing = []
  try {
    let filter =
      "service = '" +
      serviceId +
      "' && status != 'cancelado' && data_hora >= '" +
      minTime +
      "' && data_hora <= '" +
      maxTime +
      "'"
    if (record.id) {
      filter += " && id != '" + record.id + "'"
    }
    existing = $app.findRecordsByFilter('appointments', filter, 'data_hora', 10, 0)
  } catch (_) {
    existing = []
  }

  if (existing && existing.length > 0) {
    const conflito = existing[0]
    if (conflito.getBool('bloqueado') || conflito.getString('status') === 'bloqueado') {
      throw new BadRequestError(
        'Este horário está BLOQUEADO pelo profissional ou pela administração.',
      )
    }
    throw new BadRequestError(
      'Conflito de horário! Já existe um atendimento agendado para este profissional neste intervalo.',
    )
  }

  // 3. Validar choque de horário por CPF (mesmo cliente com 2 profissionais no mesmo dia e horário)
  if (!isBloqueio) {
    // Normalizar CPF do registro atual (remover pontuação)
    let rawCpf = record.getString('cpf_cliente') || ''
    let cleanCpf = rawCpf.replace(/\D/g, '')

    // Se cpf_cliente estiver vazio mas houver member vinculado, buscar CPF em members
    const memberId = record.getString('member')
    if (!cleanCpf && memberId) {
      try {
        const memRec = $app.findFirstRecordByData('members', 'id', memberId)
        if (memRec) {
          const mCpf = memRec.getString('cpf') || ''
          cleanCpf = mCpf.replace(/\D/g, '')
        }
      } catch (_) {}
    }

    if (cleanCpf) {
      // Buscar todos os agendamentos ativos na mesma faixa de data_hora (em qualquer serviço)
      let sameIntervalApps = []
      try {
        let sameTimeFilter =
          "status != 'cancelado' && data_hora >= '" +
          minTime +
          "' && data_hora <= '" +
          maxTime +
          "'"
        if (record.id) {
          sameTimeFilter += " && id != '" + record.id + "'"
        }
        sameIntervalApps = $app.findRecordsByFilter(
          'appointments',
          sameTimeFilter,
          'data_hora',
          50,
          0,
        )
      } catch (_) {
        sameIntervalApps = []
      }

      for (let m = 0; m < sameIntervalApps.length; m++) {
        const item = sameIntervalApps[m]
        if (item.getString('status') === 'cancelado') continue

        let itemCleanCpf = (item.getString('cpf_cliente') || '').replace(/\D/g, '')
        const itemMemId = item.getString('member')
        if (!itemCleanCpf && itemMemId) {
          try {
            const mRecord = $app.findFirstRecordByData('members', 'id', itemMemId)
            if (mRecord) {
              itemCleanCpf = (mRecord.getString('cpf') || '').replace(/\D/g, '')
            }
          } catch (_) {}
        }

        if (itemCleanCpf && itemCleanCpf === cleanCpf) {
          // Identificar prestador conflitante
          let conflictServicePrestador = 'outro profissional'
          const conflictServiceId = item.getString('service')
          if (conflictServiceId) {
            try {
              const cService = $app.findFirstRecordByData('services', 'id', conflictServiceId)
              if (cService) {
                conflictServicePrestador = cService.getString('prestador') || 'outro profissional'
              }
            } catch (_) {}
          }

          throw new BadRequestError(
            'Este associado/interessado já possui atendimento agendado com ' +
              conflictServicePrestador +
              ' neste mesmo dia e horário.',
          )
        }
      }
    }
  }

  e.next()
}, 'appointments')

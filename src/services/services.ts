import pb from '@/lib/pocketbase/client'
import {
  ServiceItem,
  Appointment,
  ProfessionalSchedule,
  NonMember,
  Member,
  Payment,
} from '@/types/association'
import {
  isCompetenciaVencida,
  isCompetenciaMesCorrente,
  isFormaHolerite,
  isCompetenciaHoleritePendente,
} from '@/lib/competencia'

// =================== SERVIÇOS / PROFISSIONAIS ===================
export async function getServices() {
  return await pb.collection('services').getFullList<ServiceItem>({
    sort: 'tipo,prestador',
  })
}

export async function createService(data: Partial<ServiceItem>) {
  return await pb.collection('services').create<ServiceItem>(data)
}

export async function updateService(id: string, data: Partial<ServiceItem>) {
  return await pb.collection('services').update<ServiceItem>(id, data)
}

export async function deleteService(id: string) {
  return await pb.collection('services').delete(id)
}

// =================== CONFIGURAÇÃO DE HORÁRIOS POR PROFISSIONAL ===================
export async function getProfessionalSchedules(serviceId?: string) {
  const filter = serviceId && serviceId !== 'todos' ? `service = '${serviceId}'` : ''
  return await pb.collection('professional_schedules').getFullList<ProfessionalSchedule>({
    filter,
    sort: 'dia_semana',
    expand: 'service',
  })
}

export async function saveProfessionalSchedule(data: {
  service: string
  dia_semana: number
  horarios: string[]
  ativo?: boolean
}) {
  // Buscar se já existe configuração para este service + dia
  const existing = await pb
    .collection('professional_schedules')
    .getList<ProfessionalSchedule>(1, 1, {
      filter: `service = '${data.service}' && dia_semana = ${data.dia_semana}`,
    })

  if (existing.items.length > 0) {
    return await pb
      .collection('professional_schedules')
      .update<ProfessionalSchedule>(existing.items[0].id, {
        horarios: data.horarios,
        ativo: data.ativo ?? true,
      })
  } else {
    return await pb.collection('professional_schedules').create<ProfessionalSchedule>({
      service: data.service,
      dia_semana: data.dia_semana,
      horarios: data.horarios,
      ativo: data.ativo ?? true,
    })
  }
}

export async function deleteProfessionalSchedule(id: string) {
  return await pb.collection('professional_schedules').delete(id)
}

// =================== NÃO SÓCIOS ===================
export async function findNonMemberByCpf(cpf: string) {
  const cleanCpf = cpf.replace(/\D/g, '').trim()
  if (!cleanCpf) return null

  try {
    const list = await pb.collection('non_members').getList<NonMember>(1, 1, {
      filter: `cpf = '${cleanCpf}'`,
    })
    return list.items[0] || null
  } catch {
    return null
  }
}

export async function saveNonMember(data: {
  cpf: string
  nome: string
  telefone?: string
  email?: string
}) {
  const cleanCpf = data.cpf.replace(/\D/g, '').trim()
  if (!cleanCpf) throw new Error('CPF é obrigatório.')

  const existing = await findNonMemberByCpf(cleanCpf)
  if (existing) {
    return await pb.collection('non_members').update<NonMember>(existing.id, {
      nome: data.nome.trim(),
      telefone: data.telefone?.trim(),
      email: data.email?.trim(),
    })
  } else {
    return await pb.collection('non_members').create<NonMember>({
      cpf: cleanCpf,
      nome: data.nome.trim(),
      telefone: data.telefone?.trim(),
      email: data.email?.trim(),
    })
  }
}

// =================== AGENDAMENTOS & BLOQUEIOS ===================
export async function getAppointments(startDate?: string, endDate?: string, serviceId?: string) {
  const filters: string[] = []

  if (startDate) {
    filters.push(`data_hora >= '${startDate}'`)
  }
  if (endDate) {
    filters.push(`data_hora <= '${endDate}'`)
  }
  if (serviceId && serviceId !== 'todos') {
    filters.push(`service = '${serviceId}'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('appointments').getFullList<Appointment>({
    filter,
    sort: 'data_hora',
    expand: 'service,member',
  })
}

export async function getMemberAppointments(memberId: string) {
  return await pb.collection('appointments').getFullList<Appointment>({
    filter: `member = '${memberId}'`,
    sort: '-data_hora',
    expand: 'service',
  })
}

export async function createAppointment(data: {
  service: string
  member?: string
  data_hora: string
  status: 'agendado' | 'realizado' | 'cancelado' | 'bloqueado'
  tipo_cliente?: 'associado' | 'nao_socio' | 'bloqueio'
  nome_cliente?: string
  cpf_cliente?: string
  telefone_cliente?: string
  email_cliente?: string
  bloqueado?: boolean
  motivo_bloqueio?: string
  bloqueado_por?: string
  observacao?: string
}) {
  const isBloqueio = data.bloqueado || data.status === 'bloqueado'

  // Validação de data/hora no frontend
  const d = new Date(data.data_hora)
  if (isNaN(d.getTime())) {
    throw new Error('Data e hora inválidas.')
  }

  // 1. Validar se o dia e horário constam na agenda do profissional (para agendamentos comuns)
  if (!isBloqueio) {
    // Buscar serviço
    const serviceRec = await pb.collection('services').getOne<ServiceItem>(data.service)
    const tipo = serviceRec.tipo
    const prestador = serviceRec.prestador || 'Profissional'

    const diaSemana = d.getUTCDay() // 0 = Dom, 1 = Seg, ... 6 = Sab
    const pad = (n: number) => (n < 10 ? '0' + n : String(n))
    const horaStr = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`

    // Buscar configurações de agenda cadastradas
    const allSchedules = await pb
      .collection('professional_schedules')
      .getFullList<ProfessionalSchedule>({
        filter: 'ativo = true',
      })

    const schedules = allSchedules.filter((sc) => {
      const sServiceId =
        typeof sc.service === 'string' ? sc.service : (sc.service as { id?: string })?.id
      return sServiceId === data.service && sc.ativo !== false
    })

    let allowedSlots: string[] = []
    let hasExplicitSchedule = false

    if (schedules && schedules.length > 0) {
      for (const sc of schedules) {
        if (Number(sc.dia_semana) === Number(diaSemana)) {
          hasExplicitSchedule = true
          let rawHorarios: unknown = sc.horarios
          if (typeof rawHorarios === 'string') {
            try {
              rawHorarios = JSON.parse(rawHorarios)
            } catch {
              rawHorarios = []
            }
          }
          if (Array.isArray(rawHorarios)) {
            allowedSlots.push(...rawHorarios.map((h) => String(h).trim()))
          }
        }
      }

      if (!hasExplicitSchedule) {
        const diaNomesMap: Record<number, string> = {
          1: '2ª',
          2: '3ª',
          3: '4ª',
          4: '5ª',
          5: '6ª',
          6: 'Sábado',
          0: 'Domingo',
        }
        const diasPermitidos = schedules
          .map((s) => diaNomesMap[Number(s.dia_semana)] || `${s.dia_semana}`)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(', ')
        throw new Error(
          `O profissional (${prestador}) não atende no dia selecionado. Atendimento somente em: ${diasPermitidos}. Escolha um horário disponível na agenda dele.`,
        )
      }
    } else {
      // Regras padrão quando ainda não há registro em professional_schedules
      if (tipo === 'advogado') {
        if ([1, 3, 5].includes(Number(diaSemana))) {
          allowedSlots = ['09:00', '10:00', '11:00']
        } else {
          throw new Error(
            'O profissional atende somente 2ª, 4ª e 6ª feiras das 09:00 às 11:00. Escolha um horário disponível na agenda dele.',
          )
        }
      } else if (tipo === 'massagista') {
        if ([1, 2, 3, 4, 5].includes(Number(diaSemana))) {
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
          throw new Error(
            'O profissional atende somente em dias úteis (08:00 às 18:00). Escolha um horário disponível na agenda dele.',
          )
        }
      } else {
        if ([1, 2, 3, 4, 5].includes(Number(diaSemana))) {
          allowedSlots = ['13:00', '14:00', '15:00', '16:00', '17:00']
        } else {
          throw new Error(
            'O profissional atende somente em dias úteis pela tarde (13:00 às 17:00). Escolha um horário disponível na agenda dele.',
          )
        }
      }
    }

    if (!allowedSlots.includes(horaStr)) {
      const slotsStr =
        allowedSlots.length > 0 ? allowedSlots.join(', ') : 'nenhum horário disponível'
      throw new Error(
        `O horário ${horaStr} não está disponível na agenda do profissional. Horários permitidos neste dia: ${slotsStr}. Escolha um horário disponível na agenda dele.`,
      )
    }
  }

  // 2. Validação de conflito de horário por serviço:
  const targetTime = d.getTime()
  const minTime = new Date(targetTime - 25 * 60 * 1000).toISOString()
  const maxTime = new Date(targetTime + 25 * 60 * 1000).toISOString()

  const conflictCheck = await pb.collection('appointments').getList<Appointment>(1, 5, {
    filter: `service = '${data.service}' && status != 'cancelado' && data_hora >= '${minTime}' && data_hora <= '${maxTime}'`,
  })

  if (conflictCheck.items.length > 0) {
    const existing = conflictCheck.items[0]
    if (existing.bloqueado || existing.status === 'bloqueado') {
      throw new Error('Este horário está BLOQUEADO pelo profissional ou administração.')
    }
    throw new Error(
      'Conflito de horário! Já existe um atendimento agendado para este profissional neste intervalo.',
    )
  }

  // 3. Validação de conflito por CPF (mesmo cliente em profissionais diferentes no mesmo dia e horário)
  if (!isBloqueio) {
    let resolvedCpf = (data.cpf_cliente || '').replace(/\D/g, '')
    if (!resolvedCpf && data.member) {
      try {
        const memRec = await pb.collection('members').getOne<Member>(data.member)
        if (memRec && memRec.cpf) {
          resolvedCpf = memRec.cpf.replace(/\D/g, '')
        }
      } catch (err) {
        console.warn('Erro ao resolver CPF do associado para validação de conflito:', err)
      }
    }

    if (resolvedCpf) {
      // Buscar agendamentos ativos nesta janela de tempo (em qualquer serviço)
      const sameTimeApps = await pb.collection('appointments').getList<Appointment>(1, 50, {
        filter: `status != 'cancelado' && data_hora >= '${minTime}' && data_hora <= '${maxTime}'`,
        expand: 'service,member',
      })

      for (const appItem of sameTimeApps.items) {
        if (appItem.status === 'cancelado') continue
        let itemCpf = (appItem.cpf_cliente || '').replace(/\D/g, '')
        if (!itemCpf && appItem.member) {
          if (appItem.expand?.member?.cpf) {
            itemCpf = appItem.expand.member.cpf.replace(/\D/g, '')
          } else {
            try {
              const m = await pb.collection('members').getOne<Member>(appItem.member)
              if (m && m.cpf) {
                itemCpf = m.cpf.replace(/\D/g, '')
              }
            } catch {
              // ignore
            }
          }
        }

        if (itemCpf && itemCpf === resolvedCpf) {
          let conflictPrestador = appItem.expand?.service?.prestador
          if (!conflictPrestador && appItem.service) {
            try {
              const sRec = await pb.collection('services').getOne<ServiceItem>(appItem.service)
              conflictPrestador = sRec.prestador
            } catch {
              conflictPrestador = 'outro profissional'
            }
          }
          conflictPrestador = conflictPrestador || 'outro profissional'
          throw new Error(
            `Este associado/interessado já possui atendimento agendado com ${conflictPrestador} neste mesmo dia e horário.`,
          )
        }
      }
    }
  }

  // Se for não sócio, persistir ou atualizar na coleção non_members
  if (data.tipo_cliente === 'nao_socio' && data.cpf_cliente && data.nome_cliente) {
    try {
      await saveNonMember({
        cpf: data.cpf_cliente,
        nome: data.nome_cliente,
        telefone: data.telefone_cliente,
        email: data.email_cliente,
      })
    } catch (e) {
      console.warn('Erro ao salvar não sócio:', e)
    }
  }

  return await pb.collection('appointments').create<Appointment>(data)
}

export async function updateAppointment(id: string, data: Partial<Appointment>) {
  return await pb.collection('appointments').update<Appointment>(id, data)
}

export async function deleteAppointment(id: string) {
  return await pb.collection('appointments').delete(id)
}

// Bloquear slot específico
export async function blockAppointmentSlot(params: {
  serviceId: string
  dataHora: string
  motivo?: string
  bloqueadoPor: string
}) {
  return await createAppointment({
    service: params.serviceId,
    data_hora: params.dataHora,
    status: 'bloqueado',
    tipo_cliente: 'bloqueio',
    bloqueado: true,
    motivo_bloqueio: params.motivo || 'Horário bloqueado pelo profissional',
    bloqueado_por: params.bloqueadoPor,
    nome_cliente: 'BLOQUEADO',
  })
}

// Desbloquear slot
export async function unblockAppointmentSlot(appointmentId: string) {
  return await deleteAppointment(appointmentId)
}

// Bloquear múltiplos horários / dia inteiro de um profissional
export async function blockDaySlots(params: {
  serviceId: string
  dateStr: string // Formato YYYY-MM-DD
  slots: string[] // Lista de horários 'HH:mm'
  motivo?: string
  bloqueadoPor: string
}): Promise<{ blockedCount: number; skippedCount: number }> {
  let blockedCount = 0
  let skippedCount = 0

  for (const timeStr of params.slots) {
    const fullIsoDate = `${params.dateStr}T${timeStr}:00.000Z`
    try {
      await blockAppointmentSlot({
        serviceId: params.serviceId,
        dataHora: fullIsoDate,
        motivo: params.motivo || 'Dia bloqueado pela administração',
        bloqueadoPor: params.bloqueadoPor,
      })
      blockedCount++
    } catch (err) {
      console.warn(`Horário ${timeStr} já ocupado ou bloqueado no dia ${params.dateStr}:`, err)
      skippedCount++
    }
  }

  return { blockedCount, skippedCount }
}

// Desbloquear todos os bloqueios de um dia específico para um profissional
export async function unblockDaySlots(params: {
  serviceId: string
  dateStr: string // Formato YYYY-MM-DD
}): Promise<{ unblockedCount: number }> {
  const startIso = `${params.dateStr}T00:00:00.000Z`
  const endIso = `${params.dateStr}T23:59:59.999Z`

  const list = await pb.collection('appointments').getFullList<Appointment>({
    filter: `service = '${params.serviceId}' && (status = 'bloqueado' || bloqueado = true) && data_hora >= '${startIso}' && data_hora <= '${endIso}'`,
  })

  let unblockedCount = 0
  for (const item of list) {
    try {
      await deleteAppointment(item.id)
      unblockedCount++
    } catch (err) {
      console.warn(`Erro ao desbloquear appointment ${item.id}:`, err)
    }
  }

  return { unblockedCount }
}

// =================== VERIFICAÇÃO DE ADIMPLÊNCIA ===================
/**
 * Retorna se o associado está inadimplente.
 *
 * REGRA DO NEGÓCIO (decisão da administração):
 * - Mensalidade pendente do MÊS CORRENTE NÃO é atraso / NÃO acende inadimplência.
 * - Inadimplência ocorre SOMENTE com MÊS VENCIDO: competência de mês ANTERIOR ao atual.
 * - Compara o mês de competência (mes_referencia) com o mês atual via helpers de competencia.ts,
 *   sem conversão indevida de fuso UTC vs Brasil.
 *
 * 🟢 verde = adimplente
 * 🟡 amarelo = inadimplente (possui mês anterior vencido em aberto)
 */
export async function checkMemberAdimplencia(
  memberId: string,
  referenceDate = new Date(),
): Promise<{
  isAdimplente: boolean
  atrasadosCount: number
  pendentesCount: number
  mesCorrentePendente: boolean
}> {
  try {
    const member = await pb.collection('members').getOne<Member>(memberId)
    const ehHolerite = isFormaHolerite(member?.formadesconto)

    const payments = await pb.collection('payments').getFullList<Payment>({
      filter: `member = '${memberId}' && duplicado != true && (status = 'atrasado' || status = 'pendente')`,
    })

    let atrasadosCount = 0
    let pendentesCount = 0
    let mesCorrentePendente = false

    for (const p of payments) {
      if (p.status === 'pago') continue

      // REGRA HOLERITE (mês vencido): competência só é pendência a partir do
      // dia 5 do mês seguinte (ex.: dez/2026 a partir de 05/01/2027)
      if (ehHolerite && !isCompetenciaHoleritePendente(p.mes_referencia, referenceDate)) {
        // Neutra para o holeritista (nem paga, nem em atraso)
        pendentesCount++
        continue
      }

      const isVencido = isCompetenciaVencida(p.mes_referencia, referenceDate)
      const isCorrente = isCompetenciaMesCorrente(p.mes_referencia, referenceDate)

      if (isVencido) {
        // Competência de mês anterior não paga = atraso real que gera inadimplência
        atrasadosCount++
      } else if (isCorrente) {
        // Competência do mês corrente não é atraso; apenas pendente
        pendentesCount++
        mesCorrentePendente = true
      } else {
        // Competência futura pendente
        pendentesCount++
      }
    }

    const isAdimplente = atrasadosCount === 0
    return {
      isAdimplente,
      atrasadosCount,
      pendentesCount,
      mesCorrentePendente,
    }
  } catch (err) {
    console.warn('Erro ao checar adimplência:', err)
    return {
      isAdimplente: true,
      atrasadosCount: 0,
      pendentesCount: 0,
      mesCorrentePendente: false,
    }
  }
}

// =================== ENVIO DE E-MAIL E ICS ===================
export async function sendAppointmentConfirmationEmail(appointmentId: string): Promise<{
  success: boolean
  message: string
  icsContent?: string
  filename?: string
  attachStatus?: string
}> {
  try {
    const res = await pb.send<{
      success: boolean
      message: string
      warning?: string
      icsContent?: string
      filename?: string
      attachStatus?: string
    }>('/backend/v1/agenda/send-confirmation', {
      method: 'POST',
      body: { appointmentId },
    })

    return {
      success: res.success,
      message: res.message || res.warning || 'Solicitação de e-mail processada.',
      icsContent: res.icsContent,
      filename: res.filename,
      attachStatus: res.attachStatus,
    }
  } catch (err: unknown) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Falha ao solicitar envio de e-mail.',
    }
  }
}

/**
 * Gera o conteúdo .ics padrão RFC 5545 para o fuso horário America/Sao_Paulo (horário de Brasília)
 * Usado tanto para download direto no frontend quanto como helper client-side
 */
export function generateAppointmentIcs(params: {
  appointmentId: string
  dataHora: string // ISO string gravada, ex: "2026-10-05T09:00:00.000Z"
  servicoTipo: string
  prestadorNome: string
  nomeAgendado: string
  emailAgendado?: string
  location?: string
}): string {
  const d = new Date(params.dataHora)
  const pad = (n: number) => (n < 10 ? '0' + n : String(n))
  const ano = d.getUTCFullYear()
  const mes = pad(d.getUTCMonth() + 1)
  const dia = pad(d.getUTCDate())
  const hora = pad(d.getUTCHours())
  const min = pad(d.getUTCMinutes())

  const dEnd = new Date(d.getTime() + 60 * 60 * 1000)
  const anoEnd = dEnd.getUTCFullYear()
  const mesEnd = pad(dEnd.getUTCMonth() + 1)
  const diaEnd = pad(dEnd.getUTCDate())
  const horaEnd = pad(dEnd.getUTCHours())
  const minEnd = pad(dEnd.getUTCMinutes())

  const dtStartLocal = `${ano}${mes}${dia}T${hora}${min}00`
  const dtEndLocal = `${anoEnd}${mesEnd}${diaEnd}T${horaEnd}${minEnd}00`

  const nowUtc = new Date()
  const dtStamp = `${nowUtc.getUTCFullYear()}${pad(nowUtc.getUTCMonth() + 1)}${pad(
    nowUtc.getUTCDate(),
  )}T${pad(nowUtc.getUTCHours())}${pad(nowUtc.getUTCMinutes())}00Z`

  const uid = `agenda-${params.appointmentId}@saccampec.org.br`
  const summary = `Atendimento ${(params.servicoTipo || 'ATENDIMENTO').toUpperCase()} - ${
    params.prestadorNome || 'Profissional'
  }`
  const dataFormatada = `${dia}/${mes}/${ano}`
  const horaFormatada = `${hora}:${min}`
  const description = `Agendamento confirmado na CAMPEC.\\nProfissional: ${
    params.prestadorNome
  }\\nInteressado: ${params.nomeAgendado}\\nData: ${dataFormatada} às ${horaFormatada}h.`
  const location = params.location || 'Sede da CAMPEC - Associação Beneficente'

  const safeSummary = summary.replace(/[\r\n]+/g, ' ')
  const safeLocation = location.replace(/[\r\n]+/g, ' ')
  const safeAttendeeEmail = (params.emailAgendado || '').replace(/[\r\n]+/g, '').trim()
  const safeAttendeeName = (params.nomeAgendado || 'Interessado').replace(/[";\r\n]+/g, ' ').trim()

  return [
    'BEGIN:VCALENDAR',
    'PRODID:-//CAMPEC//Agenda de Servicos//PT-BR',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VTIMEZONE',
    'TZID:America/Sao_Paulo',
    'TZURL:http://tzurl.org/zoneinfo-outlook/America/Sao_Paulo',
    'X-LIC-LOCATION:America/Sao_Paulo',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0300',
    'TZOFFSETTO:-0300',
    'TZNAME:BRT',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=America/Sao_Paulo:${dtStartLocal}`,
    `DTEND;TZID=America/Sao_Paulo:${dtEndLocal}`,
    `SUMMARY:${safeSummary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${safeLocation}`,
    'ORGANIZER;CN=CAMPEC:mailto:saccampec@gmail.com',
    `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=${safeAttendeeName}:mailto:${safeAttendeeEmail}`,
    'STATUS:CONFIRMED',
    'SEQUENCE:0',
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

/**
 * Faz download do arquivo .ics gerado diretamente no navegador do usuário
 */
export function downloadCalendarIcs(icsContent: string, filename = 'agendamento-campec.ics') {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

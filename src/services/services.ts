import pb from '@/lib/pocketbase/client'
import {
  ServiceItem,
  Appointment,
  ProfessionalSchedule,
  NonMember,
  Member,
  Payment,
} from '@/types/association'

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
  // Validação de conflito de horário por serviço:
  const targetTime = new Date(data.data_hora).getTime()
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

// =================== VERIFICAÇÃO DE ADIMPLÊNCIA ===================
/**
 * Retorna se o associado está inadimplente (tem mensalidades com status 'atrasado' ou 'pendente' com mes_referencia já vencido)
 * 🟢 verde = adimplente
 * 🟡 amarelo = inadimplente
 */
export async function checkMemberAdimplencia(memberId: string): Promise<{
  isAdimplente: boolean
  atrasadosCount: number
  pendentesCount: number
}> {
  try {
    const payments = await pb.collection('payments').getFullList<Payment>({
      filter: `member = '${memberId}' && (status = 'atrasado' || status = 'pendente')`,
    })

    const now = new Date()
    let atrasadosCount = 0
    let pendentesCount = 0

    for (const p of payments) {
      if (p.status === 'atrasado') {
        atrasadosCount++
      } else if (p.status === 'pendente') {
        // Se a data de referência já passou do mês corrente, considera em atraso
        const refDate = new Date(p.mes_referencia)
        if (refDate < now) {
          atrasadosCount++
        } else {
          pendentesCount++
        }
      }
    }

    const isAdimplente = atrasadosCount === 0
    return {
      isAdimplente,
      atrasadosCount,
      pendentesCount,
    }
  } catch (err) {
    console.warn('Erro ao checar adimplência:', err)
    return { isAdimplente: true, atrasadosCount: 0, pendentesCount: 0 }
  }
}

// =================== ENVIO DE E-MAIL E ICS ===================
export async function sendAppointmentConfirmationEmail(appointmentId: string): Promise<{
  success: boolean
  message: string
  icsContent?: string
  filename?: string
}> {
  try {
    const res = await pb.send<{
      success: boolean
      message: string
      warning?: string
      icsContent?: string
      filename?: string
    }>('/backend/v1/agenda/send-confirmation', {
      method: 'POST',
      body: { appointmentId },
    })

    return {
      success: res.success,
      message: res.message || res.warning || 'Solicitação de e-mail processada.',
      icsContent: res.icsContent,
      filename: res.filename,
    }
  } catch (err: unknown) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Falha ao solicitar envio de e-mail.',
    }
  }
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

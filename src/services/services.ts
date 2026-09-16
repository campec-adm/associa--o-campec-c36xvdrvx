import pb from '@/lib/pocketbase/client'
import { ServiceItem, Appointment } from '@/types/association'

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
  member: string
  data_hora: string
  status: 'agendado' | 'realizado' | 'cancelado'
  observacao?: string
}) {
  // Validação de conflito de horário por serviço/prestador:
  // Consideramos janela de 30 minutos
  const targetTime = new Date(data.data_hora).getTime()
  const minTime = new Date(targetTime - 25 * 60 * 1000).toISOString()
  const maxTime = new Date(targetTime + 25 * 60 * 1000).toISOString()

  const conflictCheck = await pb.collection('appointments').getList<Appointment>(1, 5, {
    filter: `service = '${data.service}' && status != 'cancelado' && data_hora >= '${minTime}' && data_hora <= '${maxTime}'`,
  })

  if (conflictCheck.items.length > 0) {
    throw new Error(
      'Conflito de horário! Já existe um agendamento para este profissional neste mesmo horário ou intervalo próximo.',
    )
  }

  return await pb.collection('appointments').create<Appointment>(data)
}

export async function updateAppointment(id: string, data: Partial<Appointment>) {
  return await pb.collection('appointments').update<Appointment>(id, data)
}

export async function deleteAppointment(id: string) {
  return await pb.collection('appointments').delete(id)
}

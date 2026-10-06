import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  CalendarDays,
  Plus,
  Clock,
  User,
  Filter,
  CheckCircle,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Briefcase,
  Users2,
  Trash2,
  Eye,
  Mail,
  AlertTriangle,
  Lock,
  Unlock,
  Ban,
  CalendarOff,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import {
  getServices,
  createService,
  updateService,
  deleteService,
  getAppointments,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  sendAppointmentConfirmationEmail,
  generateAppointmentIcs,
  downloadCalendarIcs,
  getProfessionalSchedules,
  blockAppointmentSlot,
  unblockAppointmentSlot,
  blockDaySlots,
  unblockDaySlots,
} from '@/services/services'
import { formatCpf } from '@/lib/cpf'
import { getAllMembersSimple } from '@/services/members'
import {
  ServiceItem,
  Appointment,
  Member,
  ServiceType,
  AppointmentStatus,
  ProfessionalSchedule,
} from '@/types/association'
import { useRealtime } from '@/hooks/use-realtime'

export default function ServicesPage() {
  const { toast } = useToast()
  const { user } = useAuth()

  const [services, setServices] = useState<ServiceItem[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [schedules, setSchedules] = useState<ProfessionalSchedule[]>([])
  const [loading, setLoading] = useState(true)

  // Filtros de Agenda
  const [filterTipo, setFilterTipo] = useState<string>('todos')
  const [filterServiceId, setFilterServiceId] = useState<string>('todos')

  // Controle de semana atual (offset de semanas)
  const [weekOffset, setWeekOffset] = useState(0)

  // Modais
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false)
  const [serviceCrudModalOpen, setServiceCrudModalOpen] = useState(false)
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)

  // Modais de Bloqueio
  const [blockSlotModalOpen, setBlockSlotModalOpen] = useState(false)
  const [blockDayModalOpen, setBlockDayModalOpen] = useState(false)
  const [submittingBlock, setSubmittingBlock] = useState(false)

  // Estado para Bloquear Horário Específico
  const [blockSlotForm, setBlockSlotForm] = useState<{
    serviceId: string
    dateStr: string
    timeStr: string
    motivo: string
  }>({
    serviceId: '',
    dateStr: new Date().toISOString().substring(0, 10),
    timeStr: '09:00',
    motivo: '',
  })

  // Estado para Bloquear Dia Inteiro
  const [blockDayForm, setBlockDayForm] = useState<{
    serviceId: string
    dateStr: string
    motivo: string
  }>({
    serviceId: '',
    dateStr: new Date().toISOString().substring(0, 10),
    motivo: '',
  })

  // Formulário de Agendamento
  const [appForm, setAppForm] = useState<{
    service: string
    member: string
    data: string
    hora: string
    observacao: string
  }>({
    service: '',
    member: '',
    data: new Date().toISOString().substring(0, 10),
    hora: '09:00',
    observacao: '',
  })

  // Formulário de CRUD Profissional / Serviço
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null)
  const [serviceForm, setServiceForm] = useState<{
    tipo: ServiceType
    prestador: string
    descricao: string
    dias_semana: string
    horario: string
    email: string
  }>({
    tipo: 'advogado',
    prestador: '',
    descricao: '',
    dias_semana: 'Segunda a Sexta',
    horario: '08:00 às 17:00',
    email: '',
  })

  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const [sRes, aRes, mRes, scRes] = await Promise.all([
        getServices(),
        getAppointments(),
        getAllMembersSimple(),
        getProfessionalSchedules(),
      ])
      setServices(sRes)
      setAppointments(aRes)
      setMembers(mRes)
      setSchedules(scRes)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar serviços',
        description: 'Falha ao buscar agenda e profissionais.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  useRealtime('appointments', () => {
    fetchData()
  })

  // Formatação de data local padronizada
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const formatLocalDateStr = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

  // Obter operador atual para registrar nos bloqueios
  const getOperatorName = () => {
    return user?.nome_completo || user?.name || user?.email || 'Administração'
  }

  // Horários de atendimento para um profissional em um dia da semana (0..6)
  const getSlotsForServiceAndDay = useCallback(
    (serviceId: string, dayOfWeek: number): string[] => {
      const srv = services.find((s) => s.id === serviceId)
      if (!srv) return []

      const sched = schedules.find((s) => {
        const sServiceId =
          typeof s.service === 'string' ? s.service : (s.service as { id?: string })?.id
        return (
          sServiceId === serviceId &&
          Number(s.dia_semana) === Number(dayOfWeek) &&
          s.ativo !== false
        )
      })

      if (sched) {
        let rawHorarios: unknown = sched.horarios
        if (typeof rawHorarios === 'string') {
          try {
            rawHorarios = JSON.parse(rawHorarios)
          } catch {
            rawHorarios = []
          }
        }
        if (Array.isArray(rawHorarios) && rawHorarios.length > 0) {
          return rawHorarios.map((h) => String(h).trim())
        }
      }

      // Fallback padrão se não houver horário cadastrado
      if (srv.tipo === 'advogado') {
        if ([1, 3, 5].includes(Number(dayOfWeek))) {
          return ['09:00', '10:00', '11:00']
        }
        return []
      }

      if (srv.tipo === 'massagista') {
        if ([1, 2, 3, 4, 5].includes(Number(dayOfWeek))) {
          return [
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
        return []
      }

      // Demais serviços: tarde de segunda a sexta (13:00 a 17:00)
      if ([1, 2, 3, 4, 5].includes(Number(dayOfWeek))) {
        return ['13:00', '14:00', '15:00', '16:00', '17:00']
      }

      return []
    },
    [services, schedules],
  )

  // Abrir modal de bloquear horário específico
  const handleOpenBlockSlotModal = (serviceId?: string, dateStr?: string, timeStr?: string) => {
    const targetServiceId =
      serviceId || (filterServiceId !== 'todos' ? filterServiceId : services[0]?.id || '')
    const targetDateStr = dateStr || new Date().toISOString().substring(0, 10)
    let defaultTime = timeStr || '09:00'

    if (!timeStr && targetServiceId) {
      const d = new Date(`${targetDateStr}T12:00:00.000Z`)
      const slots = getSlotsForServiceAndDay(targetServiceId, d.getUTCDay())
      if (slots.length > 0) defaultTime = slots[0]
    }

    setBlockSlotForm({
      serviceId: targetServiceId,
      dateStr: targetDateStr,
      timeStr: defaultTime,
      motivo: '',
    })
    setBlockSlotModalOpen(true)
  }

  // Abrir modal de bloquear dia inteiro
  const handleOpenBlockDayModal = (serviceId?: string, dateStr?: string) => {
    const targetServiceId =
      serviceId || (filterServiceId !== 'todos' ? filterServiceId : services[0]?.id || '')
    const targetDateStr = dateStr || new Date().toISOString().substring(0, 10)

    setBlockDayForm({
      serviceId: targetServiceId,
      dateStr: targetDateStr,
      motivo: '',
    })
    setBlockDayModalOpen(true)
  }

  // Submeter Bloqueio de Horário Específico
  const handleConfirmBlockSlot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blockSlotForm.serviceId) {
      toast({
        title: 'Profissional obrigatório',
        description: 'Selecione o profissional para o bloqueio.',
        variant: 'destructive',
      })
      return
    }

    setSubmittingBlock(true)
    try {
      const fullIsoDate = `${blockSlotForm.dateStr}T${blockSlotForm.timeStr}:00.000Z`
      const operName = getOperatorName()

      await blockAppointmentSlot({
        serviceId: blockSlotForm.serviceId,
        dataHora: fullIsoDate,
        motivo: blockSlotForm.motivo.trim() || 'Horário bloqueado pela administração',
        bloqueadoPor: operName,
      })

      const srv = services.find((s) => s.id === blockSlotForm.serviceId)
      const formattedDate = blockSlotForm.dateStr.split('-').reverse().join('/')

      toast({
        title: 'Horário bloqueado com sucesso',
        description: `${srv?.prestador || 'Profissional'} — ${formattedDate} às ${blockSlotForm.timeStr}h bloqueado para agendamentos.`,
      })

      setBlockSlotModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao bloquear horário',
        description: err instanceof Error ? err.message : 'Falha ao registrar bloqueio.',
        variant: 'destructive',
      })
    } finally {
      setSubmittingBlock(false)
    }
  }

  // Submeter Bloqueio de Dia Inteiro
  const handleConfirmBlockDay = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blockDayForm.serviceId) {
      toast({
        title: 'Profissional obrigatório',
        description: 'Selecione o profissional para fechar o dia.',
        variant: 'destructive',
      })
      return
    }

    const srv = services.find((s) => s.id === blockDayForm.serviceId)
    const dParts = blockDayForm.dateStr.split('-')
    const targetDateObj = new Date(
      Number(dParts[0]),
      Number(dParts[1]) - 1,
      Number(dParts[2]),
      12,
      0,
      0,
    )
    const dayOfWeek = targetDateObj.getDay()
    const slots = getSlotsForServiceAndDay(blockDayForm.serviceId, dayOfWeek)

    if (slots.length === 0) {
      toast({
        title: 'Sem horários cadastrados',
        description: `O profissional ${srv?.prestador || ''} não possui escala de atendimento neste dia da semana.`,
        variant: 'destructive',
      })
      return
    }

    setSubmittingBlock(true)
    try {
      const operName = getOperatorName()
      const res = await blockDaySlots({
        serviceId: blockDayForm.serviceId,
        dateStr: blockDayForm.dateStr,
        slots,
        motivo: blockDayForm.motivo.trim() || 'Dia fechado pela administração',
        bloqueadoPor: operName,
      })

      const formattedDate = blockDayForm.dateStr.split('-').reverse().join('/')
      toast({
        title: 'Dia bloqueado com sucesso',
        description: `${srv?.prestador || 'Profissional'} — ${formattedDate}: ${res.blockedCount} horário(s) bloqueado(s)${
          res.skippedCount > 0 ? ` (${res.skippedCount} já ocupados mantidos)` : ''
        }.`,
      })

      setBlockDayModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao bloquear dia',
        description: err instanceof Error ? err.message : 'Falha ao bloquear dia completo.',
        variant: 'destructive',
      })
    } finally {
      setSubmittingBlock(false)
    }
  }

  // Desbloquear slot específico
  const handleDesbloquearSlot = async (appointmentId: string) => {
    if (!confirm('Deseja realmente desbloquear este horário e torná-lo livre para agendamentos?')) {
      return
    }
    try {
      await unblockAppointmentSlot(appointmentId)
      toast({
        title: 'Horário desbloqueado',
        description: 'O horário foi liberado com sucesso para novos agendamentos.',
      })
      if (selectedAppointment?.id === appointmentId) {
        setDetailModalOpen(false)
        setSelectedAppointment(null)
      }
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao desbloquear',
        description: err instanceof Error ? err.message : 'Falha ao desbloquear horário.',
        variant: 'destructive',
      })
    }
  }

  // Desbloquear todos os bloqueios de um dia de um profissional
  const handleDesbloquearDia = async (serviceId: string, dateStr: string) => {
    const srv = services.find((s) => s.id === serviceId)
    const formattedDate = dateStr.split('-').reverse().join('/')
    if (
      !confirm(
        `Deseja realmente liberar todos os horários bloqueados de ${srv?.prestador || 'Profissional'} em ${formattedDate}?`,
      )
    ) {
      return
    }

    try {
      const res = await unblockDaySlots({ serviceId, dateStr })
      toast({
        title: 'Dia liberado',
        description: `${res.unblockedCount} bloqueio(s) removido(s) com sucesso.`,
      })
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao liberar dia',
        description: err instanceof Error ? err.message : 'Falha ao liberar bloqueios do dia.',
        variant: 'destructive',
      })
    }
  }

  // Dias da semana corrente calculados com base no weekOffset (Local date aware)
  const weekDays = useMemo(() => {
    const now = new Date()
    const curr = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0)
    const day = curr.getDay()
    const diff = (day === 0 ? -6 : 1 - day) + weekOffset * 7
    curr.setDate(curr.getDate() + diff)

    const days: Date[] = []
    for (let i = 0; i < 6; i++) {
      const d = new Date(curr.getFullYear(), curr.getMonth(), curr.getDate() + i, 12, 0, 0)
      days.push(d)
    }
    return days
  }, [weekOffset])

  const weekRangeLabel = useMemo(() => {
    if (weekDays.length < 6) return ''
    const start = weekDays[0].toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    const end = weekDays[5].toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    return `Semana de ${start} a ${end}`
  }, [weekDays])

  const handleOpenAppointmentModal = (serviceId?: string, dateStr?: string) => {
    setAppForm({
      service: serviceId || services[0]?.id || '',
      member: members[0]?.id || '',
      data: dateStr || new Date().toISOString().substring(0, 10),
      hora: '09:00',
      observacao: '',
    })
    setAppointmentModalOpen(true)
  }

  const handleSaveAppointment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!appForm.service || !appForm.member) {
      toast({
        title: 'Atenção',
        description: 'Selecione o profissional e o associado.',
        variant: 'destructive',
      })
      return
    }

    try {
      const fullIsoDate = `${appForm.data}T${appForm.hora}:00.000Z`

      // Validação frontend prévia de bloqueio ou choque para resposta imediata
      const existingApp = appointments.find((a) => {
        if (a.service !== appForm.service) return false
        if (a.status === 'cancelado') return false
        const aTime = new Date(a.data_hora).getTime()
        const targetTime = new Date(fullIsoDate).getTime()
        return Math.abs(aTime - targetTime) < 25 * 60 * 1000
      })

      if (existingApp) {
        if (existingApp.bloqueado || existingApp.status === 'bloqueado') {
          toast({
            title: 'Horário Bloqueado',
            description: `Este horário está bloqueado: "${existingApp.motivo_bloqueio || 'Bloqueado pela administração'}". Desbloqueie-o antes de agendar.`,
            variant: 'destructive',
          })
          return
        }
        toast({
          title: 'Horário Ocupado',
          description: 'Já existe um agendamento para este profissional neste mesmo horário.',
          variant: 'destructive',
        })
        return
      }

      await createAppointment({
        service: appForm.service,
        member: appForm.member,
        data_hora: fullIsoDate,
        status: 'agendado',
        observacao: appForm.observacao,
      })

      toast({ title: 'Agendamento confirmado!', description: 'Horário reservado com sucesso.' })
      setAppointmentModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Conflito ou Erro',
        description: err instanceof Error ? err.message : 'Falha ao agendar.',
        variant: 'destructive',
      })
    }
  }

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!serviceForm.prestador.trim()) {
      toast({
        title: 'Atenção',
        description: 'Informe o nome do prestador/profissional.',
        variant: 'destructive',
      })
      return
    }

    try {
      if (editingServiceId) {
        await updateService(editingServiceId, serviceForm)
        toast({ title: 'Sucesso', description: 'Profissional/Serviço atualizado com sucesso.' })
      } else {
        await createService(serviceForm)
        toast({ title: 'Sucesso', description: 'Profissional/Serviço cadastrado com sucesso.' })
      }
      setEditingServiceId(null)
      setServiceForm({
        tipo: 'advogado',
        prestador: '',
        descricao: '',
        dias_semana: 'Segunda a Sexta',
        horario: '08:00 às 17:00',
        email: '',
      })
      fetchData()
    } catch (err: unknown) {
      toast({
        title: editingServiceId ? 'Erro ao atualizar' : 'Erro ao cadastrar',
        description: err instanceof Error ? err.message : 'Falha ao salvar.',
        variant: 'destructive',
      })
    }
  }

  const handleEditService = (s: ServiceItem) => {
    setEditingServiceId(s.id)
    setServiceForm({
      tipo: s.tipo,
      prestador: s.prestador,
      descricao: s.descricao || '',
      dias_semana: s.dias_semana || 'Segunda a Sexta',
      horario: s.horario || '08:00 às 17:00',
      email: s.email || '',
    })
  }

  const handleCancelEditService = () => {
    setEditingServiceId(null)
    setServiceForm({
      tipo: 'advogado',
      prestador: '',
      descricao: '',
      dias_semana: 'Segunda a Sexta',
      horario: '08:00 às 17:00',
      email: '',
    })
  }

  const handleDeleteAppointment = async (id: string) => {
    if (!confirm('Deseja realmente cancelar/remover este agendamento?')) return
    try {
      await deleteAppointment(id)
      toast({ title: 'Agendamento removido' })
      if (selectedAppointment?.id === id) {
        setDetailModalOpen(false)
        setSelectedAppointment(null)
      }
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenAppointmentDetails = (app: Appointment) => {
    setSelectedAppointment(app)
    setDetailModalOpen(true)
  }

  const handleSendEmailConfirmation = async (appId: string) => {
    setSendingEmail(true)
    try {
      const res = await sendAppointmentConfirmationEmail(appId)
      if (res.success) {
        toast({
          title: 'E-mail enviado com sucesso!',
          description: res.message || 'Convite enviado com sucesso.',
        })
      } else {
        toast({
          title: 'Aviso de envio',
          description: res.message || 'O convite .ics pode ser baixado manualmente.',
          variant: 'default',
        })
      }

      if (res.icsContent) {
        downloadCalendarIcs(res.icsContent, res.filename || 'agendamento-campec.ics')
      } else if (selectedAppointment) {
        const fallbackIcs = generateAppointmentIcs({
          appointmentId: selectedAppointment.id,
          dataHora: selectedAppointment.data_hora,
          servicoTipo: selectedAppointment.expand?.service?.tipo || 'Atendimento',
          prestadorNome: selectedAppointment.expand?.service?.prestador || 'Profissional',
          nomeAgendado:
            selectedAppointment.nome_cliente ||
            selectedAppointment.expand?.member?.nome ||
            'Interessado',
          emailAgendado:
            selectedAppointment.email_cliente || selectedAppointment.expand?.member?.email || '',
        })
        downloadCalendarIcs(fallbackIcs, 'agendamento-campec.ics')
      }
      fetchData()
    } catch (err: unknown) {
      if (selectedAppointment) {
        const fallbackIcs = generateAppointmentIcs({
          appointmentId: selectedAppointment.id,
          dataHora: selectedAppointment.data_hora,
          servicoTipo: selectedAppointment.expand?.service?.tipo || 'Atendimento',
          prestadorNome: selectedAppointment.expand?.service?.prestador || 'Profissional',
          nomeAgendado:
            selectedAppointment.nome_cliente ||
            selectedAppointment.expand?.member?.nome ||
            'Interessado',
          emailAgendado:
            selectedAppointment.email_cliente || selectedAppointment.expand?.member?.email || '',
        })
        downloadCalendarIcs(fallbackIcs, 'agendamento-campec.ics')
        toast({
          title: 'Convite baixado manualmente',
          description:
            'Não foi possível disparar o e-mail, mas o arquivo .ics foi baixado no fuso correto.',
        })
      } else {
        toast({
          title: 'Erro',
          description: err instanceof Error ? err.message : 'Falha na comunicação de e-mail.',
          variant: 'destructive',
        })
      }
    } finally {
      setSendingEmail(false)
    }
  }

  // Filtragem dos serviços e agendamentos
  const filteredServices = services.filter((s) => {
    if (filterTipo !== 'todos' && s.tipo !== filterTipo) return false
    if (filterServiceId !== 'todos' && s.id !== filterServiceId) return false
    return true
  })

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <CalendarDays className="h-7 w-7 text-[#2E9E6B]" />
            Gestão da Agenda
          </h2>
          <p className="text-sm text-slate-500">
            Controle de agendamentos e consultas por profissional, envio de comprovante com convite
            .ics e gestão de vagas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => handleOpenBlockSlotModal()}
            variant="outline"
            className="border-amber-400 text-amber-900 hover:bg-amber-50 gap-2 h-10 shadow-sm"
            title="Bloquear um horário específico de um profissional"
          >
            <Lock className="h-4 w-4 text-amber-600" />
            Bloquear Horário
          </Button>

          <Button
            onClick={() => handleOpenBlockDayModal()}
            variant="outline"
            className="border-red-300 text-red-800 hover:bg-red-50 gap-2 h-10 shadow-sm"
            title="Bloquear o dia inteiro de um profissional (fechar agenda do dia)"
          >
            <Ban className="h-4 w-4 text-red-600" />
            Bloquear Dia
          </Button>

          <Button
            onClick={() => setServiceCrudModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm"
          >
            <Briefcase className="h-4 w-4 text-[#2E9E6B]" />
            Gerenciar Profissionais
          </Button>

          <a href="/agenda">
            <Button className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm">
              <CalendarDays className="h-4 w-4 text-[#2E9E6B]" />
              Agendar Serviços
            </Button>
          </a>
        </div>
      </div>

      {/* Week Navigation and Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Navigation */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <span className="text-xs font-semibold text-[#0F3A4D] bg-slate-100/90 px-2.5 py-1 rounded-md border border-slate-200">
            {weekRangeLabel}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="h-8 gap-1 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWeekOffset(0)}
              className={`h-8 text-xs ${weekOffset === 0 ? 'bg-teal-50 font-bold border-teal-300' : ''}`}
            >
              Semana Atual
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWeekOffset((w) => w + 1)}
              className="h-8 gap-1 text-xs"
            >
              Próxima <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <Select value={filterTipo} onValueChange={setFilterTipo}>
            <SelectTrigger className="h-9 w-44 text-xs bg-slate-50">
              <SelectValue placeholder="Tipo de Serviço" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Serviços</SelectItem>
              <SelectItem value="advogado">Advocacia / Jurídico</SelectItem>
              <SelectItem value="pilates">Pilates</SelectItem>
              <SelectItem value="massagista">Massoterapia</SelectItem>
              <SelectItem value="outros">Outros Atendimentos</SelectItem>
            </SelectContent>
          </Select>

          <Select value={filterServiceId} onValueChange={setFilterServiceId}>
            <SelectTrigger className="h-9 w-52 text-xs bg-slate-50">
              <SelectValue placeholder="Profissional" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Profissionais</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.prestador} ({s.tipo})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Weekly Grid Calendar */}
      <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
        {weekDays.map((d, index) => {
          const dateStr = formatLocalDateStr(d)
          const dayName = d.toLocaleDateString('pt-BR', { weekday: 'short' })
          const isToday = formatLocalDateStr(new Date()) === dateStr

          // Agendamentos para este dia
          const dayAppointments = appointments.filter((a) => {
            if (!a.data_hora.startsWith(dateStr)) return false
            if (filterTipo !== 'todos' && a.expand?.service?.tipo !== filterTipo) return false
            if (filterServiceId !== 'todos' && a.service !== filterServiceId) return false
            return true
          })

          return (
            <div
              key={index}
              className={`rounded-xl border ${
                isToday ? 'border-[#2E9E6B] bg-emerald-50/20' : 'border-slate-200 bg-white'
              } p-3 shadow-sm min-h-[360px] flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center justify-between border-b pb-2 mb-3">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] block">
                      {dayName}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      {d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {/* Botão rápido para fechar/bloquear dia neste profissional */}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        handleOpenBlockDayModal(
                          filterServiceId !== 'todos' ? filterServiceId : undefined,
                          dateStr,
                        )
                      }
                      className="h-6 px-1.5 text-[10px] text-slate-500 hover:text-red-700 hover:bg-red-50"
                      title="Bloquear/fechar a agenda deste dia"
                    >
                      <Ban className="h-3 w-3 text-red-500" />
                    </Button>
                    {isToday && (
                      <Badge className="bg-[#2E9E6B] text-white text-[10px] px-1.5 py-0.2">
                        Hoje
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Agendamentos e Bloqueios do dia */}
                <div className="space-y-2">
                  {dayAppointments.length === 0 ? (
                    <p className="text-[11px] text-slate-400 py-4 text-center">
                      Nenhum atendimento ou bloqueio
                    </p>
                  ) : (
                    dayAppointments.map((app) => {
                      const isBlocked = app.bloqueado || app.status === 'bloqueado'

                      // 1. CARD DE HORÁRIO BLOQUEADO (Destaque visual distinto: cinza/âmbar com cadeado)
                      if (isBlocked) {
                        return (
                          <div
                            key={app.id}
                            className="rounded-lg border border-amber-300 bg-amber-50/70 p-2 text-xs relative group shadow-xs"
                          >
                            <div className="flex items-center justify-between font-bold text-amber-950 mb-1">
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3 text-amber-700" />
                                {new Date(app.data_hora).toLocaleTimeString('pt-BR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  timeZone: 'UTC',
                                })}
                              </span>
                              <span className="inline-flex items-center gap-1 font-bold text-[10px] text-amber-800 bg-amber-200/80 px-1.5 py-0.2 rounded border border-amber-300">
                                <Lock className="h-2.5 w-2.5 text-amber-700" />
                                BLOQUEADO
                              </span>
                            </div>

                            <div className="text-[11px] font-semibold text-slate-800 line-clamp-1">
                              {app.expand?.service?.prestador} ({app.expand?.service?.tipo})
                            </div>

                            <div className="text-[10px] text-amber-900/90 italic mt-0.5 line-clamp-2">
                              {app.motivo_bloqueio || 'Bloqueado pela administração'}
                            </div>

                            {app.bloqueado_por && (
                              <div className="text-[9px] text-slate-500 mt-0.5">
                                Por: {app.bloqueado_por}
                              </div>
                            )}

                            {/* Ações de Desbloqueio e Detalhes */}
                            <div className="pt-1.5 mt-1.5 border-t border-amber-200/80 flex items-center justify-between gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenAppointmentDetails(app)}
                                className="h-6 px-1.5 text-[10px] gap-1 font-medium border-amber-300 text-amber-900 bg-white hover:bg-amber-100 flex-1"
                              >
                                <Eye className="h-2.5 w-2.5 text-amber-800" />
                                Detalhes
                              </Button>

                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDesbloquearSlot(app.id)}
                                className="h-6 px-1.5 text-[10px] gap-1 font-semibold text-emerald-800 hover:bg-emerald-100/70 hover:text-emerald-950"
                                title="Desbloquear e liberar este horário"
                              >
                                <Unlock className="h-3 w-3 text-emerald-700" />
                                Liberar
                              </Button>
                            </div>
                          </div>
                        )
                      }

                      // 2. CARD DE AGENDAMENTO REGULAR (associado ou não sócio)
                      return (
                        <div
                          key={app.id}
                          className="rounded-lg border border-teal-100 bg-teal-50/50 p-2 text-xs relative group"
                        >
                          <div className="flex items-center justify-between font-bold text-[#0F3A4D]">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3 text-teal-600" />
                              {new Date(app.data_hora).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'UTC',
                              })}
                            </span>
                            <button
                              onClick={() => handleDeleteAppointment(app.id)}
                              className="text-red-400 hover:text-red-600"
                              title="Remover agendamento"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                          <div className="font-semibold text-slate-800 mt-1 line-clamp-1">
                            {app.nome_cliente || app.expand?.member?.nome || 'Associado'}
                          </div>
                          <div className="text-[11px] text-teal-800 capitalize line-clamp-1">
                            {app.expand?.service?.prestador} ({app.expand?.service?.tipo})
                          </div>
                          <div className="pt-2 mt-1.5 border-t border-teal-100 flex items-center justify-between">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenAppointmentDetails(app)}
                              className="h-6 px-2 text-[10px] gap-1 font-semibold border-teal-300 text-teal-900 bg-white hover:bg-teal-100/70 w-full"
                            >
                              <Eye className="h-3 w-3 text-teal-700" />
                              <span>Mais detalhes</span>
                            </Button>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              {/* Ações inferiores da coluna do dia */}
              <div className="mt-3 pt-2 border-t border-slate-100 flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    handleOpenAppointmentModal(
                      filterServiceId !== 'todos' ? filterServiceId : undefined,
                      dateStr,
                    )
                  }
                  className="flex-1 text-[11px] text-[#0F3A4D] hover:bg-teal-50 border border-dashed border-teal-200 h-7"
                  title="Agendar associado neste dia"
                >
                  <Plus className="h-3 w-3 mr-0.5" /> Agendar
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleOpenBlockSlotModal(
                      filterServiceId !== 'todos' ? filterServiceId : undefined,
                      dateStr,
                    )
                  }
                  className="text-[10px] text-amber-800 border-amber-300 hover:bg-amber-50 h-7 px-2"
                  title="Bloquear horário específico deste dia"
                >
                  <Lock className="h-3 w-3 text-amber-600" />
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Modal: Novo Agendamento com Validação de Conflito */}
      <Dialog open={appointmentModalOpen} onOpenChange={setAppointmentModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              Novo Agendamento de Serviço
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveAppointment} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Serviço & Profissional *
              </label>
              <Select
                value={appForm.service}
                onValueChange={(val) => setAppForm({ ...appForm, service: val })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Selecione o prestador..." />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.prestador} — {s.tipo.toUpperCase()} ({s.horario || 'Horário comercial'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Associado *</label>
              <Select
                value={appForm.member}
                onValueChange={(val) => setAppForm({ ...appForm, member: val })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Selecione o associado..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.nome} (CPF: {m.cpf || '-'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Data *</label>
                <Input
                  type="date"
                  required
                  value={appForm.data}
                  onChange={(e) => setAppForm({ ...appForm, data: e.target.value })}
                  className="h-9"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Horário *</label>
                <Input
                  type="time"
                  required
                  value={appForm.hora}
                  onChange={(e) => setAppForm({ ...appForm, hora: e.target.value })}
                  className="h-9"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Observações</label>
              <Input
                value={appForm.observacao}
                onChange={(e) => setAppForm({ ...appForm, observacao: e.target.value })}
                placeholder="Ex: Primeira consulta, trazer exames..."
                className="h-9"
              />
            </div>

            <div className="rounded-lg bg-teal-50 p-2.5 text-[11px] text-teal-800 border border-teal-200">
              O sistema verifica automaticamente se já existe atendimento para o mesmo profissional
              no intervalo selecionado para evitar choque de horários.
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAppointmentModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]">
                Confirmar Agendamento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Gerenciar Profissionais / Tipos de Serviço */}
      <Dialog open={serviceCrudModalOpen} onOpenChange={setServiceCrudModalOpen}>
        <DialogContent className="max-w-[650px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              Profissionais & Prestadores da Associação
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6 py-2 text-xs">
            {/* Form Cadastro / Edição */}
            <form
              onSubmit={handleSaveService}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0F3A4D] text-xs uppercase block">
                  {editingServiceId ? 'Editar Prestador / Serviço' : 'Cadastrar Novo Prestador'}
                </span>
                {editingServiceId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleCancelEditService}
                    className="h-6 text-[11px] text-slate-500 hover:text-slate-800"
                  >
                    Cancelar edição
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-medium">Tipo de Serviço</label>
                  <Select
                    value={serviceForm.tipo}
                    onValueChange={(val: ServiceType) =>
                      setServiceForm({ ...serviceForm, tipo: val })
                    }
                  >
                    <SelectTrigger className="h-8 bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="advogado">Advocacia / Jurídico</SelectItem>
                      <SelectItem value="pilates">Pilates</SelectItem>
                      <SelectItem value="massagista">Massoterapia</SelectItem>
                      <SelectItem value="outros">Outros</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="block mb-1 font-medium">
                    Nome do Prestador / Profissional *
                  </label>
                  <Input
                    required
                    value={serviceForm.prestador}
                    onChange={(e) => setServiceForm({ ...serviceForm, prestador: e.target.value })}
                    placeholder="Ex: Dra. Juliana Costa"
                    className="h-8 bg-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block mb-1 font-medium text-slate-700">
                    E-mail do Profissional (para cópia da confirmação e convite .ics)
                  </label>
                  <Input
                    type="email"
                    value={serviceForm.email}
                    onChange={(e) => setServiceForm({ ...serviceForm, email: e.target.value })}
                    placeholder="Ex: advogado@exemplo.com"
                    className="h-8 bg-white"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    O profissional receberá uma cópia do e-mail com o arquivo .ics anexado para
                    inclusão na sua agenda do Google/Outlook.
                  </span>
                </div>
                <div>
                  <label className="block mb-1 font-medium">Dias de Atendimento</label>
                  <Input
                    value={serviceForm.dias_semana}
                    onChange={(e) =>
                      setServiceForm({ ...serviceForm, dias_semana: e.target.value })
                    }
                    placeholder="Ex: Segundas, Quartas e Sextas"
                    className="h-8 bg-white"
                  />
                </div>
                <div>
                  <label className="block mb-1 font-medium">Horário de Atendimento</label>
                  <Input
                    value={serviceForm.horario}
                    onChange={(e) => setServiceForm({ ...serviceForm, horario: e.target.value })}
                    placeholder="Ex: 09:00 às 11:00"
                    className="h-8 bg-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                {editingServiceId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCancelEditService}
                    className="h-8 text-xs"
                  >
                    Cancelar
                  </Button>
                )}
                <Button
                  type="submit"
                  size="sm"
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257] h-8 text-xs"
                >
                  {editingServiceId ? 'Salvar Alterações' : 'Cadastrar Prestador'}
                </Button>
              </div>
            </form>

            {/* Lista dos Existentes */}
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {services.map((s) => (
                <div key={s.id} className="p-3 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <div className="font-bold text-[#1A2B3C] text-sm flex items-center gap-2">
                      <span>{s.prestador}</span>
                      {s.email && (
                        <span className="text-[11px] font-normal text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200">
                          {s.email}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 capitalize text-[11px]">
                      {s.tipo} &bull; {s.dias_semana || 'Sob agendamento'} &bull; {s.horario || '-'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleEditService(s)}
                      className="text-teal-700 hover:bg-teal-50 h-8 px-2 text-xs"
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        if (!confirm(`Deseja excluir o prestador ${s.prestador}?`)) return
                        await deleteService(s.id)
                        if (editingServiceId === s.id) {
                          handleCancelEditService()
                        }
                        fetchData()
                      }}
                      className="text-red-500 hover:bg-red-50 h-8 px-2"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setServiceCrudModalOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Mais Detalhes do Agendamento */}
      <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center justify-between">
              <span>Detalhes do Agendamento</span>
              {selectedAppointment && (
                <Badge
                  className={
                    selectedAppointment.bloqueado || selectedAppointment.status === 'bloqueado'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : selectedAppointment.tipo_cliente === 'nao_socio'
                        ? 'bg-red-100 text-red-800 border-red-200'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  }
                >
                  {selectedAppointment.bloqueado || selectedAppointment.status === 'bloqueado'
                    ? 'Horário Bloqueado (🔒)'
                    : selectedAppointment.tipo_cliente === 'nao_socio'
                      ? 'Não Sócio (🔴)'
                      : 'Associado'}
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>

          {selectedAppointment && (
            <div className="space-y-4 py-2 text-xs">
              {/* SE FOR BLOQUEIO: layout específico para Bloqueio */}
              {selectedAppointment.bloqueado || selectedAppointment.status === 'bloqueado' ? (
                <>
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Profissional:</span>
                      <span className="font-bold text-[#0F3A4D]">
                        {selectedAppointment.expand?.service?.prestador || 'Profissional'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Serviço:</span>
                      <span className="font-semibold uppercase text-teal-800">
                        {selectedAppointment.expand?.service?.tipo || 'Atendimento'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Data e Hora:</span>
                      <span className="font-bold text-slate-800">
                        {new Date(selectedAppointment.data_hora).toLocaleDateString('pt-BR', {
                          timeZone: 'UTC',
                        })}{' '}
                        às{' '}
                        {new Date(selectedAppointment.data_hora).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'UTC',
                        })}
                        h
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Status:</span>
                      <span className="font-bold text-amber-900 inline-flex items-center gap-1">
                        <Lock className="h-3 w-3 text-amber-700" />
                        Bloqueado para agendamentos
                      </span>
                    </div>
                    <div className="pt-2 border-t border-amber-200/80">
                      <span className="text-slate-500 block mb-0.5">Motivo / Justificativa:</span>
                      <p className="font-semibold text-amber-950 bg-white/80 p-2 rounded border border-amber-200">
                        {selectedAppointment.motivo_bloqueio || 'Sem justificativa informada'}
                      </p>
                    </div>
                    {selectedAppointment.bloqueado_por && (
                      <div className="flex justify-between items-center pt-1 text-[11px] text-slate-600">
                        <span>Registrado por:</span>
                        <span className="font-medium">{selectedAppointment.bloqueado_por}</span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg bg-teal-50 border border-teal-200 p-2.5 text-[11px] text-teal-900 flex items-start gap-2">
                    <Unlock className="h-4 w-4 text-[#2E9E6B] shrink-0 mt-0.5" />
                    <span>
                      Você pode liberar este horário a qualquer momento clicando em{' '}
                      <strong>Desbloquear Horário</strong>. O slot voltará a ficar disponível para
                      novos agendamentos na grade.
                    </span>
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => handleDesbloquearSlot(selectedAppointment.id)}
                      className="gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Desbloquear Horário
                    </Button>

                    <Button variant="outline" size="sm" onClick={() => setDetailModalOpen(false)}>
                      Fechar
                    </Button>
                  </div>
                </>
              ) : (
                /* SE FOR AGENDAMENTO REGULAR: layout padrão */
                <>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Profissional:</span>
                      <span className="font-bold text-[#0F3A4D]">
                        {selectedAppointment.expand?.service?.prestador || 'Profissional'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Serviço:</span>
                      <span className="font-semibold uppercase text-teal-800">
                        {selectedAppointment.expand?.service?.tipo || 'Atendimento'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Data e Hora:</span>
                      <span className="font-bold text-slate-800">
                        {new Date(selectedAppointment.data_hora).toLocaleDateString('pt-BR', {
                          timeZone: 'UTC',
                        })}{' '}
                        às{' '}
                        {new Date(selectedAppointment.data_hora).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'UTC',
                        })}
                        h
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Nome do Agendado:</span>
                      <span className="font-semibold text-slate-900">
                        {selectedAppointment.nome_cliente ||
                          selectedAppointment.expand?.member?.nome ||
                          'Não informado'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Tipo de Vínculo:</span>
                      <span className="font-semibold">
                        {selectedAppointment.tipo_cliente === 'nao_socio'
                          ? 'Não Sócio'
                          : 'Associado Titular'}
                      </span>
                    </div>
                    {selectedAppointment.cpf_cliente && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">CPF:</span>
                        <span className="font-mono">
                          {formatCpf(selectedAppointment.cpf_cliente)}
                        </span>
                      </div>
                    )}
                    {selectedAppointment.telefone_cliente && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Telefone:</span>
                        <span>{selectedAppointment.telefone_cliente}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">E-mail:</span>
                      <span className="font-medium text-slate-800">
                        {selectedAppointment.email_cliente ||
                          selectedAppointment.expand?.member?.email ||
                          'Não informado'}
                      </span>
                    </div>
                    {selectedAppointment.observacao && (
                      <div className="pt-2 border-t border-slate-200">
                        <span className="text-slate-500 block mb-1">Observações:</span>
                        <p className="text-slate-700 italic">{selectedAppointment.observacao}</p>
                      </div>
                    )}
                  </div>

                  {/* Status do Envio do Comprovante e Convite .ICS */}
                  {(() => {
                    const targetEmail =
                      selectedAppointment.email_cliente || selectedAppointment.expand?.member?.email
                    const hasNoEmail = !targetEmail

                    return (
                      <div
                        className={`rounded-lg p-3 text-[11px] flex items-center justify-between gap-2.5 ${
                          hasNoEmail
                            ? 'bg-amber-50/90 border border-amber-200 text-amber-900'
                            : 'bg-teal-50 border border-teal-200 text-teal-900'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <span className="font-bold block flex items-center gap-1.5">
                            {hasNoEmail ? (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            ) : (
                              <Mail className="h-3.5 w-3.5 text-teal-700" />
                            )}
                            Status do Comprovante / Convite .ICS:
                          </span>
                          <span className="block">
                            {selectedAppointment.email_enviado
                              ? 'Comprovante com convite enviado com sucesso.'
                              : hasNoEmail
                                ? 'Sem e-mail informado (envio por e-mail não disponível).'
                                : selectedAppointment.email_log ||
                                  'Aguardando envio ou não disparado.'}
                          </span>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleSendEmailConfirmation(selectedAppointment.id)}
                          disabled={sendingEmail}
                          className={`h-7 text-[10px] gap-1 shrink-0 ${
                            hasNoEmail
                              ? 'border-amber-400 text-amber-900 hover:bg-amber-100 bg-white'
                              : 'border-teal-400 text-teal-900 hover:bg-teal-100 bg-white'
                          }`}
                        >
                          <Mail className="h-3 w-3" />
                          {sendingEmail
                            ? 'Processando...'
                            : hasNoEmail
                              ? 'Baixar .ICS'
                              : 'Reenviar / Baixar .ICS'}
                        </Button>
                      </div>
                    )
                  })()}

                  <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => handleDeleteAppointment(selectedAppointment.id)}
                      className="gap-1 text-xs"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Cancelar Agendamento
                    </Button>

                    <Button variant="outline" size="sm" onClick={() => setDetailModalOpen(false)}>
                      Fechar
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          MODAL: BLOQUEAR HORÁRIO ESPECÍFICO (Gestão da Agenda)
         ========================================================================= */}
      <Dialog open={blockSlotModalOpen} onOpenChange={setBlockSlotModalOpen}>
        <DialogContent className="max-w-[450px] rounded-xl border-t-4 border-t-amber-500 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-500" />
              Bloquear Horário na Agenda
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleConfirmBlockSlot} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Profissional Alvo *</label>
              <Select
                value={blockSlotForm.serviceId}
                onValueChange={(val) => {
                  setBlockSlotForm((prev) => {
                    const d = new Date(`${prev.dateStr}T12:00:00.000Z`)
                    const slots = getSlotsForServiceAndDay(val, d.getUTCDay())
                    return {
                      ...prev,
                      serviceId: val,
                      timeStr: slots.length > 0 ? slots[0] : prev.timeStr,
                    }
                  })
                }}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Selecione o profissional..." />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.prestador} — {s.tipo.toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Data *</label>
                <Input
                  type="date"
                  required
                  value={blockSlotForm.dateStr}
                  onChange={(e) => {
                    const newDate = e.target.value
                    setBlockSlotForm((prev) => {
                      if (prev.serviceId && newDate) {
                        const d = new Date(`${newDate}T12:00:00.000Z`)
                        const slots = getSlotsForServiceAndDay(prev.serviceId, d.getUTCDay())
                        return {
                          ...prev,
                          dateStr: newDate,
                          timeStr: slots.length > 0 ? slots[0] : prev.timeStr,
                        }
                      }
                      return { ...prev, dateStr: newDate }
                    })
                  }}
                  className="h-9"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Horário *</label>
                {(() => {
                  const d = new Date(`${blockSlotForm.dateStr}T12:00:00.000Z`)
                  const slots = blockSlotForm.serviceId
                    ? getSlotsForServiceAndDay(blockSlotForm.serviceId, d.getUTCDay())
                    : []

                  if (slots.length > 0) {
                    return (
                      <Select
                        value={blockSlotForm.timeStr}
                        onValueChange={(val) =>
                          setBlockSlotForm({ ...blockSlotForm, timeStr: val })
                        }
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue placeholder="Horário..." />
                        </SelectTrigger>
                        <SelectContent>
                          {slots.map((sl) => (
                            <SelectItem key={sl} value={sl}>
                              {sl}h
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )
                  }

                  return (
                    <Input
                      type="time"
                      required
                      value={blockSlotForm.timeStr}
                      onChange={(e) =>
                        setBlockSlotForm({ ...blockSlotForm, timeStr: e.target.value })
                      }
                      className="h-9"
                    />
                  )
                })()}
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Justificativa / Motivo do Bloqueio (opcional)
              </label>
              <Input
                placeholder="Ex: Audiência externa, compromisso médico, reunião de diretoria..."
                value={blockSlotForm.motivo}
                onChange={(e) => setBlockSlotForm({ ...blockSlotForm, motivo: e.target.value })}
                className="h-9 text-xs"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                A justificativa fica visível na grade da agenda para a administração e o
                profissional.
              </span>
            </div>

            <div className="rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-900 border border-amber-200">
              O horário será bloqueado para novos agendamentos tanto na Gestão da Agenda quanto no
              Agendar Serviços. O bloqueio é 100% reversível a qualquer momento.
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBlockSlotModalOpen(false)}
                disabled={submittingBlock}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submittingBlock}
                className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
              >
                <Lock className="h-3.5 w-3.5" />
                {submittingBlock ? 'Bloqueando...' : 'Confirmar Bloqueio'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          MODAL: BLOQUEAR DIA INTEIRO (Gestão da Agenda)
         ========================================================================= */}
      <Dialog open={blockDayModalOpen} onOpenChange={setBlockDayModalOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-red-500 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Ban className="h-5 w-5 text-red-600" />
              Bloquear Dia Inteiro do Profissional
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleConfirmBlockDay} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Profissional Alvo *</label>
              <Select
                value={blockDayForm.serviceId}
                onValueChange={(val) => setBlockDayForm({ ...blockDayForm, serviceId: val })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Selecione o profissional..." />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.prestador} — {s.tipo.toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Data a Fechar *</label>
              <Input
                type="date"
                required
                value={blockDayForm.dateStr}
                onChange={(e) => setBlockDayForm({ ...blockDayForm, dateStr: e.target.value })}
                className="h-9"
              />
            </div>

            {/* Informação sobre os horários que serão bloqueados */}
            {(() => {
              if (!blockDayForm.serviceId || !blockDayForm.dateStr) return null
              const srv = services.find((s) => s.id === blockDayForm.serviceId)
              const dParts = blockDayForm.dateStr.split('-')
              const targetDateObj = new Date(
                Number(dParts[0]),
                Number(dParts[1]) - 1,
                Number(dParts[2]),
                12,
                0,
                0,
              )
              const dayOfWeek = targetDateObj.getDay()
              const slots = getSlotsForServiceAndDay(blockDayForm.serviceId, dayOfWeek)

              return (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Profissional selecionado:</span>
                    <span className="font-bold text-[#0F3A4D]">{srv?.prestador}</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Horários na escala deste dia:</span>
                    <span className="font-semibold text-slate-800">
                      {slots.length > 0
                        ? `${slots.length} horários (${slots.join(', ')})`
                        : 'Nenhum horário na escala'}
                    </span>
                  </div>
                  {slots.length === 0 && (
                    <p className="text-[11px] text-amber-700 font-medium">
                      Atenção: o profissional não tem horário configurado para este dia da semana.
                    </p>
                  )}
                </div>
              )
            })()}

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Justificativa / Motivo do Fechamento (opcional)
              </label>
              <Input
                placeholder="Ex: Feriado, recesso, licença médica, compromisso externo, reformas..."
                value={blockDayForm.motivo}
                onChange={(e) => setBlockDayForm({ ...blockDayForm, motivo: e.target.value })}
                className="h-9 text-xs"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                Exibido na grade indicando o motivo do fechamento do dia.
              </span>
            </div>

            <div className="rounded-lg bg-red-50 p-2.5 text-[11px] text-red-900 border border-red-200 space-y-1">
              <p className="font-semibold flex items-center gap-1">
                <CalendarOff className="h-3.5 w-3.5 text-red-600" />
                Fechamento completo da agenda do dia
              </p>
              <p>
                Todos os horários da escala do profissional para esta data serão marcados como
                BLOQUEADOS. Nenhum associado ou atendente poderá realizar novos agendamentos nesta
                data. Você poderá reabrir o dia a qualquer momento.
              </p>
            </div>

            <DialogFooter className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              {/* Botão de reabrir / desbloquear o dia inteiro caso já haja bloqueios */}
              {blockDayForm.serviceId && blockDayForm.dateStr && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    handleDesbloquearDia(blockDayForm.serviceId, blockDayForm.dateStr)
                    setBlockDayModalOpen(false)
                  }}
                  className="text-emerald-700 hover:bg-emerald-50 text-xs gap-1 justify-start"
                >
                  <Unlock className="h-3 w-3" />
                  Liberar dia se já estiver bloqueado
                </Button>
              )}

              <div className="flex items-center gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBlockDayModalOpen(false)}
                  disabled={submittingBlock}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={submittingBlock}
                  className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
                >
                  <Ban className="h-3.5 w-3.5" />
                  {submittingBlock ? 'Bloqueando dia...' : 'Bloquear Dia Inteiro'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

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
} from 'lucide-react'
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
} from '@/services/services'
import { formatCpf } from '@/lib/cpf'
import { getAllMembersSimple } from '@/services/members'
import {
  ServiceItem,
  Appointment,
  Member,
  ServiceType,
  AppointmentStatus,
} from '@/types/association'
import { useRealtime } from '@/hooks/use-realtime'

export default function ServicesPage() {
  const { toast } = useToast()

  const [services, setServices] = useState<ServiceItem[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [members, setMembers] = useState<Member[]>([])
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
  const [selectedSlotData, setSelectedSlotData] = useState<{
    serviceId: string
    dateStr: string
  } | null>(null)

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
      const [sRes, aRes, mRes] = await Promise.all([
        getServices(),
        getAppointments(),
        getAllMembersSimple(),
      ])
      setServices(sRes)
      setAppointments(aRes)
      setMembers(mRes)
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
            Agenda de Serviços
          </h2>
          <p className="text-sm text-slate-500">
            Controle de agendamentos e consultas por profissional, envio de comprovante com convite
            .ics e gestão de vagas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
              Abrir Agenda Completa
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
                  {isToday && (
                    <Badge className="bg-[#2E9E6B] text-white text-[10px] px-1.5 py-0.2">
                      Hoje
                    </Badge>
                  )}
                </div>

                {/* Agendamentos do dia */}
                <div className="space-y-2">
                  {dayAppointments.length === 0 ? (
                    <p className="text-[11px] text-slate-400 py-4 text-center">
                      Nenhum atendimento
                    </p>
                  ) : (
                    dayAppointments.map((app) => (
                      <div
                        key={app.id}
                        className="rounded-lg border border-teal-100 bg-teal-50/50 p-2 text-xs relative group"
                      >
                        <div className="flex items-center justify-between font-bold text-[#0F3A4D]">
                          <span>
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
                    ))
                  )}
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleOpenAppointmentModal(undefined, dateStr)}
                className="mt-3 w-full text-xs text-[#0F3A4D] hover:bg-teal-50 border border-dashed border-teal-200"
              >
                + Agendar
              </Button>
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
                    selectedAppointment.tipo_cliente === 'nao_socio'
                      ? 'bg-red-100 text-red-800 border-red-200'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  }
                >
                  {selectedAppointment.tipo_cliente === 'nao_socio'
                    ? 'Não Sócio (🔴)'
                    : 'Associado'}
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>

          {selectedAppointment && (
            <div className="space-y-4 py-2 text-xs">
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
                    <span className="font-mono">{formatCpf(selectedAppointment.cpf_cliente)}</span>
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
                            : selectedAppointment.email_log || 'Aguardando envio ou não disparado.'}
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
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

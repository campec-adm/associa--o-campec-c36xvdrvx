import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  CalendarDays,
  Plus,
  Clock,
  User as UserIcon,
  ChevronLeft,
  ChevronRight,
  Briefcase,
  Lock,
  Unlock,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Download,
  Search,
  Settings,
  X,
  Phone,
  UserCheck,
  Calendar as CalendarIcon,
  HelpCircle,
  RefreshCw,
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
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import {
  getServices,
  getAppointments,
  createAppointment,
  deleteAppointment,
  blockAppointmentSlot,
  unblockAppointmentSlot,
  getProfessionalSchedules,
  saveProfessionalSchedule,
  findNonMemberByCpf,
  checkMemberAdimplencia,
  sendAppointmentConfirmationEmail,
  downloadCalendarIcs,
} from '@/services/services'
import { getAllMembersSimple } from '@/services/members'
import {
  ServiceItem,
  Appointment,
  Member,
  ProfessionalSchedule,
  NonMember,
} from '@/types/association'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'

// Dias da semana em português (0 = Domingo, 1 = Segunda, ...)
const DIAS_SEMANA_NOMES = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
]

export default function AgendaPage() {
  const { toast } = useToast()
  const { user, perfil } = useAuth()

  const isProfissional = perfil === 'profissional'
  const isAdminOrAtendente = perfil === 'admin' || perfil === 'analista' || perfil === 'atendente'

  // Estados de dados
  const [services, setServices] = useState<ServiceItem[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [schedules, setSchedules] = useState<ProfessionalSchedule[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)

  // Filtro de profissional selecionado
  const [selectedServiceId, setSelectedServiceId] = useState<string>('')

  // Controle de semana (offset)
  const [weekOffset, setWeekOffset] = useState(0)

  // Cache de adimplência de membros (id -> { isAdimplente: boolean })
  const [adimplenciaCache, setAdimplenciaCache] = useState<
    Record<string, { isAdimplente: boolean; atrasadosCount: number }>
  >({})

  // Modais
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false)
  const [blockModalOpen, setBlockModalOpen] = useState(false)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [configScheduleModalOpen, setConfigScheduleModalOpen] = useState(false)

  // Item selecionado para detalhe / ação
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
  const [sendingEmail, setSendingEmail] = useState(false)

  // Slot selecionado para agendamento rápido ou bloqueio
  const [targetSlot, setTargetSlot] = useState<{
    serviceId: string
    dateStr: string
    timeStr: string
  } | null>(null)

  // Form de Agendamento
  const [tipoCliente, setTipoCliente] = useState<'associado' | 'nao_socio'>('associado')
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [memberSearchQuery, setMemberSearchQuery] = useState('')
  const [cpfQuery, setCpfQuery] = useState('')
  const [nonMemberForm, setNonMemberForm] = useState<{
    nome: string
    cpf: string
    telefone: string
    email: string
  }>({
    nome: '',
    cpf: '',
    telefone: '',
    email: '',
  })
  const [observacoes, setObservacoes] = useState('')
  const [submittingAppointment, setSubmittingAppointment] = useState(false)
  const [nonMemberFoundMessage, setNonMemberFoundMessage] = useState('')

  // Form de Bloqueio
  const [motivoBloqueio, setMotivoBloqueio] = useState('')
  const [submittingBlock, setSubmittingBlock] = useState(false)

  // Form de Configuração de Horários (Admin)
  const [configDiaSemana, setConfigDiaSemana] = useState<number>(1)
  const [configHorariosInput, setConfigHorariosInput] = useState<string>('09:00, 10:00, 11:00')
  const [submittingScheduleConfig, setSubmittingScheduleConfig] = useState(false)

  // =================== CARGA DE DADOS ===================
  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      // Carregar agendamentos cobrindo com folga a semana em foco (ou geral)
      const [sRes, aRes, scRes, mRes] = await Promise.all([
        getServices(),
        getAppointments(undefined, undefined, selectedServiceId || undefined),
        getProfessionalSchedules(),
        getAllMembersSimple(),
      ])

      setServices(sRes)
      setAppointments(aRes)
      setSchedules(scRes)
      setMembers(mRes)

      // Se for profissional, pré-selecionar o serviço dele (pelo email ou service_id)
      if (isProfissional && sRes.length > 0) {
        const myService = sRes.find(
          (s) =>
            (user?.service_id && s.id === user.service_id) ||
            (s.email && user?.email && s.email.toLowerCase() === user.email.toLowerCase()) ||
            (s.user_id && s.user_id === user?.id) ||
            (user?.nome_completo &&
              s.prestador.toLowerCase().includes(user.nome_completo.toLowerCase())),
        )
        if (myService) {
          setSelectedServiceId(myService.id)
        } else if (!selectedServiceId && sRes[0]) {
          setSelectedServiceId(sRes[0].id)
        }
      } else if (!selectedServiceId && sRes.length > 0) {
        setSelectedServiceId(sRes[0].id)
      }
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar agenda',
        description: 'Falha ao buscar dados dos serviços e agendamentos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast, isProfissional, user, selectedServiceId])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  useRealtime('appointments', () => {
    fetchData()
  })

  // Profissional atual filtrado
  const activeService = useMemo(() => {
    return services.find((s) => s.id === selectedServiceId) || services[0] || null
  }, [services, selectedServiceId])

  // Se for perfil Profissional, lista apenas o próprio serviço no seletor
  const visibleServices = useMemo(() => {
    if (!isProfissional) return services
    if (!activeService) return services
    // Profissional vê apenas a sua agenda
    return services.filter((s) => s.id === activeService.id)
  }, [services, isProfissional, activeService])

  // =================== VERIFICAÇÃO DE ADIMPLÊNCIA EM LOTE ===================
  // Carrega status de adimplência dos associados presentes nos agendamentos visíveis
  useEffect(() => {
    const memberIds = Array.from(
      new Set(
        appointments
          .filter((a) => a.member && a.status !== 'cancelado')
          .map((a) => a.member as string),
      ),
    )

    const uncachedIds = memberIds.filter((id) => !adimplenciaCache[id])
    if (uncachedIds.length === 0) return

    let isMounted = true
    const checkAll = async () => {
      const results: Record<string, { isAdimplente: boolean; atrasadosCount: number }> = {}
      for (const mId of uncachedIds) {
        try {
          const res = await checkMemberAdimplencia(mId)
          results[mId] = {
            isAdimplente: res.isAdimplente,
            atrasadosCount: res.atrasadosCount,
          }
        } catch {
          results[mId] = { isAdimplente: true, atrasadosCount: 0 }
        }
      }
      if (isMounted) {
        setAdimplenciaCache((prev) => ({ ...prev, ...results }))
      }
    }

    checkAll()
    return () => {
      isMounted = false
    }
  }, [appointments, adimplenciaCache])

  // =================== CÁLCULO DOS DIAS DA SEMANA (LOCAL DATE AWARE) ===================
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const formatLocalDateStr = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

  const weekDays = useMemo(() => {
    const now = new Date()
    // Base zerada na data local do usuário
    const curr = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0)
    const day = curr.getDay() // 0 = Domingo, 1 = Segunda, ...
    // Segunda-feira como início da semana
    const diff = (day === 0 ? -6 : 1 - day) + weekOffset * 7
    curr.setDate(curr.getDate() + diff)

    const days: { date: Date; dateStr: string; dayOfWeek: number; label: string }[] = []
    for (let i = 0; i < 6; i++) {
      // Segunda (1) a Sábado (6)
      const d = new Date(curr.getFullYear(), curr.getMonth(), curr.getDate() + i, 12, 0, 0)
      const dateStr = formatLocalDateStr(d)
      const dayOfWeek = d.getDay()
      const dayName = DIAS_SEMANA_NOMES[dayOfWeek]
      days.push({
        date: d,
        dateStr,
        dayOfWeek,
        label: dayName,
      })
    }
    return days
  }, [weekOffset])

  // Rótulo claro da semana em foco (ex: "Semana de 06/10/2025 a 11/10/2025")
  const weekRangeLabel = useMemo(() => {
    if (weekDays.length < 6) return ''
    const start = weekDays[0].date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    const end = weekDays[5].date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    return `Semana de ${start} a ${end}`
  }, [weekDays])

  // Horários configurados para o serviço selecionado no dia da semana
  const getSlotsForDay = useCallback(
    (dayOfWeek: number) => {
      if (!activeService) return []
      const sched = schedules.find(
        (s) => s.service === activeService.id && s.dia_semana === dayOfWeek && s.ativo !== false,
      )
      if (sched && Array.isArray(sched.horarios) && sched.horarios.length > 0) {
        return sched.horarios
      }

      // Regra 1 (Fallback por padrão):
      // Advogado: seg(1), qua(3), sex(5) -> 09:00, 10:00, 11:00
      if (activeService.tipo === 'advogado') {
        if ([1, 3, 5].includes(dayOfWeek)) {
          return ['09:00', '10:00', '11:00']
        }
        return []
      }

      // Massagista: dias úteis (1 a 5) pela manhã (08:00 - 12:00)
      if (activeService.tipo === 'massagista') {
        if ([1, 2, 3, 4, 5].includes(dayOfWeek)) {
          return ['08:00', '09:00', '10:00', '11:00', '12:00']
        }
        return []
      }

      // Outros: dias úteis pela tarde (13:00 - 17:00)
      if ([1, 2, 3, 4, 5].includes(dayOfWeek)) {
        return ['13:00', '14:00', '15:00', '16:00', '17:00']
      }

      return []
    },
    [activeService, schedules],
  )

  // Encontra agendamento ou bloqueio existente em determinado slot
  const findSlotAppointment = useCallback(
    (dateStr: string, timeStr: string) => {
      if (!activeService) return null
      return (
        appointments.find((a) => {
          if (a.service !== activeService.id) return false
          if (a.status === 'cancelado') return false

          const raw = a.data_hora || ''
          const dStr = raw.substring(0, 10)
          if (dStr !== dateStr) return false

          // Extrair HH:mm independente se ISO T ou espaço
          let aTime = ''
          const tIdx = raw.indexOf('T') >= 0 ? raw.indexOf('T') : raw.indexOf(' ')
          if (tIdx >= 0) {
            aTime = raw.substring(tIdx + 1, tIdx + 6)
          } else {
            const appDate = new Date(raw)
            aTime = `${String(appDate.getUTCHours()).padStart(2, '0')}:${String(appDate.getUTCMinutes()).padStart(2, '0')}`
          }

          return aTime === timeStr
        }) || null
      )
    },
    [activeService, appointments],
  )

  // =================== BUSCA DE NÃO SÓCIO POR CPF ===================
  const handleCpfLookup = async (cpf: string) => {
    const clean = normalizeCpf(cpf)
    setCpfQuery(cpf)
    setNonMemberForm((prev) => ({ ...prev, cpf }))

    if (clean.length === 11) {
      // 1. Verificar se é associado existente na base members
      const existingMember = members.find((m) => normalizeCpf(m.cpf || '') === clean)
      if (existingMember) {
        setTipoCliente('associado')
        setSelectedMemberId(existingMember.id)
        setNonMemberFoundMessage(
          `Associado identificado: ${existingMember.nome}. Alternando para tipo "Associado".`,
        )
        return
      }

      // 2. Buscar em non_members
      try {
        const nonMem = await findNonMemberByCpf(clean)
        if (nonMem) {
          setNonMemberForm({
            nome: nonMem.nome,
            cpf: formatCpf(nonMem.cpf),
            telefone: nonMem.telefone || '',
            email: nonMem.email || '',
          })
          setNonMemberFoundMessage(
            `Cadastro recuperado para "${nonMem.nome}". Dados preenchidos automaticamente.`,
          )
        } else {
          setNonMemberFoundMessage('')
        }
      } catch (err) {
        console.warn('Erro ao buscar não associado:', err)
      }
    }
  }

  // =================== AÇÕES DE SLOT ===================
  const handleOpenAgendar = (dateStr: string, timeStr: string) => {
    if (!activeService) return
    setTargetSlot({ serviceId: activeService.id, dateStr, timeStr })
    setTipoCliente('associado')
    setSelectedMemberId(members[0]?.id || '')
    setMemberSearchQuery('')
    setCpfQuery('')
    setNonMemberForm({ nome: '', cpf: '', telefone: '', email: '' })
    setObservacoes('')
    setNonMemberFoundMessage('')
    setAppointmentModalOpen(true)
  }

  const handleOpenBloquear = (dateStr: string, timeStr: string) => {
    if (!activeService) return
    setTargetSlot({ serviceId: activeService.id, dateStr, timeStr })
    setMotivoBloqueio('Horário bloqueado pelo profissional')
    setBlockModalOpen(true)
  }

  const handleConfirmBloqueio = async () => {
    if (!targetSlot) return
    setSubmittingBlock(true)
    try {
      const fullIsoDate = `${targetSlot.dateStr}T${targetSlot.timeStr}:00.000Z`
      const operName = user?.nome_completo || user?.name || user?.email || 'Profissional'

      await blockAppointmentSlot({
        serviceId: targetSlot.serviceId,
        dataHora: fullIsoDate,
        motivo: motivoBloqueio || 'Bloqueado',
        bloqueadoPor: operName,
      })

      toast({
        title: 'Horário bloqueado com sucesso',
        description: `${targetSlot.dateStr} às ${targetSlot.timeStr}h bloqueado para agendamentos.`,
      })
      setBlockModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao bloquear horário',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setSubmittingBlock(false)
    }
  }

  const handleDesbloquearSlot = async (appointmentId: string) => {
    if (!confirm('Deseja realmente desbloquear este horário e torná-lo livre para agendamentos?')) {
      return
    }
    try {
      await unblockAppointmentSlot(appointmentId)
      toast({
        title: 'Horário desbloqueado',
        description: 'O slot agora está disponível para agendamento.',
      })
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao desbloquear',
        description: err instanceof Error ? err.message : 'Falha ao desbloquear horário.',
        variant: 'destructive',
      })
    }
  }

  // =================== SALVAR AGENDAMENTO ===================
  const handleSaveAppointment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetSlot || !activeService) return

    // Validação frontend de compatibilidade de dia e horário
    const selDay = weekDays.find((d) => d.dateStr === targetSlot.dateStr)
    const allowedSlots = selDay ? getSlotsForDay(selDay.dayOfWeek) : []
    if (allowedSlots.length === 0) {
      toast({
        title: 'Dia incompatível com a agenda',
        description: `O profissional (${activeService.prestador}) não atende no dia selecionado. Escolha um horário disponível na agenda dele.`,
        variant: 'destructive',
      })
      return
    }
    if (!allowedSlots.includes(targetSlot.timeStr)) {
      toast({
        title: 'Horário não disponível',
        description: `O horário ${targetSlot.timeStr}h não consta na agenda do profissional. Horários permitidos neste dia: ${allowedSlots.join(', ')}.`,
        variant: 'destructive',
      })
      return
    }

    const fullIsoDate = `${targetSlot.dateStr}T${targetSlot.timeStr}:00.000Z`

    if (tipoCliente === 'associado') {
      if (!selectedMemberId) {
        toast({
          title: 'Atenção',
          description: 'Selecione o associado.',
          variant: 'destructive',
        })
        return
      }

      const mem = members.find((m) => m.id === selectedMemberId)
      setSubmittingAppointment(true)

      try {
        const created = await createAppointment({
          service: activeService.id,
          member: selectedMemberId,
          data_hora: fullIsoDate,
          status: 'agendado',
          tipo_cliente: 'associado',
          nome_cliente: mem?.nome || '',
          cpf_cliente: mem?.cpf ? normalizeCpf(mem.cpf) : '',
          telefone_cliente: mem?.telefone || '',
          email_cliente: mem?.email || '',
          observacao: observacoes,
        })

        toast({
          title: 'Agendamento confirmado!',
          description: `Atendimento agendado para ${mem?.nome}.`,
        })

        // Disparo automático de e-mail de confirmação em segundo plano com .ics
        const emailDestino = mem?.email || created.email_cliente
        if (emailDestino) {
          sendAppointmentConfirmationEmail(created.id).then((emailRes) => {
            if (emailRes.success) {
              toast({
                title: 'E-mail enviado',
                description: `Convite de calendário encaminhado para ${emailDestino}.`,
              })
            }
          })
        }

        setAppointmentModalOpen(false)
        fetchData()
      } catch (err: unknown) {
        toast({
          title: 'Conflito ou Erro',
          description: err instanceof Error ? err.message : 'Falha ao salvar agendamento.',
          variant: 'destructive',
        })
      } finally {
        setSubmittingAppointment(false)
      }
    } else {
      // Não sócio
      if (!nonMemberForm.nome.trim()) {
        toast({
          title: 'Atenção',
          description: 'Informe o nome completo do interessado.',
          variant: 'destructive',
        })
        return
      }

      const cleanCpf = normalizeCpf(nonMemberForm.cpf)
      if (cleanCpf && !isValidCpf(cleanCpf)) {
        toast({
          title: 'CPF inválido',
          description: 'Verifique os 11 dígitos do CPF informado.',
          variant: 'destructive',
        })
        return
      }

      setSubmittingAppointment(true)
      try {
        const created = await createAppointment({
          service: activeService.id,
          data_hora: fullIsoDate,
          status: 'agendado',
          tipo_cliente: 'nao_socio',
          nome_cliente: nonMemberForm.nome.trim(),
          cpf_cliente: cleanCpf,
          telefone_cliente: nonMemberForm.telefone.trim(),
          email_cliente: nonMemberForm.email.trim(),
          observacao: observacoes,
        })

        toast({
          title: 'Agendamento de Não Sócio confirmado!',
          description: `Cadastrado para ${nonMemberForm.nome}.`,
        })

        const emailNaoSocio = nonMemberForm.email.trim() || created.email_cliente
        if (emailNaoSocio) {
          sendAppointmentConfirmationEmail(created.id).then((emailRes) => {
            if (emailRes.success) {
              toast({
                title: 'E-mail enviado',
                description: `Convite de calendário encaminhado para ${emailNaoSocio}.`,
              })
            }
          })
        }

        setAppointmentModalOpen(false)
        fetchData()
      } catch (err: unknown) {
        toast({
          title: 'Conflito ou Erro',
          description: err instanceof Error ? err.message : 'Falha ao salvar agendamento.',
          variant: 'destructive',
        })
      } finally {
        setSubmittingAppointment(false)
      }
    }
  }

  // =================== CANCELAR AGENDAMENTO ===================
  const handleCancelAppointment = async (appointmentId: string) => {
    if (!confirm('Deseja realmente cancelar este agendamento?')) return
    try {
      await deleteAppointment(appointmentId)
      toast({ title: 'Agendamento cancelado com sucesso.' })
      setDetailModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao cancelar',
        description: err instanceof Error ? err.message : 'Falha ao cancelar agendamento.',
        variant: 'destructive',
      })
    }
  }

  // =================== REENVIAR E-MAIL / BAIXAR .ICS ===================
  const handleSendEmailConfirmation = async (appId: string) => {
    setSendingEmail(true)
    try {
      const res = await sendAppointmentConfirmationEmail(appId)
      if (res.success) {
        toast({
          title: 'E-mail enviado!',
          description: res.message || 'Convite enviado com sucesso.',
        })
      } else {
        toast({
          title: 'Aviso de envio de e-mail',
          description:
            res.message ||
            'Não foi possível disparar pelo SMTP. O convite .ics pode ser baixado diretamente pelo botão.',
          variant: 'default',
        })
      }

      if (res.icsContent) {
        downloadCalendarIcs(res.icsContent, res.filename || 'agendamento-campec.ics')
      }
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Falha na comunicação de e-mail.',
        variant: 'destructive',
      })
    } finally {
      setSendingEmail(false)
    }
  }

  // =================== SALVAR CONFIGURAÇÃO DE DIAS E HORÁRIOS ===================
  const handleSaveScheduleConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeService) return

    const slots = configHorariosInput
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter((s) => /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/.test(s))

    if (slots.length === 0) {
      toast({
        title: 'Formato inválido',
        description:
          'Informe os horários no formato HH:mm separados por vírgula (ex: 09:00, 10:00).',
        variant: 'destructive',
      })
      return
    }

    setSubmittingScheduleConfig(true)
    try {
      await saveProfessionalSchedule({
        service: activeService.id,
        dia_semana: configDiaSemana,
        horarios: slots,
        ativo: true,
      })

      toast({
        title: 'Horários atualizados!',
        description: `Grade de ${DIAS_SEMANA_NOMES[configDiaSemana]} configurada com ${slots.length} horários.`,
      })
      setConfigScheduleModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao configurar',
        description: err instanceof Error ? err.message : 'Falha ao salvar horários.',
        variant: 'destructive',
      })
    } finally {
      setSubmittingScheduleConfig(false)
    }
  }

  // Filtragem de associados para o autocomplete modal
  const filteredMembersList = useMemo(() => {
    if (!memberSearchQuery.trim()) return members.slice(0, 50)
    const q = memberSearchQuery.toLowerCase().trim()
    const qCpf = normalizeCpf(q)
    return members.filter(
      (m) =>
        m.nome.toLowerCase().includes(q) ||
        (m.cpf && normalizeCpf(m.cpf).includes(qCpf || q)) ||
        (m.email && m.email.toLowerCase().includes(q)),
    )
  }, [members, memberSearchQuery])

  // =================== RENDERIZAÇÃO DO SEMÁFORO DE CORES ===================
  // Regra 4: 🟢 verde = associado adimplente; 🟡 amarelo = associado inadimplente; 🔴 vermelho = não sócio
  const renderClientBadge = (app: Appointment) => {
    if (app.bloqueado || app.status === 'bloqueado') {
      return (
        <span className="inline-flex items-center gap-1 font-bold text-slate-600 bg-slate-200/80 px-2 py-0.5 rounded text-[11px]">
          <Lock className="h-3 w-3 text-slate-500" />
          BLOQUEADO
        </span>
      )
    }

    const isNonMember = app.tipo_cliente === 'nao_socio' || !app.member
    const clientName = app.nome_cliente || app.expand?.member?.nome || 'Interessado'

    if (isNonMember) {
      return (
        <div className="flex items-center gap-1.5" title="Não sócio (🔴 Vermelho)">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500 shrink-0 shadow-sm" />
          <span className="font-bold text-red-700 truncate text-xs">{clientName}</span>
          <Badge variant="outline" className="text-[10px] py-0 px-1 border-red-300 text-red-600">
            Não sócio
          </Badge>
        </div>
      )
    }

    // É Associado: checar adimplência no cache
    const memberId = app.member as string
    const status = adimplenciaCache[memberId]
    const isAdimplente = status ? status.isAdimplente : true

    if (isAdimplente) {
      return (
        <div className="flex items-center gap-1.5" title="Associado Adimplente (🟢 Verde)">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0 shadow-sm" />
          <span className="font-bold text-emerald-800 truncate text-xs">{clientName}</span>
          <Badge
            variant="outline"
            className="text-[10px] py-0 px-1 border-emerald-300 text-emerald-700 bg-emerald-50/60"
          >
            Adimplente
          </Badge>
        </div>
      )
    } else {
      return (
        <div className="flex items-center gap-1.5" title="Associado Inadimplente (🟡 Amarelo)">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shrink-0 shadow-sm" />
          <span className="font-bold text-amber-900 truncate text-xs">{clientName}</span>
          <Badge
            variant="outline"
            className="text-[10px] py-0 px-1 border-amber-300 text-amber-800 bg-amber-50"
          >
            Inadimplente ({status?.atrasadosCount || 1} pend.)
          </Badge>
        </div>
      )
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <CalendarDays className="h-7 w-7 text-[#2E9E6B]" />
            Agenda de Serviços & Atendimentos
          </h2>
          <p className="text-sm text-slate-500">
            {isProfissional
              ? 'Acesso profissional: consulte sua agenda, visualize atendimentos e bloqueie horários livres.'
              : 'Gestão de horários por profissional, bloqueios, agendamentos para associados e não associados.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Botão de configuração de horários visível para Administradores */}
          {isAdminOrAtendente && activeService && (
            <Button
              onClick={() => {
                const s = schedules.find((sc) => sc.service === activeService.id)
                if (s && s.horarios) {
                  setConfigDiaSemana(s.dia_semana)
                  setConfigHorariosInput(s.horarios.join(', '))
                } else {
                  setConfigHorariosInput('09:00, 10:00, 11:00')
                }
                setConfigScheduleModalOpen(true)
              }}
              variant="outline"
              className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
            >
              <Settings className="h-4 w-4 text-[#2E9E6B]" />
              Ajustar Horários do Profissional
            </Button>
          )}

          {isAdminOrAtendente && (
            <Button
              onClick={() => {
                // Encontrar o primeiro dia e horário disponível na semana em foco
                let foundDate = ''
                let foundTime = ''
                for (const dItem of weekDays) {
                  const slots = getSlotsForDay(dItem.dayOfWeek)
                  for (const slotTime of slots) {
                    const existingApp = findSlotAppointment(dItem.dateStr, slotTime)
                    if (!existingApp) {
                      foundDate = dItem.dateStr
                      foundTime = slotTime
                      break
                    }
                  }
                  if (foundDate) break
                }

                if (foundDate && foundTime) {
                  handleOpenAgendar(foundDate, foundTime)
                } else if (weekDays[0]) {
                  const firstSlots = getSlotsForDay(weekDays[0].dayOfWeek)
                  handleOpenAgendar(weekDays[0].dateStr, firstSlots[0] || '09:00')
                }
              }}
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm text-xs"
            >
              <Plus className="h-4 w-4" />
              Novo Agendamento
            </Button>
          )}
        </div>
      </div>

      {/* Barra de Seleção de Profissional, Navegação Semanal e Legenda do Semáforo */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Seletor de Profissional */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] flex items-center gap-1.5 shrink-0">
              <Briefcase className="h-4 w-4 text-[#2E9E6B]" />
              Profissional:
            </span>

            {isProfissional && visibleServices.length === 1 ? (
              <div className="h-9 px-3 flex items-center rounded-lg border border-teal-200 bg-teal-50/70 text-xs font-bold text-[#0F3A4D]">
                {visibleServices[0]?.prestador} ({visibleServices[0]?.tipo.toUpperCase()})
              </div>
            ) : (
              <Select value={selectedServiceId} onValueChange={setSelectedServiceId}>
                <SelectTrigger className="h-9 w-72 text-xs bg-slate-50 font-medium">
                  <SelectValue placeholder="Selecione o profissional" />
                </SelectTrigger>
                <SelectContent>
                  {visibleServices.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.prestador} — {s.tipo.toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {activeService && (
              <Badge variant="outline" className="hidden sm:inline-flex text-[11px] text-slate-600">
                {activeService.dias_semana || 'Conforme escala'} &bull;{' '}
                {activeService.horario || 'Horário padrão'}
              </Badge>
            )}
          </div>

          {/* Navegação Semanal com rótulo claro */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <span className="text-xs font-semibold text-[#0F3A4D] bg-slate-100/90 px-2.5 py-1 rounded-md border border-slate-200">
              {weekRangeLabel}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setWeekOffset((w) => w - 1)}
                className="h-8 gap-1 text-xs"
                title="Semana anterior"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setWeekOffset(0)}
                className={`h-8 text-xs ${weekOffset === 0 ? 'bg-teal-50 font-bold border-teal-300' : ''}`}
                title="Voltar para a semana atual"
              >
                Semana Atual
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setWeekOffset((w) => w + 1)}
                className="h-8 gap-1 text-xs"
                title="Próxima semana"
              >
                Próxima <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Legenda do Semáforo (Regra 4) */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold text-slate-700">Legenda de Cores:</span>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full bg-emerald-500 shadow-sm" />
              <span className="text-slate-600">
                🟢 <strong>Verde:</strong> Associado adimplente
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full bg-amber-400 shadow-sm" />
              <span className="text-slate-600">
                🟡 <strong>Amarelo:</strong> Associado inadimplente
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full bg-red-500 shadow-sm" />
              <span className="text-slate-600">
                🔴 <strong>Vermelho:</strong> Não sócio
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-slate-300 border border-slate-400" />
              <span className="text-slate-600">
                🔒 <strong>Cinza:</strong> Slot bloqueado
              </span>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Mail className="h-3.5 w-3.5 text-[#2E9E6B]" />
            Envio automático de convite .ics para Google Agenda e Outlook
          </div>
        </div>
      </div>

      {/* Grade Semanal de Slots por Profissional */}
      <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
        {weekDays.map((dItem, colIdx) => {
          const { dateStr, dayOfWeek, label } = dItem
          const isToday = new Date().toISOString().substring(0, 10) === dateStr
          const daySlots = getSlotsForDay(dayOfWeek)

          return (
            <div
              key={colIdx}
              className={`rounded-xl border ${
                isToday
                  ? 'border-[#2E9E6B] bg-emerald-50/30 ring-1 ring-[#2E9E6B]/30'
                  : 'border-slate-200 bg-white'
              } p-3 shadow-sm min-h-[460px] flex flex-col`}
            >
              {/* Header do Dia */}
              <div className="flex items-center justify-between border-b pb-2 mb-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F3A4D] block">
                    {label.split('-')[0]}
                  </span>
                  <span className="text-sm font-semibold text-slate-800">
                    {dItem.date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                  </span>
                </div>
                {isToday && (
                  <Badge className="bg-[#2E9E6B] text-white text-[10px] px-1.5 py-0">Hoje</Badge>
                )}
              </div>

              {/* Lista de Slots Configuradas para o dia */}
              <div className="space-y-2.5 flex-1">
                {daySlots.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Clock className="h-6 w-6 mx-auto mb-1 opacity-30" />
                    <p className="text-[11px]">Sem atendimento previsto</p>
                  </div>
                ) : (
                  daySlots.map((timeStr) => {
                    const appointment = findSlotAppointment(dateStr, timeStr)
                    const isBlocked =
                      appointment && (appointment.bloqueado || appointment.status === 'bloqueado')

                    // Caso 1: Slot Bloqueado
                    if (isBlocked) {
                      return (
                        <div
                          key={timeStr}
                          className="rounded-lg border border-slate-300 bg-slate-100 p-2 text-xs relative group transition-all"
                        >
                          <div className="flex items-center justify-between text-slate-600 mb-1">
                            <span className="font-bold flex items-center gap-1 text-[11px]">
                              <Clock className="h-3 w-3" />
                              {timeStr}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-200 px-1.5 py-0.2 rounded">
                              Bloqueado
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-500 italic truncate mb-2">
                            {appointment.motivo_bloqueio || 'Horário reservado/bloqueado'}
                          </div>

                          {/* Botão de desbloquear acessível ao profissional ou admin */}
                          <div className="pt-1 border-t border-slate-200 flex justify-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDesbloquearSlot(appointment.id)}
                              className="h-6 text-[10px] text-teal-800 hover:bg-teal-100/60 hover:text-teal-900 gap-1 px-1.5"
                              title="Desbloquear este horário"
                            >
                              <Unlock className="h-3 w-3" /> Desbloquear
                            </Button>
                          </div>
                        </div>
                      )
                    }

                    // Caso 2: Slot Ocupado (Agendamento de Associado ou Não Sócio)
                    if (appointment) {
                      return (
                        <div
                          key={timeStr}
                          className="rounded-lg border border-teal-200 bg-white p-2 text-xs shadow-sm relative group hover:border-teal-400 transition-all cursor-pointer"
                          onClick={() => {
                            setSelectedAppointment(appointment)
                            setDetailModalOpen(true)
                          }}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-[#0F3A4D] flex items-center gap-1 text-[11px]">
                              <Clock className="h-3 w-3 text-teal-600" />
                              {timeStr}
                            </span>
                            {appointment.email_enviado && (
                              <span title="Convite de e-mail enviado">
                                <Mail className="h-3 w-3 text-emerald-600" />
                              </span>
                            )}
                          </div>

                          <div className="mb-1.5">{renderClientBadge(appointment)}</div>

                          {appointment.observacao && (
                            <div className="text-[10px] text-slate-500 truncate mb-1">
                              Obs: {appointment.observacao}
                            </div>
                          )}

                          <div className="text-[10px] text-teal-700 font-medium pt-1 border-t border-slate-100 flex items-center justify-between">
                            <span>Ver detalhes</span>
                            <span className="text-slate-400">&rsaquo;</span>
                          </div>
                        </div>
                      )
                    }

                    // Caso 3: Slot Livre (Disponível para agendamento ou bloqueio)
                    return (
                      <div
                        key={timeStr}
                        className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/20 p-2 text-xs flex flex-col justify-between hover:bg-emerald-50/60 transition-all"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-bold text-slate-700 flex items-center gap-1 text-[11px]">
                            <Clock className="h-3 w-3 text-emerald-600" />
                            {timeStr}
                          </span>
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.2 rounded">
                            Livre
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1">
                          {/* Botão de Bloquear Horário - Palavras do usuário:
                              "os profissionais devem acessar sua respectivas agendas e com um botão poder bloquear os horários deixando aberto os demais" */}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenBloquear(dateStr, timeStr)}
                            className="h-6 flex-1 text-[10px] border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 gap-1 px-1"
                            title="Bloquear este horário"
                          >
                            <Lock className="h-3 w-3 text-amber-600" /> Bloquear
                          </Button>

                          {/* Botão de Agendar (Admin ou atendente) */}
                          {isAdminOrAtendente && (
                            <Button
                              variant="default"
                              size="sm"
                              onClick={() => handleOpenAgendar(dateStr, timeStr)}
                              className="h-6 flex-1 text-[10px] bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white gap-0.5 px-1"
                              title="Agendar atendimento"
                            >
                              <Plus className="h-3 w-3" /> Agendar
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* =========================================================================
          MODAL 1: NOVO AGENDAMENTO (Associado / Não Sócio com persistência e busca)
         ========================================================================= */}
      <Dialog open={appointmentModalOpen} onOpenChange={setAppointmentModalOpen}>
        <DialogContent className="max-w-[550px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-[#2E9E6B]" />
              Agendar Atendimento
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveAppointment} className="space-y-4 py-1 text-xs">
            {/* Informações do Slot Selecionado */}
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-2.5 flex items-center justify-between text-[#0F3A4D]">
              <div>
                <span className="font-bold block text-xs">{activeService?.prestador}</span>
                <span className="text-[11px] capitalize text-teal-800">
                  {activeService?.tipo} &bull; {activeService?.email || 'Sem e-mail cadastrado'}
                </span>
              </div>
              <div className="text-right">
                <span className="font-bold block text-xs">
                  {targetSlot?.dateStr.split('-').reverse().join('/')}
                </span>
                <span className="text-xs font-semibold text-[#2E9E6B]">{targetSlot?.timeStr}h</span>
              </div>
            </div>

            {/* Seleção/Ajuste de Data e Horário dentro da agenda do profissional */}
            <div className="grid grid-cols-2 gap-3 p-2 rounded-lg border border-slate-200 bg-slate-50">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Data do Atendimento *
                </label>
                <Select
                  value={targetSlot?.dateStr || ''}
                  onValueChange={(val) => {
                    const selDay = weekDays.find((d) => d.dateStr === val)
                    const daySlots = selDay ? getSlotsForDay(selDay.dayOfWeek) : []
                    const newTime = daySlots.includes(targetSlot?.timeStr || '')
                      ? targetSlot?.timeStr || ''
                      : daySlots[0] || '09:00'
                    setTargetSlot((prev) =>
                      prev ? { ...prev, dateStr: val, timeStr: newTime } : null,
                    )
                  }}
                >
                  <SelectTrigger className="h-8 text-xs bg-white">
                    <SelectValue placeholder="Selecione o dia" />
                  </SelectTrigger>
                  <SelectContent>
                    {weekDays.map((d) => {
                      const slots = getSlotsForDay(d.dayOfWeek)
                      return (
                        <SelectItem key={d.dateStr} value={d.dateStr} disabled={slots.length === 0}>
                          {d.label.split('-')[0]} &bull; {d.dateStr.split('-').reverse().join('/')}{' '}
                          {slots.length === 0 ? '(Sem escala)' : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Horário Disponível *
                </label>
                {(() => {
                  const selDay = weekDays.find((d) => d.dateStr === targetSlot?.dateStr)
                  const daySlots = selDay ? getSlotsForDay(selDay.dayOfWeek) : []
                  if (daySlots.length === 0) {
                    return (
                      <div className="h-8 flex items-center px-2 text-[11px] text-amber-700 bg-amber-50 rounded border border-amber-200">
                        Profissional não atende nesta data
                      </div>
                    )
                  }
                  return (
                    <Select
                      value={targetSlot?.timeStr || ''}
                      onValueChange={(val) =>
                        setTargetSlot((prev) => (prev ? { ...prev, timeStr: val } : null))
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-white">
                        <SelectValue placeholder="Selecione o horário" />
                      </SelectTrigger>
                      <SelectContent>
                        {daySlots.map((slot) => {
                          const existingApp = targetSlot?.dateStr
                            ? findSlotAppointment(targetSlot.dateStr, slot)
                            : null
                          const isOccupied = !!existingApp
                          return (
                            <SelectItem key={slot} value={slot} disabled={isOccupied}>
                              {slot}h {isOccupied ? '(Ocupado / Bloqueado)' : '(Livre)'}
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  )
                })()}
              </div>
            </div>

            {/* Alternância: Associado vs Não Sócio (Regra 3) */}
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5">
                Tipo de Interessado
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTipoCliente('associado')}
                  className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                    tipoCliente === 'associado'
                      ? 'border-[#2E9E6B] bg-emerald-50 text-[#0F3A4D] ring-1 ring-[#2E9E6B]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <UserCheck className="h-4 w-4 text-emerald-600" />
                  Associado da CAMPEC
                </button>
                <button
                  type="button"
                  onClick={() => setTipoCliente('nao_socio')}
                  className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                    tipoCliente === 'nao_socio'
                      ? 'border-red-400 bg-red-50 text-red-900 ring-1 ring-red-400'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <UserIcon className="h-4 w-4 text-red-500" />
                  Não Sócio (🔴)
                </button>
              </div>
            </div>

            {/* Campos para ASSOCIADO */}
            {tipoCliente === 'associado' ? (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Buscar Associado (por Nome ou CPF)
                  </label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      type="text"
                      placeholder="Digite nome ou CPF..."
                      value={memberSearchQuery}
                      onChange={(e) => setMemberSearchQuery(e.target.value)}
                      className="pl-8 h-9 text-xs bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Associado Selecionado *
                  </label>
                  <Select value={selectedMemberId} onValueChange={setSelectedMemberId}>
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue placeholder="Selecione na lista..." />
                    </SelectTrigger>
                    <SelectContent className="max-h-56">
                      {filteredMembersList.map((m) => {
                        const status = adimplenciaCache[m.id]
                        const isAdimp = status ? status.isAdimplente : true
                        return (
                          <SelectItem key={m.id} value={m.id}>
                            <span className="flex items-center gap-1.5">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  isAdimp ? 'bg-emerald-500' : 'bg-amber-400'
                                }`}
                              />
                              {m.nome} (CPF: {m.cpf ? formatCpf(m.cpf) : '-'})
                            </span>
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </div>

                {/* Resumo da adimplência do associado selecionado */}
                {selectedMemberId &&
                  (() => {
                    const selMem = members.find((m) => m.id === selectedMemberId)
                    const status = adimplenciaCache[selectedMemberId]
                    const isAdimp = status ? status.isAdimplente : true
                    return (
                      <div
                        className={`rounded-lg p-2 text-[11px] flex items-center justify-between border ${
                          isAdimp
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <span className="font-semibold flex items-center gap-1.5">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              isAdimp ? 'bg-emerald-500' : 'bg-amber-400'
                            }`}
                          />
                          {isAdimp ? 'Associado Adimplente (🟢)' : 'Associado Inadimplente (🟡)'}
                        </span>
                        <span>E-mail: {selMem?.email || 'Não informado'}</span>
                      </div>
                    )
                  })()}
              </div>
            ) : (
              /* Campos para NÃO SÓCIO (Regra 3: persistência e recuperação por CPF) */
              <div className="space-y-3 rounded-lg border border-red-200 bg-red-50/40 p-3">
                <span className="font-bold text-red-900 text-xs block">
                  Cadastro de Não Sócio (🔴 Vermelho na grade)
                </span>

                {nonMemberFoundMessage && (
                  <div className="rounded bg-teal-100/70 border border-teal-300 p-2 text-[11px] text-teal-900 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-[#2E9E6B] shrink-0" />
                    <span>{nonMemberFoundMessage}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      CPF (opcional)
                    </label>
                    <Input
                      placeholder="000.000.000-00"
                      value={nonMemberForm.cpf}
                      onChange={(e) => handleCpfLookup(e.target.value)}
                      className="h-8 text-xs bg-white"
                    />
                    <span className="text-[10px] text-slate-400">
                      Digite o CPF para autocompletar cadastro anterior
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Telefone</label>
                    <Input
                      placeholder="(11) 99999-9999"
                      value={nonMemberForm.telefone}
                      onChange={(e) =>
                        setNonMemberForm({ ...nonMemberForm, telefone: e.target.value })
                      }
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Nome Completo do Não Sócio *
                  </label>
                  <Input
                    required
                    placeholder="Nome completo"
                    value={nonMemberForm.nome}
                    onChange={(e) => setNonMemberForm({ ...nonMemberForm, nome: e.target.value })}
                    className="h-8 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">E-mail</label>
                  <Input
                    type="email"
                    placeholder="email@exemplo.com (para receber convite .ics)"
                    value={nonMemberForm.email}
                    onChange={(e) => setNonMemberForm({ ...nonMemberForm, email: e.target.value })}
                    className="h-8 text-xs bg-white"
                  />
                </div>
              </div>
            )}

            {/* Observações */}
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Observações do Agendamento
              </label>
              <Input
                placeholder="Ex: Primeira consulta, trazer exames..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 flex items-start gap-2">
              <Mail className="h-4 w-4 text-[#2E9E6B] shrink-0 mt-0.5" />
              <span>
                Ao confirmar, um e-mail de confirmação será enviado automaticamente ao interessado
                com o arquivo <strong>.ics</strong> para adicionar na agenda do Google/Outlook, com
                cópia ao profissional.
              </span>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAppointmentModalOpen(false)}
                disabled={submittingAppointment}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submittingAppointment}
                className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
              >
                {submittingAppointment ? 'Agendando...' : 'Confirmar Agendamento'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          MODAL 2: BLOQUEAR HORÁRIO (Regra 2: botão para profissionais e admin)
         ========================================================================= */}
      <Dialog open={blockModalOpen} onOpenChange={setBlockModalOpen}>
        <DialogContent className="max-w-[440px] rounded-xl border-t-4 border-t-amber-500 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-500" />
              Bloquear Horário na Agenda
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
              <p className="font-semibold mb-1">
                Bloqueio para: {activeService?.prestador} ({activeService?.tipo.toUpperCase()})
              </p>
              <p className="text-[11px]">
                Data: <strong>{targetSlot?.dateStr.split('-').reverse().join('/')}</strong> às{' '}
                <strong>{targetSlot?.timeStr}h</strong>
              </p>
            </div>

            <p className="text-slate-600">
              Ao bloquear, este horário ficará visível como <strong>Bloqueado</strong> e impedirá
              novos agendamentos de associados ou não associados até que seja desbloqueado.
            </p>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Motivo do Bloqueio (opcional)
              </label>
              <Input
                placeholder="Ex: Audiência externa, compromisso pessoal, manutenção..."
                value={motivoBloqueio}
                onChange={(e) => setMotivoBloqueio(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBlockModalOpen(false)}
              disabled={submittingBlock}
            >
              Voltar
            </Button>
            <Button
              onClick={handleConfirmBloqueio}
              disabled={submittingBlock}
              className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
            >
              <Lock className="h-4 w-4" />
              {submittingBlock ? 'Bloqueando...' : 'Confirmar Bloqueio'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          MODAL 3: DETALHES DO AGENDAMENTO (com cancelamento e reenvio de e-mail / ICS)
         ========================================================================= */}
      <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center justify-between">
              <span>Detalhes do Atendimento</span>
              {selectedAppointment && renderClientBadge(selectedAppointment)}
            </DialogTitle>
          </DialogHeader>

          {selectedAppointment && (
            <div className="space-y-4 py-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Profissional:</span>
                  <span className="font-bold text-[#0F3A4D]">
                    {selectedAppointment.expand?.service?.prestador || activeService?.prestador}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Serviço:</span>
                  <span className="font-semibold uppercase text-teal-800">
                    {selectedAppointment.expand?.service?.tipo || activeService?.tipo}
                  </span>
                </div>
                <div className="flex justify-between">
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
                <div className="flex justify-between">
                  <span className="text-slate-500">Nome do Interessado:</span>
                  <span className="font-semibold text-slate-800">
                    {selectedAppointment.nome_cliente ||
                      selectedAppointment.expand?.member?.nome ||
                      'Não informado'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tipo:</span>
                  <span className="font-semibold">
                    {selectedAppointment.tipo_cliente === 'nao_socio'
                      ? 'Não Sócio (🔴)'
                      : 'Associado'}
                  </span>
                </div>
                {selectedAppointment.cpf_cliente && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">CPF:</span>
                    <span>{formatCpf(selectedAppointment.cpf_cliente)}</span>
                  </div>
                )}
                {selectedAppointment.telefone_cliente && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Telefone:</span>
                    <span>{selectedAppointment.telefone_cliente}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">E-mail:</span>
                  <span>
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

              {/* Status do E-mail de confirmação */}
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-2.5 text-[11px] text-teal-900 flex items-center justify-between">
                <div>
                  <span className="font-bold block">Status do Envio de E-mail:</span>
                  <span>
                    {selectedAppointment.email_enviado
                      ? 'Convite enviado com sucesso.'
                      : selectedAppointment.email_log || 'Aguardando envio ou não disparado.'}
                  </span>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleSendEmailConfirmation(selectedAppointment.id)}
                  disabled={sendingEmail}
                  className="h-7 text-[10px] border-teal-400 text-teal-800 hover:bg-teal-100 gap-1 shrink-0"
                >
                  <Mail className="h-3 w-3" />
                  {sendingEmail ? 'Enviando...' : 'Enviar / Baixar .ICS'}
                </Button>
              </div>

              <div className="pt-2 flex items-center justify-between">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => handleCancelAppointment(selectedAppointment.id)}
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

      {/* =========================================================================
          MODAL 4: AJUSTAR HORÁRIOS DO PROFISSIONAL (Regra 1: "A administração pode ajustar dias/horários")
         ========================================================================= */}
      <Dialog open={configScheduleModalOpen} onOpenChange={setConfigScheduleModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Settings className="h-5 w-5 text-[#2E9E6B]" />
              Configurar Horários por Profissional
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveScheduleConfig} className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-200 text-slate-700">
              Profissional Selecionado: <strong>{activeService?.prestador}</strong> (
              {activeService?.tipo.toUpperCase()})
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Dia da Semana *</label>
              <Select
                value={String(configDiaSemana)}
                onValueChange={(val) => {
                  const dNum = Number(val)
                  setConfigDiaSemana(dNum)
                  if (activeService) {
                    const existing = schedules.find(
                      (s) => s.service === activeService.id && s.dia_semana === dNum,
                    )
                    if (existing && existing.horarios) {
                      setConfigHorariosInput(existing.horarios.join(', '))
                    }
                  }
                }}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Segunda-feira</SelectItem>
                  <SelectItem value="2">Terça-feira</SelectItem>
                  <SelectItem value="3">Quarta-feira</SelectItem>
                  <SelectItem value="4">Quinta-feira</SelectItem>
                  <SelectItem value="5">Sexta-feira</SelectItem>
                  <SelectItem value="6">Sábado</SelectItem>
                  <SelectItem value="0">Domingo</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Lista de Horários de Atendimento (separados por vírgula) *
              </label>
              <Input
                placeholder="Ex: 09:00, 10:00, 11:00"
                value={configHorariosInput}
                onChange={(e) => setConfigHorariosInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                Padrões comuns: Advogado (09:00, 10:00, 11:00), Massagista manhã (08:00, 09:00,
                10:00, 11:00, 12:00), Tarde (13:00, 14:00, 15:00, 16:00, 17:00).
              </span>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfigScheduleModalOpen(false)}
                disabled={submittingScheduleConfig}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submittingScheduleConfig}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257]"
              >
                {submittingScheduleConfig ? 'Salvando...' : 'Salvar Horários'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

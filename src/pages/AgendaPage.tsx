import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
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
  Phone,
  UserCheck,
  Check,
  ArrowRight,
  ArrowLeft,
  X,
  ShieldAlert,
  Calendar,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  findNonMemberByCpf,
  checkMemberAdimplencia,
  sendAppointmentConfirmationEmail,
  downloadCalendarIcs,
  generateAppointmentIcs,
} from '@/services/services'
import { getAllMembersSimple } from '@/services/members'
import { ServiceItem, Appointment, Member, ProfessionalSchedule } from '@/types/association'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'

const DIAS_SEMANA_NOMES = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
]

interface SelectedClient {
  tipo: 'associado' | 'nao_socio'
  memberId?: string
  nome: string
  cpf: string
  telefone: string
  email: string
  isAdimplente?: boolean
  atrasadosCount?: number
}

export default function AgendaPage() {
  const [searchParams] = useSearchParams()
  const { toast } = useToast()
  const { user, perfil } = useAuth()

  const isProfissional = perfil === 'profissional'
  const isAdminOrAtendente = perfil === 'admin' || perfil === 'analista' || perfil === 'atendente'

  // Wizard Step: 1 = Associado, 2 = Profissional, 3 = Agenda
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1)

  // Dados globais
  const [services, setServices] = useState<ServiceItem[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [schedules, setSchedules] = useState<ProfessionalSchedule[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)

  // Cache de adimplência de membros (id -> { isAdimplente: boolean; atrasadosCount: number })
  const [adimplenciaCache, setAdimplenciaCache] = useState<
    Record<string, { isAdimplente: boolean; atrasadosCount: number }>
  >({})

  // ===== PASSO 1: ESTADO DO CLIENTE (ASSOCIADO / NÃO SÓCIO) =====
  const [tabClientType, setTabClientType] = useState<'associado' | 'nao_socio'>('associado')
  const [memberSearchQuery, setMemberSearchQuery] = useState('')
  const [selectedClient, setSelectedClient] = useState<SelectedClient | null>(null)

  // Formulário de Não Sócio
  const [nonMemberForm, setNonMemberForm] = useState({
    nome: '',
    cpf: '',
    telefone: '',
    email: '',
  })
  const [nonMemberAutoRecovered, setNonMemberAutoRecovered] = useState(false)
  const [nonMemberSearchMsg, setNonMemberSearchMsg] = useState('')

  // ===== PASSO 2: PROFISSIONAL ESCOLHIDO =====
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null)

  // ===== PASSO 3: AGENDA (SEMANA, SLOTS, AÇÕES) =====
  const [weekOffset, setWeekOffset] = useState(0)

  // Modais de Ação no Passo 3
  const [directBookingSlot, setDirectBookingSlot] = useState<{
    dateStr: string
    timeStr: string
    formattedDate: string
  } | null>(null)
  const [directBookingObservacao, setDirectBookingObservacao] = useState('')
  const [submittingBooking, setSubmittingBooking] = useState(false)

  // Modal de Bloqueio (Profissional / Admin)
  const [blockModalOpen, setBlockModalOpen] = useState(false)
  const [targetBlockSlot, setTargetBlockSlot] = useState<{
    dateStr: string
    timeStr: string
  } | null>(null)
  const [motivoBloqueio, setMotivoBloqueio] = useState('')
  const [submittingBlock, setSubmittingBlock] = useState(false)

  // Modal de Detalhes do Agendamento (ao clicar em slot ocupado)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
  const [sendingEmail, setSendingEmail] = useState(false)

  // =================== CARGA DE DADOS ===================
  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const [sRes, aRes, scRes, mRes] = await Promise.all([
        getServices(),
        getAppointments(),
        getProfessionalSchedules(),
        getAllMembersSimple(),
      ])

      setServices(sRes)
      setAppointments(aRes)
      setSchedules(scRes)
      setMembers(mRes)

      // Se for profissional, identificar o serviço dele e pré-fixar
      if (isProfissional && sRes.length > 0) {
        const myService =
          sRes.find(
            (s) =>
              (user?.service_id && s.id === user.service_id) ||
              (s.email && user?.email && s.email.toLowerCase() === user.email.toLowerCase()) ||
              (s.user_id && s.user_id === user?.id) ||
              (user?.nome_completo &&
                s.prestador.toLowerCase().includes(user.nome_completo.toLowerCase())),
          ) || sRes[0]

        if (myService) {
          setSelectedService(myService)
        }
      }
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar dados',
        description: 'Falha ao buscar profissionais, serviços ou agendamentos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast, isProfissional, user])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  useRealtime('appointments', () => {
    fetchData()
  })

  // Pré-seleciona associado vindo de query param (?cpf=...)
  useEffect(() => {
    const paramCpf = searchParams.get('cpf')
    if (paramCpf && members.length > 0 && !selectedClient) {
      const clean = normalizeCpf(paramCpf)
      const found = members.find((m) => normalizeCpf(m.cpf || '') === clean)
      if (found) {
        handleSelectMember(found)
      }
    }
  }, [searchParams, members, selectedClient])

  // Se o usuário logado for Profissional, o wizard já inicia no serviço dele e foca nos passos
  useEffect(() => {
    if (isProfissional && services.length > 0 && !selectedService) {
      const myService =
        services.find(
          (s) =>
            (user?.service_id && s.id === user.service_id) ||
            (s.email && user?.email && s.email.toLowerCase() === user.email.toLowerCase()) ||
            (s.user_id && s.user_id === user?.id) ||
            (user?.nome_completo &&
              s.prestador.toLowerCase().includes(user.nome_completo.toLowerCase())),
        ) || services[0]
      if (myService) {
        setSelectedService(myService)
      }
    }
  }, [isProfissional, services, user, selectedService])

  // =================== VERIFICAÇÃO DE ADIMPLÊNCIA EM LOTE ===================
  // Carrega status de adimplência dos associados presentes nos agendamentos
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

  // =================== CÁLCULO DA SEMANA LOCAL-DATE AWARE ===================
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const formatLocalDateStr = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

  const weekDays = useMemo(() => {
    const now = new Date()
    // Meio-dia local para evitar deslocamento UTC de fuso horário
    const curr = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0)
    const day = curr.getDay() // 0 = Domingo, 1 = Segunda, ...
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

  // =================== HORÁRIOS DO PROFISSIONAL ESCOLHIDO ===================
  const getSlotsForDay = useCallback(
    (dayOfWeek: number) => {
      if (!selectedService) return []
      const sched = schedules.find((s) => {
        const sServiceId =
          typeof s.service === 'string' ? s.service : (s.service as { id?: string })?.id
        return (
          sServiceId === selectedService.id &&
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

      // Regras de escala padrão caso não haja configuração personalizada
      if (selectedService.tipo === 'advogado') {
        if ([1, 3, 5].includes(Number(dayOfWeek))) {
          return ['09:00', '10:00', '11:00']
        }
        return []
      }

      if (selectedService.tipo === 'massagista') {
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
    [selectedService, schedules],
  )

  // Encontra agendamento ou bloqueio existente
  const findSlotAppointment = useCallback(
    (dateStr: string, timeStr: string) => {
      if (!selectedService) return null
      return (
        appointments.find((a) => {
          if (a.service !== selectedService.id) return false
          if (a.status === 'cancelado') return false

          const raw = a.data_hora || ''
          const dStr = raw.substring(0, 10)
          if (dStr !== dateStr) return false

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
    [selectedService, appointments],
  )

  // =================== BUSCA E SELEÇÃO DE ASSOCIADOS (PASSO 1) ===================
  // Filtragem de associados no campo de busca (CPF com ou sem pontuação, ou nome)
  const filteredMembers = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase()
    if (!q) return members.slice(0, 15)
    const cleanQ = normalizeCpf(q)

    return members
      .filter((m) => {
        const matchName = m.nome.toLowerCase().includes(q)
        const matchCpf = cleanQ && m.cpf ? normalizeCpf(m.cpf).includes(cleanQ) : false
        return matchName || matchCpf
      })
      .slice(0, 20)
  }, [members, memberSearchQuery])

  const handleSelectMember = async (mem: Member) => {
    let isAdimp = true
    let atrasados = 0

    if (adimplenciaCache[mem.id]) {
      isAdimp = adimplenciaCache[mem.id].isAdimplente
      atrasados = adimplenciaCache[mem.id].atrasadosCount
    } else {
      try {
        const res = await checkMemberAdimplencia(mem.id)
        isAdimp = res.isAdimplente
        atrasados = res.atrasadosCount
        setAdimplenciaCache((prev) => ({
          ...prev,
          [mem.id]: { isAdimplente: isAdimp, atrasadosCount: atrasados },
        }))
      } catch {
        isAdimp = true
      }
    }

    setSelectedClient({
      tipo: 'associado',
      memberId: mem.id,
      nome: mem.nome,
      cpf: mem.cpf ? formatCpf(mem.cpf) : '',
      telefone: mem.telefone || '',
      email: mem.email || '',
      isAdimplente: isAdimp,
      atrasadosCount: atrasados,
    })
  }

  // =================== NÃO SÓCIO: LOOKUP AUTOMÁTICO POR CPF ===================
  const handleNonMemberCpfChange = async (cpfInput: string) => {
    setNonMemberForm((prev) => ({ ...prev, cpf: cpfInput }))
    const clean = normalizeCpf(cpfInput)
    setNonMemberSearchMsg('')

    if (clean.length === 11) {
      if (!isValidCpf(clean)) {
        setNonMemberSearchMsg('CPF inválido. Verifique os dígitos.')
        return
      }

      // 1. Checar se já é associado
      const existingMember = members.find((m) => normalizeCpf(m.cpf || '') === clean)
      if (existingMember) {
        setNonMemberSearchMsg(
          `Este CPF pertence ao associado ${existingMember.nome}. Alternando para "Associado".`,
        )
        await handleSelectMember(existingMember)
        setTabClientType('associado')
        return
      }

      // 2. Buscar em não sócios anteriores
      try {
        const found = await findNonMemberByCpf(clean)
        if (found) {
          setNonMemberForm({
            nome: found.nome,
            cpf: formatCpf(found.cpf),
            telefone: found.telefone || '',
            email: found.email || '',
          })
          setNonMemberAutoRecovered(true)
          setNonMemberSearchMsg(
            `Cadastro recuperado para "${found.nome}". Dados preenchidos automaticamente.`,
          )
        } else {
          setNonMemberAutoRecovered(false)
          setNonMemberSearchMsg('')
        }
      } catch (err) {
        console.warn('Erro ao consultar não sócio:', err)
      }
    } else {
      setNonMemberAutoRecovered(false)
    }
  }

  const handleConfirmNonMember = () => {
    if (!nonMemberForm.nome.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Informe o nome do não sócio.',
        variant: 'destructive',
      })
      return
    }

    const cleanCpf = normalizeCpf(nonMemberForm.cpf)
    if (cleanCpf && !isValidCpf(cleanCpf)) {
      toast({
        title: 'CPF inválido',
        description: 'Verifique o número do CPF informado.',
        variant: 'destructive',
      })
      return
    }

    const emailTrim = nonMemberForm.email.trim()
    if (emailTrim) {
      // Validação de formato de e-mail apenas quando algo for digitado (campo vazio é aceito)
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(emailTrim)) {
        toast({
          title: 'E-mail inválido',
          description: 'Informe um endereço de e-mail válido ou deixe o campo em branco.',
          variant: 'destructive',
        })
        return
      }
    }

    setSelectedClient({
      tipo: 'nao_socio',
      nome: nonMemberForm.nome.trim(),
      cpf: cleanCpf ? formatCpf(cleanCpf) : '',
      telefone: nonMemberForm.telefone.trim(),
      email: emailTrim,
    })
  }

  // =================== NAVEGAÇÃO DO WIZARD ===================
  const canProceedToStep2 = !!selectedClient
  const canProceedToStep3 = !!selectedClient && !!selectedService

  const goToStep = (step: 1 | 2 | 3) => {
    if (step === 2 && !canProceedToStep2) {
      toast({
        title: 'Identificação necessária',
        description: 'Localize e selecione um associado ou preencha os dados do não sócio.',
        variant: 'destructive',
      })
      return
    }
    if (step === 3 && !canProceedToStep3) {
      toast({
        title: 'Profissional necessário',
        description: 'Selecione um profissional para ver a agenda.',
        variant: 'destructive',
      })
      return
    }
    setCurrentStep(step)
  }

  // =================== PASSO 3: CLIQUE DIRETO NO "+ AGENDAR" ===================
  const handleOpenDirectBooking = (dateStr: string, timeStr: string) => {
    const dParts = dateStr.split('-')
    const formatted = `${dParts[2]}/${dParts[1]}/${dParts[0]}`
    setDirectBookingSlot({
      dateStr,
      timeStr,
      formattedDate: formatted,
    })
    setDirectBookingObservacao('')
  }

  const handleConfirmDirectBooking = async () => {
    if (!directBookingSlot || !selectedService || !selectedClient) return

    setSubmittingBooking(true)
    const fullIsoDate = `${directBookingSlot.dateStr}T${directBookingSlot.timeStr}:00.000Z`

    // Pré-validação imediata no frontend contra choque de CPF no mesmo dia e horário
    const clientCleanCpf = selectedClient.cpf ? normalizeCpf(selectedClient.cpf) : ''
    if (clientCleanCpf) {
      const targetTime = new Date(fullIsoDate).getTime()
      const conflictApp = appointments.find((a) => {
        if (a.status === 'cancelado') return false
        const aTime = new Date(a.data_hora).getTime()
        if (Math.abs(aTime - targetTime) >= 25 * 60 * 1000) return false

        let aCpf = (a.cpf_cliente || '').replace(/\D/g, '')
        if (!aCpf && a.member) {
          if (a.expand?.member?.cpf) {
            aCpf = a.expand.member.cpf.replace(/\D/g, '')
          } else {
            const m = members.find((mem) => mem.id === a.member)
            if (m && m.cpf) aCpf = m.cpf.replace(/\D/g, '')
          }
        }
        return aCpf === clientCleanCpf
      })

      if (conflictApp) {
        let prestadorNome = conflictApp.expand?.service?.prestador
        if (!prestadorNome && conflictApp.service) {
          const s = services.find((srv) => srv.id === conflictApp.service)
          if (s) prestadorNome = s.prestador
        }
        prestadorNome = prestadorNome || 'outro profissional'
        toast({
          title: 'Choque de horário',
          description: `Este associado/interessado já possui atendimento agendado com ${prestadorNome} neste mesmo dia e horário.`,
          variant: 'destructive',
        })
        setSubmittingBooking(false)
        return
      }
    }

    try {
      const created = await createAppointment({
        service: selectedService.id,
        member: selectedClient.tipo === 'associado' ? selectedClient.memberId : undefined,
        data_hora: fullIsoDate,
        status: 'agendado',
        tipo_cliente: selectedClient.tipo,
        nome_cliente: selectedClient.nome,
        cpf_cliente: clientCleanCpf,
        telefone_cliente: selectedClient.telefone,
        email_cliente: selectedClient.email,
        observacao: directBookingObservacao.trim(),
      })

      toast({
        title: 'Agendamento confirmado!',
        description: `${selectedClient.nome} agendado para ${directBookingSlot.formattedDate} às ${directBookingSlot.timeStr}h com ${selectedService.prestador}.`,
      })

      // Disparo em segundo plano do e-mail com anexo .ics (RFC 5545)
      // O e-mail é enviado ao PROFISSIONAL do serviço, com cópia ao agendado quando houver e-mail
      sendAppointmentConfirmationEmail(created.id)
        .then((emailRes) => {
          if (emailRes.success) {
            toast({
              title: 'Confirmação enviada por e-mail!',
              description:
                emailRes.message ||
                `Convite .ics enviado ao profissional ${selectedService.prestador}.`,
            })
          } else if (emailRes.message) {
            console.info('[Agenda Info]', emailRes.message)
          }
        })
        .catch((err) => {
          console.warn('[Agenda Email Background Warning]', err)
        })

      setDirectBookingSlot(null)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Não foi possível agendar',
        description: err instanceof Error ? err.message : 'Falha na validação do agendamento.',
        variant: 'destructive',
      })
    } finally {
      setSubmittingBooking(false)
    }
  }

  // =================== BLOQUEIO / DESBLOQUEIO DE SLOT ===================
  const handleOpenBlockSlot = (dateStr: string, timeStr: string) => {
    setTargetBlockSlot({ dateStr, timeStr })
    setMotivoBloqueio('Horário bloqueado pelo profissional')
    setBlockModalOpen(true)
  }

  const handleConfirmBlockSlot = async () => {
    if (!targetBlockSlot || !selectedService) return
    setSubmittingBlock(true)
    try {
      const fullIsoDate = `${targetBlockSlot.dateStr}T${targetBlockSlot.timeStr}:00.000Z`
      const operName = user?.nome_completo || user?.name || user?.email || 'Profissional'

      await blockAppointmentSlot({
        serviceId: selectedService.id,
        dataHora: fullIsoDate,
        motivo: motivoBloqueio || 'Bloqueado',
        bloqueadoPor: operName,
      })

      toast({
        title: 'Horário bloqueado',
        description: `${targetBlockSlot.dateStr.split('-').reverse().join('/')} às ${targetBlockSlot.timeStr}h bloqueado.`,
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

  // =================== CANCELAMENTO E REENVIO DE CONVITE ===================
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
        // Fallback no client caso a rota não retorne icsContent
        const fallbackIcs = generateAppointmentIcs({
          appointmentId: selectedAppointment.id,
          dataHora: selectedAppointment.data_hora,
          servicoTipo:
            selectedAppointment.expand?.service?.tipo || selectedService?.tipo || 'Atendimento',
          prestadorNome:
            selectedAppointment.expand?.service?.prestador ||
            selectedService?.prestador ||
            'Profissional',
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
      // Se a chamada de rede falhar completamente, ainda assim oferece o download do .ics
      if (selectedAppointment) {
        const fallbackIcs = generateAppointmentIcs({
          appointmentId: selectedAppointment.id,
          dataHora: selectedAppointment.data_hora,
          servicoTipo:
            selectedAppointment.expand?.service?.tipo || selectedService?.tipo || 'Atendimento',
          prestadorNome:
            selectedAppointment.expand?.service?.prestador ||
            selectedService?.prestador ||
            'Profissional',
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

  // =================== RENDERIZAÇÃO DO SEMÁFORO DE CORES ===================
  // 🟢 verde = associado adimplente
  // 🟡 amarelo = associado inadimplente
  // 🔴 vermelho = não sócio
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
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <CalendarDays className="h-7 w-7 text-[#2E9E6B]" />
            Agendar Serviços
          </h2>
          <p className="text-sm text-slate-500">
            Fluxo simplificado: <strong>Associado → Profissional → Agenda</strong> (escolha o dia e
            hora e confirme com um clique).
          </p>
        </div>

        {/* Resumo do fluxo selecionado (se houver dados preenchidos) */}
        {selectedClient && (
          <div className="flex items-center gap-2 text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-1.5 rounded-lg shadow-sm">
            <span className="flex items-center gap-1 font-semibold">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  selectedClient.tipo === 'nao_socio'
                    ? 'bg-red-500'
                    : selectedClient.isAdimplente
                      ? 'bg-emerald-500'
                      : 'bg-amber-400'
                }`}
              />
              {selectedClient.nome}
            </span>
            {selectedService && (
              <>
                <span className="text-emerald-400">&bull;</span>
                <span className="font-medium text-emerald-800">
                  {selectedService.prestador} ({selectedService.tipo.toUpperCase()})
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          INDICADOR DE PROGRESSO DO WIZARD (3 PASSOS SEQUENCIAIS)
         ========================================================================= */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-3 gap-2">
          {/* Passo 1 */}
          <button
            type="button"
            onClick={() => setCurrentStep(1)}
            className={`flex items-center gap-3 p-2.5 rounded-lg text-left transition-all ${
              currentStep === 1
                ? 'bg-[#0F3A4D] text-white shadow'
                : selectedClient
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-900 hover:bg-emerald-100/70'
                  : 'bg-slate-50 border border-slate-200 text-slate-500'
            }`}
          >
            <div
              className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                currentStep === 1
                  ? 'bg-white text-[#0F3A4D]'
                  : selectedClient
                    ? 'bg-[#2E9E6B] text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              {selectedClient && currentStep !== 1 ? <Check className="h-4 w-4" /> : '1'}
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] uppercase font-bold tracking-wider opacity-80 block">
                Passo 1
              </span>
              <span className="text-xs font-semibold truncate block">
                {selectedClient ? selectedClient.nome : 'Associado / Interessado'}
              </span>
            </div>
          </button>

          {/* Passo 2 */}
          <button
            type="button"
            onClick={() => goToStep(2)}
            disabled={!canProceedToStep2}
            className={`flex items-center gap-3 p-2.5 rounded-lg text-left transition-all ${
              currentStep === 2
                ? 'bg-[#0F3A4D] text-white shadow'
                : selectedService
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-900 hover:bg-emerald-100/70'
                  : canProceedToStep2
                    ? 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                    : 'bg-slate-50 border border-slate-100 text-slate-400 opacity-60 cursor-not-allowed'
            }`}
          >
            <div
              className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                currentStep === 2
                  ? 'bg-white text-[#0F3A4D]'
                  : selectedService
                    ? 'bg-[#2E9E6B] text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              {selectedService && currentStep !== 2 ? <Check className="h-4 w-4" /> : '2'}
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] uppercase font-bold tracking-wider opacity-80 block">
                Passo 2
              </span>
              <span className="text-xs font-semibold truncate block">
                {selectedService ? selectedService.prestador : 'Profissional'}
              </span>
            </div>
          </button>

          {/* Passo 3 */}
          <button
            type="button"
            onClick={() => goToStep(3)}
            disabled={!canProceedToStep3}
            className={`flex items-center gap-3 p-2.5 rounded-lg text-left transition-all ${
              currentStep === 3
                ? 'bg-[#0F3A4D] text-white shadow'
                : canProceedToStep3
                  ? 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'bg-slate-50 border border-slate-100 text-slate-400 opacity-60 cursor-not-allowed'
            }`}
          >
            <div
              className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                currentStep === 3 ? 'bg-white text-[#0F3A4D]' : 'bg-slate-200 text-slate-600'
              }`}
            >
              3
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] uppercase font-bold tracking-wider opacity-80 block">
                Passo 3
              </span>
              <span className="text-xs font-semibold truncate block">Grade & +Agendar</span>
            </div>
          </button>
        </div>
      </div>

      {/* =========================================================================
          PASSO 1: IDENTIFICAR ASSOCIADO OU NÃO SÓCIO
         ========================================================================= */}
      {currentStep === 1 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[#2E9E6B]" />
                Passo 1: Identificar o Associado ou Não Sócio
              </h3>
              <p className="text-xs text-slate-500">
                Localize na lista de associados ou preencha o formulário rápido de não sócio.
              </p>
            </div>

            {/* Alternância de Abas */}
            <div className="flex items-center bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setTabClientType('associado')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  tabClientType === 'associado'
                    ? 'bg-white text-[#0F3A4D] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Associado CAMPEC
              </button>
              <button
                type="button"
                onClick={() => setTabClientType('nao_socio')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  tabClientType === 'nao_socio'
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Não Sócio (🔴)
              </button>
            </div>
          </div>

          {/* ABA 1: ASSOCIADO */}
          {tabClientType === 'associado' && (
            <div className="space-y-4">
              {/* Campo de Busca em Destaque */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F3A4D] flex items-center justify-between">
                  <span>Pesquisar Associado</span>
                  {selectedClient?.tipo === 'associado' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClient(null)
                        setMemberSearchQuery('')
                      }}
                      className="text-[11px] text-[#2E9E6B] hover:underline font-normal"
                    >
                      Trocar associado / ver todos
                    </button>
                  )}
                </label>
                <div className="relative">
                  <Search className="absolute left-4 top-3.5 h-5 w-5 text-[#2E9E6B]" />
                  <Input
                    type="text"
                    autoFocus
                    placeholder="Digite o CPF ou nome do associado para localizar..."
                    value={memberSearchQuery}
                    onChange={(e) => {
                      setMemberSearchQuery(e.target.value)
                      // Se o usuário começar a digitar outra busca, desmarca para reexibir opções
                      if (selectedClient?.tipo === 'associado') {
                        setSelectedClient(null)
                      }
                    }}
                    className="pl-12 pr-4 h-12 text-sm bg-emerald-50/20 border-2 border-[#2E9E6B]/40 focus:border-[#2E9E6B] focus:ring-2 focus:ring-[#2E9E6B]/20 rounded-xl font-medium shadow-sm"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Dica: você pode digitar apenas os números do CPF ou o primeiro nome.
                </p>
              </div>

              {/* Lista de Resultados — se houver associado selecionado, encurta exibindo somente o selecionado */}
              <div className="space-y-2">
                {selectedClient?.tipo === 'associado' ? (
                  // Lista encurtada: exibe apenas o associado selecionado para o botão Avançar ficar logo abaixo
                  <div className="p-3.5 rounded-xl border-2 border-[#2E9E6B] bg-emerald-50/80 shadow-sm flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`h-3.5 w-3.5 rounded-full shrink-0 shadow-sm ${
                          selectedClient.isAdimplente ? 'bg-emerald-500' : 'bg-amber-400'
                        }`}
                        title={
                          selectedClient.isAdimplente
                            ? 'Associado Adimplente (🟢)'
                            : `Associado Inadimplente (🟡) - ${selectedClient.atrasadosCount || 1} pendência(s)`
                        }
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 text-sm truncate">
                            {selectedClient.nome}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-[10px] py-0 px-2 font-semibold ${
                              selectedClient.isAdimplente
                                ? 'border-emerald-300 text-emerald-800 bg-white'
                                : 'border-amber-300 text-amber-900 bg-white'
                            }`}
                          >
                            {selectedClient.isAdimplente ? 'Adimplente (🟢)' : 'Inadimplente (🟡)'}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-slate-600 text-xs mt-0.5">
                          <span>CPF: {selectedClient.cpf || 'Não informado'}</span>
                          {selectedClient.email && (
                            <>
                              <span>&bull;</span>
                              <span>{selectedClient.email}</span>
                            </>
                          )}
                          {selectedClient.telefone && (
                            <>
                              <span>&bull;</span>
                              <span>Tel: {selectedClient.telefone}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSelectedClient(null)
                          setMemberSearchQuery('')
                        }}
                        className="h-8 text-xs text-slate-600 hover:text-slate-900 hover:bg-white"
                      >
                        Alterar
                      </Button>
                      <Button
                        size="sm"
                        className="h-8 text-xs gap-1 bg-[#2E9E6B] text-white hover:bg-[#258257]"
                      >
                        <Check className="h-3.5 w-3.5" /> Selecionado
                      </Button>
                    </div>
                  </div>
                ) : (
                  // Grade completa de busca quando nenhum associado está selecionado
                  <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                    {filteredMembers.length === 0 ? (
                      <div className="text-center py-8 text-slate-400 text-xs">
                        Nenhum associado encontrado para "{memberSearchQuery}".
                      </div>
                    ) : (
                      filteredMembers.map((m) => {
                        const status = adimplenciaCache[m.id]
                        const isAdimp = status ? status.isAdimplente : true

                        return (
                          <div
                            key={m.id}
                            onClick={() => handleSelectMember(m)}
                            className="p-3 rounded-lg border text-xs flex items-center justify-between cursor-pointer transition-all border-slate-200 hover:border-teal-400 hover:bg-slate-50/80 hover:shadow-xs"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {/* Semáforo: Verde (adimplente) / Amarelo (inadimplente) */}
                              <span
                                className={`h-3 w-3 rounded-full shrink-0 shadow-sm ${
                                  isAdimp ? 'bg-emerald-500' : 'bg-amber-400'
                                }`}
                                title={
                                  isAdimp
                                    ? 'Associado Adimplente (🟢)'
                                    : `Associado Inadimplente (🟡) - ${status?.atrasadosCount || 1} pendência(s)`
                                }
                              />

                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 text-sm block truncate">
                                  {m.nome}
                                </span>
                                <div className="flex flex-wrap items-center gap-2 text-slate-500 text-[11px] mt-0.5">
                                  <span>CPF: {m.cpf ? formatCpf(m.cpf) : 'Não informado'}</span>
                                  <span>&bull;</span>
                                  <span>E-mail: {m.email || 'Não informado'}</span>
                                  {m.telefone && (
                                    <>
                                      <span>&bull;</span>
                                      <span>Tel: {m.telefone}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <Badge
                                variant="outline"
                                className={`text-[10px] py-0.5 px-2 ${
                                  isAdimp
                                    ? 'border-emerald-300 text-emerald-800 bg-emerald-50'
                                    : 'border-amber-300 text-amber-900 bg-amber-50'
                                }`}
                              >
                                {isAdimp ? 'Adimplente (🟢)' : 'Inadimplente (🟡)'}
                              </Badge>

                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs gap-1 text-[#0F3A4D] hover:bg-emerald-50 hover:border-emerald-300"
                              >
                                Selecionar
                              </Button>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ABA 2: NÃO SÓCIO */}
          {tabClientType === 'nao_socio' && (
            <div className="space-y-4 max-w-xl">
              {/* Se o não sócio já foi confirmado, encurtar para exibir o resumo e o botão Avançar logo abaixo */}
              {selectedClient?.tipo === 'nao_socio' ? (
                <div className="p-3.5 rounded-xl border-2 border-red-400 bg-red-50/80 shadow-sm flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-3.5 w-3.5 rounded-full bg-red-500 shrink-0 shadow-sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm truncate">
                          {selectedClient.nome}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 px-2 font-semibold border-red-300 text-red-800 bg-white"
                        >
                          Não Sócio (🔴)
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-slate-600 text-xs mt-0.5">
                        {selectedClient.cpf && <span>CPF: {selectedClient.cpf}</span>}
                        {selectedClient.email && (
                          <>
                            <span>&bull;</span>
                            <span>{selectedClient.email}</span>
                          </>
                        )}
                        {selectedClient.telefone && (
                          <>
                            <span>&bull;</span>
                            <span>Tel: {selectedClient.telefone}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedClient(null)}
                      className="h-8 text-xs text-slate-600 hover:text-slate-900 hover:bg-white"
                    >
                      Editar Dados
                    </Button>
                    <Button
                      size="sm"
                      className="h-8 text-xs gap-1 bg-red-600 text-white hover:bg-red-700"
                    >
                      <Check className="h-3.5 w-3.5" /> Confirmado
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="p-3 bg-red-50/60 border border-red-200 rounded-lg text-xs text-red-900">
                    <span className="font-bold flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                      Agendamento de Não Sócio (🔴 Vermelho na grade)
                    </span>
                    <p className="text-[11px] text-red-700 mt-1">
                      O CPF informado será consultado em atendimentos anteriores. Se já existir, os
                      dados serão preenchidos automaticamente e salvos para próximas consultas.
                    </p>
                  </div>

                  {nonMemberSearchMsg && (
                    <div className="p-2.5 bg-teal-50 border border-teal-200 text-teal-900 rounded-lg text-xs flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[#2E9E6B] shrink-0" />
                      <span>{nonMemberSearchMsg}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        CPF (com validação)
                      </label>
                      <Input
                        placeholder="000.000.000-00"
                        value={nonMemberForm.cpf}
                        onChange={(e) => handleNonMemberCpfChange(e.target.value)}
                        className="h-9 text-xs"
                      />
                      <span className="text-[10px] text-slate-400">
                        Digite o CPF para recuperar dados anteriores
                      </span>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Telefone
                      </label>
                      <Input
                        placeholder="(11) 99999-9999"
                        value={nonMemberForm.telefone}
                        onChange={(e) =>
                          setNonMemberForm({ ...nonMemberForm, telefone: e.target.value })
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Nome Completo *
                    </label>
                    <Input
                      required
                      placeholder="Nome do interessado"
                      value={nonMemberForm.nome}
                      onChange={(e) => setNonMemberForm({ ...nonMemberForm, nome: e.target.value })}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">
                        E-mail{' '}
                        <span className="font-normal text-slate-400 text-[11px]">(opcional)</span>
                      </label>
                    </div>
                    <Input
                      type="email"
                      placeholder="interessado@exemplo.com"
                      value={nonMemberForm.email}
                      onChange={(e) =>
                        setNonMemberForm({ ...nonMemberForm, email: e.target.value })
                      }
                      className="h-9 text-xs"
                    />
                    <div className="mt-1.5 p-2 bg-amber-50/80 border border-amber-200 rounded-md text-[11px] text-amber-900 flex items-start gap-1.5 leading-snug">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Atenção:</strong> Sem e-mail informado, <strong>NÃO</strong> será
                        possível o envio da confirmação e do comprovante (.ics) do agendamento.
                      </span>
                    </div>
                  </div>

                  <div className="pt-2">
                    <Button
                      type="button"
                      onClick={handleConfirmNonMember}
                      className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs h-9 gap-1.5"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Confirmar Dados do Não Sócio
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Barra de Rodapé do Passo 1: Avançar */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <div className="text-xs text-slate-500">
              {selectedClient ? (
                <span className="text-emerald-800 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" />
                  Pronto: {selectedClient.nome} selecionado (
                  {selectedClient.tipo === 'associado' ? 'Associado' : 'Não Sócio'}).
                </span>
              ) : (
                'Selecione um associado ou preencha o formulário de não sócio para avançar.'
              )}
            </div>

            <Button
              type="button"
              disabled={!canProceedToStep2}
              onClick={() => goToStep(2)}
              className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white gap-2 text-xs h-9"
            >
              Avançar para Escolha do Profissional
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* =========================================================================
          PASSO 2: ESCOLHA DO PROFISSIONAL (LISTA SIMPLES, SEM PAINÉIS EXTRAS)
         ========================================================================= */}
      {currentStep === 2 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-[#2E9E6B]" />
                Passo 2: Escolha o Profissional
              </h3>
              <p className="text-xs text-slate-500">
                Lista direta dos profissionais com agenda. Clique no profissional para abrir a grade
                dele.
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentStep(1)}
              className="gap-1.5 text-xs h-8 text-slate-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Trocar Associado ({selectedClient?.nome})
            </Button>
          </div>

          {/* Lista Simples dos Serviços / Profissionais */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {services.map((svc) => {
              const isSelected = selectedService?.id === svc.id
              // Contar agendamentos futuros deste profissional
              const futureCount = appointments.filter(
                (a) => a.service === svc.id && a.status === 'agendado',
              ).length

              return (
                <div
                  key={svc.id}
                  onClick={() => {
                    setSelectedService(svc)
                  }}
                  className={`p-4 rounded-xl border text-xs cursor-pointer transition-all flex flex-col justify-between ${
                    isSelected
                      ? 'border-[#2E9E6B] bg-emerald-50/50 ring-2 ring-[#2E9E6B] shadow-sm'
                      : 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50/50'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#0F3A4D] text-sm">{svc.prestador}</span>
                      <Badge
                        variant="outline"
                        className="text-[10px] capitalize font-semibold border-teal-300 text-teal-800 bg-teal-50"
                      >
                        {svc.tipo}
                      </Badge>
                    </div>

                    <p className="text-slate-500 text-[11px] leading-relaxed">
                      {svc.descricao ||
                        `Atendimento de ${svc.tipo} para associados e interessados.`}
                    </p>

                    <div className="text-[11px] text-slate-600 space-y-0.5 pt-1">
                      <div>
                        <strong>Escala:</strong> {svc.dias_semana || 'Conforme escala'}
                      </div>
                      <div>
                        <strong>Horário:</strong> {svc.horario || 'Horário padrão'}
                      </div>
                      {svc.email && (
                        <div className="text-slate-500 truncate">
                          <strong>E-mail:</strong> {svc.email}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {futureCount} agendamento(s) ativo(s)
                    </span>

                    <Button
                      size="sm"
                      variant={isSelected ? 'default' : 'outline'}
                      className={`h-7 text-xs gap-1 ${
                        isSelected ? 'bg-[#2E9E6B] text-white hover:bg-[#258257]' : 'text-[#0F3A4D]'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3 w-3" /> Selecionado
                        </>
                      ) : (
                        'Escolher'
                      )}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Rodapé Passo 2 */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentStep(1)}
              className="gap-1 text-xs h-9"
            >
              <ArrowLeft className="h-4 w-4" /> Voltar ao Passo 1
            </Button>

            <Button
              type="button"
              disabled={!canProceedToStep3}
              onClick={() => goToStep(3)}
              className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white gap-2 text-xs h-9"
            >
              Avançar para Agenda de {selectedService?.prestador}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* =========================================================================
          PASSO 3: GRADE DE DIAS E HORÁRIOS DO PROFISSIONAL ESCOLHIDO
         ========================================================================= */}
      {currentStep === 3 && selectedService && (
        <div className="space-y-4">
          {/* Barra de Informações do Agendamento Atual */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentStep(2)}
                className="gap-1 text-xs h-8 text-slate-700"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Trocar Profissional
              </Button>

              <div className="h-4 w-px bg-slate-200 hidden sm:block" />

              <div>
                <span className="text-xs text-slate-500">Agendando para:</span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      selectedClient?.tipo === 'nao_socio'
                        ? 'bg-red-500'
                        : selectedClient?.isAdimplente
                          ? 'bg-emerald-500'
                          : 'bg-amber-400'
                    }`}
                  />
                  <strong className="text-sm text-[#0F3A4D]">{selectedClient?.nome}</strong>
                  <Badge variant="outline" className="text-[10px] py-0 px-1 border-slate-300">
                    {selectedClient?.tipo === 'associado' ? 'Associado' : 'Não Sócio (🔴)'}
                  </Badge>
                </div>
              </div>

              <div className="h-4 w-px bg-slate-200 hidden sm:block" />

              <div>
                <span className="text-xs text-slate-500">Profissional:</span>
                <div className="text-sm font-bold text-teal-800">
                  {selectedService.prestador} ({selectedService.tipo.toUpperCase()})
                </div>
              </div>
            </div>

            {/* Navegação Semanal */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-xs font-semibold text-[#0F3A4D] bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
                {weekRangeLabel}
              </span>
              <div className="flex items-center gap-1">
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

          {/* Legenda Discreta do Semáforo no Passo 3 */}
          <div className="rounded-lg border border-slate-200 bg-white/90 px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-slate-700">Legenda:</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />🟢 Adimplente
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />🟡 Inadimplente
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />🔴 Não sócio
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded bg-slate-400" />🔒 Bloqueado
              </span>
            </div>

            <div className="text-[11px] text-slate-400 flex items-center gap-1">
              <Mail className="h-3 w-3 text-[#2E9E6B]" />
              Convite .ics anexado por e-mail com cópia ao profissional
            </div>
          </div>

          {/* Grade dos 6 Dias (Segunda a Sábado) APENAS do profissional selecionado */}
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
                  {/* Cabeçalho do Dia */}
                  <div className="flex items-center justify-between border-b pb-2 mb-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F3A4D] block">
                        {label.split('-')[0]}
                      </span>
                      <span className="text-sm font-semibold text-slate-800">
                        {dItem.date.toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                        })}
                      </span>
                    </div>
                    {isToday && (
                      <Badge className="bg-[#2E9E6B] text-white text-[10px] px-1.5 py-0">
                        Hoje
                      </Badge>
                    )}
                  </div>

                  {/* Slots do Dia */}
                  <div className="space-y-2.5 flex-1">
                    {daySlots.length === 0 ? (
                      <div className="py-12 text-center text-slate-400">
                        <Clock className="h-6 w-6 mx-auto mb-1 opacity-30" />
                        <p className="text-[11px]">Sem escala prevista</p>
                      </div>
                    ) : (
                      daySlots.map((timeStr) => {
                        const appointment = findSlotAppointment(dateStr, timeStr)
                        const isBlocked =
                          appointment &&
                          (appointment.bloqueado || appointment.status === 'bloqueado')

                        // 1. Slot Bloqueado (Cinza com cadeado)
                        if (isBlocked) {
                          return (
                            <div
                              key={timeStr}
                              className="rounded-lg border border-slate-300 bg-slate-100 p-2 text-xs relative group"
                            >
                              <div className="flex items-center justify-between text-slate-600 mb-1">
                                <span className="font-bold flex items-center gap-1 text-[11px]">
                                  <Clock className="h-3 w-3" />
                                  {timeStr}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500 bg-slate-200 px-1.5 py-0.2 rounded flex items-center gap-0.5">
                                  <Lock className="h-2.5 w-2.5" /> Bloqueado
                                </span>
                              </div>

                              <div className="text-[10px] text-slate-500 italic truncate mb-1">
                                {appointment.motivo_bloqueio || 'Bloqueado'}
                              </div>

                              {/* Ação de desbloquear */}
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

                        // 2. Slot Ocupado (Nome com cor do semáforo: Verde / Amarelo / Vermelho)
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

                              <div className="mb-1">{renderClientBadge(appointment)}</div>

                              <div className="text-[10px] text-teal-700 font-medium pt-1 border-t border-slate-100 flex items-center justify-between">
                                <span>Ver detalhes</span>
                                <span className="text-slate-400">&rsaquo;</span>
                              </div>
                            </div>
                          )
                        }

                        // 3. Slot Livre -> Botão direto "+ Agendar"
                        return (
                          <div
                            key={timeStr}
                            className="rounded-lg border border-dashed border-emerald-300 bg-emerald-50/20 p-2 text-xs flex flex-col justify-between hover:bg-emerald-50/60 transition-all"
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="font-bold text-slate-700 flex items-center gap-1 text-[11px]">
                                <Clock className="h-3 w-3 text-emerald-600" />
                                {timeStr}
                              </span>
                              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.2 rounded">
                                Livre
                              </span>
                            </div>

                            <div className="flex items-center gap-1 pt-1">
                              {/* Botão de Bloquear Horário */}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenBlockSlot(dateStr, timeStr)}
                                className="h-6 text-[10px] border-slate-300 text-slate-600 hover:bg-slate-100 px-1.5"
                                title="Bloquear horário"
                              >
                                <Lock className="h-2.5 w-2.5 text-amber-600" />
                              </Button>

                              {/* Botão DIRETO + Agendar */}
                              <Button
                                variant="default"
                                size="sm"
                                onClick={() => handleOpenDirectBooking(dateStr, timeStr)}
                                className="h-6 flex-1 text-[10px] bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white gap-1 px-1 font-bold shadow-sm"
                                title={`Agendar diretamente ${selectedClient?.nome} às ${timeStr}h`}
                              >
                                <Plus className="h-3 w-3" />+ Agendar
                              </Button>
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
        </div>
      )}

      {/* =========================================================================
          MODAL DE CONFIRMAÇÃO DIRETA DO "+ AGENDAR" (1 CLIQUE SEM FORMULÁRIO LONGO)
         ========================================================================= */}
      <Dialog
        open={!!directBookingSlot}
        onOpenChange={(open) => !open && setDirectBookingSlot(null)}
      >
        <DialogContent className="max-w-[420px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-[#2E9E6B]" />
              Confirmar Agendamento
            </DialogTitle>
          </DialogHeader>

          {directBookingSlot && selectedClient && selectedService && (
            <div className="space-y-4 py-1 text-xs">
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 space-y-2 text-[#0F3A4D]">
                <div className="flex justify-between items-center border-b border-teal-100 pb-1.5">
                  <span className="text-slate-500 font-medium">Data e Horário:</span>
                  <span className="font-bold text-sm text-[#0F3A4D]">
                    {directBookingSlot.formattedDate} às {directBookingSlot.timeStr}h
                  </span>
                </div>
                <div className="flex justify-between items-center border-b border-teal-100 pb-1.5">
                  <span className="text-slate-500 font-medium">Profissional:</span>
                  <span className="font-semibold text-teal-900">
                    {selectedService.prestador} ({selectedService.tipo.toUpperCase()})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Interessado:</span>
                  <span className="font-bold flex items-center gap-1.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        selectedClient.tipo === 'nao_socio'
                          ? 'bg-red-500'
                          : selectedClient.isAdimplente
                            ? 'bg-emerald-500'
                            : 'bg-amber-400'
                      }`}
                    />
                    {selectedClient.nome}
                  </span>
                </div>
                {selectedClient.email && (
                  <div className="flex justify-between items-center text-[11px] text-teal-800">
                    <span>E-mail do convite:</span>
                    <span>{selectedClient.email}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Observação rápida (opcional)
                </label>
                <Input
                  placeholder="Ex: Primeira consulta, trazer exames..."
                  value={directBookingObservacao}
                  onChange={(e) => setDirectBookingObservacao(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 flex items-start gap-2">
                <Mail className="h-4 w-4 text-[#2E9E6B] shrink-0 mt-0.5" />
                <span>
                  O convite <strong>.ics</strong> será enviado automaticamente ao e-mail informado
                  com cópia para o profissional.
                </span>
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDirectBookingSlot(null)}
                  disabled={submittingBooking}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={handleConfirmDirectBooking}
                  disabled={submittingBooking}
                  className="bg-[#2E9E6B] hover:bg-[#258257] text-white font-bold"
                >
                  {submittingBooking ? 'Agendando...' : 'Confirmar com 1 Clique'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          MODAL DE BLOQUEAR HORÁRIO
         ========================================================================= */}
      <Dialog open={blockModalOpen} onOpenChange={setBlockModalOpen}>
        <DialogContent className="max-w-[420px] rounded-xl border-t-4 border-t-amber-500 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-500" />
              Bloquear Horário na Agenda
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
              <p className="font-semibold mb-1">
                Profissional: {selectedService?.prestador} ({selectedService?.tipo.toUpperCase()})
              </p>
              <p className="text-[11px]">
                Data: <strong>{targetBlockSlot?.dateStr.split('-').reverse().join('/')}</strong> às{' '}
                <strong>{targetBlockSlot?.timeStr}h</strong>
              </p>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Motivo do Bloqueio (opcional)
              </label>
              <Input
                placeholder="Ex: Audiência, compromisso pessoal, descanso..."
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
              onClick={handleConfirmBlockSlot}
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
          MODAL DE DETALHES DO AGENDAMENTO (com cancelamento e reenvio de convite)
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
                    {selectedAppointment.expand?.service?.prestador || selectedService?.prestador}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Serviço:</span>
                  <span className="font-semibold uppercase text-teal-800">
                    {selectedAppointment.expand?.service?.tipo || selectedService?.tipo}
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

              {/* Status do E-mail */}
              {(() => {
                const targetEmail =
                  selectedAppointment.email_cliente || selectedAppointment.expand?.member?.email
                const hasNoEmail = !targetEmail

                return (
                  <div
                    className={`rounded-lg p-2.5 text-[11px] flex items-center justify-between gap-2 ${
                      hasNoEmail
                        ? 'bg-amber-50/90 border border-amber-200 text-amber-900'
                        : 'bg-teal-50 border border-teal-200 text-teal-900'
                    }`}
                  >
                    <div>
                      <span className="font-bold block">Status do Convite de E-mail:</span>
                      <span>
                        {selectedAppointment.email_enviado
                          ? 'Convite enviado com sucesso.'
                          : hasNoEmail
                            ? 'Sem e-mail informado (envio não disponível).'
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
                          ? 'border-amber-400 text-amber-800 hover:bg-amber-100'
                          : 'border-teal-400 text-teal-800 hover:bg-teal-100'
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
    </div>
  )
}

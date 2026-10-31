import React, { useState, useEffect } from 'react'
import {
  Calendar,
  Clock,
  User,
  CheckCircle2,
  AlertCircle,
  Loader2,
  CalendarCheck,
  Download,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import {
  getPortalServices,
  getPortalProfessionalSchedules,
  agendarServicoPortal,
} from '@/services/portalServices'
import { ServiceItem, ProfessionalSchedule } from '@/types/association'
import { generateAppointmentIcs, downloadCalendarIcs } from '@/services/services'

interface PortalAgendamentoModalProps {
  isOpen: boolean
  onClose: () => void
  member: {
    id: string
    nome: string
    cpf: string
  }
}

export function PortalAgendamentoModal({ isOpen, onClose, member }: PortalAgendamentoModalProps) {
  const [services, setServices] = useState<ServiceItem[]>([])
  const [schedules, setSchedules] = useState<ProfessionalSchedule[]>([])
  const [loadingInitial, setLoadingInitial] = useState(false)

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedTime, setSelectedTime] = useState('')
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [observacao, setObservacao] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successData, setSuccessData] = useState<{
    appointmentId: string
    serviceName: string
    dataHora: string
  } | null>(null)

  useEffect(() => {
    if (!isOpen) return
    let isMounted = true
    setErrorMsg(null)
    setSuccessData(null)
    setSelectedServiceId('')
    setSelectedDate('')
    setSelectedTime('')
    setTelefone('')
    setEmail('')
    setObservacao('')

    async function loadData() {
      setLoadingInitial(true)
      try {
        const [servs, scheds] = await Promise.all([
          getPortalServices(),
          getPortalProfessionalSchedules(),
        ])
        if (isMounted) {
          setServices(servs)
          setSchedules(scheds)
          if (servs.length > 0) {
            setSelectedServiceId(servs[0].id)
          }
        }
      } catch (err) {
        if (isMounted) {
          setErrorMsg('Falha ao carregar opções de atendimento.')
        }
      } finally {
        if (isMounted) setLoadingInitial(false)
      }
    }

    loadData()
    return () => {
      isMounted = false
    }
  }, [isOpen])

  if (!isOpen) return null

  const selectedService = services.find((s) => s.id === selectedServiceId)

  // Calcular horários válidos do profissional selecionado no dia escolhido
  const getAvailableTimesForDate = (dateStr: string): string[] => {
    if (!dateStr || !selectedService) return []
    // Parse da data local (YYYY-MM-DD)
    const parts = dateStr.split('-')
    if (parts.length !== 3) return []
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    const diaSemana = d.getDay() // 0 = Dom, 1 = Seg, ..., 6 = Sab

    // Filtrar schedules do serviço
    const serviceSchedules = schedules.filter((sc) => {
      const scServId =
        typeof sc.service === 'string' ? sc.service : (sc.service as { id?: string })?.id
      return scServId === selectedService.id && Number(sc.dia_semana) === Number(diaSemana)
    })

    if (serviceSchedules.length > 0) {
      const times: string[] = []
      for (const sc of serviceSchedules) {
        let rawHorarios: unknown = sc.horarios
        if (typeof rawHorarios === 'string') {
          try {
            rawHorarios = JSON.parse(rawHorarios)
          } catch {
            rawHorarios = []
          }
        }
        if (Array.isArray(rawHorarios)) {
          times.push(...rawHorarios.map((h) => String(h).trim()))
        }
      }
      return times.sort()
    }

    // Regras padrão por tipo de serviço
    if (selectedService.tipo === 'advogado') {
      if ([1, 3, 5].includes(diaSemana)) {
        return ['09:00', '10:00', '11:00']
      }
      return []
    }

    if (selectedService.tipo === 'massagista') {
      if ([1, 2, 3, 4, 5].includes(diaSemana)) {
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

    if ([1, 2, 3, 4, 5].includes(diaSemana)) {
      return ['13:00', '14:00', '15:00', '16:00', '17:00']
    }

    return []
  }

  const availableTimes = getAvailableTimesForDate(selectedDate)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!selectedServiceId) {
      setErrorMsg('Selecione o serviço desejado.')
      return
    }
    if (!selectedDate || !selectedTime) {
      setErrorMsg('Selecione o dia e o horário do atendimento.')
      return
    }

    const isoDateTime = `${selectedDate}T${selectedTime}:00.000Z`

    setSubmitting(true)
    try {
      const res = await agendarServicoPortal({
        cpf: member.cpf,
        serviceId: selectedServiceId,
        dataHora: isoDateTime,
        observacao: observacao.trim(),
        telefone: telefone.trim(),
        email: email.trim(),
      })

      if (res.success) {
        setSuccessData({
          appointmentId: res.appointmentId || '',
          serviceName: selectedService?.prestador || 'Serviço',
          dataHora: isoDateTime,
        })
      } else {
        setErrorMsg(res.error || 'Não foi possível concluir o agendamento.')
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao agendar serviço.'
      setErrorMsg(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDownloadIcs = () => {
    if (!successData) return
    const ics = generateAppointmentIcs({
      appointmentId: successData.appointmentId,
      dataHora: successData.dataHora,
      servicoTipo: selectedService?.tipo || 'Serviço',
      prestadorNome: successData.serviceName,
      nomeAgendado: member.nome,
      emailAgendado: email.trim(),
    })
    downloadCalendarIcs(ics, `agendamento-${member.cpf}.ics`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-teal-800 to-teal-900 px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-white/10 p-2">
              <Calendar className="h-6 w-6 text-teal-200" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Agendar Serviços</h2>
              <p className="text-xs text-teal-100">
                Atendimentos da Associação (Advogado, Pilates, Massoterapia)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-teal-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Conteúdo com scroll */}
        <div className="flex-1 overflow-y-auto p-6">
          {loadingInitial ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500">
              <Loader2 className="h-8 w-8 animate-spin text-teal-700" />
              <p className="mt-3 text-sm">Carregando serviços e horários disponíveis...</p>
            </div>
          ) : successData ? (
            /* Tela de Confirmação Sucesso */
            <div className="py-6 text-center space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-10 w-10" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Agendamento Confirmado!</h3>
                <p className="text-sm text-slate-600 mt-1">
                  Seu atendimento foi registrado com sucesso na agenda com origem{' '}
                  <span className="font-semibold text-teal-800">Portal</span>.
                </p>
              </div>

              <div className="mx-auto max-w-md rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-left text-xs space-y-2 text-emerald-900">
                <div>
                  <span className="font-semibold text-slate-600">Associado:</span>{' '}
                  <span className="font-bold text-slate-900">{member.nome}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-600">Profissional / Serviço:</span>{' '}
                  <span className="font-bold text-slate-900">{successData.serviceName}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-600">Data e Horário:</span>{' '}
                  <span className="font-bold text-slate-900">
                    {new Date(successData.dataHora).toLocaleString('pt-BR', {
                      timeZone: 'UTC',
                    })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <Button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="bg-teal-800 hover:bg-teal-900 text-white flex items-center gap-2"
                >
                  <Download className="h-4 w-4" />
                  Baixar para Calendário (.ics)
                </Button>
                <Button type="button" variant="outline" onClick={onClose}>
                  Fechar
                </Button>
              </div>
            </div>
          ) : (
            /* Formulário de Agendamento */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Associado Identificado */}
              <div className="rounded-lg border border-teal-100 bg-teal-50/60 p-3 flex items-center gap-2.5 text-xs text-teal-900">
                <User className="h-4 w-4 text-teal-700 shrink-0" />
                <span>
                  Agendamento em nome de: <strong>{member.nome}</strong> (CPF {member.cpf})
                </span>
              </div>

              {/* Seleção do Serviço */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Selecione o Serviço / Profissional <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {services.map((srv) => (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setSelectedServiceId(srv.id)
                        setSelectedTime('')
                      }}
                      className={`text-left p-3 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                        selectedServiceId === srv.id
                          ? 'border-teal-700 bg-teal-50/80 ring-2 ring-teal-700/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold text-slate-900">{srv.prestador}</div>
                      <div className="text-[11px] text-slate-500 mt-1 capitalize">
                        {srv.tipo} • {srv.dias_semana || 'Dias a consultar'}
                      </div>
                      {srv.horario && (
                        <div className="text-[10px] text-teal-700 mt-0.5">
                          Horário: {srv.horario}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Data e Horário */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data do Atendimento <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="date"
                    value={selectedDate}
                    min={new Date().toISOString().substring(0, 10)}
                    onChange={(e) => {
                      setSelectedDate(e.target.value)
                      setSelectedTime('')
                    }}
                    className="h-10 text-xs"
                    required
                  />
                  <span className="text-[10px] text-slate-500">
                    Selecione um dia útil de atendimento do profissional
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Horário Disponível <span className="text-red-500">*</span>
                  </label>
                  {selectedDate ? (
                    availableTimes.length > 0 ? (
                      <select
                        value={selectedTime}
                        onChange={(e) => setSelectedTime(e.target.value)}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        required
                      >
                        <option value="">Selecione um horário...</option>
                        {availableTimes.map((h) => (
                          <option key={h} value={h}>
                            {h}h
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                        Profissional não atende nesta data. Escolha outro dia.
                      </div>
                    )
                  ) : (
                    <div className="text-xs text-slate-400 p-2 border rounded bg-slate-50">
                      Informe primeiro a data
                    </div>
                  )}
                </div>
              </div>

              {/* Contatos para confirmação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Telefone / WhatsApp (para lembrete)
                  </label>
                  <Input
                    type="tel"
                    placeholder="(00) 00000-0000"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    className="h-10 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    E-mail (para confirmação e convite .ics)
                  </label>
                  <Input
                    type="email"
                    placeholder="seu.email@exemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-10 text-xs"
                  />
                </div>
              </div>

              {/* Observação */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observações ou Queixa Principal
                </label>
                <Textarea
                  placeholder="Descreva brevemente o motivo da consulta ou necessidade..."
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  className="text-xs resize-none h-16"
                />
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={submitting || !selectedDate || !selectedTime || !selectedServiceId}
                  className="bg-teal-800 hover:bg-teal-900 text-white min-w-[140px]"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Agendando...
                    </>
                  ) : (
                    'Confirmar Agendamento'
                  )}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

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
  getPortalHorariosDisponiveis,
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
    telefone?: string
    email?: string
  }
}

export function PortalAgendamentoModal({ isOpen, onClose, member }: PortalAgendamentoModalProps) {
  const [services, setServices] = useState<ServiceItem[]>([])
  const [schedules, setSchedules] = useState<ProfessionalSchedule[]>([])
  const [loadingInitial, setLoadingInitial] = useState(false)

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedTime, setSelectedTime] = useState('')
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [availableSlots, setAvailableSlots] = useState<string[]>([])
  const [occupiedSlots, setOccupiedSlots] = useState<string[]>([])
  const [blockedSlots, setBlockedSlots] = useState<string[]>([])
  const [slotsMotivo, setSlotsMotivo] = useState<string>('')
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
    setTelefone(member.telefone || '')
    setEmail(member.email || '')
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

  // Buscar horários disponíveis no backend sempre que serviço ou data mudarem
  // Exclui no servidor reservas existentes e bloqueios do profissional
  useEffect(() => {
    if (!isOpen || !selectedServiceId || !selectedDate) {
      setAvailableSlots([])
      setOccupiedSlots([])
      setBlockedSlots([])
      setSlotsMotivo('')
      return
    }

    let isCurrent = true
    setLoadingSlots(true)
    setSelectedTime('')

    async function fetchSlots() {
      try {
        const res = await getPortalHorariosDisponiveis(selectedServiceId, selectedDate)
        if (!isCurrent) return
        if (res.success) {
          setAvailableSlots(res.horariosDisponiveis || [])
          setOccupiedSlots(res.ocupados || [])
          setBlockedSlots(res.bloqueados || [])
          setSlotsMotivo(res.motivo || '')
        } else {
          setAvailableSlots([])
          setOccupiedSlots([])
          setBlockedSlots([])
          setSlotsMotivo(res.error || 'Não foi possível carregar os horários.')
        }
      } catch (err) {
        if (!isCurrent) return
        setAvailableSlots([])
        setSlotsMotivo('Erro ao consultar agenda do profissional.')
      } finally {
        if (isCurrent) setLoadingSlots(false)
      }
    }

    fetchSlots()

    return () => {
      isCurrent = false
    }
  }, [isOpen, selectedServiceId, selectedDate])

  if (!isOpen) return null

  const selectedService = services.find((s) => s.id === selectedServiceId)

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
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data do Atendimento <span className="text-red-500">*</span>
                  </label>
                  <div className="flex items-center gap-2 max-w-sm">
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
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Escolha a data para consultar e selecionar os horários livres
                  </span>
                </div>

                {/* Seleção de Horários por Clique (Grade sem campo livre) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Horários Disponíveis no Dia <span className="text-red-500">*</span>
                    </label>
                    {selectedTime && (
                      <span className="text-xs font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                        Selecionado: {selectedTime}h
                      </span>
                    )}
                  </div>

                  {!selectedDate ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                      <Clock className="mx-auto h-5 w-5 text-slate-400 mb-1" />
                      Informe a data acima para visualizar a grade de horários livres.
                    </div>
                  ) : loadingSlots ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                      <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
                      <span>Consultando agenda e bloqueios do profissional...</span>
                    </div>
                  ) : availableSlots.length > 0 ? (
                    <div>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                        {availableSlots.map((slot) => {
                          const isSelected = selectedTime === slot
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => setSelectedTime(slot)}
                              className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-all flex items-center justify-center gap-1.5 ${
                                isSelected
                                  ? 'bg-teal-800 text-white border-teal-900 shadow-sm ring-2 ring-teal-600/30'
                                  : 'bg-white text-slate-800 border-slate-200 hover:border-teal-600 hover:bg-teal-50/50'
                              }`}
                            >
                              <Clock
                                className={`h-3 w-3 ${isSelected ? 'text-teal-200' : 'text-slate-400'}`}
                              />
                              <span>{slot}h</span>
                            </button>
                          )
                        })}
                      </div>

                      {/* Legenda informativa dos horários ocupados/bloqueados ocultados */}
                      {(occupiedSlots.length > 0 || blockedSlots.length > 0) && (
                        <p className="text-[11px] text-slate-500 mt-2">
                          Horários já reservados ou bloqueados pelo profissional foram excluídos da
                          lista.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-800">
                      <div className="font-semibold mb-0.5">Nenhum horário livre nesta data</div>
                      <p className="text-[11px] text-amber-700">
                        {slotsMotivo ||
                          (occupiedSlots.length > 0 || blockedSlots.length > 0
                            ? 'Todos os horários deste dia já estão reservados ou bloqueados pelo profissional. Escolha outra data.'
                            : 'O profissional não possui expediente configurado para este dia da semana. Escolha outra data.')}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Contatos cadastrados (Editáveis — atualizam o cadastro do associado ao confirmar) */}
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                    <span>Telefone e E-mail Cadastrados</span>
                  </span>
                  <span className="text-[10px] text-teal-700 font-medium bg-teal-100/70 px-2 py-0.5 rounded-full border border-teal-200">
                    Editável • Atualiza o cadastro
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  Verifique e edite seu celular e e-mail. Ao confirmar o agendamento, os dados
                  alterados serão atualizados automaticamente na base de associados da Associação.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Celular / WhatsApp (para confirmação e lembrete)
                    </label>
                    <Input
                      type="tel"
                      placeholder="(00) 00000-0000"
                      value={telefone}
                      onChange={(e) => setTelefone(e.target.value)}
                      className="h-10 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      E-mail (para confirmação e convite de calendário)
                    </label>
                    <Input
                      type="email"
                      placeholder="seu.email@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-10 text-xs bg-white"
                    />
                  </div>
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

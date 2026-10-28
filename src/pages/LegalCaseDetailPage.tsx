import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Scale,
  ArrowLeft,
  Calendar,
  Mail,
  UserCheck,
  ShieldAlert,
  Edit2,
  Plus,
  Loader2,
  Trash2,
  CheckCircle2,
  Clock,
  Phone,
  Tag,
  Sparkles,
  Save,
  X,
  FileText,
  AlertTriangle,
  RotateCcw,
  ExternalLink,
  FolderOpen,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  LegalCase,
  LegalCaseEvent,
  LegalCaseTipo,
  LegalCaseStatus,
  Member,
} from '@/types/association'
import {
  getLegalCaseById,
  updateLegalCase,
  deleteLegalCase,
  getLegalCaseEvents,
  deleteLegalCaseEvent,
  findLegalCasesByCpf,
  getMemberAdimplenciaFull,
  AdimplenciaStatus,
} from '@/services/legalCases'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { formatCpf } from '@/lib/cpf'
import AdimplenciaBadge from '@/components/legal/AdimplenciaBadge'
import NewLegalCaseEventModal from '@/components/legal/NewLegalCaseEventModal'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'

export default function LegalCaseDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user, perfil } = useAuth()
  const isAdmin = perfil === 'admin'
  const isProfissional = perfil === 'profissional'
  const [isDiretoria, setIsDiretoria] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true
    if (user && perfil !== 'admin') {
      isUserDiretoriaOrAdmin(user.member_cpf, perfil)
        .then((res) => {
          if (active) setIsDiretoria(res)
        })
        .catch(() => {
          if (active) setIsDiretoria(false)
        })
    } else {
      setIsDiretoria(false)
    }
    return () => {
      active = false
    }
  }, [user, perfil])

  // Guarda adicional em nível de página com redirecionamento e toast
  useEffect(() => {
    // Admin e Profissional têm acesso direto garantido, não aguardam diretoria
    if (isAdmin || isProfissional) {
      return
    }

    if (isDiretoria === null) {
      return
    }

    const hasAccess = Boolean(isDiretoria)
    if (!hasAccess) {
      toast({
        title: 'Acesso restrito',
        description:
          'A consulta aos dados jurídicos é permitida exclusivamente à diretoria e ao profissional responsável.',
        variant: 'destructive',
      })
      navigate('/servicos', { replace: true })
    }
  }, [isAdmin, isProfissional, isDiretoria, navigate, toast])

  const [legalCase, setLegalCase] = useState<LegalCase | null>(null)
  const [events, setEvents] = useState<LegalCaseEvent[]>([])
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [eventsError, setEventsError] = useState<string | null>(null)
  const [otherCases, setOtherCases] = useState<LegalCase[]>([])
  const [loadingOtherCases, setLoadingOtherCases] = useState(false)
  const [adimplencia, setAdimplencia] = useState<AdimplenciaStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingAdimplencia, setLoadingAdimplencia] = useState(false)

  // Exclusão de caso (restrito a admin ou diretoria)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [deletingCase, setDeletingCase] = useState(false)
  const isDiretorOrAdmin = isAdmin || Boolean(isDiretoria)

  // Modo edição de controle
  const [isEditing, setIsEditing] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [editTipo, setEditTipo] = useState<LegalCaseTipo>('consulta')
  const [editProcesso, setEditProcesso] = useState('')
  const [editAssunto, setEditAssunto] = useState('')
  const [editStatus, setEditStatus] = useState<LegalCaseStatus>('aberto')
  const [editComarca, setEditComarca] = useState('')
  const [editForum, setEditForum] = useState('')
  const [editVara, setEditVara] = useState('')
  const [editTribunal, setEditTribunal] = useState('')
  const [editInstancia, setEditInstancia] = useState('')
  const [editAdverso, setEditAdverso] = useState('')
  const [editAdvAdverso, setEditAdvAdverso] = useState('')
  const [editPastaMatriz, setEditPastaMatriz] = useState('')

  // Modal de novo evento
  const [eventModalOpen, setEventModalOpen] = useState(false)

  const fetchEvents = useCallback(async (caseId: string) => {
    setLoadingEvents(true)
    setEventsError(null)
    try {
      const eventsList = await getLegalCaseEvents(caseId)
      setEvents(eventsList)
      setEventsError(null)
    } catch (err) {
      console.error('Erro ao carregar eventos do caso:', err)
      setEventsError(
        'Não foi possível carregar o histórico de eventos deste caso no momento (instabilidade temporária ou limite de requisições).',
      )
    } finally {
      setLoadingEvents(false)
    }
  }, [])

  const fetchOtherCases = useCallback(async (cpf: string, currentCaseId: string) => {
    if (!cpf) {
      setOtherCases([])
      return
    }
    setLoadingOtherCases(true)
    try {
      const allCases = await findLegalCasesByCpf(cpf)
      const others = allCases.filter((c) => c.id !== currentCaseId)
      setOtherCases(others)
    } catch (err) {
      console.warn('Erro ao carregar outros casos do associado:', err)
      setOtherCases([])
    } finally {
      setLoadingOtherCases(false)
    }
  }, [])

  const fetchCaseData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    // 1. Busca essencial do caso jurídico — SOMENTE a falha desta requisição dispara "Caso não encontrado"
    let caseItem: LegalCase
    try {
      caseItem = await getLegalCaseById(id)
      setLegalCase(caseItem)
      setEditTipo(caseItem.tipo)
      setEditProcesso(caseItem.numero_processo || '')
      setEditAssunto(caseItem.assunto)
      setEditStatus(caseItem.status)
      setEditComarca(caseItem.comarca || '')
      setEditForum(caseItem.forum || '')
      setEditVara(caseItem.vara || '')
      setEditTribunal(caseItem.tribunal || '')
      setEditInstancia(caseItem.instancia || '')
      setEditAdverso(caseItem.adverso || '')
      setEditAdvAdverso(caseItem.adv_adverso || '')
      setEditPastaMatriz(caseItem.pasta_matriz || '')
    } catch (err) {
      console.error('Erro ao carregar caso jurídico por ID:', err)
      toast({
        title: 'Caso não encontrado',
        description: 'Não foi possível carregar os dados deste caso jurídico.',
        variant: 'destructive',
      })
      navigate('/juridico')
      setLoading(false)
      return
    }

    setLoading(false)

    // 2. Carregar histórico de eventos com retry/backoff já embutido
    fetchEvents(id)

    // 3. Consultas complementares defasadas (outros casos do CPF e adimplência)
    // para evitar rajada concorrente com a abertura da página e de eventos
    const cpfTarget = caseItem.member_cpf || caseItem.expand?.member?.cpf || ''
    if (cpfTarget) {
      setTimeout(() => {
        fetchOtherCases(cpfTarget, id)
      }, 100)
    } else {
      setOtherCases([])
    }

    const member = caseItem.expand?.member
    const memberId = caseItem.member || member?.id
    if (memberId || member) {
      setLoadingAdimplencia(true)
      setTimeout(async () => {
        try {
          const adimp = await getMemberAdimplenciaFull(memberId, member)
          setAdimplencia(adimp)
        } catch (err) {
          console.warn('Erro ao calcular adimplência no detalhe do caso:', err)
          setAdimplencia({
            status: 'nao_calculado',
            label: 'Não calculado',
            detalhe: 'Não foi possível verificar as mensalidades no momento',
            atrasadosCount: 0,
          })
        } finally {
          setLoadingAdimplencia(false)
        }
      }, 250)
    } else {
      setAdimplencia({
        status: 'nao_socio',
        label: 'Não Sócio',
        detalhe: 'Não associado',
        atrasadosCount: 0,
      })
    }
  }, [id, navigate, toast, fetchEvents, fetchOtherCases])

  useEffect(() => {
    fetchCaseData()
  }, [fetchCaseData])

  // Salvar alterações nos campos de controle
  const handleSaveEdit = async () => {
    if (!id) return
    if (!editAssunto.trim()) {
      toast({
        title: 'Assunto obrigatório',
        description: 'Informe o resumo do assunto da demanda.',
        variant: 'destructive',
      })
      return
    }

    setSavingEdit(true)
    try {
      const updated = await updateLegalCase(id, {
        tipo: editTipo,
        numero_processo: editTipo === 'processo' ? editProcesso : '',
        assunto: editAssunto,
        status: editStatus,
        comarca: editComarca,
        forum: editForum,
        vara: editVara,
        tribunal: editTribunal,
        instancia: editInstancia,
        adverso: editAdverso,
        adv_adverso: editAdvAdverso,
        pasta_matriz: editPastaMatriz,
      })
      setLegalCase(updated)
      setIsEditing(false)
      toast({
        title: 'Caso atualizado',
        description: 'Os dados de controle foram atualizados com sucesso.',
      })
    } catch (err: unknown) {
      console.error('Erro ao atualizar caso jurídico:', err)
      toast({
        title: 'Falha ao salvar',
        description: err instanceof Error ? err.message : 'Erro ao atualizar o caso.',
        variant: 'destructive',
      })
    } finally {
      setSavingEdit(false)
    }
  }

  // Cancelar edição
  const handleCancelEdit = () => {
    if (legalCase) {
      setEditTipo(legalCase.tipo)
      setEditProcesso(legalCase.numero_processo || '')
      setEditAssunto(legalCase.assunto)
      setEditStatus(legalCase.status)
      setEditComarca(legalCase.comarca || '')
      setEditForum(legalCase.forum || '')
      setEditVara(legalCase.vara || '')
      setEditTribunal(legalCase.tribunal || '')
      setEditInstancia(legalCase.instancia || '')
      setEditAdverso(legalCase.adverso || '')
      setEditAdvAdverso(legalCase.adv_adverso || '')
      setEditPastaMatriz(legalCase.pasta_matriz || '')
    }
    setIsEditing(false)
  }

  // Exclusão do caso jurídico (admin/diretoria)
  const handleConfirmDeleteCase = async () => {
    if (!id || !isDiretorOrAdmin) return
    setDeletingCase(true)
    try {
      await deleteLegalCase(id)
      toast({
        title: 'Caso excluído com sucesso',
        description: 'O caso jurídico e seus eventos foram removidos.',
      })
      navigate('/juridico')
    } catch (err: unknown) {
      console.error('Erro ao excluir caso jurídico:', err)
      toast({
        title: 'Falha ao excluir caso',
        description: err instanceof Error ? err.message : 'Não foi possível excluir o caso.',
        variant: 'destructive',
      })
      setDeletingCase(false)
      setDeleteModalOpen(false)
    }
  }

  // Exclusão de evento do histórico
  const handleDeleteEvent = async (eventId: string) => {
    if (!confirm('Deseja excluir este registro do histórico?')) return
    try {
      await deleteLegalCaseEvent(eventId)
      setEvents((prev) => prev.filter((e) => e.id !== eventId))
      toast({
        title: 'Evento removido',
        description: 'O registro foi excluído do histórico.',
      })
    } catch (err) {
      console.error('Erro ao excluir evento:', err)
      toast({
        title: 'Falha ao excluir',
        description: 'Não foi possível remover o registro.',
        variant: 'destructive',
      })
    }
  }

  if (loading) {
    return (
      <div className="py-24 text-center text-slate-400 space-y-3">
        <Loader2 className="h-8 w-8 animate-spin mx-auto text-teal-600" />
        <p className="text-sm font-medium">Carregando caso jurídico...</p>
      </div>
    )
  }

  if (!legalCase) {
    return null
  }

  const member: Member | undefined = legalCase.expand?.member

  return (
    <div className="space-y-6">
      {/* Botão Voltar e Ações do Topo */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate('/juridico')}
            className="text-xs gap-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar para Casos</span>
          </Button>
          <div className="h-4 w-px bg-slate-300" />
          <span className="text-xs text-slate-400 font-mono">ID: {legalCase.id}</span>
        </div>

        <div className="flex items-center gap-2">
          {isDiretorOrAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteModalOpen(true)}
              disabled={deletingCase}
              className="text-xs gap-1.5 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
              title="Excluir este caso jurídico e seus eventos vinculados"
            >
              <Trash2 className="h-3.5 w-3.5 text-red-600" />
              Excluir Caso
            </Button>
          )}

          {!isEditing ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
              className="text-xs gap-1.5 border-slate-300 hover:bg-slate-50 text-slate-700"
            >
              <Edit2 className="h-3.5 w-3.5" />
              Editar Dados de Controle
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelEdit}
                disabled={savingEdit}
                className="text-xs"
              >
                <X className="h-3.5 w-3.5 mr-1" />
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 font-semibold"
              >
                {savingEdit ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Salvar Alterações
              </Button>
            </div>
          )}

          <Button
            type="button"
            size="sm"
            onClick={() => setEventModalOpen(true)}
            className="bg-[#0F3A4D] text-white hover:bg-[#0c2f3e] text-xs gap-1.5 font-semibold shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Registrar Evento
          </Button>
        </div>
      </div>

      {/* Barra de Navegação: Outros casos do associado (quando existirem mais casos além do aberto) */}
      {otherCases.length > 0 && (
        <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50/90 via-sky-50/60 to-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider text-teal-900">
                Outros casos do associado ({otherCases.length})
              </span>
            </div>
            <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
              Clique em um caso para alternar a visualização
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {otherCases.map((other) => {
              const isProcesso = other.tipo === 'processo'
              const dateToShow = other.data_inclusao_original
                ? new Date(other.data_inclusao_original).toLocaleDateString('pt-BR')
                : new Date(other.created).toLocaleDateString('pt-BR')

              const statusLabel =
                other.status === 'aberto'
                  ? 'Aberto'
                  : other.status === 'acompanhamento'
                    ? 'Acompanhamento'
                    : other.status === 'concluido'
                      ? 'Concluído'
                      : 'Arquivado'

              const statusColor =
                other.status === 'aberto'
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : other.status === 'acompanhamento'
                    ? 'bg-blue-100 text-blue-900 border-blue-300'
                    : other.status === 'concluido'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-slate-100 text-slate-700 border-slate-300'

              return (
                <button
                  key={other.id}
                  type="button"
                  onClick={() => navigate(`/juridico/${other.id}`)}
                  className="group flex flex-col justify-between text-left p-2.5 rounded-lg border border-teal-100 bg-white hover:border-teal-400 hover:shadow-sm transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2 w-full mb-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge
                        className={`text-[10px] font-bold px-1.5 py-0.2 ${
                          isProcesso
                            ? 'bg-indigo-100 text-indigo-900 border-indigo-200'
                            : 'bg-teal-100 text-teal-900 border-teal-200'
                        }`}
                      >
                        {isProcesso ? 'Processo' : 'Consulta'}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-medium px-1.5 py-0.2 ${statusColor}`}
                      >
                        {statusLabel}
                      </Badge>
                    </div>

                    <span className="text-[10px] text-slate-400 font-medium shrink-0 flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {dateToShow}
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-slate-800 group-hover:text-teal-800 line-clamp-1 transition-colors">
                    {other.assunto}
                  </p>

                  {other.numero_processo && (
                    <p className="text-[10px] font-mono text-slate-500 mt-0.5 line-clamp-1">
                      Nº {other.numero_processo}
                    </p>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Nota Obrigatória de Sigilo */}
      <div className="rounded-lg bg-amber-50/80 border border-amber-200/90 p-3.5 text-xs text-amber-950 flex items-start gap-3 shadow-xs">
        <ShieldAlert className="h-4.5 w-4.5 text-amber-700 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <span className="font-bold uppercase tracking-wide text-amber-900 block mb-0.5 text-[11px]">
            Nota de Sigilo Profissional
          </span>
          <p>
            Controle administrativo — documentos e peças dos processos permanecem no sistema do
            Departamento Jurídico (sigilosos).
          </p>
        </div>
      </div>

      {/* Card 1: Cabeçalho com Dados do Associado Preenchidos Automaticamente */}
      <Card className="shadow-xs border-slate-200 overflow-hidden">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-5 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-teal-700" />
            <span>Identificação do Associado / Solicitante</span>
          </CardTitle>

          {/* BADGE DE ADIMPLÊNCIA no cabeçalho */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 uppercase">Adimplência:</span>
            <AdimplenciaBadge statusInfo={adimplencia} loading={loadingAdimplencia} />
          </div>
        </CardHeader>

        <CardContent className="p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-y-4 gap-x-6 text-xs">
            {/* Nome */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold">Nome</span>
              <p className="font-bold text-slate-900 text-sm mt-0.5">
                {legalCase.member_nome || member?.nome || 'Não informado'}
              </p>
            </div>

            {/* CPF */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold">CPF</span>
              <p className="font-mono text-slate-800 font-semibold text-xs mt-0.5">
                {legalCase.member_cpf
                  ? formatCpf(legalCase.member_cpf)
                  : member?.cpf
                    ? formatCpf(member.cpf)
                    : 'Não informado'}
              </p>
            </div>

            {/* Telefone */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold flex items-center gap-1">
                <Phone className="h-3 w-3" /> Telefone / WhatsApp
              </span>
              <p className="text-slate-800 font-medium mt-0.5">
                {member?.telefone || 'Não informado'}
              </p>
            </div>

            {/* E-mail */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold flex items-center gap-1">
                <Mail className="h-3 w-3" /> E-mail
              </span>
              <p className="text-slate-800 font-medium mt-0.5 break-all">
                {member?.email || 'Não informado'}
              </p>
            </div>

            {/* Categoria */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold flex items-center gap-1">
                <Tag className="h-3 w-3" /> Categoria
              </span>
              <p className="text-slate-800 font-medium mt-0.5">
                {member?.categoria ? `Categoria ${member.categoria}` : 'Não informado'}
              </p>
            </div>

            {/* Data de Adesão */}
            <div>
              <span className="text-slate-500 block text-[11px] uppercase font-semibold flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Data de Adesão
              </span>
              <p className="text-slate-800 font-medium mt-0.5">
                {member?.adesao
                  ? (() => {
                      const clean = String(member.adesao).slice(0, 10)
                      const parts = clean.split('-')
                      return parts.length === 3
                        ? `${parts[2]}/${parts[1]}/${parts[0]}`
                        : new Date(member.adesao).toLocaleDateString('pt-BR')
                    })()
                  : 'Não informada'}
              </p>
            </div>
          </div>

          {legalCase.criado_a_partir_da_agenda && (
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-teal-800">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" />
              <span>
                Caso iniciado automaticamente a partir de um agendamento do Departamento Jurídico.
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Card 2: Campos de Controle Administrativo (Visualização / Edição) */}
      <Card className="shadow-xs border-slate-200">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-5 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <Scale className="h-4 w-4 text-teal-700" />
            <span>Controle Administrativo do Caso</span>
          </CardTitle>

          {!isEditing && (
            <Badge
              className={
                legalCase.status === 'aberto'
                  ? 'bg-amber-100 text-amber-900 border-amber-300 font-semibold'
                  : legalCase.status === 'acompanhamento'
                    ? 'bg-blue-100 text-blue-900 border-blue-300 font-semibold'
                    : legalCase.status === 'concluido'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-semibold'
                      : 'bg-slate-100 text-slate-700 border-slate-300 font-semibold'
              }
            >
              Status:{' '}
              {legalCase.status === 'aberto'
                ? 'Aberto'
                : legalCase.status === 'acompanhamento'
                  ? 'Em Acompanhamento'
                  : legalCase.status === 'concluido'
                    ? 'Concluído'
                    : 'Arquivado'}
            </Badge>
          )}
        </CardHeader>

        <CardContent className="p-5">
          {isEditing ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-slate-700">Tipo de Demanda *</Label>
                  <Select value={editTipo} onValueChange={(v: LegalCaseTipo) => setEditTipo(v)}>
                    <SelectTrigger className="text-xs h-9 mt-1 bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="consulta">Consulta Administrativa</SelectItem>
                      <SelectItem value="processo">Processo Judicial</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs font-medium text-slate-700">Status *</Label>
                  <Select
                    value={editStatus}
                    onValueChange={(v: LegalCaseStatus) => setEditStatus(v)}
                  >
                    <SelectTrigger className="text-xs h-9 mt-1 bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="aberto">Aberto</SelectItem>
                      <SelectItem value="acompanhamento">Em Acompanhamento</SelectItem>
                      <SelectItem value="concluido">Concluído</SelectItem>
                      <SelectItem value="arquivado">Arquivado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs font-medium text-slate-700">
                    Número do Processo {editTipo === 'processo' ? '(Opcional)' : '(Não aplicável)'}
                  </Label>
                  <Input
                    disabled={editTipo !== 'processo'}
                    value={editProcesso}
                    onChange={(e) => setEditProcesso(e.target.value)}
                    placeholder="0000000-00.0000.0.00.0000"
                    className="text-xs bg-white h-9 mt-1 font-mono"
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">
                  Resumo do Assunto / Natureza *
                </Label>
                <Textarea
                  rows={2}
                  value={editAssunto}
                  onChange={(e) => setEditAssunto(e.target.value)}
                  className="text-xs bg-white mt-1 resize-none"
                  placeholder="Descrição resumida do assunto ou natureza da ação"
                />
              </div>

              {/* Ficha judicial adicional (se tipo = processo) */}
              {editTipo === 'processo' && (
                <div className="pt-3 border-t border-slate-200/80 space-y-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800 block">
                    Ficha dos Autos e Foro
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Comarca</Label>
                      <Input
                        value={editComarca}
                        onChange={(e) => setEditComarca(e.target.value)}
                        placeholder="Ex: São Paulo"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Fórum</Label>
                      <Input
                        value={editForum}
                        onChange={(e) => setEditForum(e.target.value)}
                        placeholder="Ex: Central Cível"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Vara</Label>
                      <Input
                        value={editVara}
                        onChange={(e) => setEditVara(e.target.value)}
                        placeholder="Ex: 2ª Vara da Fazenda Pública"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Tribunal</Label>
                      <Input
                        value={editTribunal}
                        onChange={(e) => setEditTribunal(e.target.value)}
                        placeholder="Ex: TJSP / TRF3"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Instância</Label>
                      <Input
                        value={editInstancia}
                        onChange={(e) => setEditInstancia(e.target.value)}
                        placeholder="Ex: 1º Grau / 2º Grau"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">Pasta Matriz</Label>
                      <Input
                        value={editPastaMatriz}
                        onChange={(e) => setEditPastaMatriz(e.target.value)}
                        placeholder="Código ou pasta de arquivo"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">
                        Parte Adversa
                      </Label>
                      <Input
                        value={editAdverso}
                        onChange={(e) => setEditAdverso(e.target.value)}
                        placeholder="Nome do réu/adverso"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-medium text-slate-700">
                        Advogado da Parte Adversa
                      </Label>
                      <Input
                        value={editAdvAdverso}
                        onChange={(e) => setEditAdvAdverso(e.target.value)}
                        placeholder="Nome do patrono adverso"
                        className="text-xs bg-white h-8 mt-1"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCancelEdit}
                  disabled={savingEdit}
                  className="text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5"
                >
                  {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Salvar
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px] uppercase font-semibold">
                  Tipo de Demanda
                </span>
                <p className="font-semibold text-slate-900 text-sm mt-0.5 capitalize">
                  {legalCase.tipo === 'processo' ? 'Processo Judicial' : 'Consulta Administrativa'}
                </p>
              </div>

              <div>
                <span className="text-slate-500 block text-[11px] uppercase font-semibold">
                  Número do Processo
                </span>
                <p className="font-mono text-slate-800 font-semibold text-sm mt-0.5">
                  {legalCase.numero_processo || '— (Sem processo judicial vinculado)'}
                </p>
              </div>

              <div>
                <span className="text-slate-500 block text-[11px] uppercase font-semibold">
                  Data de Inclusão
                </span>
                <p className="text-slate-800 font-medium text-sm mt-0.5">
                  {legalCase.data_inclusao_original
                    ? new Date(legalCase.data_inclusao_original).toLocaleDateString('pt-BR')
                    : new Date(legalCase.created).toLocaleDateString('pt-BR')}
                  {legalCase.data_inclusao_original && (
                    <span className="text-[11px] text-slate-400 block font-normal">
                      Registrado no sistema em{' '}
                      {new Date(legalCase.created).toLocaleDateString('pt-BR')}
                    </span>
                  )}
                </p>
              </div>

              <div className="col-span-1 sm:col-span-3 pt-2 border-t border-slate-100">
                <span className="text-slate-500 block text-[11px] uppercase font-semibold mb-1">
                  Resumo do Assunto / Objeto da Demanda
                </span>
                <p className="text-slate-800 font-medium text-xs leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-200">
                  {legalCase.assunto}
                </p>
              </div>

              {/* Ficha dos Autos do Processo Judicial */}
              {(legalCase.tipo === 'processo' ||
                legalCase.comarca ||
                legalCase.forum ||
                legalCase.vara ||
                legalCase.tribunal ||
                legalCase.instancia ||
                legalCase.adverso ||
                legalCase.adv_adverso ||
                legalCase.pasta_matriz ||
                legalCase.status_origem) && (
                <div className="col-span-1 sm:col-span-3 pt-4 border-t border-slate-200/80">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-teal-700" />
                      Ficha dos Autos e Foro Judicial
                    </span>
                    {legalCase.status_origem && (
                      <span className="text-[11px] bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded font-medium">
                        Status de Origem: <strong>{legalCase.status_origem}</strong>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-y-3 gap-x-4 bg-slate-50/70 p-4 rounded-lg border border-slate-200 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Comarca
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">
                        {legalCase.comarca || '—'}
                      </p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Fórum
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">{legalCase.forum || '—'}</p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Vara
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">{legalCase.vara || '—'}</p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Tribunal
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">
                        {legalCase.tribunal || '—'}
                      </p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Instância
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">
                        {legalCase.instancia || '—'}
                      </p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Parte Adversa
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">
                        {legalCase.adverso || '—'}
                      </p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Advogado da Parte Adversa
                      </span>
                      <p className="text-slate-800 font-medium mt-0.5">
                        {legalCase.adv_adverso || '—'}
                      </p>
                    </div>

                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                        Pasta Matriz
                      </span>
                      <p className="font-mono text-slate-800 font-medium mt-0.5">
                        {legalCase.pasta_matriz || '—'}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Card 3: Linha do Tempo Cronológica do Histórico (Atendimentos & E-mails) */}
      <Card className="shadow-xs border-slate-200">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-5 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Clock className="h-4 w-4 text-teal-700" />
              <span>Histórico de Atendimentos & Troca de E-mails ({events.length})</span>
            </CardTitle>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Linha do tempo cronológica com os registros administrativos do caso.
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => setEventModalOpen(true)}
            className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar Evento
          </Button>
        </CardHeader>

        <CardContent className="p-5">
          {loadingEvents ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Loader2 className="h-8 w-8 animate-spin mx-auto text-teal-600" />
              <p className="text-sm font-semibold text-slate-600">Carregando histórico...</p>
              <p className="text-xs text-slate-400">Buscando os eventos registrados neste caso.</p>
            </div>
          ) : eventsError ? (
            <div className="py-10 text-center text-slate-400 space-y-3">
              <AlertTriangle className="h-10 w-10 mx-auto text-amber-500" />
              <p className="text-sm font-semibold text-slate-700">
                Falha ao carregar o histórico de eventos
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {eventsError} Os eventos NÃO foram apagados — o registro permanece gravado e pode
                ser recarregado.
              </p>
              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fetchEvents(legalCase.id)}
                  disabled={loadingEvents}
                  className="text-xs gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Tentar novamente
                </Button>
              </div>
            </div>
          ) : events.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Clock className="h-8 w-8 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-600">Nenhum evento registrado ainda</p>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Registre os atendimentos realizados (presenciais ou remotos) e as trocas de e-mails
                relevantes com o associado.
              </p>
              <div className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEventModalOpen(true)}
                  className="text-xs gap-1 border-teal-300 text-teal-800 hover:bg-teal-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Registrar Primeiro Evento
                </Button>
              </div>
            </div>
          ) : (
            <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
              {events.map((evt) => {
                const isEmail = evt.tipo === 'email'
                return (
                  <div key={evt.id} className="relative group">
                    {/* Marcador na linha vertical */}
                    <div
                      className={`absolute -left-6 top-1 h-5 w-5 rounded-full flex items-center justify-center border-2 bg-white shadow-xs ${
                        isEmail
                          ? 'border-blue-500 text-blue-600'
                          : 'border-emerald-500 text-emerald-600'
                      }`}
                    >
                      {isEmail ? (
                        <Mail className="h-2.5 w-2.5" />
                      ) : (
                        <UserCheck className="h-2.5 w-2.5" />
                      )}
                    </div>

                    {/* Conteúdo do Card do Evento */}
                    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <Badge
                            className={`font-semibold text-[11px] gap-1 ${
                              isEmail
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            {isEmail ? (
                              <>
                                <Mail className="h-3 w-3" /> E-mail
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3 w-3" /> Atendimento
                              </>
                            )}
                          </Badge>

                          {evt.categoria && (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-semibold bg-slate-50 text-slate-700 border-slate-300 uppercase tracking-wide"
                            >
                              {evt.categoria}
                            </Badge>
                          )}

                          <span className="text-xs font-semibold text-slate-800 flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-slate-400" />
                            {new Date(evt.data).toLocaleDateString('pt-BR')}
                          </span>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 text-[11px] text-slate-500">
                          {evt.autor && (
                            <span>
                              Registrado por: <strong>{evt.autor}</strong>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteEvent(evt.id)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 hover:text-red-600 p-1 rounded"
                            title="Excluir este evento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="pt-2.5 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-normal">
                        {evt.descricao}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal para Registrar Novo Evento */}
      <NewLegalCaseEventModal
        open={eventModalOpen}
        onOpenChange={setEventModalOpen}
        caseId={legalCase.id}
        onSuccess={() => fetchEvents(legalCase.id)}
      />

      {/* Confirmação de Exclusão do Caso (Restrito a Admin/Diretoria) */}
      <AlertDialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <AlertDialogContent className="max-w-[480px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-900 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              Excluir Caso Jurídico
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-600 space-y-2 text-left">
              <p>
                Tem certeza que deseja excluir o caso jurídico de{' '}
                <strong>{legalCase.member_nome}</strong> (
                {legalCase.tipo === 'processo' ? 'Processo' : 'Consulta'} &bull; &ldquo;
                {legalCase.assunto}&rdquo;)?
              </p>
              {events.length > 0 ? (
                <p className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                  Atenção: Este caso possui <strong>{events.length}</strong> evento(s) no histórico
                  que também serão removidos definitivamente.
                </p>
              ) : (
                <p className="p-2.5 rounded bg-slate-50 border border-slate-200 text-slate-700">
                  Este caso não possui eventos registrados no histórico.
                </p>
              )}
              <p className="text-red-700 font-medium">Esta ação é irreversível.</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCase} className="text-xs">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteCase}
              disabled={deletingCase}
              className="bg-red-600 hover:bg-red-700 text-white text-xs gap-1.5"
            >
              {deletingCase ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              {deletingCase ? 'Excluindo...' : 'Sim, Excluir Caso'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

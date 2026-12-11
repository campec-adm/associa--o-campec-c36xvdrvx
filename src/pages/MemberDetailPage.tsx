import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  User,
  MapPin,
  Landmark,
  CreditCard,
  Gift,
  History,
  Edit2,
  Calendar,
  Phone,
  Mail,
  ShieldCheck,
  CheckCircle,
  Clock,
  AlertCircle,
  AlertTriangle,
  Users2,
  Info,
  Trash2,
  FileText,
  FileImage,
  Download,
  ExternalLink,
  FolderArchive,
  UploadCloud,
  Eye,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { formatarDataNascimento } from '@/lib/dataNascimento'
import { useAuth } from '@/contexts/AuthContext'
import { getMemberById, getMemberAuditLogs } from '@/services/members'
import { getExcluidoById, transferMemberToExcluidos, revertExclusao } from '@/services/excluidos'
import { RotateCcw, Undo2 } from 'lucide-react'
import { getAllExclusionReasons } from '@/services/exclusionReasons'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { getMemberPayments } from '@/services/payments'
import { getExcluidoHistorico } from '@/services/excluidoHistorico'
import { printReciboPagamento, type ReciboPagamentoData } from '@/lib/reciboPagamento'
import { Printer } from 'lucide-react'
import { getMemberBenefits } from '@/services/benefits'
import { getMemberAppointments } from '@/services/services'
import { getDependentsByMemberCpf, deleteDependent, formatCpf } from '@/services/dependents'
import { getMemberDocuments, deleteDocument, getDocumentFileUrl } from '@/services/documents'
import { openBackendFileUrl, fetchBackendFileBlob } from '@/lib/publicUrls'
import {
  getSituacaoLabel,
  getSituacaoBadgeClass,
  getGrauParentescoLabel,
  formatBirthDate,
  calculateAge,
  evaluateStatutoryCompliance,
} from '@/lib/constants/dependents'
import {
  Dependent,
  Member,
  Payment,
  MemberBenefit,
  MemberAuditLog,
  Appointment,
  AssociationDocument,
  Excluido,
  ExclusionReason,
} from '@/types/association'
import { MemberModal } from '@/components/MemberModal'
import { RegistrarPagamentoManualModal } from '@/components/RegistrarPagamentoManualModal'
import { EstornarPagamentoModal } from '@/components/EstornarPagamentoModal'
import { DesfazerEstornoModal } from '@/components/DesfazerEstornoModal'
import { isPagamentoAsaas } from '@/services/estornoPagamento'
import { MemberExclusaoEtapasModal } from '@/components/MemberExclusaoEtapasModal'
import { ExcluidoPedidoExclusaoSection } from '@/components/ExcluidoPedidoExclusaoSection'
import { ExcluidoDocumentosExtraSection } from '@/components/ExcluidoDocumentosExtraSection'
import { DependentDetailModal } from '@/components/DependentDetailModal'
import { DocumentUploadModal } from '@/components/DocumentUploadModal'
import { DocumentBatchImportModal } from '@/components/DocumentBatchImportModal'
import { DocumentPreviewModal } from '@/components/DocumentPreviewModal'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import {
  formatCompetenciaExtenso,
  isCompetenciaVencida,
  isCompetenciaMesCorrente,
} from '@/lib/competencia'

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

export default function MemberDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isExcluidoFromUrl = searchParams.get('excluido') === 'true'

  const { toast } = useToast()
  const { perfil, user } = useAuth()

  const [member, setMember] = useState<Member | null>(null)
  const [excluidoRecord, setExcluidoRecord] = useState<Excluido | null>(null)
  const [loading, setLoading] = useState(true)
  const [editModalOpen, setEditModalOpen] = useState(false)

  // Diálogo de exclusão de membro ativo
  const [deleteDialogOpen, setDeleteDialogOpenOpen] = useState(false)
  const [deleteMotivo, setDeleteMotivo] = useState('')
  const [deleteData, setDeleteData] = useState(() => new Date().toISOString().substring(0, 10))
  const [deleting, setDeleting] = useState(false)
  const [exclusionReasonsList, setExclusionReasonsList] = useState<ExclusionReason[]>([])

  // Diálogo de reversão de exclusão (readmissão)
  const [revertDialogOpen, setRevertDialogOpen] = useState(false)
  const [reverting, setReverting] = useState(false)

  // Sub-dados
  const [payments, setPayments] = useState<Payment[]>([])
  const [benefits, setBenefits] = useState<MemberBenefit[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [auditLogs, setAuditLogs] = useState<MemberAuditLog[]>([])
  const [dependents, setDependents] = useState<Dependent[]>([])
  const [documents, setDocuments] = useState<AssociationDocument[]>([])

  // Modal de Dependente no contexto do associado
  const [dependentDetailOpen, setDependentDetailOpen] = useState(false)
  const [selectedDependent, setSelectedDependent] = useState<Dependent | null>(null)
  const [deleteDepId, setDeleteDepId] = useState<string | null>(null)

  // Modais de Documentos
  const [docUploadModalOpen, setDocUploadModalOpen] = useState(false)
  const [docBatchModalOpen, setDocBatchModalOpen] = useState(false)
  const [selectedDocument, setSelectedDocument] = useState<AssociationDocument | null>(null)
  const [previewDocModalOpen, setPreviewDocModalOpen] = useState(false)
  const [deleteDocId, setDeleteDocId] = useState<string | null>(null)
  // Indicador de ocupado enquanto o documento é baixado (blob) para abrir em nova aba
  const [openDocBusyId, setOpenDocBusyId] = useState<string | null>(null)

  // Baixa manual de mensalidade na ficha (reaproveita o mesmo modal da tela /mensalidades)
  const [reciboBusyId, setReciboBusyId] = useState<string | null>(null)
  const [manualPayOpen, setManualPayOpen] = useState(false)
  const [paymentForManual, setPaymentForManual] = useState<Payment | null>(null)
  const [estornoPayment, setEstornoPayment] = useState<Payment | null>(null)
  const [desfazerEstornoPayment, setDesfazerEstornoPayment] = useState<Payment | null>(null)

  const fetchAllDetails = useCallback(async () => {
    if (!id) return
    try {
      setLoading(true)

      // Se veio indicado como excluído ou falhar a busca em members, busca em excluidos
      if (isExcluidoFromUrl) {
        try {
          const exc = await getExcluidoById(id)
          setExcluidoRecord(exc)
          // Cria objeto adaptado para visualização
          setMember({
            ...exc,
            created: exc.created,
            updated: exc.updated,
          } as Member)

          // Histórico (mensalidades/benefícios/agendamentos): busca pela rota
          // agregada — payments.member aponta para o id original em members,
          // que não existe mais, e o cpf fica vazio em registros importados.
          let historicoOk = false
          try {
            const hist = await getExcluidoHistorico(id)
            if (hist && hist.success) {
              setPayments(hist.pagamentos || [])
              setBenefits(hist.beneficios || [])
              setAppointments(hist.agendamentos || [])
              historicoOk = true
            }
          } catch {
            // fallback legado abaixo
          }
          if (!historicoOk) {
            setPayments([])
            setBenefits([])
            setAppointments([])
          }

          if (exc.cpf) {
            const [depRes, docRes] = await Promise.all([
              getDependentsByMemberCpf(exc.cpf).catch(() => []),
              getMemberDocuments(id, exc.cpf).catch(() => []),
            ])
            setDependents(depRes)
            setDocuments(docRes)
          }
          return
        } catch {
          // segue para tentar members
        }
      }

      try {
        const m = await getMemberById(id)
        setMember(m)
        setExcluidoRecord(null)

        // Busca dados relacionados em paralelo
        const [pRes, bRes, aRes, logRes, depRes, docRes] = await Promise.all([
          getMemberPayments(id).catch(() => []),
          getMemberBenefits(id).catch(() => []),
          getMemberAppointments(id).catch(() => []),
          getMemberAuditLogs(id).catch(() => ({ items: [] })),
          m.cpf ? getDependentsByMemberCpf(m.cpf).catch(() => []) : Promise.resolve([]),
          getMemberDocuments(id, m.cpf).catch(() => []),
        ])

        setPayments(pRes)
        setBenefits(bRes)
        setAppointments(aRes)
        setAuditLogs(logRes.items || [])
        setDependents(depRes)
        setDocuments(docRes)
      } catch {
        // Tenta buscar em excluidos caso não encontre em members
        const exc = await getExcluidoById(id)
        setExcluidoRecord(exc)
        setMember({
          ...exc,
          created: exc.created,
          updated: exc.updated,
        } as Member)
        // Histórico pela rota agregada (mesma lógica do caso ?excluido=true)
        let historicoOk = false
        try {
          const hist = await getExcluidoHistorico(id)
          if (hist && hist.success) {
            setPayments(hist.pagamentos || [])
            setBenefits(hist.beneficios || [])
            setAppointments(hist.agendamentos || [])
            historicoOk = true
          }
        } catch {
          // sem histórico
        }
        if (!historicoOk) {
          setPayments([])
          setBenefits([])
          setAppointments([])
        }

        if (exc.cpf) {
          const [depRes, docRes] = await Promise.all([
            getDependentsByMemberCpf(exc.cpf).catch(() => []),
            getMemberDocuments(id, exc.cpf).catch(() => []),
          ])
          setDependents(depRes)
          setDocuments(docRes)
        }
      }
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao carregar detalhes',
        description: 'Associado não encontrado ou falha de conexão.',
        variant: 'destructive',
      })
      navigate('/associados')
    } finally {
      setLoading(false)
    }
  }, [id, isExcluidoFromUrl, navigate, toast])

  useEffect(() => {
    getAllExclusionReasons().then((reasons) => {
      setExclusionReasonsList(reasons)
    })
  }, [])

  useEffect(() => {
    fetchAllDetails()
  }, [fetchAllDetails])

  if (loading || !member) {
    return (
      <div className="flex h-96 items-center justify-center">
        <p className="text-sm text-slate-500">Carregando detalhes do associado...</p>
      </div>
    )
  }

  const isIsento =
    member.vinculo === 'funcionario' ||
    member.vinculo === 'diretoria' ||
    member.vinculo === 'isencao_adm'
  const isExcluido = Boolean(excluidoRecord)
  const dataExclusaoFormatada = excluidoRecord?.data_exclusao
    ? new Date(excluidoRecord.data_exclusao).toLocaleDateString('pt-BR')
    : ''
  const motivoExclusaoFormatado = excluidoRecord?.motivo || 'motivo não informado'
  const operadorExclusao = excluidoRecord?.operador || 'Operador não informado'

  // Regra de adimplência do associado:
  // Mensalidade pendente do mês corrente NÃO é atraso. Atraso somente com mês vencido.
  const atrasados = payments.filter(
    (p) => p.status !== 'pago' && isCompetenciaVencida(p.mes_referencia),
  )
  const pendentesMesCorrente = payments.filter(
    (p) => p.status !== 'pago' && isCompetenciaMesCorrente(p.mes_referencia),
  )
  const isAdimplente = atrasados.length === 0

  const handleConfirmExclusao = async () => {
    if (!member) return
    if (!deleteMotivo.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Selecione ou informe o motivo da exclusão.',
        variant: 'destructive',
      })
      return
    }

    setDeleting(true)
    try {
      const operadorNome = user?.nome_completo || user?.name || user?.email || 'Usuário Autenticado'
      const res = await transferMemberToExcluidos({
        member,
        motivo: deleteMotivo.trim(),
        dataExclusao: deleteData,
        operador: operadorNome,
      })

      toast({
        title: 'Associado excluído com sucesso',
        description: 'O cadastro foi transferido para a base de excluídos.',
      })
      setDeleteDialogOpenOpen(false)
      // Navega para a ficha do excluído em modo somente-leitura
      navigate(`/associados/${res.excluidoId}?excluido=true`)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir associado',
        description: err instanceof Error ? err.message : 'Falha ao processar exclusão.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const memberInitials = member.nome
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('')

  // Reimpressão do Recibo em 2 vias a partir do pagamento quitado (histórico da ficha).
  // O número vem do campo numero_recibo gravado no pagamento na emissão original —
  // a reimpressão mantém EXATAMENTE o mesmo número e NÃO incrementa o contador.
  // Pagamentos anteriores ao contador recebem número provisório "—" (sem número).
  const handleReimprimirRecibo = async (p: Payment) => {
    if (!member) return
    try {
      setReciboBusyId(p.id)
      const numero = p.numero_recibo || '—'
      await printReciboPagamento({
        numero,
        dataPagamento: p.data_pagamento
          ? p.data_pagamento.substring(0, 10)
          : new Date().toISOString().substring(0, 10),
        nome: member.nome,
        cpf: member.cpf || '',
        controle: member.controle ? String(member.controle) : '',
        competencias: p.mes_referencia ? [p.mes_referencia] : [],
        valor: p.valor,
        jurosMulta: p.juros_multa || 0,
        formaPagamento: p.forma_cobranca,
        responsavel: user?.nome_completo || user?.name || user?.email || '',
      })
    } catch (err: unknown) {
      toast({
        title: 'Erro ao reimprimir recibo',
        description: err instanceof Error ? err.message : 'Falha ao gerar o recibo em 2 vias.',
        variant: 'destructive',
      })
    } finally {
      setReciboBusyId(null)
    }
  }

  const handleDeleteDependent = async () => {
    if (!deleteDepId) return
    try {
      await deleteDependent(deleteDepId)
      toast({ title: 'Sucesso', description: 'Dependente excluído.' })
      setDeleteDepId(null)
      if (member?.cpf) {
        const deps = await getDependentsByMemberCpf(member.cpf)
        setDependents(deps)
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir dependente',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const reloadDocuments = async () => {
    if (id) {
      const docs = await getMemberDocuments(id, member?.cpf)
      setDocuments(docs)
    }
  }

  const handleDeleteDocument = async () => {
    if (!deleteDocId) return
    try {
      await deleteDocument(deleteDocId)
      toast({ title: 'Sucesso', description: 'Documento excluído com sucesso.' })
      setDeleteDocId(null)
      reloadDocuments()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir documento',
        description: err instanceof Error ? err.message : 'Falha ao remover arquivo.',
        variant: 'destructive',
      })
    }
  }

  const canDelete = perfil === 'admin' || perfil === 'analista'

  // Baixa manual de mensalidade: mesmas permissões da tela /mensalidades
  // (admin, analista e atendente). Conciliação Asaas NÃO entra na ficha.
  const canRegistrarPagamento =
    (perfil === 'admin' || perfil === 'analista' || perfil === 'atendente') && !isExcluido

  // Estorno de mensalidade paga: somente admin/analista (mesma regra da tela Mensalidades)
  const canEstornarPagamento = (perfil === 'admin' || perfil === 'analista') && !isExcluido
  // Desfazer estorno: mesma permissão (admin/analista)
  const canDesfazerEstorno = canEstornarPagamento

  // Caminho PRINCIPAL para abrir documento do backend em nova aba: baixa via fetch
  // autenticado dentro do app e abre via URL de blob local (URL.createObjectURL).
  // NUNCA navegar direto para a URL do backend: o domínio interno do backend é
  // bloqueado pelo navegador na navegação de topo (aba reservada mostra o progresso).
  const handleOpenDocTab = (doc: AssociationDocument, viewUrl: string) => {
    if (!viewUrl || openDocBusyId) return
    setOpenDocBusyId(doc.id)
    void openBackendFileUrl(viewUrl, { filename: doc.arquivo })
      .catch(() => false)
      .then((ok) => {
        if (!ok) {
          toast({
            title: 'Não foi possível abrir o documento',
            description:
              'Falha ao baixar o arquivo no servidor. Tente novamente ou use a prévia (olho) na própria página.',
            variant: 'destructive',
          })
        }
      })
      .finally(() => setOpenDocBusyId(null))
  }

  // Download via blob autenticado (o link direto para o backend não é abrível no navegador).
  const handleDownloadDoc = async (doc: AssociationDocument, viewUrl: string) => {
    if (!viewUrl) return
    try {
      toast({
        title: 'Baixando documento…',
        description: `${doc.arquivo} — aguarde, arquivos grandes podem levar alguns segundos.`,
      })
      const blob = await fetchBackendFileBlob(viewUrl)
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = doc.arquivo || 'documento'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
      toast({ title: 'Download concluído', description: doc.arquivo })
    } catch (err) {
      toast({
        title: 'Erro ao baixar documento',
        description: err instanceof Error ? err.message : 'Falha ao baixar o arquivo do servidor.',
        variant: 'destructive',
      })
    }
  }

  const handleConfirmReversao = async () => {
    if (!excluidoRecord) return
    setReverting(true)
    try {
      const operadorNome = user?.nome_completo || user?.name || user?.email || 'Usuário Autenticado'
      const res = await revertExclusao({
        excluidoId: excluidoRecord.id,
        operadorNome,
      })

      toast({
        title: 'Exclusão revertida com sucesso!',
        description: 'O associado foi readmitido e retornou ao quadro ativo.',
      })
      setRevertDialogOpen(false)
      // Redireciona para a ficha do associado agora ativo (sem ?excluido=true)
      navigate(`/associados/${res.memberId}`, { replace: true })
    } catch (err: unknown) {
      toast({
        title: 'Erro ao reverter exclusão',
        description: err instanceof Error ? err.message : 'Falha ao reverter exclusão.',
        variant: 'destructive',
      })
    } finally {
      setReverting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Back button */}
      <div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/associados')}
          className="gap-1.5 text-slate-600 hover:text-[#0F3A4D]"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar para lista de associados
        </Button>
      </div>
      {/* Banner de Associado Excluído (Ficha Somente Leitura) */}
      {isExcluido && (
        <div className="rounded-xl border-2 border-rose-400 bg-rose-50 p-4 shadow-sm flex items-start gap-3.5">
          <div className="rounded-full bg-rose-200 p-2 text-rose-700 shrink-0 mt-0.5">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-rose-950">
              Associado Excluído por {motivoExclusaoFormatado}
              {dataExclusaoFormatada ? ` em ${dataExclusaoFormatada}` : ''}, por {operadorExclusao}
            </h3>
            {excluidoRecord?.verificacoes_exclusao && (
              <p className="text-xs text-rose-900 bg-rose-100/70 p-2 rounded border border-rose-200 mt-1">
                <strong>Verificações registradas no momento da exclusão:</strong>{' '}
                {excluidoRecord.verificacoes_exclusao}
              </p>
            )}
            <p className="text-xs text-rose-800">
              Ficha em modo <strong>somente-leitura</strong>. Este associado pertence à Base de
              Excluídos da SACCAMPEC e não faz parte do quadro ativo.
            </p>
          </div>
        </div>
      )}
      {/* Header Profile Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0F3A4D] text-xl font-bold text-teal-200 shadow-md">
              {memberInitials}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-[#1A2B3C]">{member.nome}</h2>
                {isIsento ? (
                  <span className="inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#2E9E6B] border border-[#2E9E6B]/30 shadow-xs">
                    ● Isento de mensalidade ({member.vinculo})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
                    Associado Contribuinte
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                <span>
                  CPF:{' '}
                  <strong className="text-slate-700 font-mono">
                    {member.cpf || 'Não informado'}
                  </strong>
                </span>
                <span>
                  Categoria:{' '}
                  <strong className="text-slate-700">
                    {member.categoria ? getCategoriaLabel(member.categoria, true) : 'Não informada'}
                  </strong>
                </span>
                <span>
                  Valor Mensal:{' '}
                  <strong className={isIsento ? 'text-[#2E9E6B]' : 'text-slate-700'}>
                    {isIsento ? 'R$ 0,00 (Isento)' : `R$ ${(member.valormensal || 0).toFixed(2)}`}
                  </strong>
                </span>
                {!isIsento && !isExcluido && (
                  <span>
                    Situação:{' '}
                    <span
                      className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full text-[11px] ${
                        isAdimplente
                          ? pendentesMesCorrente.length > 0
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-300'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isAdimplente ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      {isAdimplente
                        ? pendentesMesCorrente.length > 0
                          ? 'Adimplente (Mês corrente a compensar)'
                          : 'Adimplente'
                        : `Inadimplente (${atrasados.length} mês vencido)`}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isExcluido ? (
              <>
                <Button
                  onClick={() => setEditModalOpen(true)}
                  className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-9 text-xs shadow-sm"
                >
                  <Edit2 className="h-3.5 w-3.5" /> Editar Cadastro
                </Button>
                {canDelete && (
                  <Button
                    onClick={() => {
                      setDeleteMotivo('')
                      setDeleteData(new Date().toISOString().substring(0, 10))
                      setDeleteDialogOpenOpen(true)
                    }}
                    variant="outline"
                    className="border-rose-300 text-rose-700 hover:bg-rose-50 gap-1.5 h-9 text-xs shadow-sm"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir Associado
                  </Button>
                )}
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  onClick={() => setRevertDialogOpen(true)}
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1.5 h-9 text-xs shadow-sm font-semibold"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reverter Exclusão
                </Button>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800 bg-rose-100 border border-rose-300 px-3 py-1.5 rounded-lg">
                  Ficha Somente Leitura
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Pedido de Exclusão arquivado (somente no modo excluído, com pedido vinculado) */}
      {isExcluido && excluidoRecord && <ExcluidoPedidoExclusaoSection excluido={excluidoRecord} />}
      {/* Documentos extras digitalizados (importação em lote /documentos, v0.0.329) */}
      {isExcluido && excluidoRecord && <ExcluidoDocumentosExtraSection excluido={excluidoRecord} />}
      {/* Tabs with Sections */}
      <Tabs defaultValue="pessoais" className="w-full">
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 md:grid-cols-8 bg-slate-100/80 p-1 rounded-xl">
          <TabsTrigger value="pessoais" className="gap-1 text-xs">
            <User className="h-3.5 w-3.5" /> Pessoais
          </TabsTrigger>
          <TabsTrigger
            value="documentos"
            className="gap-1 text-xs font-semibold text-[#0F3A4D] data-[state=active]:bg-[#0F3A4D] data-[state=active]:text-white"
          >
            <FileText className="h-3.5 w-3.5" /> Documentos ({documents.length})
          </TabsTrigger>
          <TabsTrigger value="dependentes" className="gap-1 text-xs">
            <Users2 className="h-3.5 w-3.5" /> Dependentes ({dependents.length})
          </TabsTrigger>
          <TabsTrigger value="endereco" className="gap-1 text-xs">
            <MapPin className="h-3.5 w-3.5" /> Endereço
          </TabsTrigger>
          <TabsTrigger value="bancarios" className="gap-1 text-xs">
            <Landmark className="h-3.5 w-3.5" /> Bancários
          </TabsTrigger>
          <TabsTrigger value="mensalidades" className="gap-1 text-xs">
            <CreditCard className="h-3.5 w-3.5" /> Mensalidades ({payments.length})
          </TabsTrigger>
          <TabsTrigger value="beneficios" className="gap-1 text-xs">
            <Gift className="h-3.5 w-3.5" /> Benefícios
          </TabsTrigger>
          <TabsTrigger value="auditoria" className="gap-1 text-xs">
            <History className="h-3.5 w-3.5" /> Auditoria ({auditLogs.length})
          </TabsTrigger>
        </TabsList>{' '}
        {/* 1. Aba Dados Pessoais */}
        <TabsContent value="pessoais" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Informações Cadastrais
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              <div>
                <span className="text-slate-500 block mb-1">Nome Completo</span>
                <span className="font-semibold text-slate-800 text-sm">{member.nome}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">CPF</span>
                <span className="font-mono font-medium text-slate-800">{member.cpf || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Data de Nascimento</span>
                <span className="font-medium text-slate-800">
                  {formatarDataNascimento(member.dtanasc)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Telefone</span>
                <span className="font-medium text-slate-800 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" /> {member.telefone || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">E-mail</span>
                <span className="font-medium text-slate-800 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" /> {member.email || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Data de Adesão</span>
                <span className="font-medium text-slate-800 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  {member.adesao ? new Date(member.adesao).toLocaleDateString('pt-BR') : '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Direito a Seguro</span>
                <span className="font-medium text-slate-800">
                  {member.direito_seguro === 'S' ? 'Sim (Habilitado)' : 'Não'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Nº Averb. S.C.C</span>
                <span className="font-medium text-slate-800">{member.NUAvebcSCC || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Nº Ctrl Consignatário</span>
                <span className="font-medium text-slate-800">{member.NumCtrlConsigrio || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Captação</span>
                <span className="font-medium text-slate-800">{member.captacao || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Inclusão por</span>
                <span className="font-medium text-slate-800">
                  {member.usuario_inclusao || 'Sistema'}{' '}
                  {member.data_inclusao &&
                    `em ${new Date(member.data_inclusao).toLocaleDateString('pt-BR')}`}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Última alteração</span>
                <span className="font-medium text-slate-800">
                  {member.usuario_alteracao || 'Sistema'}{' '}
                  {member.data_alteracao &&
                    `em ${new Date(member.data_alteracao).toLocaleDateString('pt-BR')}`}
                </span>
              </div>
              {isExcluido && (
                <>
                  <div className="rounded-lg bg-rose-50 p-2.5 border border-rose-200">
                    <span className="text-rose-700 font-bold block mb-1">Motivo da Exclusão</span>
                    <span className="font-medium text-rose-900">{motivoExclusaoFormatado}</span>
                  </div>
                  <div className="rounded-lg bg-rose-50 p-2.5 border border-rose-200">
                    <span className="text-rose-700 font-bold block mb-1">Data da Exclusão</span>
                    <span className="font-medium text-rose-900">
                      {dataExclusaoFormatada || '-'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-rose-50 p-2.5 border border-rose-200">
                    <span className="text-rose-700 font-bold block mb-1">Operador</span>
                    <span className="font-medium text-rose-900">{operadorExclusao}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </TabsContent>
        {/* 1.0 Aba Documentos Digitalizados */}
        <TabsContent value="documentos" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#2E9E6B]" />
                  Documentos Digitalizados do Associado
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fichas de adesão, recadastramentos e pedidos de benefícios arquivados.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <Button
                  onClick={() => setDocBatchModalOpen(true)}
                  variant="outline"
                  size="sm"
                  className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-1.5 text-xs h-8 shadow-xs"
                >
                  <FolderArchive className="h-3.5 w-3.5 text-[#2E9E6B]" />
                  Importar em Lote
                </Button>

                <Button
                  onClick={() => {
                    setSelectedDocument(null)
                    setDocUploadModalOpen(true)
                  }}
                  size="sm"
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1.5 text-xs h-8 shadow-xs"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Novo Documento
                </Button>
              </div>
            </div>

            {documents.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                <FileText className="h-9 w-9 mx-auto text-slate-300 mb-2" />
                <p className="font-semibold text-slate-700">
                  Nenhum documento digitalizado arquivado para este associado.
                </p>
                <p className="text-slate-400 mt-1">
                  Use os botões &quot;Novo Documento&quot; para envio individual/múltiplo ou
                  &quot;Importar em Lote&quot; para envio massivo por CPF.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                      <th className="p-2.5">Tipo do Documento</th>
                      <th className="p-2.5">Arquivo</th>
                      <th className="p-2.5">Descrição</th>
                      <th className="p-2.5">Data Documento</th>
                      <th className="p-2.5">Registrado Por</th>
                      <th className="p-2.5">Data de Upload</th>
                      <th className="p-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {documents.map((doc) => {
                      const isPdf = doc.arquivo.toLowerCase().endsWith('.pdf')
                      const viewUrl = getDocumentFileUrl(doc, false)

                      const badgeClass =
                        doc.tipo === 'Ficha de Adesão'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : doc.tipo === 'Ficha de Recadastramento'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : doc.tipo === 'Pedido de Benefício'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200'

                      return (
                        <tr
                          key={doc.id}
                          onClick={() => handleOpenDocTab(doc, viewUrl)}
                          title="Clique para abrir o documento em nova aba (download seguro via blob)"
                          className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150"
                        >
                          {' '}
                          <td className="p-2.5">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${badgeClass}`}
                            >
                              {isPdf ? (
                                <FileText className="h-3 w-3 text-red-500" />
                              ) : (
                                <FileImage className="h-3 w-3 text-blue-500" />
                              )}
                              {doc.tipo}
                            </span>
                          </td>
                          <td
                            className="p-2.5 font-mono text-slate-600 max-w-[180px] truncate"
                            title={doc.arquivo}
                          >
                            <span className="hover:text-teal-700 hover:underline inline-flex items-center gap-1">
                              {doc.arquivo}
                              <ExternalLink className="h-3 w-3 text-slate-400" />
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-700 max-w-[200px] truncate">
                            {doc.descricao || '-'}
                          </td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">
                            {doc.data_documento
                              ? new Date(doc.data_documento).toLocaleDateString('pt-BR')
                              : '-'}
                          </td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">
                            {doc.registrado_por || 'Sistema'}
                          </td>
                          <td className="p-2.5 text-slate-500 whitespace-nowrap">
                            {new Date(doc.created).toLocaleDateString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td
                            className="p-2.5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-1">
                              {/* Visualizar em nova aba via blob (caminho principal) */}
                              <button
                                type="button"
                                onClick={() => handleOpenDocTab(doc, viewUrl)}
                                title="Abrir documento em nova aba (download seguro via blob)"
                                className="inline-flex h-7 px-2 items-center gap-1 rounded-md text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200"
                              >
                                {openDocBusyId === doc.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ExternalLink className="h-3.5 w-3.5" />
                                )}
                                <span className="hidden sm:inline">
                                  {openDocBusyId === doc.id ? 'Abrindo…' : 'Abrir'}
                                </span>
                              </button>

                              {/* Visualizar no modal */}
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Visualizar documento em modal"
                                onClick={() => {
                                  setSelectedDocument(doc)
                                  setPreviewDocModalOpen(true)
                                }}
                                className="h-7 w-7 text-teal-700 hover:bg-teal-50"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>

                              {/* Baixar via blob autenticado */}
                              <button
                                type="button"
                                onClick={() => void handleDownloadDoc(doc, viewUrl)}
                                title="Baixar arquivo"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>

                              {/* Editar metadados/arquivo */}
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Editar documento"
                                onClick={() => {
                                  setSelectedDocument(doc)
                                  setDocUploadModalOpen(true)
                                }}
                                className="h-7 w-7 text-slate-600 hover:bg-slate-100"
                              >
                                <Edit2 className="h-3 w-3" />
                              </Button>

                              {/* Excluir (apenas admin/analista) */}
                              {canDelete && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  title="Excluir documento"
                                  onClick={() => setDeleteDocId(doc.id)}
                                  className="h-7 w-7 text-red-500 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
        {/* 1.1 Aba Dependentes / Beneficiários */}
        <TabsContent value="dependentes" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-2">
                  <Users2 className="h-4 w-4 text-[#2E9E6B]" />
                  Dependentes & Beneficiários Vinculados
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Registros associados ao CPF do titular (
                  {formatCpf(member.cpf) || 'CPF não cadastrado'}).
                </p>
              </div>

              {member.cpf ? (
                <Button
                  onClick={() => {
                    const cleanCpf = member.cpf ? member.cpf.replace(/\D/g, '') : ''
                    navigate(`/adesao?cpf=${cleanCpf}`)
                  }}
                  size="sm"
                  className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-1.5 text-xs h-8 shadow-xs self-start sm:self-auto"
                  title="Alterações cadastrais e inclusão de dependentes exclusivamente via formulário oficial de adesão/atualização"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Alterações pelo formulário de adesão
                  &rarr;
                </Button>
              ) : null}
            </div>

            {/* Aviso orientador: dependente gera direitos */}
            <div className="rounded-lg bg-teal-50/70 border border-teal-200 p-3 text-xs text-slate-700 flex items-start gap-2.5">
              <Info className="h-4 w-4 text-teal-800 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-teal-950">
                  Alterações exclusivamente via formulário de adesão/atualização
                </p>
                <p className="text-[11px] text-slate-600">
                  Como dependente gera direitos e reflexos estatutários, a inclusão ou alteração de
                  dados de dependentes deve ser feita exclusivamente pelo formulário de
                  adesão/atualização cadastral (com conferência e assinatura).
                </p>
              </div>
            </div>

            {!member.cpf ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                <p className="font-semibold">CPF do associado não cadastrado</p>
                <p className="mt-1">
                  Para vincular dependentes e beneficiários, cadastre o CPF deste associado na aba
                  de edição do cadastro.
                </p>
              </div>
            ) : dependents.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                <Users2 className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                <p className="font-medium text-slate-700">
                  Nenhum dependente ou beneficiário vinculado.
                </p>
                <p className="text-slate-400 mt-0.5">
                  Para incluir novos dependentes, utilize o formulário oficial de
                  adesão/atualização.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                      <th className="p-2.5">Nome do Dependente</th>
                      <th className="p-2.5">CPF Dependente</th>
                      <th className="p-2.5">Nascimento (Idade)</th>
                      <th className="p-2.5">Parentesco</th>
                      <th className="p-2.5">Situação</th>
                      <th className="p-2.5">Telefone</th>
                      <th className="p-2.5">Regra Estatutária</th>
                      <th className="p-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dependents.map((dep) => (
                      <tr
                        key={dep.id}
                        onClick={() => {
                          setSelectedDependent(dep)
                          setDependentDetailOpen(true)
                        }}
                        className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150"
                      >
                        <td className="p-2.5 font-semibold text-[#1A2B3C]">{dep.nome}</td>
                        <td className="p-2.5 font-mono text-slate-600">
                          {formatCpf(dep.cpf_dep) || '-'}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          {dep.data_nascimento ? (
                            <span className="font-medium text-slate-800">
                              {formatBirthDate(dep.data_nascimento)}{' '}
                              {(() => {
                                const age = calculateAge(dep.data_nascimento)
                                return age !== null ? (
                                  <span className="text-slate-500 font-normal">
                                    ({age} {age === 1 ? 'ano' : 'anos'})
                                  </span>
                                ) : null
                              })()}
                            </span>
                          ) : (
                            <span className="text-amber-700 italic text-[11px]">Data pendente</span>
                          )}
                        </td>
                        <td className="p-2.5 font-medium">
                          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800 border border-slate-200">
                            {getGrauParentescoLabel(dep.grau_parentesco)}
                          </span>
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${getSituacaoBadgeClass(dep.situacao)}`}
                          >
                            {getSituacaoLabel(dep.situacao)}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">
                          {dep.telefone || '-'}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          {(() => {
                            const comp = evaluateStatutoryCompliance(
                              dep.grau_parentesco,
                              dep.data_nascimento,
                              dep.situacao,
                            )
                            return (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] border ${comp.badgeClass}`}
                                title={comp.message}
                              >
                                {comp.badgeLabel}
                              </span>
                            )
                          })()}
                        </td>
                        <td
                          className="p-2.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Visualizar Detalhes"
                              onClick={() => {
                                setSelectedDependent(dep)
                                setDependentDetailOpen(true)
                              }}
                              className="h-7 w-7 text-teal-700 hover:bg-teal-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Alterações exclusivamente pelo formulário de adesão"
                              onClick={() => {
                                const cleanCpf = member.cpf ? member.cpf.replace(/\D/g, '') : ''
                                navigate(`/adesao?cpf=${cleanCpf}`)
                              }}
                              className="h-7 w-7 text-teal-800 hover:bg-teal-50"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Excluir"
                              onClick={() => setDeleteDepId(dep.id)}
                              className="h-7 w-7 text-red-500 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
        {/* 2. Aba Endereço */}
        <TabsContent value="endereco" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Endereço Residencial / Correspondência
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              <div className="md:col-span-2">
                <span className="text-slate-500 block mb-1">Logradouro</span>
                <span className="font-semibold text-slate-800 text-sm">
                  {member.endereco || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Número</span>
                <span className="font-medium text-slate-800">{member.numero || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Complemento</span>
                <span className="font-medium text-slate-800">{member.compl || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Bairro</span>
                <span className="font-medium text-slate-800">{member.bairro || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Cidade / UF</span>
                <span className="font-medium text-slate-800">
                  {member.cidade || '-'} / {member.estado || 'SP'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">CEP</span>
                <span className="font-mono font-medium text-slate-800">{member.cep || '-'}</span>
              </div>
            </div>
          </div>
        </TabsContent>
        {/* 3. Aba Dados Bancários */}
        <TabsContent value="bancarios" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Contas e Parâmetros de Desconto
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 text-xs">
              <div>
                <span className="text-slate-500 block mb-1">Banco</span>
                <span className="font-semibold text-slate-800 text-sm">{member.banco || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Agência</span>
                <span className="font-mono font-medium text-slate-800">
                  {member.agencia || '-'} {member.dgagen ? `-${member.dgagen}` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Conta Corrente</span>
                <span className="font-mono font-medium text-slate-800">
                  {member.conta || '-'} {member.dgconta ? `-${member.dgconta}` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Forma de Desconto</span>
                <span className="font-medium text-slate-800">
                  {getFormaDescontoLabel(member.formadesconto, true)}
                </span>
              </div>
            </div>
          </div>
        </TabsContent>
        {/* 4. Aba Mensalidades */}
        <TabsContent value="mensalidades" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider">
                  Histórico de Cobranças do Associado
                </h3>
                {isIsento && (
                  <span className="text-xs font-semibold text-[#2E9E6B] bg-[#E6F7EF] px-2.5 py-1 rounded-full border border-[#2E9E6B]/30 inline-block mt-1">
                    Isento de mensalidades (Vínculo {member.vinculo})
                  </span>
                )}
              </div>

              {/* Botão de Atalho para o Checkout do Associado */}
              {member.cpf && (
                <a
                  href={`/pagamento?cpf=${member.cpf}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#2E9E6B] hover:bg-emerald-600 px-3.5 py-2 rounded-lg shadow-sm transition-colors shrink-0"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  Abrir Checkout / Gerar Pix ou Boleto &rarr;
                </a>
              )}
            </div>

            {payments.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Nenhum registro de mensalidade emitido para este associado até o momento.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                      <th className="p-2.5">Mês de Referência</th>
                      <th className="p-2.5">Forma de Cobrança</th>
                      <th className="p-2.5">Valor</th>
                      <th className="p-2.5">Desconto</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Data Pagamento</th>
                      <th className="p-2.5">Origem / Observação</th>
                      <th className="p-2.5 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-medium capitalize">
                          {p.mes_referencia ? formatCompetenciaExtenso(p.mes_referencia) : '-'}
                        </td>
                        <td className="p-2.5 capitalize">{p.forma_cobranca}</td>
                        <td className="p-2.5 font-medium">R$ {p.valor.toFixed(2)}</td>
                        <td className="p-2.5 text-slate-500">R$ {(p.desconto || 0).toFixed(2)}</td>
                        <td className="p-2.5">
                          {p.status === 'estornado' ? (
                            <Badge
                              title={p.observacao || 'Pagamento estornado'}
                              className="bg-slate-200 text-slate-700 hover:bg-slate-200"
                            >
                              Estornado
                            </Badge>
                          ) : p.status === 'pago' ? (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                              Pago
                            </Badge>
                          ) : isCompetenciaVencida(p.mes_referencia) ? (
                            <Badge
                              title="Competência de mês anterior vencida em aberto"
                              className="bg-red-100 text-red-800 hover:bg-red-100"
                            >
                              Atrasado (Mês Vencido)
                            </Badge>
                          ) : isCompetenciaMesCorrente(p.mes_referencia) ? (
                            <Badge
                              title="Competência do mês corrente — não é atraso (aguarda arquivo de compensação)"
                              className="bg-blue-100 text-blue-800 hover:bg-blue-100"
                            >
                              Mês Corrente (Pendente)
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                              Pendente (Futuro)
                            </Badge>
                          )}
                        </td>
                        <td className="p-2.5 text-slate-500">
                          {p.data_pagamento
                            ? new Date(p.data_pagamento).toLocaleDateString('pt-BR')
                            : '-'}
                        </td>
                        <td className="p-2.5 text-slate-500">
                          {p.origem === 'stripe' ||
                          p.stripe_session_id ||
                          p.stripe_payment_intent_id ? (
                            <span
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200"
                              title={p.observacao || 'Stripe Checkout'}
                            >
                              Stripe
                            </span>
                          ) : p.origem === 'asaas' || p.asaas_payment_id ? (
                            <span
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200"
                              title={p.observacao || 'Asaas'}
                            >
                              Asaas ({p.asaas_payment_id || 'Online'})
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                              Manual-Lote
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {p.status !== 'pago' && canRegistrarPagamento && (
                              <button
                                type="button"
                                title="Registrar pagamento manual (regra FIFO) — mesma baixa da tela Mensalidades"
                                onClick={() => {
                                  setPaymentForManual(p)
                                  setManualPayOpen(true)
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-white bg-[#2E9E6B] hover:bg-emerald-600 px-2 py-1 rounded border border-emerald-700/30 transition-colors"
                              >
                                <CheckCircle className="h-3 w-3" />
                                Registrar Pagamento
                              </button>
                            )}
                            {p.status === 'pago' && canEstornarPagamento && (
                              <button
                                type="button"
                                title={
                                  isPagamentoAsaas(p)
                                    ? 'Estornar baixa do Asaas (confira a cobrança no painel do Asaas)'
                                    : 'Estornar pagamento (exige motivo)'
                                }
                                onClick={() => setEstornoPayment(p)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:text-red-900 bg-red-50 hover:bg-red-100 px-2 py-1 rounded border border-red-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Estornar
                              </button>
                            )}
                            {p.status === 'estornado' && canDesfazerEstorno && (
                              <button
                                type="button"
                                title="Desfazer estorno (restaura status, data e valor anteriores)"
                                onClick={() => setDesfazerEstornoPayment(p)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded border border-blue-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                <Undo2 className="h-3 w-3" />
                                Desfazer estorno
                              </button>
                            )}
                            {p.status === 'pago' && canRegistrarPagamento ? (
                              <button
                                type="button"
                                title="Reimprimir Recibo em 2 vias (Associado / Balcão)"
                                onClick={() => {
                                  void handleReimprimirRecibo(p)
                                }}
                                disabled={reciboBusyId === p.id}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded border border-slate-300 transition-colors disabled:opacity-50"
                              >
                                <Printer className="h-3 w-3" />
                                {reciboBusyId === p.id ? 'Imprimindo…' : 'Recibo'}
                              </button>
                            ) : null}
                            {p.status !== 'pago' && member.cpf ? (
                              <a
                                href={`/pagamento?cpf=${member.cpf}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 px-2 py-1 rounded border border-teal-200 transition-colors"
                              >
                                <CreditCard className="h-3 w-3" />
                                Pagar
                              </a>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
        {/* 5. Aba Benefícios & Agenda */}
        <TabsContent value="beneficios" className="mt-4 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Benefícios Vinculados
            </h3>
            {benefits.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhum benefício vinculado a este associado.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {benefits.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-teal-100 bg-teal-50/40 p-3 text-xs"
                  >
                    <div className="font-bold text-[#0F3A4D] text-sm">
                      {b.expand?.benefit?.nome || 'Benefício'}
                    </div>
                    <div className="text-slate-600 mt-1">
                      {b.expand?.benefit?.descricao || 'Sem descrição cadastrada.'}
                    </div>
                    <div className="text-[11px] text-teal-800 mt-2 font-medium">
                      Início:{' '}
                      {b.data_inicio ? new Date(b.data_inicio).toLocaleDateString('pt-BR') : '-'}{' '}
                      &bull; Status: {b.status || 'Ativo'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Agendamentos Futuros / Histórico de Atendimentos
            </h3>
            {appointments.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhum atendimento agendado para este associado.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                      <th className="p-2.5">Data / Hora</th>
                      <th className="p-2.5">Serviço</th>
                      <th className="p-2.5">Profissional</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {appointments.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-medium">
                          {new Date(a.data_hora).toLocaleString('pt-BR', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="p-2.5 capitalize">{a.expand?.service?.tipo || '-'}</td>
                        <td className="p-2.5 font-semibold text-[#0F3A4D]">
                          {a.expand?.service?.prestador || '-'}
                        </td>
                        <td className="p-2.5">
                          <Badge variant="outline">{a.status}</Badge>
                        </td>
                        <td className="p-2.5 text-slate-500">{a.observacao || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
        {/* 6. Aba Auditoria */}
        <TabsContent value="auditoria" className="mt-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-sm font-bold text-[#0F3A4D] mb-4 uppercase tracking-wider">
              Histórico de Alterações (Auditoria do Registro)
            </h3>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Nenhuma alteração registrada após a criação deste cadastro.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                      <th className="p-2.5">Data / Hora</th>
                      <th className="p-2.5">Usuário Responsável</th>
                      <th className="p-2.5">Campo Alterado</th>
                      <th className="p-2.5">Valor Anterior</th>
                      <th className="p-2.5">Novo Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-2.5 text-slate-500 whitespace-nowrap">
                          {log.data ? new Date(log.data).toLocaleString('pt-BR') : '-'}
                        </td>
                        <td className="p-2.5 font-medium text-slate-800">
                          {log.usuario || 'Sistema'}
                        </td>
                        <td className="p-2.5 font-mono text-teal-800 font-medium">{log.campo}</td>
                        <td className="p-2.5 text-slate-500 max-w-xs truncate">
                          {log.valor_antigo || '(vazio)'}
                        </td>
                        <td className="p-2.5 font-semibold text-slate-800 max-w-xs truncate">
                          {log.valor_novo || '(vazio)'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
      {/* Baixa manual de mensalidade na ficha (mesmo modal da tela /mensalidades;
          inclui "Dinheiro (Espécie)" e regra FIFO; sem conciliação Asaas) */}
      <RegistrarPagamentoManualModal
        open={manualPayOpen}
        onOpenChange={setManualPayOpen}
        membersList={member ? [member] : []}
        preSelectedMemberId={member?.id}
        preSelectedPayment={paymentForManual}
        onSuccess={async () => {
          setPaymentForManual(null)
          if (id) {
            const fresh = await getMemberPayments(id).catch(() => [])
            setPayments(fresh)
          }
        }}
      />
      {/* Modal de estorno de mensalidade paga (motivo obrigatório) */}
      <EstornarPagamentoModal
        open={!!estornoPayment}
        onOpenChange={(open) => {
          if (!open) setEstornoPayment(null)
        }}
        payment={estornoPayment}
        onSuccess={async () => {
          if (id) {
            const fresh = await getMemberPayments(id).catch(() => [])
            setPayments(fresh)
          }
        }}
      />
      {/* Modal de desfazer estorno (admin/analista; restaura snapshot do estorno) */}
      <DesfazerEstornoModal
        payment={desfazerEstornoPayment}
        usuarioNome={user?.nome_completo?.trim() || user?.name?.trim() || user?.email || 'usuário'}
        open={!!desfazerEstornoPayment}
        onClose={() => setDesfazerEstornoPayment(null)}
        onSucesso={async () => {
          setDesfazerEstornoPayment(null)
          if (id) {
            const fresh = await getMemberPayments(id).catch(() => [])
            setPayments(fresh)
          }
        }}
      />
      {/* Modal Editar */}
      <MemberModal
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        memberToEdit={member}
        onSuccess={fetchAllDetails}
      />
      {/* Modal Detalhes do Dependente (somente consulta, sem edição direta) */}
      <DependentDetailModal
        open={dependentDetailOpen}
        onOpenChange={setDependentDetailOpen}
        dependent={selectedDependent}
      />
      {/* Modal Prévia do Documento */}
      <DocumentPreviewModal
        open={previewDocModalOpen}
        onOpenChange={setPreviewDocModalOpen}
        document={selectedDocument}
        onEdit={(doc) => {
          setSelectedDocument(doc)
          setDocUploadModalOpen(true)
        }}
      />
      {/* Modal de Upload de Documento (Individual / Múltiplo / Edição) */}
      <DocumentUploadModal
        open={docUploadModalOpen}
        onOpenChange={setDocUploadModalOpen}
        member={member}
        documentToEdit={selectedDocument}
        onSuccess={reloadDocuments}
      />
      {/* Modal de Importação em Lote de Documentos */}
      <DocumentBatchImportModal
        open={docBatchModalOpen}
        onOpenChange={setDocBatchModalOpen}
        onSuccess={reloadDocuments}
      />
      {/* Modal de Exclusão em Etapas com Verificações Automáticas */}
      <MemberExclusaoEtapasModal
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpenOpen}
        member={member}
        operadorNome={user?.nome_completo || user?.name || user?.email || 'Operador'}
        onSuccess={() => {
          navigate('/excluidos')
        }}
      />
      {/* Confirmação de exclusão de documento */}{' '}
      <AlertDialog open={!!deleteDocId} onOpenChange={(open) => !open && setDeleteDocId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D]">
              Excluir Documento Digitalizado
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover este documento permanentemente do associado? O arquivo
              físico será apagado. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteDocument}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Sim, Excluir Documento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Confirmação de exclusão de dependente */}
      <AlertDialog open={!!deleteDepId} onOpenChange={(open) => !open && setDeleteDepId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D]">Excluir Dependente</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover este dependente/beneficiário do associado? Esta ação
              não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteDependent}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Sim, Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Diálogo de Reversão de Exclusão */}
      <AlertDialog open={revertDialogOpen} onOpenChange={setRevertDialogOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-[#2E9E6B]" />
              Confirmar Reversão de Exclusão
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 text-xs">
              Você está prestes a restabelecer o cadastro de <strong>{member.nome}</strong> no
              quadro de associados ativos da SACCAMPEC.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {excluidoRecord && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2 text-slate-600">
                <div>
                  <span className="text-slate-400 block text-[11px]">CPF:</span>
                  <span className="font-mono font-medium">{excluidoRecord.cpf || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Controle:</span>
                  <span className="font-mono font-medium">{excluidoRecord.controle || '-'}</span>
                </div>
                <div className="col-span-2 border-t border-slate-200 pt-1.5">
                  <span className="text-rose-700 block text-[11px] font-semibold">
                    Motivo da Exclusão Original:
                  </span>
                  <span className="font-medium text-slate-800">{motivoExclusaoFormatado}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Data da Exclusão:</span>
                  <span className="font-medium text-slate-800">{dataExclusaoFormatada || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Operador Original:</span>
                  <span className="font-medium text-slate-800">{operadorExclusao}</span>
                </div>
              </div>
            </div>
          )}

          <div className="text-xs text-slate-500 bg-amber-50 border border-amber-200 p-2.5 rounded-lg flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Ao confirmar, o associado voltará imediatamente a figurar no Quadro Geral de
              Associados ativos, preservando todo o histórico de mensalidades e documentos.
            </span>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={reverting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleConfirmReversao()
              }}
              disabled={reverting}
              className="bg-[#2E9E6B] text-white hover:bg-[#258257]"
            >
              {reverting ? 'Revertendo...' : 'Confirmar Reversão'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

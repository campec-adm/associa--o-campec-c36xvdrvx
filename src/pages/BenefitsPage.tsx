import React, { useState, useEffect, useCallback } from 'react'
import {
  Gift,
  Plus,
  ShieldCheck,
  HeartHandshake,
  Percent,
  CheckCircle2,
  XCircle,
  Users,
  Edit2,
  Trash2,
  UserPlus,
  Unlink,
  FileCheck,
  Search,
  Check,
  X,
  FileText,
  Clock,
  Printer,
  Archive,
  Loader2,
  ExternalLink,
  Baby,
  Cross,
  Eye,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { printDedicatedHtml } from '@/lib/printHelper'
import { useAuth } from '@/contexts/AuthContext'
import {
  getBenefits,
  createBenefit,
  updateBenefit,
  deleteBenefit,
  getBenefitMembers,
  linkMemberBenefit,
  unlinkMemberBenefit,
} from '@/services/benefits'
import {
  getBenefitRequests,
  approveBenefitRequest,
  rejectBenefitRequest,
  getBenefitRequestFileUrl,
  BENEFIT_TYPE_LABELS,
  SACCAMPEC_INFO,
} from '@/services/benefitRequests'
import { getAllMembersSimple } from '@/services/members'
import {
  Benefit,
  MemberBenefit,
  Member,
  BenefitRequest,
  BenefitRequestTipo,
  BenefitRequestStatus,
  IcatuFormsData,
} from '@/types/association'
import { printIcatuDedicatedForms } from '@/lib/icatuPrintHelper'
import { sendIcatuEmail } from '@/services/benefitRequests'

export default function BenefitsPage() {
  const { toast } = useToast()

  const [benefits, setBenefits] = useState<Benefit[]>([])
  const [loading, setLoading] = useState(true)

  // Modais
  const [benefitModalOpen, setBenefitModalOpen] = useState(false)
  const [editingBenefit, setEditingBenefit] = useState<Benefit | null>(null)
  const [formData, setFormData] = useState<Partial<Benefit>>({
    nome: '',
    descricao: '',
    icone: 'ShieldCheck',
    situacao: 'ativo',
  })

  // Modal de Associados Contemplados
  const [membersModalOpen, setMembersModalOpen] = useState(false)
  const [activeBenefit, setActiveBenefit] = useState<Benefit | null>(null)
  const [benefitMembers, setBenefitMembers] = useState<MemberBenefit[]>([])
  const [allMembers, setAllMembers] = useState<Member[]>([])
  const [selectedMemberToLink, setSelectedMemberToLink] = useState('')

  // Gestão de Requerimentos de Benefícios (Funeral Cônjuge, Natalidade, Solidariedade)
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState<'catalogo' | 'solicitacoes'>('solicitacoes')
  const [requests, setRequests] = useState<BenefitRequest[]>([])
  const [requestsLoading, setRequestsLoading] = useState(false)
  const [requestFilterStatus, setRequestFilterStatus] = useState<BenefitRequestStatus | 'todos'>(
    'todos',
  )
  const [requestFilterTipo, setRequestFilterTipo] = useState<BenefitRequestTipo | 'todos'>('todos')
  const [requestSearch, setRequestSearch] = useState('')

  // Modal de Detalhe e Decisão do Requerimento
  const [selectedRequest, setSelectedRequest] = useState<BenefitRequest | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [motivoRejeicao, setMotivoRejeicao] = useState('')
  const [actionLoading, setActionLoading] = useState(false)

  const fetchBenefitsList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getBenefits()
      setBenefits(res)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar benefícios',
        description: 'Não foi possível buscar a lista.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  const fetchRequestsList = useCallback(async () => {
    try {
      setRequestsLoading(true)
      const res = await getBenefitRequests({
        status: requestFilterStatus,
        tipo: requestFilterTipo,
        search: requestSearch,
        perPage: 50,
      })
      setRequests(res.items)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar requerimentos',
        description: 'Não foi possível buscar as solicitações.',
        variant: 'destructive',
      })
    } finally {
      setRequestsLoading(false)
    }
  }, [requestFilterStatus, requestFilterTipo, requestSearch, toast])

  useEffect(() => {
    fetchBenefitsList()
    getAllMembersSimple().then(setAllMembers).catch(console.error)
  }, [fetchBenefitsList])

  useEffect(() => {
    fetchRequestsList()
  }, [fetchRequestsList])

  // Aprovação com arquivamento automático na pasta de documentos
  const handleApprove = async (req: BenefitRequest) => {
    if (
      !confirm(
        `Confirma a APROVAÇÃO do requerimento de ${BENEFIT_TYPE_LABELS[req.tipo].nomeCurto} para ${req.member_nome}?\n\nOs documentos anexados serão automaticamente arquivados na pasta de Documentos do Associado.`,
      )
    ) {
      return
    }

    setActionLoading(true)
    try {
      const res = await approveBenefitRequest(req, user?.name || user?.email || 'Operador')
      toast({
        title: 'Requerimento Aprovado!',
        description: `Benefício concedido com sucesso. ${res.archivedDocsCount} documento(s) arquivado(s) na pasta do associado.`,
      })
      setDetailModalOpen(false)
      fetchRequestsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao aprovar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  // Rejeição de solicitação
  const handleReject = async (req: BenefitRequest) => {
    if (!motivoRejeicao.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Informe o motivo da rejeição da solicitação.',
        variant: 'destructive',
      })
      return
    }

    setActionLoading(true)
    try {
      await rejectBenefitRequest(
        req.id,
        motivoRejeicao.trim(),
        user?.name || user?.email || 'Operador',
      )
      toast({
        title: 'Requerimento Rejeitado',
        description: 'A solicitação foi marcada como rejeitada.',
      })
      setRejecting(false)
      setMotivoRejeicao('')
      setDetailModalOpen(false)
      fetchRequestsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao rejeitar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  // Impressão oficial do Requerimento Selecionado
  const handlePrintRequest = async (req: BenefitRequest) => {
    try {
      if (req.tipo === 'funeral_titular') {
        await printIcatuDedicatedForms(req)
        return
      }

      const meta = BENEFIT_TYPE_LABELS[req.tipo]
      const dataEmissao = new Date(req.created).toLocaleString('pt-BR')
      const dataFatoFormatada = req.data_fato
        ? new Date(req.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
        : '—'
      const dataAdesaoFormatada = req.member_adesao
        ? new Date(req.member_adesao + 'T00:00:00').toLocaleDateString('pt-BR')
        : 'Não informada'

      let dadosEspecificosHtml = ''
      if (req.tipo === 'funeral_conjuge') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Cônjuge Falecido</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome do Cônjuge:</span>
                <span class="data-value">${req.nome_conjuge || '—'}</span>
              </div>
              <div>
                <span class="data-label">CPF do Cônjuge:</span>
                <span class="data-value mono">${req.cpf_conjuge ? formatCpf(req.cpf_conjuge) : '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Falecimento:</span>
                <span class="data-value">${req.data_falecimento ? new Date(req.data_falecimento + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (req.tipo === 'natalidade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Recém-Nascido</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome da Criança:</span>
                <span class="data-value">${req.nome_filho || '—'}</span>
              </div>
              <div>
                <span class="data-label">Nome da Mãe:</span>
                <span class="data-value">${req.nome_mae || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Nascimento:</span>
                <span class="data-value">${req.data_nascimento_filho ? new Date(req.data_nascimento_filho + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (req.tipo === 'solidariedade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Detalhes da Ocorrência</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Tipo de Ocorrência:</span>
                <span class="data-value">${req.tipo_ocorrencia || '—'}</span>
              </div>
              <div>
                <span class="data-label">Número do Boletim (B.O.):</span>
                <span class="data-value mono">${req.numero_boletim || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data do Fato:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Descrição:</span>
                <span class="data-value" style="font-weight: normal;">${req.descricao_fato || '—'}</span>
              </div>
            </div>
          </div>
        `
      }

      const html = `
        <div class="print-container">
          <div class="inst-header">
            <div class="inst-header-left">
              <img src="${SACCAMPEC_INFO.logoUrl}" alt="Logo SACCAMPEC" class="inst-logo" />
              <div class="inst-titles">
                <h1>${SACCAMPEC_INFO.nome}</h1>
                <p>CNPJ: ${SACCAMPEC_INFO.cnpj} &bull; ${SACCAMPEC_INFO.endereco} &bull; ${SACCAMPEC_INFO.cidadeUf}</p>
                <h2>${meta.tituloOficial}</h2>
              </div>
            </div>
            <div class="inst-meta">
              <div>Protocolo: <strong class="font-mono">${req.id}</strong></div>
              <div>Status: <strong>${req.status.toUpperCase()}</strong></div>
              <div>Emissão: <strong>${dataEmissao}</strong></div>
            </div>
          </div>

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">1. Dados Pessoais do Titular Solicitante</h3>
              <span class="badge-pill badge-pill-success">${getCategoriaLabel(req.member_categoria, true)}</span>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome Completo:</span>
                <span class="data-value">${req.member_nome}</span>
              </div>
              <div>
                <span class="data-label">CPF:</span>
                <span class="data-value mono">${formatCpf(req.member_cpf)}</span>
              </div>
              <div>
                <span class="data-label">Data de Adesão:</span>
                <span class="data-value">${dataAdesaoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Telefone:</span>
                <span class="data-value">${req.member_telefone || '—'}</span>
              </div>
              <div>
                <span class="data-label">E-mail:</span>
                <span class="data-value">${req.member_email || '—'}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Endereço:</span>
                <span class="data-value">${req.member_endereco || 'Não informado'}</span>
              </div>
            </div>
          </div>

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Banco:</span>
                <span class="data-value">${req.banco || 'Não informado'}</span>
              </div>
              <div>
                <span class="data-label">Agência:</span>
                <span class="data-value">${req.agencia || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Conta:</span>
                <span class="data-value">${req.conta ? `${req.conta}${req.dgconta ? `-${req.dgconta}` : ''}` : 'Não informada'}</span>
              </div>
              <div class="col-span-2">
                <span class="data-label">Chave PIX (${(req.tipo_chave_pix || 'PIX').toUpperCase()}):</span>
                <span class="data-value mono">${req.chave_pix || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Valor Solicitado:</span>
                <span class="data-value">${req.valor_solicitado ? `R$ ${req.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Tabela Oficial'}</span>
              </div>
            </div>
          </div>

          ${dadosEspecificosHtml}

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">4. Auditoria de Prazos Estatutários</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Data do Fato Gerador:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Carência (180 dias):</span>
                <span class="data-value">${req.carencia_valida ? `✓ Cumprida (${req.carencia_dias_cumpridos} dias)` : `✗ Não cumprida (${req.carencia_dias_cumpridos} dias)`}</span>
              </div>
              <div>
                <span class="data-label">Prescrição (${meta.prazoPrescricaoDesc}):</span>
                <span class="data-value">${req.prescricao_valida ? `✓ Regular (${req.prescricao_dias_decorridos} dias decorridos)` : `✗ Prescrito (${req.prescricao_dias_decorridos} dias)`}</span>
              </div>
            </div>
          </div>

          <div class="signatures-block">
            <div class="signatures-grid">
              <div>
                <div class="signature-line">${req.member_nome}</div>
                <div class="signature-role">Assinatura do Associado Solicitante</div>
              </div>
              <div>
                <div class="signature-line">${req.decidido_por || 'Diretoria SACCAMPEC'}</div>
                <div class="signature-role">Parecer / Homologação Oficial</div>
              </div>
            </div>
            <div class="doc-footer-note">
              Requerimento Oficial SACCAMPEC &bull; Protocolo ${req.id} &bull; Impresso em ${new Date().toLocaleString('pt-BR')}
            </div>
          </div>
        </div>
      `

      await printDedicatedHtml(html, {
        title: `Requerimento_${req.tipo}_${req.member_nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: true,
        pageMargins: '6mm 10mm',
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao imprimir',
        description: 'Não foi possível disparar a impressão.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenCreate = () => {
    setEditingBenefit(null)
    setFormData({
      nome: '',
      descricao: '',
      icone: 'ShieldCheck',
      situacao: 'ativo',
    })
    setBenefitModalOpen(true)
  }

  const handleOpenEdit = (b: Benefit) => {
    setEditingBenefit(b)
    setFormData({
      nome: b.nome,
      descricao: b.descricao,
      icone: b.icone || 'ShieldCheck',
      situacao: b.situacao,
    })
    setBenefitModalOpen(true)
  }

  const handleSaveBenefit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.nome?.trim()) {
      toast({ title: 'Atenção', description: 'O nome é obrigatório.', variant: 'destructive' })
      return
    }

    try {
      if (editingBenefit) {
        await updateBenefit(editingBenefit.id, formData)
        toast({ title: 'Sucesso', description: 'Benefício atualizado com sucesso!' })
      } else {
        await createBenefit(formData)
        toast({ title: 'Sucesso', description: 'Benefício criado com sucesso!' })
      }
      setBenefitModalOpen(false)
      fetchBenefitsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    }
  }

  const handleDeleteBenefit = async (id: string) => {
    if (!confirm('Deseja realmente excluir este benefício?')) return
    try {
      await deleteBenefit(id)
      toast({ title: 'Sucesso', description: 'Benefício removido.' })
      fetchBenefitsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenMembers = async (b: Benefit) => {
    setActiveBenefit(b)
    setMembersModalOpen(true)
    try {
      const res = await getBenefitMembers(b.id)
      setBenefitMembers(res)
    } catch (err) {
      console.error(err)
    }
  }

  const handleLinkMember = async () => {
    if (!activeBenefit || !selectedMemberToLink) return
    try {
      await linkMemberBenefit(selectedMemberToLink, activeBenefit.id)
      toast({ title: 'Associado vinculado!', description: 'Benefício concedido com sucesso.' })
      setSelectedMemberToLink('')
      const res = await getBenefitMembers(activeBenefit.id)
      setBenefitMembers(res)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao vincular',
        description: err instanceof Error ? err.message : 'Falha ao vincular.',
        variant: 'destructive',
      })
    }
  }

  const handleUnlink = async (mbId: string) => {
    try {
      await unlinkMemberBenefit(mbId)
      toast({ title: 'Vínculo removido' })
      if (activeBenefit) {
        const res = await getBenefitMembers(activeBenefit.id)
        setBenefitMembers(res)
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro ao desvincular',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const renderIcon = (name?: string) => {
    if (name === 'HeartHandshake') return <HeartHandshake className="h-6 w-6 text-[#2E9E6B]" />
    if (name === 'Percent') return <Percent className="h-6 w-6 text-[#E07B39]" />
    return <ShieldCheck className="h-6 w-6 text-[#0F3A4D]" />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Gift className="h-7 w-7 text-[#2E9E6B]" />
            Catálogo de Benefícios & Convênios
          </h2>
          <p className="text-sm text-slate-500">
            Gerencie planos de saúde, seguro de vida, parcerias e vincule associados contemplados.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Novo Benefício
        </Button>
      </div>

      {/* Navegação por Abas: 1. Requerimentos de Benefícios (Novos) | 2. Catálogo de Benefícios & Convênios */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as 'catalogo' | 'solicitacoes')}
        className="w-full space-y-4"
      >
        <TabsList className="bg-slate-100 p-1">
          <TabsTrigger value="solicitacoes" className="text-xs font-semibold gap-2">
            <FileCheck className="h-4 w-4 text-teal-700" />
            Requerimentos de Benefícios
            {requests.filter((r) => r.status === 'pendente').length > 0 && (
              <Badge className="bg-amber-500 text-white text-[10px] px-1.5 py-0 h-4">
                {requests.filter((r) => r.status === 'pendente').length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="catalogo" className="text-xs font-semibold gap-2">
            <Gift className="h-4 w-4 text-teal-700" />
            Catálogo & Convênios ({benefits.length})
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: REQUERIMENTOS DE BENEFÍCIOS */}
        <TabsContent value="solicitacoes" className="space-y-4">
          {/* Barra de Filtros */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Buscar associado, CPF ou motivo..."
                  value={requestSearch}
                  onChange={(e) => setRequestSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <Select
                value={requestFilterStatus}
                onValueChange={(val: BenefitRequestStatus | 'todos') => setRequestFilterStatus(val)}
              >
                <SelectTrigger className="w-36 h-9 text-xs">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os Status</SelectItem>
                  <SelectItem value="pendente">Pendente</SelectItem>
                  <SelectItem value="aprovada">Aprovada</SelectItem>
                  <SelectItem value="rejeitada">Rejeitada</SelectItem>
                  <SelectItem value="registrado_falecimento">Falecimento Registrado (Exclusão Pendente)</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={requestFilterTipo}
                onValueChange={(val: BenefitRequestTipo | 'todos') => setRequestFilterTipo(val)}
              >
                <SelectTrigger className="w-48 h-9 text-xs">
                  <SelectValue placeholder="Tipo de Auxílio" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os Auxílios</SelectItem>
                  <SelectItem value="funeral_titular">Funeral do Titular (Icatu)</SelectItem>
                  <SelectItem value="funeral_conjuge">Funeral do Cônjuge</SelectItem>
                  <SelectItem value="natalidade">Natalidade</SelectItem>
                  <SelectItem value="solidariedade">Solidariedade</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={fetchRequestsList}
              disabled={requestsLoading}
              className="text-xs h-9 gap-1.5"
            >
              {requestsLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              <span>Atualizar</span>
            </Button>
          </div>

          {/* Listagem de Requerimentos */}
          {requestsLoading ? (
            <div className="p-12 text-center text-slate-500">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-teal-700 mb-2" />
              Carregando requerimentos de benefícios...
            </div>
          ) : requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-12 text-center text-slate-500">
              <FileCheck className="mx-auto h-10 w-10 text-slate-400 mb-2" />
              <p className="font-bold text-slate-700 text-sm">
                Nenhum requerimento de benefício encontrado.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Solicitações enviadas pela Área do Associado aparecerão nesta fila de análise.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-3 px-4">Benefício</th>
                      <th className="py-3 px-4">Associado Solicitante</th>
                      <th className="py-3 px-4">Data do Fato</th>
                      <th className="py-3 px-4">Prazos</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Enviado em</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {requests.map((req) => {
                      const meta = BENEFIT_TYPE_LABELS[req.tipo]
                      return (
                        <tr key={req.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              {req.tipo === 'funeral_titular' && (
                                <Cross className="h-4 w-4 text-[#0F3A4D]" />
                              )}
                              {req.tipo === 'funeral_conjuge' && (
                                <Cross className="h-4 w-4 text-teal-800" />
                              )}
                              {req.tipo === 'natalidade' && (
                                <Baby className="h-4 w-4 text-pink-600" />
                              )}
                              {req.tipo === 'solidariedade' && (
                                <HeartHandshake className="h-4 w-4 text-emerald-700" />
                              )}
                              <div>
                                <span className="font-bold text-slate-900 block">
                                  {meta.nomeCurto}
                                </span>
                                <span className="text-[10px] text-slate-500 font-mono">
                                  ID: {req.id}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div>
                              <span className="font-semibold text-slate-900 block">
                                {req.member_nome}
                              </span>
                              <span className="text-[11px] text-slate-500 font-mono">
                                CPF: {formatCpf(req.member_cpf)}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-800 font-medium">
                            {req.data_fato
                              ? new Date(req.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
                              : '—'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="space-y-0.5 text-[10px]">
                              <span
                                className={`inline-block font-semibold ${req.carencia_valida ? 'text-emerald-700' : 'text-red-600'}`}
                              >
                                Carência 180d: {req.carencia_valida ? 'OK' : 'Violada'}
                              </span>
                              <br />
                              <span
                                className={`inline-block font-semibold ${req.prescricao_valida ? 'text-emerald-700' : 'text-red-600'}`}
                              >
                                Prescrição: {req.prescricao_valida ? 'OK' : 'Violada'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <Badge
                              className={
                                req.status === 'pendente'
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : req.status === 'aprovada'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : req.status === 'registrado_falecimento'
                                      ? 'bg-blue-100 text-blue-900 border-blue-300'
                                      : 'bg-red-100 text-red-800 border-red-300'
                              }
                            >
                              {req.status === 'pendente'
                                ? 'Pendente'
                                : req.status === 'aprovada'
                                  ? 'Aprovada'
                                  : req.status === 'registrado_falecimento'
                                    ? 'Registrado — Exclusão pendente'
                                    : 'Rejeitada'}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-slate-500 text-[11px]">
                            {new Date(req.created).toLocaleString('pt-BR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSelectedRequest(req)
                                  setRejecting(false)
                                  setDetailModalOpen(true)
                                }}
                                className="h-7 text-xs gap-1 border-slate-300"
                              >
                                <Eye className="h-3.5 w-3.5 text-teal-800" />
                                <span>Ver Detalhes</span>
                              </Button>

                              <Button
                                size="icon"
                                variant="ghost"
                                title="Imprimir Requerimento Oficial"
                                onClick={() => handlePrintRequest(req)}
                                className="h-7 w-7 text-slate-600 hover:bg-slate-100"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ABA 2: CATÁLOGO DE BENEFÍCIOS */}
        <TabsContent value="catalogo">
          {loading ? (
            <div className="p-12 text-center text-slate-500">Carregando benefícios...</div>
          ) : benefits.length === 0 ? (
            <div className="p-12 text-center text-slate-500">Nenhum benefício cadastrado.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {benefits.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 border border-teal-100">
                        {renderIcon(b.icone)}
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          b.situacao === 'ativo'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-100 text-slate-500'
                        }
                      >
                        {b.situacao === 'ativo' ? 'Ativo' : 'Inativo'}
                      </Badge>
                    </div>

                    <h3 className="text-base font-bold text-[#1A2B3C] mb-1">{b.nome}</h3>
                    <p className="text-xs text-slate-500 line-clamp-3">
                      {b.descricao || 'Sem descrição cadastrada.'}
                    </p>
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenMembers(b)}
                      className="h-8 text-xs gap-1.5 text-teal-900 border-teal-200 hover:bg-teal-50"
                    >
                      <Users className="h-3.5 w-3.5 text-[#2E9E6B]" />
                      Associados Contemplados
                    </Button>

                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleOpenEdit(b)}
                        className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDeleteBenefit(b.id)}
                        className="h-8 w-8 text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Modal Criar / Editar Benefício */}
      <Dialog open={benefitModalOpen} onOpenChange={setBenefitModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              {editingBenefit ? 'Editar Benefício' : 'Novo Benefício'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveBenefit} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Nome do Benefício *</label>
              <Input
                required
                value={formData.nome || ''}
                onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                placeholder="Ex: Convênio Farmácia"
                className="h-9"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Descrição</label>
              <Textarea
                rows={3}
                value={formData.descricao || ''}
                onChange={(e) => setFormData({ ...formData, descricao: e.target.value })}
                placeholder="Detalhes da cobertura ou desconto..."
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Ícone</label>
                <Select
                  value={formData.icone || 'ShieldCheck'}
                  onValueChange={(val) => setFormData({ ...formData, icone: val })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ShieldCheck">Escudo / Seguro</SelectItem>
                    <SelectItem value="HeartHandshake">Saúde / Apoio</SelectItem>
                    <SelectItem value="Percent">Descontos / Convênio</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Situação</label>
                <Select
                  value={formData.situacao || 'ativo'}
                  onValueChange={(val: 'ativo' | 'inativo') =>
                    setFormData({ ...formData, situacao: val })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ativo">Ativo</SelectItem>
                    <SelectItem value="inativo">Inativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setBenefitModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]">
                Salvar Benefício
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Associados Contemplados (N:N) */}
      <Dialog open={membersModalOpen} onOpenChange={setMembersModalOpen}>
        <DialogContent className="max-w-[650px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Users className="h-5 w-5 text-[#2E9E6B]" />
              Associados Vinculados: {activeBenefit?.nome}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Vincular Novo */}
            <div className="flex items-center gap-2 rounded-lg bg-teal-50/60 p-3 border border-teal-200">
              <Select value={selectedMemberToLink} onValueChange={setSelectedMemberToLink}>
                <SelectTrigger className="h-9 bg-white flex-1 text-xs">
                  <SelectValue placeholder="Selecione um associado para incluir..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {allMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.nome} (CPF: {m.cpf || '-'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={handleLinkMember}
                disabled={!selectedMemberToLink}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1 h-9 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" /> Vincular
              </Button>
            </div>

            {/* Lista dos já vinculados */}
            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {benefitMembers.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  Nenhum associado vinculado a este benefício até o momento.
                </div>
              ) : (
                benefitMembers.map((mb) => (
                  <div
                    key={mb.id}
                    className="p-3 flex items-center justify-between hover:bg-slate-50"
                  >
                    <div>
                      <div className="font-bold text-[#1A2B3C]">
                        {mb.expand?.member?.nome || 'Associado'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        CPF: {mb.expand?.member?.cpf || '-'} &bull; Início:{' '}
                        {mb.data_inicio
                          ? new Date(mb.data_inicio).toLocaleDateString('pt-BR')
                          : '-'}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleUnlink(mb.id)}
                      className="text-red-500 hover:bg-red-50 h-8 gap-1 text-xs"
                    >
                      <Unlink className="h-3.5 w-3.5" /> Desvincular
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setMembersModalOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Detalhes e Decisão do Requerimento */}
      {selectedRequest && (
        <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <DialogHeader className="border-b border-slate-200 pb-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-800 text-white">
                    <FileCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold text-slate-900">
                        {BENEFIT_TYPE_LABELS[selectedRequest.tipo].tituloOficial}
                      </DialogTitle>
                      <Badge
                        className={
                          selectedRequest.status === 'pendente'
                            ? 'bg-amber-100 text-amber-800'
                            : selectedRequest.status === 'aprovada'
                              ? 'bg-emerald-100 text-emerald-800'
                              : selectedRequest.status === 'registrado_falecimento'
                                ? 'bg-blue-100 text-blue-900 border-blue-300'
                                : 'bg-red-100 text-red-800'
                        }
                      >
                        {selectedRequest.status === 'registrado_falecimento'
                          ? 'REGISTRADO — EXCLUSÃO DO QUADRO PENDENTE'
                          : selectedRequest.status.toUpperCase()}
                      </Badge>
                    </div>
                    <DialogDescription className="text-xs text-slate-500">
                      Protocolo: <span className="font-mono">{selectedRequest.id}</span> &bull;
                      Enviado por {selectedRequest.solicitado_por || 'Sistema'} em{' '}
                      {new Date(selectedRequest.created).toLocaleString('pt-BR')}
                    </DialogDescription>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handlePrintRequest(selectedRequest)}
                  className="gap-1.5 text-xs"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir</span>
                </Button>
              </div>
            </DialogHeader>

            <div className="space-y-4 py-3 text-xs">
              {/* Bloco 1: Associado */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  1. Dados Pessoais do Associado Titular
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500 block">Nome:</span>
                    <strong className="text-slate-900">{selectedRequest.member_nome}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">CPF:</span>
                    <strong className="font-mono text-slate-900">
                      {formatCpf(selectedRequest.member_cpf)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Data de Adesão:</span>
                    <span>
                      {selectedRequest.member_adesao
                        ? new Date(selectedRequest.member_adesao + 'T00:00:00').toLocaleDateString(
                            'pt-BR',
                          )
                        : 'Não informada'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Telefone:</span>
                    <span>{selectedRequest.member_telefone || '—'}</span>
                  </div>
                </div>
              </div>

                  {selectedRequest.doc_solicitante && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_solicitante,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_obito && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_obito,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_casamento_uniao,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_nascimento,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_boletim_ocorrencia,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
=======
              {/* Bloco 4: Documentos Anexados com Link de Abertura */}
              {selectedRequest.tipo === 'funeral_titular' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos e Formulários
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Nenhum documento é arquivado no sistema para o Funeral do Titular. O solicitante baixa os formulários pré-preenchidos e encaminha diretamente à corretora.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedRequest.doc_solicitante && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_solicitante,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_obito && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_obito,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Óbito</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_casamento_uniao && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_casamento_uniao,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Casamento / União Estável</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_nascimento && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_nascimento,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Nascimento</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
              {/* Bloco 4: Documentos Anexados com Link de Abertura */}
              {selectedRequest.tipo === 'funeral_titular' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos e Formulários
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Nenhum documento é arquivado no sistema para o Funeral do Titular. O solicitante baixa os formulários pré-preenchidos e encaminha diretamente à corretora.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedRequest.doc_solicitante && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_solicitante,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_obito && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_obito,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Óbito</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_casamento_uniao && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_casamento_uniao,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Casamento / União Estável</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_nascimento && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_nascimento,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Nascimento</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
                  {selectedRequest.doc_solicitante && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_solicitante,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_obito && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_obito,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_casamento_uniao,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_nascimento,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_boletim_ocorrencia,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
=======
              {/* Bloco 4: Documentos Anexados com Link de Abertura */}
              {selectedRequest.tipo === 'funeral_titular' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos e Formulários
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Nenhum documento é arquivado no sistema para o Funeral do Titular. O solicitante baixa os formulários pré-preenchidos e encaminha diretamente à corretora.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedRequest.doc_solicitante && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_solicitante,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_obito && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_obito,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Óbito</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_casamento_uniao && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_casamento_uniao,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Casamento / União Estável</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_nascimento && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_nascimento,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Nascimento</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
              {/* Bloco 4: Documentos Anexados com Link de Abertura */}
              {selectedRequest.tipo === 'funeral_titular' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos e Formulários
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Nenhum documento é arquivado no sistema para o Funeral do Titular. O solicitante baixa os formulários pré-preenchidos e encaminha diretamente à corretora.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedRequest.doc_solicitante && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_solicitante,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_obito && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_obito,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Óbito</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_casamento_uniao && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_casamento_uniao,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Casamento / União Estável</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_nascimento && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_nascimento,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Nascimento</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
                  {selectedRequest.doc_solicitante && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_solicitante,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_obito && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_obito,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_casamento_uniao,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_nascimento,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_boletim_ocorrencia,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
=======
                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
              {/* Bloco 4: Documentos Anexados com Link de Abertura */}
              {selectedRequest.tipo === 'funeral_titular' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos e Formulários
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Nenhum documento é arquivado no sistema para o Funeral do Titular. O solicitante baixa os formulários pré-preenchidos e encaminha diretamente à corretora.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Archive className="h-4 w-4 text-teal-700" />
                    4. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedRequest.doc_solicitante && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_solicitante,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_obito && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_obito,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Óbito</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_casamento_uniao && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_casamento_uniao,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Casamento / União Estável</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_nascimento && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_nascimento,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Certidão de Nascimento</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}

                    {selectedRequest.doc_boletim_ocorrencia && (
                      <a
                        href={getBenefitRequestFileUrl(
                          selectedRequest,
                          selectedRequest.doc_boletim_ocorrencia,
                          true,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                      >
                        <span className="truncate">Boletim de Ocorrência</span>
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              )}
=======
                  {selectedRequest.doc_solicitante && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_solicitante,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_obito && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_obito,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_casamento_uniao,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_nascimento,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_boletim_ocorrencia,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}
                </div>
              </div>

              {/* Decisão / Motivo se rejeitada */}
              {selectedRequest.motivo_decisao && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
                  <p className="font-bold">Motivo da Decisão / Rejeição:</p>
                  <p className="mt-1">{selectedRequest.motivo_decisao}</p>
                  <p className="text-[10px] text-red-700 mt-1">
                    Decidido por: {selectedRequest.decidido_por} em{' '}
                    {selectedRequest.data_decisao
                      ? new Date(selectedRequest.data_decisao).toLocaleString('pt-BR')
                      : '—'}
                  </p>
                </div>
              )}

              {/* Caixa de Justificativa de Rejeição */}
              {rejecting && (
                <div className="rounded-lg border border-red-300 bg-red-50/50 p-3 space-y-2">
                  <label className="font-bold text-red-900 block">Justificativa da Rejeição:</label>
                  <Textarea
                    rows={2}
                    value={motivoRejeicao}
                    onChange={(e) => setMotivoRejeicao(e.target.value)}
                    placeholder="Informe o motivo formal do indeferimento estatutário..."
                    className="text-xs bg-white"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setRejecting(false)}
                      className="h-8 text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={actionLoading || !motivoRejeicao.trim()}
                      onClick={() => handleReject(selectedRequest)}
                      className="h-8 text-xs"
                    >
                      Confirmar Rejeição
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDetailModalOpen(false)}
                disabled={actionLoading}
              >
                Fechar
              </Button>

              {selectedRequest.status === 'pendente' && !rejecting && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRejecting(true)}
                    disabled={actionLoading}
                    className="text-red-600 border-red-200 hover:bg-red-50 gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    Rejeitar Pedido
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleApprove(selectedRequest)}
                    disabled={actionLoading}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white gap-1"
                  >
                    {actionLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Aprovar e Arquivar Documentos
                  </Button>
                </div>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

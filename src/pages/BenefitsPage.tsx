import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  FileCheck,
  Search,
  Check,
  X,
  Clock,
  Printer,
  Archive,
  Loader2,
  ExternalLink,
  Baby,
  Cross,
  Eye,
  HeartHandshake,
  DollarSign,
  CheckCircle2,
  Upload,
  FileText,
  ShieldCheck,
  AlertCircle,
  ClipboardList,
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
import { useToast } from '@/hooks/use-toast'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { Loader2 as BlobLoader } from 'lucide-react'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { printDedicatedHtml } from '@/lib/printHelper'
import { useAuth } from '@/contexts/AuthContext'
import {
  getBenefitRequests,
  getBenefitRequestById,
  approveBenefitRequest,
  rejectBenefitRequest,
  getBenefitRequestFileUrl,
  BENEFIT_TYPE_LABELS,
  SACCAMPEC_INFO,
} from '@/services/benefitRequests'
import {
  getBenefitPayments,
  registerBenefitPayment,
  getBenefitPaymentFileUrl,
  checkUserDiretoriaRole,
} from '@/services/benefitPayments'
import {
  BenefitRequest,
  BenefitRequestTipo,
  BenefitRequestStatus,
  BenefitTriagemStatus,
  BenefitPayment,
  BenefitPaymentStatus,
} from '@/types/association'
import { BenefitTriagemModal } from '@/components/BenefitTriagemModal'
import { BenefitApprovalModal } from '@/components/BenefitApprovalModal'
import { BalcaoBenefitRequestModal } from '@/components/BalcaoBenefitRequestModal'
import { UserCheck, Store } from 'lucide-react'

export default function BenefitsPage() {
  const { toast } = useToast()
  const { user, perfil } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const reqParam = searchParams.get('req')
  const handledReqRef = useRef<string | null>(null)

  // Controle de abas da tela: 'requerimentos' ou 'pagamentos'
  const currentTab = searchParams.get('aba') === 'pagamentos' ? 'pagamentos' : 'requerimentos'

  const setTab = (tab: 'requerimentos' | 'pagamentos') => {
    if (tab === 'pagamentos') {
      setSearchParams({ aba: 'pagamentos' })
    } else {
      searchParams.delete('aba')
      setSearchParams(searchParams)
    }
  }

  // Permissões: tesoureiro (via cargo em diretoria) e admin têm acesso à fila de pagamentos
  const [diretoriaInfo, setDiretoriaInfo] = useState<{
    isDiretoria: boolean
    isTesoureiro: boolean
    cargo?: string
  }>({ isDiretoria: false, isTesoureiro: false })

  useEffect(() => {
    let active = true
    checkUserDiretoriaRole(user?.member_cpf).then((info) => {
      if (active) setDiretoriaInfo(info)
    })
    return () => {
      active = false
    }
  }, [user?.member_cpf])

  // Admin ou tesoureiro podem ver e operar a fila de pagamento
  const canAccessPayments =
    perfil === 'admin' || diretoriaInfo.isTesoureiro || diretoriaInfo.isDiretoria
  const isTesoureiroOrAdmin = perfil === 'admin' || diretoriaInfo.isTesoureiro

  // ==========================================
  // ESTADOS DA ABA 1: REQUERIMENTOS
  // ==========================================
  const [requests, setRequests] = useState<BenefitRequest[]>([])
  const [requestsLoading, setRequestsLoading] = useState(false)
  const [requestFilterStatus, setRequestFilterStatus] = useState<BenefitRequestStatus | 'todos'>(
    'todos',
  )
  const [requestFilterTriagem, setRequestFilterTriagem] = useState<
    'todos' | 'pendente' | 'aprovada' | 'reprovada'
  >('todos')
  const [requestFilterTipo, setRequestFilterTipo] = useState<
    'todos' | 'funeral_conjuge' | 'natalidade' | 'solidariedade'
  >('todos')
  const [requestSearch, setRequestSearch] = useState('')

  // Permissão de Atendente para triagem (o analista acumula o operacional do atendente)
  const isAtendente = perfil === 'atendente' || perfil === 'analista' || perfil === 'admin'
  // Permissão da Diretoria para 1ª e 2ª Aprovações
  // 0.0.460: o Analista também analisa e aprova benefícios, com os mesmos poderes do diretor.
  const isDiretorOrAdmin = perfil === 'admin' || perfil === 'analista' || diretoriaInfo.isDiretoria

  // Sub-filtro / Fila da tela de requerimentos: 'todos' | 'triagem' | 'aprovacao1' | 'aprovacao2' | 'concluidos'
  const [filaRequerimento, setFilaRequerimento] = useState<
    'todos' | 'triagem' | 'aprovacao1' | 'aprovacao2' | 'concluidos'
  >('todos')

  // Modal de Detalhe e Decisão do Requerimento
  const [selectedRequest, setSelectedRequest] = useState<BenefitRequest | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [triagemModalOpen, setTriagemModalOpen] = useState(false)
  const [triagemTargetRequest, setTriagemTargetRequest] = useState<BenefitRequest | null>(null)

  // Modais de 1ª e 2ª Aprovação da Diretoria
  const [approvalModalOpen, setApprovalModalOpen] = useState(false)
  const [approvalTargetRequest, setApprovalTargetRequest] = useState<BenefitRequest | null>(null)
  const [approvalEtapa, setApprovalEtapa] = useState<'aprovacao1' | 'aprovacao2'>('aprovacao1')

  const [rejecting, setRejecting] = useState(false)
  const [motivoRejeicao, setMotivoRejeicao] = useState('')
  const [actionLoading, setActionLoading] = useState(false)

  // Modal de entrada manual de requerimento no balcão (formulário de papel)
  const [balcaoModalOpen, setBalcaoModalOpen] = useState(false)
  // admin, analista e atendente podem registrar pedidos no balcão
  const canRegisterBalcao = perfil === 'admin' || perfil === 'analista' || perfil === 'atendente'
  // 0.0.460: assinatura do parecer — analista aprova como diretor, mas registra o próprio perfil
  const isAssinaturaDiretoria = perfil === 'admin' || diretoriaInfo.isDiretoria

  const fetchRequestsList = useCallback(async () => {
    try {
      setRequestsLoading(true)
      const res = await getBenefitRequests({
        status: requestFilterStatus,
        tipo: requestFilterTipo === 'todos' ? undefined : (requestFilterTipo as BenefitRequestTipo),
        search: requestSearch,
        perPage: 50,
      })
      const filtered = res.items.filter((item) => item.tipo !== 'funeral_titular')
      setRequests(filtered)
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
    fetchRequestsList()
  }, [fetchRequestsList])

  // Abertura automática de requerimento via parâmetro ?req=<id> da URL (ex: clique no sino)
  useEffect(() => {
    if (!reqParam) return
    if (handledReqRef.current === reqParam) return

    let active = true
    handledReqRef.current = reqParam

    // 1. Tentar encontrar na lista atual de requerimentos
    const foundInList = requests.find((r) => r.id === reqParam)
    if (foundInList) {
      setSelectedRequest(foundInList)
      setDetailModalOpen(true)
      return
    }

    // 2. Se ainda não carregou na lista (ou está com filtros restritivos), buscar direto por ID
    getBenefitRequestById(reqParam)
      .then((req) => {
        if (!active) return
        if (req) {
          setSelectedRequest(req)
          setDetailModalOpen(true)
        }
      })
      .catch((err) => {
        console.warn('Requerimento indicado no parâmetro de URL não encontrado:', reqParam, err)
      })

    return () => {
      active = false
    }
  }, [reqParam, requests])

  const handleCloseDetailModal = (open: boolean) => {
    setDetailModalOpen(open)
    if (!open) {
      setSelectedRequest(null)
      if (searchParams.has('req')) {
        const nextParams = new URLSearchParams(searchParams)
        nextParams.delete('req')
        setSearchParams(nextParams, { replace: true })
      }
    }
  }

  // Contadores de Requerimentos, Triagem e Aprovações da Diretoria
  const totalCount = requests.length
  const pendentesCount = requests.filter((r) => r.status === 'pendente').length
  const aprovadasCount = requests.filter((r) => r.status === 'aprovada').length
  const rejeitadasCount = requests.filter((r) => r.status === 'rejeitada').length

  // Filas do fluxo:
  // 1. Fila de Triagem: pendentes de análise e sem triagem concluída com sucesso
  const filaTriagemCount = requests.filter(
    (r) => r.status === 'pendente' && (!r.triagem_status || r.triagem_status === 'pendente'),
  ).length

  // 2. Fila de 1ª Aprovação: pendentes, com triagem aprovada (ou legados sem triagem expressa), mas sem 1ª aprovação concluída
  const filaAprovacao1Count = requests.filter(
    (r) =>
      r.status === 'pendente' &&
      r.triagem_status === 'aprovada' &&
      (!r.aprovacao1_status || r.aprovacao1_status === 'pendente'),
  ).length

  // 3. Fila de 2ª Aprovação: pendentes, com 1ª aprovação já aprovada, aguardando 2ª aprovação
  const filaAprovacao2Count = requests.filter(
    (r) =>
      r.status === 'pendente' &&
      r.aprovacao1_status === 'aprovada' &&
      (!r.aprovacao2_status || r.aprovacao2_status === 'pendente'),
  ).length

  // Filtragem local com base na fila selecionada e nos selects
  const displayedRequests = useMemo(() => {
    let result = requests

    // Filtro por fila selecionada
    if (filaRequerimento === 'triagem') {
      result = result.filter(
        (r) => r.status === 'pendente' && (!r.triagem_status || r.triagem_status === 'pendente'),
      )
    } else if (filaRequerimento === 'aprovacao1') {
      result = result.filter(
        (r) =>
          r.status === 'pendente' &&
          r.triagem_status === 'aprovada' &&
          (!r.aprovacao1_status || r.aprovacao1_status === 'pendente'),
      )
    } else if (filaRequerimento === 'aprovacao2') {
      result = result.filter(
        (r) =>
          r.status === 'pendente' &&
          r.aprovacao1_status === 'aprovada' &&
          (!r.aprovacao2_status || r.aprovacao2_status === 'pendente'),
      )
    } else if (filaRequerimento === 'concluidos') {
      result = result.filter((r) => r.status === 'aprovada' || r.status === 'rejeitada')
    }

    // Filtro de Triagem secundário
    if (requestFilterTriagem !== 'todos') {
      if (requestFilterTriagem === 'pendente') {
        result = result.filter((r) => !r.triagem_status || r.triagem_status === 'pendente')
      } else {
        result = result.filter((r) => r.triagem_status === requestFilterTriagem)
      }
    }

    return result
  }, [requests, filaRequerimento, requestFilterTriagem])

  // ==========================================
  // ESTADOS DA ABA 2: FILA DE PAGAMENTOS
  // ==========================================
  const [payments, setPayments] = useState<BenefitPayment[]>([])
  const [paymentsLoading, setPaymentsLoading] = useState(false)
  const [paymentFilterStatus, setPaymentFilterStatus] = useState<BenefitPaymentStatus | 'todos'>(
    'aguardando',
  )
  const [paymentSearch, setPaymentSearch] = useState('')

  // Modal de Efetivação de Pagamento
  const [payingPayment, setPayingPayment] = useState<BenefitPayment | null>(null)
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0])
  const [paymentObs, setPaymentObs] = useState('')
  const [paymentReceiptFile, setPaymentReceiptFile] = useState<File | null>(null)
  const [paySubmitting, setPaySubmitting] = useState(false)

  // Modal de Visualização de Detalhes do Pagamento
  const [viewPayment, setViewPayment] = useState<BenefitPayment | null>(null)

  // Ocupado enquanto documento/comprovante é baixado (blob) para abrir em nova aba
  const [attachmentBusyId, setAttachmentBusyId] = useState<string | null>(null)

  // Caminho PRINCIPAL para abrir anexo do backend em nova aba: baixa via fetch
  // autenticado dentro do app e abre via URL de blob local (URL.createObjectURL).
  // NUNCA navegar direto para a URL do backend: o domínio interno é bloqueado pelo
  // navegador na navegação de topo (a aba reservada mostra o progresso do download).
  const handleOpenAttachment = async (
    openId: string,
    buildUrl: () => string,
    filename: string | undefined,
  ) => {
    const url = buildUrl()
    if (!url || attachmentBusyId) return
    setAttachmentBusyId(openId)
    try {
      const ok = await openBackendFileUrl(url, { filename: filename || 'documento' })
      if (!ok) {
        toast({
          title: 'Não foi possível abrir o documento',
          description: `Falha ao baixar "${filename || 'documento'}" no servidor. Tente novamente.`,
          variant: 'destructive',
        })
      }
    } finally {
      setAttachmentBusyId(null)
    }
  }

  const fetchPaymentsList = useCallback(async () => {
    try {
      setPaymentsLoading(true)
      const res = await getBenefitPayments({
        status: paymentFilterStatus,
        search: paymentSearch,
        perPage: 50,
      })
      setPayments(res.items)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar pagamentos',
        description: 'Não foi possível buscar a fila de pagamentos.',
        variant: 'destructive',
      })
    } finally {
      setPaymentsLoading(false)
    }
  }, [paymentFilterStatus, paymentSearch, toast])

  useEffect(() => {
    if (canAccessPayments) {
      fetchPaymentsList()
    }
  }, [canAccessPayments, fetchPaymentsList])

  // Contadores de Pagamento
  const aguardandoPagamentoCount = useMemo(
    () => payments.filter((p) => p.status === 'aguardando').length,
    [payments],
  )
  const pagosCount = useMemo(() => payments.filter((p) => p.status === 'pago').length, [payments])

  // Aprovação com arquivamento automático na pasta de documentos
  const handleApprove = async (req: BenefitRequest) => {
    if (
      !confirm(
        `Confirma a APROVAÇÃO do requerimento de ${BENEFIT_TYPE_LABELS[req.tipo]?.nomeCurto || 'Benefício'} para ${req.member_nome}?\n\n- Os documentos anexados serão arquivados na pasta de Documentos do Associado.\n- Será gerado automaticamente um registro na fila do Tesoureiro para efetuar o pagamento.`,
      )
    ) {
      return
    }

    setActionLoading(true)
    try {
      const res = await approveBenefitRequest(
        req,
        user?.nome_completo || user?.name || user?.email || 'Operador',
      )
      toast({
        title: 'Requerimento Aprovado!',
        description: `Benefício concedido com sucesso. Enviado para a fila de pagamentos do Tesoureiro. (${res.archivedDocsCount} doc(s) arquivados).`,
      })
      setDetailModalOpen(false)
      fetchRequestsList()
      if (canAccessPayments) {
        fetchPaymentsList()
      }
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
        user?.nome_completo || user?.name || user?.email || 'Operador',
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

  // Confirmar pagamento efetuado pelo Tesoureiro
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payingPayment) return

    setPaySubmitting(true)
    try {
      const payerName = user?.nome_completo || user?.name || user?.email || 'Tesouraria'
      await registerBenefitPayment(payingPayment.id, {
        pago_em: paymentDate
          ? new Date(paymentDate + 'T12:00:00Z').toISOString()
          : new Date().toISOString(),
        pago_por: payerName,
        observacao_pagamento: paymentObs.trim(),
        comprovante: paymentReceiptFile || undefined,
      })

      toast({
        title: 'Pagamento Registrado!',
        description: `Pagamento do benefício de ${payingPayment.member_nome} marcado como efetuado com sucesso. O aviso no sino foi concluído.`,
      })

      setPayingPayment(null)
      setPaymentReceiptFile(null)
      setPaymentObs('')
      fetchPaymentsList()
    } catch (err: unknown) {
      console.error('Erro ao efetuar pagamento:', err)
      toast({
        title: 'Erro ao gravar pagamento',
        description: err instanceof Error ? err.message : 'Falha ao registrar pagamento.',
        variant: 'destructive',
      })
    } finally {
      setPaySubmitting(false)
    }
  }

  // Impressão oficial do Requerimento Selecionado
  const handlePrintRequest = async (req: BenefitRequest) => {
    try {
      const meta = BENEFIT_TYPE_LABELS[req.tipo]
      if (!meta) return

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
                <span class="data-label">Valor do Benefício:</span>
                <span class="data-value">${
                  req.valor_aprovado
                    ? `R$ ${req.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Definido na 1ª Aprovação)`
                    : req.valor_solicitado
                      ? `R$ ${req.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Referência anterior)`
                      : 'A ser definido pela Diretoria'
                }</span>
              </div>
            </div>
          </div>

          ${dadosEspecificosHtml}

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">4. Etapa de Triagem (Atendente)</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Status da Triagem:</span>
                <span class="data-value">${req.triagem_status === 'aprovada' ? '✓ Aprovada — Pronto p/ Aprovação' : req.triagem_status === 'reprovada' ? '✗ Reprovada com Pendências' : 'Pendente de Triagem'}</span>
              </div>
              <div>
                <span class="data-label">Atendente Responsável:</span>
                <span class="data-value">${req.triagem_realizada_por || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data da Triagem:</span>
                <span class="data-value">${req.triagem_data ? new Date(req.triagem_data).toLocaleString('pt-BR') : '—'}</span>
              </div>
              ${
                req.triagem_pendencias
                  ? `
              <div class="col-span-3">
                <span class="data-label">Pendências Registradas:</span>
                <span class="data-value" style="color: #b91c1c;">${req.triagem_pendencias.replace(/\n/g, '<br/>')}</span>
              </div>`
                  : ''
              }
            </div>
          </div>

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">5. Auditoria de Prazos Estatutários</h3>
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

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">6. Parecer e Homologação da Diretoria (2 Aprovações)</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">1ª Aprovação:</span>
                <span class="data-value">${req.aprovacao1_status === 'aprovada' ? '✓ Aprovada' : req.aprovacao1_status === 'reprovada' ? '✗ Reprovada' : 'Pendente'}</span>
              </div>
              <div>
                <span class="data-label">Diretor (1ª Aprov.):</span>
                <span class="data-value">${req.aprovacao1_diretor_nome || '—'}</span>
              </div>
              <div>
                <span class="data-label">Valor Aprovado Definido:</span>
                <span class="data-value" style="font-weight: bold; color: #047857;">${req.valor_aprovado ? `R$ ${req.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—'}</span>
              </div>
              <div>
                <span class="data-label">2ª Aprovação (Final):</span>
                <span class="data-value">${req.aprovacao2_status === 'aprovada' ? '✓ Homologada' : req.aprovacao2_status === 'reprovada' ? '✗ Reprovada' : 'Pendente'}</span>
              </div>
              <div>
                <span class="data-label">Diretor (2ª Aprov.):</span>
                <span class="data-value">${req.aprovacao2_diretor_nome || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data da Homologação:</span>
                <span class="data-value">${req.aprovacao2_data ? new Date(req.aprovacao2_data).toLocaleString('pt-BR') : '—'}</span>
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
                <div class="signature-line">${req.aprovacao1_diretor_nome || '1º Diretor Aprovador'}</div>
                <div class="signature-role">1ª Aprovação Diretoria (Valor: ${req.valor_aprovado ? `R$ ${req.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Definido'})</div>
              </div>
              <div>
                <div class="signature-line">${req.aprovacao2_diretor_nome || '2º Diretor Aprovador'}</div>
                <div class="signature-role">2ª Aprovação Diretoria (Homologação Final)</div>
              </div>
            </div>
            <div class="doc-footer-note">
              Requerimento Oficial SACCAMPEC &bull; Protocolo #${req.id} &bull; Impresso em ${new Date().toLocaleString('pt-BR')}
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

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <FileCheck className="h-7 w-7 text-[#2E9E6B]" />
            Benefícios da Associação
          </h2>
          <p className="text-sm text-slate-500">
            Requerimentos estatutários de auxílios e fluxo de pagamentos aprovados da Tesouraria.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canAccessPayments && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setTab('requerimentos')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  currentTab === 'requerimentos'
                    ? 'bg-[#0F3A4D] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <FileCheck className="h-3.5 w-3.5" />
                <span>Requerimentos</span>
                {pendentesCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500 text-white font-bold">
                    {pendentesCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('pagamentos')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  currentTab === 'pagamentos'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <DollarSign className="h-3.5 w-3.5" />
                <span>Fila de Pagamentos (Tesoureiro)</span>
                {aguardandoPagamentoCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-red-600 text-white font-bold animate-pulse">
                    {aguardandoPagamentoCount}
                  </span>
                )}
              </button>
            </div>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (currentTab === 'requerimentos') fetchRequestsList()
              else fetchPaymentsList()
            }}
            disabled={requestsLoading || paymentsLoading}
            className="text-xs h-9 gap-1.5 self-start sm:self-auto"
          >
            {requestsLoading || paymentsLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            <span>Atualizar</span>
          </Button>

          {canRegisterBalcao && (
            <Button
              size="sm"
              onClick={() => setBalcaoModalOpen(true)}
              title="Registrar manualmente um formulário de papel trazido pelo associado no balcão"
              className="text-xs h-9 gap-1.5 bg-[#0F3A4D] hover:bg-[#0C2E3D] text-white font-semibold shadow-2xs self-start sm:self-auto"
            >
              <Store className="h-3.5 w-3.5" />
              <span>Novo Requerimento (Balcão)</span>
            </Button>
          )}
        </div>
      </div>

      {/* ============================================================== */}
      {/* ABA 1: REQUERIMENTOS DE BENEFÍCIOS */}
      {/* ============================================================== */}
      {currentTab === 'requerimentos' && (
        <div className="space-y-6">
          {/* Fila Visual do Fluxo Completo: Triagem → 1ª Aprovação → 2ª Aprovação */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider block flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  Fluxo Oficial de Homologação de Benefícios SACCAMPEC
                </span>
                <span className="text-[11px] text-slate-500">
                  Triagem Operacional (Atendente) &rarr; 1ª Aprovação (Diretoria / Definição de
                  Valor) &rarr; 2ª Aprovação (Diretoria / Homologação Final).
                </span>
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                {pendentesCount} pedido(s) em andamento
              </span>
            </div>

            {/* Barra de Filtro de Fila em Botões / Abas */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFilaRequerimento('todos')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  filaRequerimento === 'todos'
                    ? 'border-slate-800 bg-slate-900 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold block">Todos Pedidos</span>
                  <span
                    className={`text-xs font-bold px-1.5 py-0.2 rounded-full ${
                      filaRequerimento === 'todos'
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {totalCount}
                  </span>
                </div>
                <span
                  className={`text-[10px] block mt-0.5 ${
                    filaRequerimento === 'todos' ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  Visão geral
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilaRequerimento('triagem')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  filaRequerimento === 'triagem'
                    ? 'border-amber-600 bg-amber-600 text-white shadow-xs'
                    : 'border-amber-200 bg-amber-50/60 text-amber-950 hover:bg-amber-100/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold block">Triagem</span>
                  <span
                    className={`text-xs font-bold px-1.5 py-0.2 rounded-full ${
                      filaRequerimento === 'triagem'
                        ? 'bg-amber-700 text-white'
                        : 'bg-amber-200 text-amber-900'
                    }`}
                  >
                    {filaTriagemCount}
                  </span>
                </div>
                <span
                  className={`text-[10px] block mt-0.5 ${
                    filaRequerimento === 'triagem' ? 'text-amber-100' : 'text-amber-700'
                  }`}
                >
                  Checklist Atendente
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilaRequerimento('aprovacao1')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  filaRequerimento === 'aprovacao1'
                    ? 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                    : 'border-indigo-200 bg-indigo-50/60 text-indigo-950 hover:bg-indigo-100/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold block">1ª Aprovação</span>
                  <span
                    className={`text-xs font-bold px-1.5 py-0.2 rounded-full ${
                      filaRequerimento === 'aprovacao1'
                        ? 'bg-indigo-800 text-white'
                        : 'bg-indigo-200 text-indigo-950'
                    }`}
                  >
                    {filaAprovacao1Count}
                  </span>
                </div>
                <span
                  className={`text-[10px] block mt-0.5 ${
                    filaRequerimento === 'aprovacao1' ? 'text-indigo-100' : 'text-indigo-700'
                  }`}
                >
                  Diretor define valor
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilaRequerimento('aprovacao2')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  filaRequerimento === 'aprovacao2'
                    ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                    : 'border-teal-200 bg-teal-50/60 text-teal-950 hover:bg-teal-100/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold block">2ª Aprovação</span>
                  <span
                    className={`text-xs font-bold px-1.5 py-0.2 rounded-full ${
                      filaRequerimento === 'aprovacao2'
                        ? 'bg-teal-800 text-white'
                        : 'bg-teal-200 text-teal-950'
                    }`}
                  >
                    {filaAprovacao2Count}
                  </span>
                </div>
                <span
                  className={`text-[10px] block mt-0.5 ${
                    filaRequerimento === 'aprovacao2' ? 'text-teal-100' : 'text-teal-700'
                  }`}
                >
                  Homologação final
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilaRequerimento('concluidos')}
                className={`p-2.5 rounded-lg border text-left transition-all col-span-2 sm:col-span-1 ${
                  filaRequerimento === 'concluidos'
                    ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-950 hover:bg-emerald-100/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold block">Concluídos</span>
                  <span
                    className={`text-xs font-bold px-1.5 py-0.2 rounded-full ${
                      filaRequerimento === 'concluidos'
                        ? 'bg-emerald-800 text-white'
                        : 'bg-emerald-200 text-emerald-950'
                    }`}
                  >
                    {aprovadasCount + rejeitadasCount}
                  </span>
                </div>
                <span
                  className={`text-[10px] block mt-0.5 ${
                    filaRequerimento === 'concluidos' ? 'text-emerald-100' : 'text-emerald-700'
                  }`}
                >
                  {aprovadasCount} pagos &bull; {rejeitadasCount} rejeit.
                </span>
              </button>
            </div>
          </div>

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
                </SelectContent>
              </Select>

              <Select
                value={requestFilterTriagem}
                onValueChange={(val: 'todos' | 'pendente' | 'aprovada' | 'reprovada') =>
                  setRequestFilterTriagem(val)
                }
              >
                <SelectTrigger className="w-40 h-9 text-xs">
                  <SelectValue placeholder="Triagem" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas Triagens</SelectItem>
                  <SelectItem value="pendente">Sem Triagem</SelectItem>
                  <SelectItem value="aprovada">Triagem OK</SelectItem>
                  <SelectItem value="reprovada">Triagem Reprovada</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={requestFilterTipo}
                onValueChange={(
                  val: 'todos' | 'funeral_conjuge' | 'natalidade' | 'solidariedade',
                ) => setRequestFilterTipo(val)}
              >
                <SelectTrigger className="w-52 h-9 text-xs">
                  <SelectValue placeholder="Tipo de Auxílio" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os Auxílios</SelectItem>
                  <SelectItem value="funeral_conjuge">Funeral do Cônjuge</SelectItem>
                  <SelectItem value="natalidade">Natalidade</SelectItem>
                  <SelectItem value="solidariedade">Solidariedade</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <span className="text-xs text-slate-500 font-medium">
              Exibindo {displayedRequests.length} de {requests.length} registro(s)
            </span>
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
                      <th className="py-3 px-4">Benefício / Protocolo</th>
                      <th className="py-3 px-4">Associado Solicitante</th>
                      <th className="py-3 px-4">Valor do Benefício</th>
                      <th className="py-3 px-4">Triagem (Atendente)</th>
                      <th className="py-3 px-4">1ª Aprovação (Diretoria)</th>
                      <th className="py-3 px-4">2ª Aprovação (Diretoria)</th>
                      <th className="py-3 px-4">Status Geral</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedRequests.map((req) => {
                      const meta = BENEFIT_TYPE_LABELS[req.tipo]

                      // Condições de habilitação dos botões da diretoria:
                      // 1ª Aprovação pode ser aberta se o pedido está pendente e triagem está aprovada
                      const podeAprov1 =
                        req.status === 'pendente' &&
                        req.triagem_status === 'aprovada' &&
                        (!req.aprovacao1_status || req.aprovacao1_status === 'pendente')

                      // 2ª Aprovação pode ser aberta se 1ª aprovação já foi aprovada e 2ª está pendente
                      const podeAprov2 =
                        req.status === 'pendente' &&
                        req.aprovacao1_status === 'aprovada' &&
                        (!req.aprovacao2_status || req.aprovacao2_status === 'pendente')

                      return (
                        <tr key={req.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              {req.tipo === 'funeral_conjuge' && (
                                <Cross className="h-4 w-4 text-teal-800 shrink-0" />
                              )}
                              {req.tipo === 'natalidade' && (
                                <Baby className="h-4 w-4 text-pink-600 shrink-0" />
                              )}
                              {req.tipo === 'solidariedade' && (
                                <HeartHandshake className="h-4 w-4 text-emerald-700 shrink-0" />
                              )}
                              <div>
                                <span className="font-bold text-slate-900 block">
                                  {meta?.nomeCurto || req.tipo}
                                </span>
                                <span className="text-[10px] text-slate-500 font-mono">
                                  ID: #{req.id} &bull;{' '}
                                  {req.data_fato
                                    ? new Date(req.data_fato + 'T00:00:00').toLocaleDateString(
                                        'pt-BR',
                                      )
                                    : 'Sem data'}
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
                              <Badge
                                title={
                                  req.origem === 'balcao'
                                    ? `Registrado no balcão por ${req.registrado_por || 'atendimento'}`
                                    : 'Enviado pelo Portal do Associado'
                                }
                                className={
                                  req.origem === 'balcao'
                                    ? 'mt-0.5 bg-[#0F3A4D]/10 text-[#0F3A4D] border-[#0F3A4D]/30 text-[10px] font-semibold px-1.5 py-0 gap-0.5'
                                    : 'mt-0.5 bg-slate-100 text-slate-600 border-slate-300 text-[10px] font-semibold px-1.5 py-0 gap-0.5'
                                }
                              >
                                {req.origem === 'balcao' ? (
                                  <>
                                    <Store className="h-2.5 w-2.5" /> Balcão
                                  </>
                                ) : (
                                  'Portal'
                                )}
                              </Badge>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="space-y-0.5 text-xs">
                              {req.valor_aprovado ? (
                                <div>
                                  <span className="text-[10px] text-emerald-700 font-semibold block uppercase tracking-wider">
                                    Definido na 1ª Aprov.
                                  </span>
                                  <strong className="text-emerald-800 font-bold text-xs">
                                    R${' '}
                                    {req.valor_aprovado.toLocaleString('pt-BR', {
                                      minimumFractionDigits: 2,
                                    })}
                                  </strong>
                                </div>
                              ) : req.valor_solicitado ? (
                                <div>
                                  <span className="text-[10px] text-slate-500 block">
                                    Ref. anterior:
                                  </span>
                                  <strong className="text-slate-700 text-xs">
                                    R${' '}
                                    {req.valor_solicitado.toLocaleString('pt-BR', {
                                      minimumFractionDigits: 2,
                                    })}
                                  </strong>
                                  <span className="text-[10px] text-amber-600 block italic">
                                    Aguardando 1ª aprovação
                                  </span>
                                </div>
                              ) : (
                                <div>
                                  <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                                    A ser definido
                                  </span>
                                  <span className="text-[10px] text-slate-400 block mt-0.5">
                                    (1ª Aprovação Diretoria)
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Coluna 1: Triagem (Atendente) */}
                          <td className="py-3 px-4">
                            <div className="space-y-1">
                              {req.triagem_status === 'aprovada' ? (
                                <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✓ Concluída
                                </Badge>
                              ) : req.triagem_status === 'reprovada' ? (
                                <Badge className="bg-red-100 text-red-900 border-red-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✗ Com Pendência
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="bg-amber-50 text-amber-800 border-amber-300 text-[10px] px-1.5 py-0"
                                >
                                  Pendente
                                </Badge>
                              )}
                              {req.triagem_realizada_por && (
                                <span
                                  className="text-[10px] text-slate-500 block truncate max-w-[110px]"
                                  title={req.triagem_realizada_por}
                                >
                                  Por: {req.triagem_realizada_por}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Coluna 2: 1ª Aprovação (Diretor) */}
                          <td className="py-3 px-4">
                            <div className="space-y-1">
                              {req.aprovacao1_status === 'aprovada' ? (
                                <Badge className="bg-indigo-100 text-indigo-900 border-indigo-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✓ 1ª Aprovada
                                </Badge>
                              ) : req.aprovacao1_status === 'reprovada' ? (
                                <Badge className="bg-red-100 text-red-900 border-red-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✗ 1ª Reprovada
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 ${
                                    podeAprov1
                                      ? 'bg-indigo-50 text-indigo-800 border-indigo-300 font-medium'
                                      : 'bg-slate-50 text-slate-400 border-slate-200'
                                  }`}
                                >
                                  {podeAprov1 ? 'Aguardando 1ª' : 'Aguardando Triagem'}
                                </Badge>
                              )}
                              {req.aprovacao1_diretor_nome && (
                                <span
                                  className="text-[10px] text-slate-500 block truncate max-w-[120px]"
                                  title={req.aprovacao1_diretor_nome}
                                >
                                  {req.aprovacao1_diretor_nome}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Coluna 3: 2ª Aprovação (Diretor) */}
                          <td className="py-3 px-4">
                            <div className="space-y-1">
                              {req.aprovacao2_status === 'aprovada' ? (
                                <Badge className="bg-teal-100 text-teal-900 border-teal-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✓ 2ª Homologada
                                </Badge>
                              ) : req.aprovacao2_status === 'reprovada' ? (
                                <Badge className="bg-red-100 text-red-900 border-red-300 font-semibold text-[10px] px-1.5 py-0">
                                  ✗ 2ª Reprovada
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 ${
                                    podeAprov2
                                      ? 'bg-teal-50 text-teal-800 border-teal-300 font-medium'
                                      : 'bg-slate-50 text-slate-400 border-slate-200'
                                  }`}
                                >
                                  {podeAprov2 ? 'Aguardando 2ª' : 'Aguardando 1ª'}
                                </Badge>
                              )}
                              {req.aprovacao2_diretor_nome && (
                                <span
                                  className="text-[10px] text-slate-500 block truncate max-w-[120px]"
                                  title={req.aprovacao2_diretor_nome}
                                >
                                  {req.aprovacao2_diretor_nome}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Coluna Status Geral */}
                          <td className="py-3 px-4">
                            <Badge
                              className={
                                req.status === 'pendente'
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : req.status === 'aprovada'
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                    : 'bg-red-100 text-red-900 border-red-300'
                              }
                            >
                              {req.status === 'pendente'
                                ? 'Em Andamento'
                                : req.status === 'aprovada'
                                  ? 'Aprovado 100%'
                                  : 'Rejeitado'}
                            </Badge>
                          </td>

                          {/* Ações operacionais */}
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Botão de TRIAGEM visível para o perfil ATENDENTE (e Admin) */}
                              {isAtendente && req.status === 'pendente' && (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setTriagemTargetRequest(req)
                                    setTriagemModalOpen(true)
                                  }}
                                  title="Abrir checklist de triagem de dados e documentos (Perfil Atendente)"
                                  className="h-7 text-xs gap-1 bg-amber-600 hover:bg-amber-700 text-white shadow-2xs font-semibold px-2"
                                >
                                  <ClipboardList className="h-3 w-3" />
                                  <span>Triagem</span>
                                </Button>
                              )}

                              {/* Botão de 1ª Aprovação (Diretoria) */}
                              {podeAprov1 && (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setApprovalTargetRequest(req)
                                    setApprovalEtapa('aprovacao1')
                                    setApprovalModalOpen(true)
                                  }}
                                  disabled={!isDiretorOrAdmin}
                                  title={
                                    !isDiretorOrAdmin
                                      ? 'Ação exclusiva de Diretoria, Analista ou Admin'
                                      : 'Realizar 1ª Aprovação da Diretoria e Definir Valor Aprovado'
                                  }
                                  className="h-7 text-xs gap-1 bg-indigo-700 hover:bg-indigo-800 text-white shadow-2xs font-semibold px-2"
                                >
                                  <UserCheck className="h-3 w-3" />
                                  <span>1ª Aprov.</span>
                                </Button>
                              )}

                              {/* Botão de 2ª Aprovação (Diretoria) */}
                              {podeAprov2 && (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setApprovalTargetRequest(req)
                                    setApprovalEtapa('aprovacao2')
                                    setApprovalModalOpen(true)
                                  }}
                                  disabled={!isDiretorOrAdmin}
                                  title={
                                    !isDiretorOrAdmin
                                      ? 'Ação exclusiva de Diretoria, Analista ou Admin'
                                      : 'Realizar 2ª Aprovação da Diretoria (Homologação Final e Arquivo)'
                                  }
                                  className="h-7 text-xs gap-1 bg-teal-700 hover:bg-teal-800 text-white shadow-2xs font-semibold px-2"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>2ª Aprov.</span>
                                </Button>
                              )}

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
                                <span>Ver</span>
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
        </div>
      )}

      {/* ============================================================== */}
      {/* ABA 2: FILA DE PAGAMENTOS DO TESOUREIRO (AUDITORIA E EXECUÇÃO) */}
      {/* ============================================================== */}
      {currentTab === 'pagamentos' && canAccessPayments && (
        <div className="space-y-6">
          {/* Card de Aviso Explicativo da Tesouraria */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-600 text-white shrink-0 mt-0.5">
                <DollarSign className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-amber-950">
                  Fila Financeira de Pagamentos de Benefícios Aprovados
                </h3>
                <p className="text-xs text-amber-900/90 mt-0.5">
                  Requerimentos homologados pela Diretoria aguardando efetivação de depósito/Pix
                  pelo Diretor Tesoureiro. Cada pagamento efetuado encerra o aviso no sino de todos
                  e registra a auditoria formal (
                  <span className="font-semibold">aprovado por X → pago por Y</span>).
                </p>
              </div>
            </div>
          </div>

          {/* Contadores da Tesouraria */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-amber-300 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-amber-800 uppercase tracking-wider block">
                Aguardando Pagamento
              </span>
              <span className="text-2xl font-bold text-amber-700 mt-1 block">
                {aguardandoPagamentoCount}
              </span>
              <span className="text-[11px] text-amber-600">Avisos ativos na Tesouraria</span>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wider block">
                Pagamentos Efetuados
              </span>
              <span className="text-2xl font-bold text-emerald-700 mt-1 block">{pagosCount}</span>
              <span className="text-[11px] text-emerald-600">Histórico com comprovante</span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Total na Fila
              </span>
              <span className="text-2xl font-bold text-[#0F3A4D] mt-1 block">
                {payments.length}
              </span>
              <span className="text-[11px] text-slate-400">Registros processados</span>
            </div>
          </div>

          {/* Filtros da Tesouraria */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Buscar associado, CPF ou chave Pix..."
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <Select
                value={paymentFilterStatus}
                onValueChange={(val: BenefitPaymentStatus | 'todos') => setPaymentFilterStatus(val)}
              >
                <SelectTrigger className="w-44 h-9 text-xs">
                  <SelectValue placeholder="Status do Pagamento" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="aguardando">Aguardando Pagamento</SelectItem>
                  <SelectItem value="pago">Pagamentos Efetuados</SelectItem>
                  <SelectItem value="todos">Todos os Registros</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <span className="text-xs text-slate-500 font-medium">
              Exibindo {payments.length} pagamento(s)
            </span>
          </div>

          {/* Tabela de Pagamentos */}
          {paymentsLoading ? (
            <div className="p-12 text-center text-slate-500">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-amber-600 mb-2" />
              Carregando fila de pagamentos...
            </div>
          ) : payments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-12 text-center text-slate-500">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500 mb-2" />
              <p className="font-bold text-slate-700 text-sm">
                Nenhum pagamento pendente nesta visualização.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Quando requerimentos forem aprovados pela Diretoria, eles aparecerão aqui para
                quitação.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-3 px-4">Benefício / Associado</th>
                      <th className="py-3 px-4">Valor</th>
                      <th className="py-3 px-4">Dados Bancários / Pix</th>
                      <th className="py-3 px-4">Auditoria da Aprovação</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Execução do Pagamento</th>
                      <th className="py-3 px-4 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((pay) => {
                      const meta = BENEFIT_TYPE_LABELS[pay.benefit_type]
                      const valorFormatado = pay.valor
                        ? pay.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                        : 'A definir'
                      const isAguardando = pay.status === 'aguardando'

                      return (
                        <tr
                          key={pay.id}
                          className={`hover:bg-slate-50/60 transition-colors ${
                            isAguardando ? 'bg-amber-50/20' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div>
                              <span className="font-bold text-slate-900 block">
                                {pay.member_nome}
                              </span>
                              <span className="text-[11px] text-slate-600 block">
                                {meta?.nomeCurto || pay.benefit_type}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                CPF: {formatCpf(pay.member_cpf)}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <span className="font-bold text-slate-900 text-sm block">
                              {valorFormatado}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <div className="space-y-0.5 text-[11px]">
                              {pay.chave_pix ? (
                                <div className="font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-800 inline-block font-semibold">
                                  PIX ({pay.tipo_chave_pix || 'Chave'}): {pay.chave_pix}
                                </div>
                              ) : null}
                              {pay.banco ? (
                                <div className="text-slate-600">
                                  {pay.banco} &bull; Ag: {pay.agencia || '—'} &bull; Cc:{' '}
                                  {pay.conta || '—'}
                                  {pay.dgconta ? `-${pay.dgconta}` : ''}
                                </div>
                              ) : null}
                              {!pay.chave_pix && !pay.banco && (
                                <span className="text-slate-400 italic">Ver requerimento</span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-slate-700">
                            <div>
                              <span className="font-medium block">
                                Aprovado por: {pay.aprovado_por || 'Diretoria'}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {pay.aprovado_em
                                  ? new Date(pay.aprovado_em).toLocaleDateString('pt-BR')
                                  : new Date(pay.created).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <Badge
                              className={
                                isAguardando
                                  ? 'bg-amber-100 text-amber-900 border-amber-300 font-semibold'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold'
                              }
                            >
                              {isAguardando ? 'Aguardando Pagamento' : 'Pago'}
                            </Badge>
                          </td>

                          <td className="py-3 px-4 text-slate-700">
                            {!isAguardando ? (
                              <div className="space-y-0.5">
                                <span className="font-semibold text-emerald-800 block">
                                  Pago por: {pay.pago_por || 'Tesouraria'}
                                </span>
                                <span className="text-[10px] text-slate-500 block">
                                  Em:{' '}
                                  {pay.pago_em
                                    ? new Date(pay.pago_em).toLocaleDateString('pt-BR')
                                    : '—'}
                                </span>
                                {pay.comprovante && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleOpenAttachment(
                                        pay.id,
                                        () => getBenefitPaymentFileUrl(pay, pay.comprovante, false),
                                        pay.comprovante,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:underline mt-0.5"
                                  >
                                    {attachmentBusyId === pay.id ? (
                                      <BlobLoader className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <FileText className="h-3 w-3" />
                                    )}{' '}
                                    {attachmentBusyId === pay.id ? 'Abrindo…' : 'Ver Comprovante'}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">
                                Pendente do Tesoureiro
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isAguardando ? (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setPayingPayment(pay)
                                    setPaymentDate(new Date().toISOString().split('T')[0])
                                    setPaymentObs('')
                                    setPaymentReceiptFile(null)
                                  }}
                                  disabled={!isTesoureiroOrAdmin}
                                  title={
                                    !isTesoureiroOrAdmin
                                      ? 'Ação exclusiva do Diretor Tesoureiro e Administradores'
                                      : 'Confirmar pagamento efetuado'
                                  }
                                  className="h-8 text-xs gap-1.5 bg-amber-600 hover:bg-amber-700 text-white shadow-xs font-semibold"
                                >
                                  <DollarSign className="h-3.5 w-3.5" />
                                  <span>Pagamento Efetuado</span>
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setViewPayment(pay)}
                                  className="h-8 text-xs gap-1 border-slate-300"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                                  <span>Auditoria</span>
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
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: EFETIVAR PAGAMENTO (AÇÃO DO TESOUREIRO) */}
      {/* ============================================================== */}
      {payingPayment && (
        <Dialog open={Boolean(payingPayment)} onOpenChange={() => setPayingPayment(null)}>
          <DialogContent className="max-w-lg p-6">
            <DialogHeader className="border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-600 text-white shrink-0">
                  <DollarSign className="h-5 w-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-slate-900">
                    Registrar Pagamento de Benefício
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Operação privativa da Tesouraria &bull; Auditoria financeira vinculada
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <form onSubmit={handleConfirmPayment} className="space-y-4 py-3 text-xs">
              {/* Resumo do Beneficiário */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Associado:</span>
                    <strong className="text-slate-900 text-sm block">
                      {payingPayment.member_nome}
                    </strong>
                    <span className="text-slate-500 font-mono text-[11px]">
                      CPF: {formatCpf(payingPayment.member_cpf)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-500 block text-[11px]">Valor:</span>
                    <strong className="text-amber-700 text-base font-bold">
                      {payingPayment.valor
                        ? payingPayment.valor.toLocaleString('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          })
                        : 'A definir'}
                    </strong>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80">
                  <span className="text-slate-500 block text-[11px] font-semibold">
                    Dados para Crédito / Transferência:
                  </span>
                  {payingPayment.chave_pix && (
                    <div className="font-mono bg-white px-2 py-1 rounded border border-slate-200 text-slate-900 mt-1">
                      <strong>CHAVE PIX ({payingPayment.tipo_chave_pix || 'PIX'}):</strong>{' '}
                      {payingPayment.chave_pix}
                    </div>
                  )}
                  {payingPayment.banco && (
                    <div className="text-slate-700 mt-1">
                      Banco: {payingPayment.banco} | Ag: {payingPayment.agencia || '—'} | Cc:{' '}
                      {payingPayment.conta || '—'}
                      {payingPayment.dgconta ? `-${payingPayment.dgconta}` : ''}
                    </div>
                  )}
                </div>

                <div className="pt-1.5 text-[11px] text-slate-500">
                  Aprovado por:{' '}
                  <span className="font-semibold">{payingPayment.aprovado_por || 'Diretoria'}</span>
                </div>
              </div>

              {/* Data do Pagamento */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Data Efetiva do Pagamento *
                </label>
                <Input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              {/* Responsável pelo Pagamento (Auditado) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tesoureiro / Responsável pelo Pagamento
                </label>
                <Input
                  disabled
                  value={user?.nome_completo || user?.name || user?.email || 'Tesouraria'}
                  className="h-9 text-xs bg-slate-100 text-slate-600"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Identificação do usuário autenticado gravada na trilha de auditoria.
                </span>
              </div>

              {/* Upload de Comprovante Opcional */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Comprovante Bancário / Recibo Pix (Opcional)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null
                      setPaymentReceiptFile(file)
                    }}
                    className="h-9 text-xs"
                  />
                  {paymentReceiptFile && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setPaymentReceiptFile(null)}
                      title="Remover arquivo"
                      className="h-8 w-8 text-red-600"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  PDF ou foto do comprovante de transferência / Pix (máx. 10MB).
                </span>
              </div>

              {/* Observação */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observações da Tesouraria (Opcional)
                </label>
                <Textarea
                  rows={2}
                  placeholder="Ex: Pagamento efetuado via Pix Banco do Brasil lote nº 4892..."
                  value={paymentObs}
                  onChange={(e) => setPaymentObs(e.target.value)}
                  className="text-xs"
                />
              </div>

              <DialogFooter className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPayingPayment(null)}
                  disabled={paySubmitting}
                >
                  Cancelar
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={paySubmitting}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-semibold gap-1.5"
                >
                  {paySubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>Confirmar Pagamento Realizado</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* ============================================================== */}
      {/* MODAL: AUDITORIA DO PAGAMENTO EFETUADO */}
      {/* ============================================================== */}
      {viewPayment && (
        <Dialog open={Boolean(viewPayment)} onOpenChange={() => setViewPayment(null)}>
          <DialogContent className="max-w-md p-6">
            <DialogHeader className="border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-slate-900">
                    Auditoria de Pagamento Efetuado
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Protocolo: <span className="font-mono">{viewPayment.id}</span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-3 py-3 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-1">
                <span className="text-emerald-800 font-bold block text-sm">Benefício Quitado</span>
                <p className="text-slate-800">
                  Beneficiário: <strong>{viewPayment.member_nome}</strong> (CPF:{' '}
                  {formatCpf(viewPayment.member_cpf)})
                </p>
                <p className="text-slate-800">
                  Valor Pago:{' '}
                  <strong>
                    {viewPayment.valor
                      ? viewPayment.valor.toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })
                      : '—'}
                  </strong>
                </p>
              </div>

              {/* Trilha Aprovado por X -> Pago por Y */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  Trilha de Auditoria (Aprovado por X &rarr; Pago por Y)
                </p>
                <div className="space-y-1.5 border-l-2 border-teal-600 pl-3">
                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      Homologação do Benefício:
                    </span>
                    <strong className="text-slate-800">
                      {viewPayment.aprovado_por || 'Diretoria'}
                    </strong>
                    <span className="text-[10px] text-slate-400 block">
                      Data:{' '}
                      {viewPayment.aprovado_em
                        ? new Date(viewPayment.aprovado_em).toLocaleString('pt-BR')
                        : '—'}
                    </span>
                  </div>

                  <div className="pt-1.5">
                    <span className="text-slate-500 block text-[10px]">
                      Efetivação do Pagamento:
                    </span>
                    <strong className="text-emerald-800">
                      {viewPayment.pago_por || 'Tesouraria'}
                    </strong>
                    <span className="text-[10px] text-slate-400 block">
                      Data:{' '}
                      {viewPayment.pago_em
                        ? new Date(viewPayment.pago_em).toLocaleString('pt-BR')
                        : '—'}
                    </span>
                  </div>
                </div>

                {viewPayment.observacao_pagamento && (
                  <div className="pt-2 border-t border-slate-200">
                    <span className="text-slate-500 block text-[10px]">Observações:</span>
                    <p className="text-slate-700 italic">{viewPayment.observacao_pagamento}</p>
                  </div>
                )}

                {viewPayment.comprovante && (
                  <div className="pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          viewPayment.id,
                          () =>
                            getBenefitPaymentFileUrl(viewPayment, viewPayment.comprovante, false),
                          viewPayment.comprovante,
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-teal-50 text-teal-800 font-semibold border border-teal-200 hover:bg-teal-100 transition-colors"
                    >
                      {attachmentBusyId === viewPayment.id ? (
                        <BlobLoader className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      <span>Abrir Comprovante Anexado</span>
                      <ExternalLink className="h-3 w-3 ml-1" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="border-t border-slate-200 pt-3">
              <Button size="sm" onClick={() => setViewPayment(null)}>
                Fechar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ============================================================== */}
      {/* MODAL DETALHES E DECISÃO DO REQUERIMENTO */}
      {/* ============================================================== */}
      {selectedRequest && (
        <Dialog open={detailModalOpen} onOpenChange={handleCloseDetailModal}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <DialogHeader className="border-b border-slate-200 pb-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-800 text-white shrink-0">
                    <FileCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold text-slate-900">
                        {BENEFIT_TYPE_LABELS[selectedRequest.tipo]?.tituloOficial ||
                          'Requerimento de Benefício'}
                      </DialogTitle>
                      <Badge
                        className={
                          selectedRequest.status === 'pendente'
                            ? 'bg-amber-100 text-amber-800'
                            : selectedRequest.status === 'aprovada'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                        }
                      >
                        {selectedRequest.status.toUpperCase()}
                      </Badge>
                    </div>
                    <DialogDescription className="text-xs text-slate-500">
                      <span
                        title={
                          selectedRequest.origem === 'balcao'
                            ? `Registrado no balcão por ${selectedRequest.registrado_por || 'atendimento'}`
                            : 'Enviado pelo Portal do Associado'
                        }
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 mr-1 text-[10px] font-semibold align-middle ${
                          selectedRequest.origem === 'balcao'
                            ? 'bg-[#0F3A4D]/10 text-[#0F3A4D] border-[#0F3A4D]/30'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}
                      >
                        {selectedRequest.origem === 'balcao' ? (
                          <>
                            <Store className="h-2.5 w-2.5" /> Balcão
                          </>
                        ) : (
                          'Portal'
                        )}
                      </span>
                      Protocolo: <span className="font-mono">{selectedRequest.id}</span> &bull;{' '}
                      Enviado por {selectedRequest.solicitado_por || 'Área do Associado'} em{' '}
                      {new Date(selectedRequest.created).toLocaleString('pt-BR')}
                    </DialogDescription>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handlePrintRequest(selectedRequest)}
                  className="gap-1.5 text-xs shrink-0"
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

              {/* Bloco 2: Bancários e PIX */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500 block">Banco:</span>
                    <strong>{selectedRequest.banco || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Agência / Conta:</span>
                    <span>
                      {selectedRequest.agencia || '—'} / {selectedRequest.conta || '—'}
                      {selectedRequest.dgconta ? `-${selectedRequest.dgconta}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Chave PIX:</span>
                    <span className="font-mono font-semibold">
                      {selectedRequest.chave_pix || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Valor do Benefício:</span>
                    <span>
                      {selectedRequest.valor_aprovado
                        ? `R$ ${selectedRequest.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Definido na 1ª Aprovação)`
                        : selectedRequest.valor_solicitado
                          ? `R$ ${selectedRequest.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Referência anterior)`
                          : 'A ser definido pela Diretoria na 1ª Aprovação'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 3: Dados Específicos do Fato */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  3. Dados Específicos do Benefício
                </p>

                {selectedRequest.tipo === 'funeral_conjuge' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Cônjuge Falecido:</span>
                      <strong>{selectedRequest.nome_conjuge || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">CPF do Cônjuge:</span>
                      <strong className="font-mono">
                        {selectedRequest.cpf_conjuge ? formatCpf(selectedRequest.cpf_conjuge) : '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data de Falecimento:</span>
                      <span>
                        {selectedRequest.data_falecimento
                          ? new Date(
                              selectedRequest.data_falecimento + 'T00:00:00',
                            ).toLocaleDateString('pt-BR')
                          : '—'}
                      </span>
                    </div>
                  </div>
                )}

                {selectedRequest.tipo === 'natalidade' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Nome da Criança:</span>
                      <strong>{selectedRequest.nome_filho || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nome da Mãe:</span>
                      <strong>{selectedRequest.nome_mae || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data de Nascimento:</span>
                      <span>
                        {selectedRequest.data_nascimento_filho
                          ? new Date(
                              selectedRequest.data_nascimento_filho + 'T00:00:00',
                            ).toLocaleDateString('pt-BR')
                          : '—'}
                      </span>
                    </div>
                  </div>
                )}

                {selectedRequest.tipo === 'solidariedade' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Tipo de Ocorrência:</span>
                      <strong>{selectedRequest.tipo_ocorrencia || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nº Boletim de Ocorrência:</span>
                      <strong className="font-mono">{selectedRequest.numero_boletim || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data do Fato:</span>
                      <span>
                        {selectedRequest.data_fato
                          ? new Date(selectedRequest.data_fato + 'T00:00:00').toLocaleDateString(
                              'pt-BR',
                            )
                          : '—'}
                      </span>
                    </div>
                    {selectedRequest.descricao_fato && (
                      <div className="col-span-3 pt-1">
                        <span className="text-slate-500 block">Descrição:</span>
                        <p className="text-slate-700">{selectedRequest.descricao_fato}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bloco 4: Etapa de Triagem (Atendente) */}
              <div
                className={`rounded-lg border p-3 space-y-2 ${
                  selectedRequest.triagem_status === 'aprovada'
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                    : selectedRequest.triagem_status === 'reprovada'
                      ? 'border-red-200 bg-red-50/70 text-red-950'
                      : 'border-amber-200 bg-amber-50/70 text-amber-950'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-teal-700" />
                    <span className="font-bold text-xs uppercase tracking-wider">
                      Etapa de Triagem Operacional (Atendente)
                    </span>
                  </div>
                  <Badge
                    className={
                      selectedRequest.triagem_status === 'aprovada'
                        ? 'bg-emerald-600 text-white'
                        : selectedRequest.triagem_status === 'reprovada'
                          ? 'bg-red-600 text-white'
                          : 'bg-amber-600 text-white'
                    }
                  >
                    {selectedRequest.triagem_status === 'aprovada'
                      ? 'Triagem Aprovada — Liberado p/ Diretoria'
                      : selectedRequest.triagem_status === 'reprovada'
                        ? 'Triagem com Pendências'
                        : 'Pendente de Triagem'}
                  </Badge>
                </div>

                <div className="text-[11px] space-y-1">
                  {selectedRequest.triagem_realizada_por && (
                    <p>
                      <strong>Atendente responsável:</strong>{' '}
                      {selectedRequest.triagem_realizada_por}{' '}
                      {selectedRequest.triagem_data && (
                        <span>
                          em {new Date(selectedRequest.triagem_data).toLocaleString('pt-BR')}
                        </span>
                      )}
                    </p>
                  )}

                  {selectedRequest.triagem_pendencias && (
                    <div className="mt-2 p-2 rounded bg-white/90 border border-red-200 text-red-900">
                      <strong>Pendências registradas:</strong>
                      <p className="whitespace-pre-line mt-0.5">
                        {selectedRequest.triagem_pendencias}
                      </p>
                    </div>
                  )}

                  {!selectedRequest.triagem_status && (
                    <p className="text-amber-800">
                      Aguardando conferência do checklist de dados e documentos pelo perfil
                      Atendente.
                    </p>
                  )}
                </div>

                {isAtendente && selectedRequest.status === 'pendente' && (
                  <div className="pt-1 flex justify-end">
                    <Button
                      size="sm"
                      onClick={() => {
                        setTriagemTargetRequest(selectedRequest)
                        setTriagemModalOpen(true)
                      }}
                      className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1"
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      <span>
                        {selectedRequest.triagem_status ? 'Refazer Triagem' : 'Realizar Triagem'}
                      </span>
                    </Button>
                  </div>
                )}
              </div>

              {/* Bloco 4.1: 1ª Aprovação da Diretoria */}
              <div
                className={`rounded-lg border p-3 space-y-2 ${
                  selectedRequest.aprovacao1_status === 'aprovada'
                    ? 'border-indigo-200 bg-indigo-50/70 text-indigo-950'
                    : selectedRequest.aprovacao1_status === 'reprovada'
                      ? 'border-red-200 bg-red-50/70 text-red-950'
                      : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-indigo-700" />
                    <span className="font-bold text-xs uppercase tracking-wider">
                      1ª Aprovação da Diretoria (Definição de Valor)
                    </span>
                  </div>
                  <Badge
                    className={
                      selectedRequest.aprovacao1_status === 'aprovada'
                        ? 'bg-indigo-700 text-white'
                        : selectedRequest.aprovacao1_status === 'reprovada'
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                    }
                  >
                    {selectedRequest.aprovacao1_status === 'aprovada'
                      ? '1ª Aprovação Concluída'
                      : selectedRequest.aprovacao1_status === 'reprovada'
                        ? 'Reprovado na 1ª Etapa'
                        : 'Pendente 1ª Aprovação'}
                  </Badge>
                </div>

                <div className="text-[11px] space-y-1">
                  {selectedRequest.aprovacao1_diretor_nome && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-indigo-200/50">
                      <div>
                        <span className="text-slate-500 block">Diretor Assinante:</span>
                        <strong>
                          {selectedRequest.aprovacao1_diretor_nome} (
                          {selectedRequest.aprovacao1_diretor_cargo || 'Diretor'})
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Data da 1ª Aprovação:</span>
                        <span>
                          {selectedRequest.aprovacao1_data
                            ? new Date(selectedRequest.aprovacao1_data).toLocaleString('pt-BR')
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Valor Aprovado Definido:</span>
                        <strong className="text-indigo-950 text-sm">
                          {selectedRequest.valor_aprovado
                            ? `R$ ${selectedRequest.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                            : 'Não informado'}
                        </strong>
                      </div>
                    </div>
                  )}

                  {selectedRequest.aprovacao1_observacao && (
                    <div className="mt-1 p-2 rounded bg-white/90 border border-indigo-200 text-indigo-950 text-xs">
                      <strong>Parecer 1ª Aprovação:</strong> {selectedRequest.aprovacao1_observacao}
                    </div>
                  )}
                </div>

                {selectedRequest.status === 'pendente' &&
                  selectedRequest.triagem_status === 'aprovada' &&
                  (!selectedRequest.aprovacao1_status ||
                    selectedRequest.aprovacao1_status === 'pendente') && (
                    <div className="pt-1 flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => {
                          setApprovalTargetRequest(selectedRequest)
                          setApprovalEtapa('aprovacao1')
                          setApprovalModalOpen(true)
                        }}
                        disabled={!isDiretorOrAdmin}
                        className="h-7 text-xs bg-indigo-700 hover:bg-indigo-800 text-white gap-1"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Realizar 1ª Aprovação da Diretoria</span>
                      </Button>
                    </div>
                  )}
              </div>

              {/* Bloco 4.2: 2ª Aprovação da Diretoria */}
              <div
                className={`rounded-lg border p-3 space-y-2 ${
                  selectedRequest.aprovacao2_status === 'aprovada'
                    ? 'border-teal-200 bg-teal-50/70 text-teal-950'
                    : selectedRequest.aprovacao2_status === 'reprovada'
                      ? 'border-red-200 bg-red-50/70 text-red-950'
                      : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-teal-700" />
                    <span className="font-bold text-xs uppercase tracking-wider">
                      2ª Aprovação da Diretoria (Homologação Final)
                    </span>
                  </div>
                  <Badge
                    className={
                      selectedRequest.aprovacao2_status === 'aprovada'
                        ? 'bg-teal-700 text-white'
                        : selectedRequest.aprovacao2_status === 'reprovada'
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                    }
                  >
                    {selectedRequest.aprovacao2_status === 'aprovada'
                      ? '2ª Aprovação Homologada 100%'
                      : selectedRequest.aprovacao2_status === 'reprovada'
                        ? 'Reprovado na 2ª Etapa'
                        : 'Pendente 2ª Aprovação'}
                  </Badge>
                </div>

                <div className="text-[11px] space-y-1">
                  {selectedRequest.aprovacao2_diretor_nome && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-teal-200/50">
                      <div>
                        <span className="text-slate-500 block">Diretor Homologador:</span>
                        <strong>
                          {selectedRequest.aprovacao2_diretor_nome} (
                          {selectedRequest.aprovacao2_diretor_cargo || 'Diretor'})
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Data da Homologação:</span>
                        <span>
                          {selectedRequest.aprovacao2_data
                            ? new Date(selectedRequest.aprovacao2_data).toLocaleString('pt-BR')
                            : '—'}
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedRequest.aprovacao2_observacao && (
                    <div className="mt-1 p-2 rounded bg-white/90 border border-teal-200 text-teal-950 text-xs">
                      <strong>Parecer 2ª Aprovação:</strong> {selectedRequest.aprovacao2_observacao}
                    </div>
                  )}
                </div>

                {selectedRequest.status === 'pendente' &&
                  selectedRequest.aprovacao1_status === 'aprovada' &&
                  (!selectedRequest.aprovacao2_status ||
                    selectedRequest.aprovacao2_status === 'pendente') && (
                    <div className="pt-1 flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => {
                          setApprovalTargetRequest(selectedRequest)
                          setApprovalEtapa('aprovacao2')
                          setApprovalModalOpen(true)
                        }}
                        disabled={!isDiretorOrAdmin}
                        className="h-7 text-xs bg-teal-700 hover:bg-teal-800 text-white gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Realizar 2ª Aprovação da Diretoria</span>
                      </Button>
                    </div>
                  )}
              </div>

              {/* Bloco 5: Auditoria de Prazos */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  5. Auditoria de Prazos Estatutários
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    className={`rounded p-2 border ${
                      selectedRequest.carencia_valida
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <strong>Carência (180 dias): </strong>
                    <span>
                      {selectedRequest.carencia_valida ? 'Cumprida' : 'Violada'} (
                      {selectedRequest.carencia_dias_cumpridos} dias cumpridos)
                    </span>
                  </div>

                  <div
                    className={`rounded p-2 border ${
                      selectedRequest.prescricao_valida
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <strong>Prescrição Estatutária: </strong>
                    <span>
                      {selectedRequest.prescricao_valida ? 'Regular' : 'Prescrito'} (
                      {selectedRequest.prescricao_dias_decorridos} dias decorridos do fato)
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 6: Documentos Anexados */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Archive className="h-4 w-4 text-teal-700" />
                  6. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedRequest.doc_solicitante && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          `${selectedRequest.id}-doc_solicitante`,
                          () =>
                            getBenefitRequestFileUrl(
                              selectedRequest,
                              selectedRequest.doc_solicitante,
                              false,
                            ),
                          selectedRequest.doc_solicitante,
                        )
                      }
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      {attachmentBusyId === `${selectedRequest.id}-doc_solicitante` ? (
                        <BlobLoader className="h-3.5 w-3.5 text-teal-700 shrink-0 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      )}
                    </button>
                  )}

                  {selectedRequest.doc_obito && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          `${selectedRequest.id}-doc_obito`,
                          () =>
                            getBenefitRequestFileUrl(
                              selectedRequest,
                              selectedRequest.doc_obito,
                              false,
                            ),
                          selectedRequest.doc_obito,
                        )
                      }
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      {attachmentBusyId === `${selectedRequest.id}-doc_obito` ? (
                        <BlobLoader className="h-3.5 w-3.5 text-teal-700 shrink-0 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      )}
                    </button>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          `${selectedRequest.id}-doc_casamento_uniao`,
                          () =>
                            getBenefitRequestFileUrl(
                              selectedRequest,
                              selectedRequest.doc_casamento_uniao,
                              false,
                            ),
                          selectedRequest.doc_casamento_uniao,
                        )
                      }
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      {attachmentBusyId === `${selectedRequest.id}-doc_casamento_uniao` ? (
                        <BlobLoader className="h-3.5 w-3.5 text-teal-700 shrink-0 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      )}
                    </button>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          `${selectedRequest.id}-doc_nascimento`,
                          () =>
                            getBenefitRequestFileUrl(
                              selectedRequest,
                              selectedRequest.doc_nascimento,
                              false,
                            ),
                          selectedRequest.doc_nascimento,
                        )
                      }
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      {attachmentBusyId === `${selectedRequest.id}-doc_nascimento` ? (
                        <BlobLoader className="h-3.5 w-3.5 text-teal-700 shrink-0 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      )}
                    </button>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          `${selectedRequest.id}-doc_boletim_ocorrencia`,
                          () =>
                            getBenefitRequestFileUrl(
                              selectedRequest,
                              selectedRequest.doc_boletim_ocorrencia,
                              false,
                            ),
                          selectedRequest.doc_boletim_ocorrencia,
                        )
                      }
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      {attachmentBusyId === `${selectedRequest.id}-doc_boletim_ocorrencia` ? (
                        <BlobLoader className="h-3.5 w-3.5 text-teal-700 shrink-0 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      )}
                    </button>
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
                  {/* Rejeição direta emergencial com motivo */}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRejecting(true)}
                    disabled={actionLoading}
                    className="text-red-600 border-red-200 hover:bg-red-50 gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    Rejeitar Diretamente
                  </Button>

                  {/* Se triagem ok e 1ª pendente, atalho direto para a 1ª Aprovação */}
                  {selectedRequest.triagem_status === 'aprovada' &&
                    (!selectedRequest.aprovacao1_status ||
                      selectedRequest.aprovacao1_status === 'pendente') && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setApprovalTargetRequest(selectedRequest)
                          setApprovalEtapa('aprovacao1')
                          setApprovalModalOpen(true)
                          setDetailModalOpen(false)
                        }}
                        disabled={!isDiretorOrAdmin}
                        className="bg-indigo-700 hover:bg-indigo-800 text-white gap-1"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Abrir 1ª Aprovação (Definir Valor)
                      </Button>
                    )}

                  {/* Se 1ª aprovada e 2ª pendente, atalho direto para a 2ª Aprovação */}
                  {selectedRequest.aprovacao1_status === 'aprovada' &&
                    (!selectedRequest.aprovacao2_status ||
                      selectedRequest.aprovacao2_status === 'pendente') && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setApprovalTargetRequest(selectedRequest)
                          setApprovalEtapa('aprovacao2')
                          setApprovalModalOpen(true)
                          setDetailModalOpen(false)
                        }}
                        disabled={!isDiretorOrAdmin}
                        className="bg-teal-700 hover:bg-teal-800 text-white gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Abrir 2ª Aprovação (Homologação Final)
                      </Button>
                    )}
                </div>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal de entrada manual (Balcão) */}
      <BalcaoBenefitRequestModal
        open={balcaoModalOpen}
        onOpenChange={setBalcaoModalOpen}
        registradorNome={user?.nome_completo || user?.name || user?.email || 'Balcão'}
        onCreated={() => fetchRequestsList()}
      />

      {/* Modal de Triagem da Atendente */}
      <BenefitTriagemModal
        open={triagemModalOpen}
        onOpenChange={setTriagemModalOpen}
        request={triagemTargetRequest}
        atendenteNome={user?.nome_completo || user?.name || user?.email || 'Atendente'}
        onTriagemSaved={(updated) => {
          fetchRequestsList()
          if (selectedRequest && selectedRequest.id === updated.id) {
            setSelectedRequest(updated)
          }
        }}
      />

      {/* Modal de 1ª e 2ª Aprovação da Diretoria */}
      <BenefitApprovalModal
        open={approvalModalOpen}
        onOpenChange={setApprovalModalOpen}
        request={approvalTargetRequest}
        etapa={approvalEtapa}
        currentDiretorCpf={user?.member_cpf}
        currentDiretorNome={user?.nome_completo || user?.name}
        assinaturaEhDiretoria={isAssinaturaDiretoria}
        onApprovalSaved={(updated) => {
          fetchRequestsList()
          if (selectedRequest && selectedRequest.id === updated.id) {
            setSelectedRequest(updated)
          }
          if (canAccessPayments) {
            fetchPaymentsList()
          }
        }}
      />
    </div>
  )
}

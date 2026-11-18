import React, { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  UserCheck,
  CheckCircle2,
  XCircle,
  FileText,
  CreditCard,
  Users2,
  ShieldCheck,
  Download,
  Loader2,
  Printer,
  Clock,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react'
import { AdhesionRequest } from '@/types/association'
import { formatCpf, normalizeCpf, normalizeNameComparable } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { getSituacaoLabel, getGrauParentescoLabel } from '@/lib/constants/dependents'
import {
  getAdhesionFileUrl,
  reviewAdhesionRequest,
  approveFirstStageAdhesion,
  approveAdhesionRequest,
  rejectAdhesionRequest,
} from '@/services/adhesions'
import {
  getAdhesionFormHtml,
  fetchAdhesionAttachmentDataUrl,
  regenerateAdhesionFichaPdf,
  AdhesionDataUrls,
} from '@/services/adhesionPdfService'
import { useAuth } from '@/contexts/AuthContext'
import { normalizeCpf as normalizeCpfLib } from '@/lib/cpf'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import { printDedicatedHtml } from '@/lib/printHelper'
import { openBackendFileUrl } from '@/lib/publicUrls'

interface AdhesionDetailModalProps {
  request: AdhesionRequest | null
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export const AdhesionDetailModal: React.FC<AdhesionDetailModalProps> = ({
  request,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { user } = useAuth()
  const [isApproving, setIsApproving] = useState(false)
  const [isRejecting, setIsRejecting] = useState(false)
  const [isReviewing, setIsReviewing] = useState(false)
  const [isApprovingStage1, setIsApprovingStage1] = useState(false)
  const [rejectMode, setRejectMode] = useState(false)
  const [motivoRejeicao, setMotivoRejeicao] = useState('')
  const [observacaoEtapa, setObservacaoEtapa] = useState('')
  // Valor mensal da adesão (padrão 105): gravado no cadastro na homologação;
  // editável pelo atendente/diretor no balcão antes de aprovar a ficha.
  const [valorMensal, setValorMensal] = useState('105')
  // Direito adquirido (recadastramento): valor JÁ gravado no associado em members.
  // Recadastramento não recalcula valor — preserva o atual, mesmo se a ficha antiga
  // veio do portal sem valormensal (gravada como 0).
  const [valorAssociado, setValorAssociado] = useState<number | null>(null)
  const [buscandoValorAssociado, setBuscandoValorAssociado] = useState(false)
  const isRecadastramento = request?.modo === 'recadastramento'
  const [justificativaValor, setJustificativaValor] = useState('')
  const [valorAlterado, setValorAlterado] = useState(false)
  const [isPrinting, setIsPrinting] = useState(false)
  // Ocupado enquanto anexo é baixado (blob) para abrir em nova aba
  const [attachmentBusy, setAttachmentBusy] = useState<string | null>(null)
  // Regeração da ficha em PDF (documentos arquivados sem assinatura/selfie)
  const [isRegenerating, setIsRegenerating] = useState(false)

  const dependentes = request?.dependentes_json || []

  // Deduplicação defensiva na pré-visualização (ex: se o JSON contiver itens repetidos)
  const dedupedDependentes = React.useMemo(() => {
    const seenCpf = new Set<string>()
    const seenName = new Set<string>()
    const result: typeof dependentes = []

    for (const dep of dependentes) {
      if (!dep.nome || !dep.nome.trim()) continue
      const cleanDepCpf = dep.cpf_dep ? normalizeCpf(dep.cpf_dep) : ''
      const nameComp = normalizeNameComparable(dep.nome)

      if (cleanDepCpf && cleanDepCpf.length === 11) {
        if (seenCpf.has(cleanDepCpf)) continue
        seenCpf.add(cleanDepCpf)
      } else if (nameComp) {
        if (seenName.has(nameComp)) continue
        seenName.add(nameComp)
      }
      result.push(dep)
    }

    return result.length > 0 ? result : dependentes
  }, [dependentes])

  React.useEffect(() => {
    if (isOpen) {
      setValorMensal(String(request?.valormensal ?? 105))
      setJustificativaValor('')
      setValorAlterado(false)
    }
  }, [isOpen, request])

  // Recadastramento: buscar o valormensal ATUAL do associado em members (por CPF)
  // e usá-lo como valor do campo, pois é o "direito adquirido" dele — não 0 da ficha
  // antiga e não o padrão 105.
  React.useEffect(() => {
    if (!isOpen || !request || !isRecadastramento) return
    const cleanCpf = normalizeCpfLib(request.cpf)
    if (!cleanCpf || cleanCpf.length !== 11) return
    let cancelled = false
    setBuscandoValorAssociado(true)
    pb.collection('members')
      .getFirstListItem(`cpf ~ '${cleanCpf}'`)
      .then((m) => {
        if (cancelled) return
        const v = Number((m as unknown as { valormensal?: number })?.valormensal ?? 0)
        setValorAssociado(v > 0 ? v : null)
        // Preenche o campo com o valor real do associado (não 0, não 105)
        setValorMensal(v > 0 ? String(v) : String(request.valormensal ?? 105))
      })
      .catch(() => {
        if (cancelled) return
        // Associado não localizado: mantém comportamento anterior
        setValorAssociado(null)
        setValorMensal(String(request.valormensal ?? 105))
      })
      .finally(() => {
        if (!cancelled) setBuscandoValorAssociado(false)
      })
    return () => {
      cancelled = true
    }
  }, [isOpen, request, isRecadastramento])

  if (!request) return null

  const userPerfil = (user?.perfil || '').toLowerCase()
  const isAdmin = userPerfil === 'admin'
  const isAnalista = userPerfil === 'analista'
  const isAtendente = userPerfil === 'atendente'

  const userName = user?.nome_completo || user?.name || user?.email || 'Administrador'
  const isFinalizado = request.status === 'aprovada' || request.status === 'rejeitada'

  // Arquivos
  const assinaturaUrl = getAdhesionFileUrl(request, request.assinatura_arquivo)
  const docUrl = getAdhesionFileUrl(request, request.documento_foto)
  const selfieUrl = getAdhesionFileUrl(request, request.selfie_documento)

  // Caminho PRINCIPAL para abrir anexo do backend em nova aba: baixa via fetch
  // autenticado dentro do app e abre via URL de blob local (URL.createObjectURL).
  // NUNCA navegar direto para a URL do backend: o domínio interno é bloqueado pelo
  // navegador na navegação de topo (a aba reservada mostra o progresso do download).
  const handleOpenAttachment = async (openId: string, url: string | null | undefined) => {
    if (!url || attachmentBusy) return
    setAttachmentBusy(openId)
    try {
      const ok = await openBackendFileUrl(url, { filename: openId })
      if (!ok) {
        toast({
          title: 'Não foi possível abrir o anexo',
          description: 'Falha ao baixar o arquivo no servidor. Tente novamente.',
          variant: 'destructive',
        })
      }
    } finally {
      setAttachmentBusy(null)
    }
  }

  const handlePrint = async () => {
    setIsPrinting(true)
    try {
      let dataUrls: AdhesionDataUrls = {}
      try {
        const [assinaturaDataUrl, documentoFotoDataUrl, selfieDocumentoDataUrl] = await Promise.all(
          [
            fetchAdhesionAttachmentDataUrl(request, request.assinatura_arquivo),
            fetchAdhesionAttachmentDataUrl(request, request.documento_foto),
            fetchAdhesionAttachmentDataUrl(request, request.selfie_documento),
          ],
        )
        dataUrls = {
          assinaturaDataUrl,
          documentoFotoDataUrl,
          selfieDocumentoDataUrl,
        }
      } catch (dataUrlErr) {
        console.warn('Falha ao carregar imagens para impressão da ficha:', dataUrlErr)
      }

      const html = getAdhesionFormHtml(request, dataUrls)

      await printDedicatedHtml(html, {
        title: `Ficha_${request.modo === 'adesao' ? 'Adesao' : 'Atualizacao'}_${request.nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: false,
        pageMargins: '6mm 10mm',
      })
    } catch (err) {
      console.error('Falha ao imprimir ficha de adesão:', err)
      window.print()
    } finally {
      setIsPrinting(false)
    }
  }

  // Regera a ficha em PDF arquivada (substitui o documento existente, idempotente
  // pela descrição contendo o id do pedido). Disponível para fichas APROVADAS.
  const handleRegeneratePdf = async () => {
    if (
      !window.confirm(
        `Regerar a ficha em PDF de ${request.nome}? O documento arquivado será substituído (sem duplicar), agora incluindo assinatura, documento oficial e selfie embutidos.`,
      )
    ) {
      return
    }
    setIsRegenerating(true)
    try {
      const res = await regenerateAdhesionFichaPdf(request)
      toast({
        title: 'Ficha regerada com sucesso!',
        description: res.message,
      })
      onSuccess()
    } catch (err: any) {
      console.error('Falha ao regerar ficha em PDF:', err)
      toast({
        title: 'Erro ao regerar ficha',
        description: err?.message || 'Falha ao gerar/substituir o PDF arquivado.',
        variant: 'destructive',
      })
    } finally {
      setIsRegenerating(false)
    }
  }

  // Ação 1: Atendente revisa documentos e encaminha para 1ª Aprovação
  const handleReview = async () => {
    if (
      !window.confirm(
        `Confirma a REVISÃO documental da ficha de ${request.nome}? A solicitação será encaminhada para 1ª Aprovação (Analista/Admin).`,
      )
    ) {
      return
    }

    setIsReviewing(true)
    try {
      await reviewAdhesionRequest(request.id, userName, observacaoEtapa)
      toast({
        title: 'Ficha Revisada com Sucesso!',
        description: `A ficha de ${request.nome} foi revisada e enviada para a 1ª Aprovação dos analistas/administradores.`,
      })
      setObservacaoEtapa('')
      onSuccess()
      onClose()
    } catch (err: any) {
      toast({
        title: 'Erro ao revisar ficha',
        description: err?.message || 'Falha ao atualizar o estágio da ficha.',
        variant: 'destructive',
      })
    } finally {
      setIsReviewing(false)
    }
  }

  // Ação 2: Analista ou Admin emite a 1ª Aprovação
  const handleFirstApproval = async () => {
    if (
      !window.confirm(
        `Confirma a 1ª APROVAÇÃO técnica da ficha de ${request.nome}? A solicitação será encaminhada para homologação final do Administrador.`,
      )
    ) {
      return
    }

    setIsApprovingStage1(true)
    try {
      await approveFirstStageAdhesion(request.id, userName, observacaoEtapa)
      toast({
        title: '1ª Aprovação Realizada!',
        description: `A ficha de ${request.nome} recebeu a 1ª aprovação e aguarda homologação definitiva pelo Administrador.`,
      })
      setObservacaoEtapa('')
      onSuccess()
      onClose()
    } catch (err: any) {
      toast({
        title: 'Erro na 1ª aprovação',
        description: err?.message || 'Falha ao registrar aprovação.',
        variant: 'destructive',
      })
    } finally {
      setIsApprovingStage1(false)
    }
  }

  // Ação 3: Admin homologa definitivamente (ÚNICA que grava member, dependentes e gera PDF)
  const handleApprove = async () => {
    // Direito adquirido (recadastramento): alterar o valor mensal exige justificativa
    if (isRecadastramento && valorAlterado && !justificativaValor.trim()) {
      toast({
        title: 'Justificativa obrigatória',
        description:
          'Informe a justificativa da alteração do valor mensal (direito adquirido) antes de homologar.',
        variant: 'destructive',
      })
      return
    }

    if (
      !window.confirm(
        `Confirma a 2ª APROVAÇÃO / HOMOLOGAÇÃO desta ficha para ${request.nome}? Os dados serão salvos definitivamente no sistema (associado, dependentes e arquivamento da ficha).`,
      )
    ) {
      return
    }

    setIsApproving(true)
    try {
      // Justificativa da alteração do valor vai anexada à observação da homologação (auditoria)
      const obsHomologacao = [observacaoEtapa, justificativaValor.trim()]
        .filter((s) => s.trim().length > 0)
        .map((s) => s.trim())
        .join(' | ')
      const { archiveResult } = await approveAdhesionRequest(
        request,
        userName,
        obsHomologacao,
        Number(valorMensal) || 105,
      )
      const archivedMsg =
        archiveResult && archiveResult.archivedCount > 0
          ? ` Ficha em PDF foi gravada na pasta de documentos do associado.`
          : ''
      toast({
        title: 'Ficha Homologada com Sucesso!',
        description: `O associado ${request.nome} foi devidamente gravado na base do sistema.${archivedMsg}`,
      })
      setObservacaoEtapa('')
      onSuccess()
      onClose()
    } catch (err: any) {
      toast({
        title: 'Erro ao homologar ficha',
        description: err?.message || 'Falha ao gravar no banco de dados.',
        variant: 'destructive',
      })
    } finally {
      setIsApproving(false)
    }
  }

  const handleReject = async () => {
    if (!motivoRejeicao.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Por favor, informe a justificativa da rejeição.',
        variant: 'destructive',
      })
      return
    }

    setIsRejecting(true)
    try {
      await rejectAdhesionRequest(request.id, motivoRejeicao, userName)
      toast({
        title: 'Ficha Rejeitada',
        description: 'A candidatura foi marcada como rejeitada no sistema.',
      })
      setRejectMode(false)
      setMotivoRejeicao('')
      onSuccess()
      onClose()
    } catch (err: any) {
      toast({
        title: 'Erro ao rejeitar',
        description: err?.message || 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setIsRejecting(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="border-b border-slate-200 pb-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/logo-campec.png"
                alt="Logo CAMPEC"
                className="h-10 w-auto max-w-[120px] object-contain rounded bg-white p-0.5 border border-slate-200 shadow-xs"
              />
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <DialogTitle className="text-lg font-bold text-slate-800">
                    Ficha de {request.modo === 'adesao' ? 'Adesão' : 'Atualização Cadastral'}
                  </DialogTitle>
                  <Badge
                    className={
                      request.modo === 'adesao'
                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                        : 'bg-teal-100 text-teal-800 border-teal-300'
                    }
                  >
                    {request.modo === 'adesao' ? 'Nova Adesão' : 'Atualização Cadastral'}
                  </Badge>
                  <Badge
                    className={
                      request.status === 'pendente'
                        ? 'bg-blue-100 text-blue-800 border-blue-300'
                        : request.status === 'revisada'
                          ? 'bg-purple-100 text-purple-800 border-purple-300'
                          : request.status === 'aprovada_1'
                            ? 'bg-amber-100 text-amber-800 border-amber-300'
                            : request.status === 'aprovada'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-red-100 text-red-800 border-red-300'
                    }
                  >
                    {request.status === 'pendente'
                      ? 'Aguardando Revisão'
                      : request.status === 'revisada'
                        ? 'Aguardando 1ª Aprovação'
                        : request.status === 'aprovada_1'
                          ? 'Aguardando 2ª Aprovação'
                          : request.status === 'aprovada'
                            ? 'Homologada / Aprovada'
                            : 'Rejeitada'}
                  </Badge>
                </div>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  CAMPEC &bull; Associação dos Policiais Militares &bull; Protocolo:{' '}
                  <span className="font-mono font-semibold">{request.id}</span> &bull; Enviada em:{' '}
                  {new Date(request.created).toLocaleString('pt-BR')}
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 py-3">
          {/* Timeline dos 3 Estágios de Aprovação */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-teal-600" />
              Fluxo de Aprovação em 3 Estágios
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {/* Estágio 1: Revisão Documental */}
              <div
                className={`p-2.5 rounded border text-xs ${
                  request.revisado_por ||
                  request.status === 'revisada' ||
                  request.status === 'aprovada_1' ||
                  request.status === 'aprovada'
                    ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                    : request.status === 'pendente'
                      ? 'bg-blue-50 border-blue-300 text-blue-900 font-medium ring-1 ring-blue-300'
                      : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold">Revisão Documental</span>
                  {request.revisado_por ||
                  (request.status !== 'pendente' && request.status !== 'rejeitada') ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Badge variant="outline" className="text-[10px] px-1 py-0">
                      Atendente
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  {request.revisado_por ? (
                    <>
                      Revisado por <strong>{request.revisado_por}</strong>
                      {request.data_revisao && (
                        <span className="block text-[10px] text-slate-500">
                          {new Date(request.data_revisao).toLocaleString('pt-BR')}
                        </span>
                      )}
                    </>
                  ) : (
                    'Conferência de anexos e dados pelo perfil Atendente'
                  )}
                </p>
                {request.revisao_observacao && (
                  <p className="mt-1 text-[11px] italic bg-white/70 p-1 rounded border border-emerald-200">
                    Obs: {request.revisao_observacao}
                  </p>
                )}
              </div>

              {/* Estágio 2: 1ª Aprovação */}
              <div
                className={`p-2.5 rounded border text-xs ${
                  request.aprovacao1_status === 'aprovada' ||
                  request.status === 'aprovada_1' ||
                  request.status === 'aprovada'
                    ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                    : request.status === 'revisada'
                      ? 'bg-purple-50 border-purple-300 text-purple-900 font-medium ring-1 ring-purple-300'
                      : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold">1ª Aprovação</span>
                  {request.aprovacao1_status === 'aprovada' || request.status === 'aprovada' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Badge variant="outline" className="text-[10px] px-1 py-0">
                      Analista/Admin
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  {request.aprovacao1_por ? (
                    <>
                      Aprovado por <strong>{request.aprovacao1_por}</strong>
                      {request.aprovacao1_data && (
                        <span className="block text-[10px] text-slate-500">
                          {new Date(request.aprovacao1_data).toLocaleString('pt-BR')}
                        </span>
                      )}
                    </>
                  ) : (
                    'Análise cadastral por Analista ou Administrador'
                  )}
                </p>
                {request.aprovacao1_observacao && (
                  <p className="mt-1 text-[11px] italic bg-white/70 p-1 rounded border border-emerald-200">
                    Obs: {request.aprovacao1_observacao}
                  </p>
                )}
              </div>

              {/* Estágio 3: 2ª Aprovação / Homologação */}
              <div
                className={`p-2.5 rounded border text-xs ${
                  request.status === 'aprovada'
                    ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                    : request.status === 'aprovada_1'
                      ? 'bg-amber-50 border-amber-300 text-amber-900 font-medium ring-1 ring-amber-300'
                      : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold">2ª Aprovação (Homologação)</span>
                  {request.status === 'aprovada' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1 py-0 text-amber-800 border-amber-300"
                    >
                      Só Admin
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  {request.status === 'aprovada' ? (
                    <>
                      Homologado por{' '}
                      <strong>{request.aprovacao2_por || request.decidido_por || 'Admin'}</strong>
                      {request.data_decisao && (
                        <span className="block text-[10px] text-slate-500">
                          {new Date(request.data_decisao).toLocaleString('pt-BR')}
                        </span>
                      )}
                    </>
                  ) : (
                    'Gravação na base (associado, dependentes e ficha PDF)'
                  )}
                </p>
                {request.aprovacao2_observacao && (
                  <p className="mt-1 text-[11px] italic bg-white/70 p-1 rounded border border-emerald-200">
                    Obs: {request.aprovacao2_observacao}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Dados Pessoais */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5 border-b border-teal-100 pb-1">
              <UserCheck className="h-4 w-4 text-teal-600" />
              1. Dados Pessoais do Titular
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <span className="text-slate-500 block">Nome Completo:</span>
                <span className="font-bold text-slate-800">{request.nome}</span>
              </div>
              <div>
                <span className="text-slate-500 block">CPF:</span>
                <span className="font-semibold text-slate-800">{formatCpf(request.cpf)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Data de Nascimento:</span>
                <span className="text-slate-800">
                  {request.dtanasc
                    ? new Date(request.dtanasc).toLocaleDateString('pt-BR')
                    : 'Não informada'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Direito ao Seguro:</span>
                <Badge
                  className={
                    request.direito_seguro === 'N'
                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  }
                >
                  {request.direito_seguro === 'N' ? 'Não (Sem direito)' : 'Sim (Habilitado)'}
                </Badge>
              </div>
              <div>
                <span className="text-slate-500 block">Telefone / WhatsApp:</span>
                <span className="text-slate-800">{request.telefone || 'Não informado'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">E-mail:</span>
                <span className="text-slate-800">{request.email || 'Não informado'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Categoria Oficial:</span>
                <span className="text-slate-800 font-semibold">
                  {getCategoriaLabel(request.categoria, true)}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <span className="text-slate-500 block">Endereço Residencial:</span>
                <span className="text-slate-800">
                  {request.endereco
                    ? [
                        request.numero
                          ? `${request.endereco}, ${request.numero}`
                          : request.endereco,
                        request.compl,
                        request.bairro,
                        [request.cidade, request.estado].filter(Boolean).join('/'),
                        request.cep ? `CEP: ${request.cep}` : '',
                      ]
                        .filter(Boolean)
                        .join(', ')
                    : 'Não informado'}
                </span>
              </div>
            </div>
          </div>

          {/* Forma de Pagamento e Dados Bancários */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5 border-b border-teal-100 pb-1">
              <CreditCard className="h-4 w-4 text-teal-600" />
              2. Forma de Pagamento da Mensalidade
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <span className="text-slate-500 block">Opção Escolhida:</span>
                <Badge variant="outline" className="text-xs font-semibold mt-0.5">
                  {getFormaDescontoLabel(request.formadesconto, true)}
                </Badge>
              </div>

              {/* Valor mensal a gravar no cadastro. Em recadastramento é o
                  "direito adquirido" (valor atual do associado em members), preenchido
                  automaticamente; editável somente com justificativa. Em adesão,
                  calculado pela ficha (padrão 105). Não altera o valor das cobranças. */}
              {!isFinalizado && (
                <div className="col-span-2 sm:col-span-3 space-y-1">
                  <Label htmlFor="adhesion-valor-mensal" className="text-slate-500 block">
                    Valor Mensal (cadastro):
                    {isRecadastramento && (
                      <span className="ml-1.5 text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded px-1.5 py-0.5 uppercase tracking-wide">
                        Direito adquirido
                      </span>
                    )}
                  </Label>
                  {buscandoValorAssociado ? (
                    <div className="h-7 flex items-center gap-1.5 text-xs text-slate-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Buscando valor atual do associado...
                    </div>
                  ) : (
                    <>
                      <Input
                        id="adhesion-valor-mensal"
                        type="number"
                        min={0}
                        step="0.01"
                        className="h-7 text-xs mt-0.5"
                        value={valorMensal}
                        onChange={(e) => {
                          setValorMensal(e.target.value)
                          // Em recadastramento, alteração do direito adquirido exige justificativa
                          if (isRecadastramento) setValorAlterado(true)
                        }}
                      />
                      {isRecadastramento && (
                        <p className="text-[11px] text-teal-700 bg-teal-50 border border-teal-100 rounded px-2 py-1">
                          <ShieldCheck className="h-3 w-3 inline mr-1 -mt-0.5" />
                          Em atualização cadastral o valor mensal é{' '}
                          <strong>direito adquirido</strong>: o sistema preserva o valor já gravado
                          no cadastro do associado
                          {valorAssociado !== null && (
                            <strong> (R$ {valorAssociado.toFixed(2).replace('.', ',')})</strong>
                          )}
                          . Altere somente se houver justificativa aprovada pela Diretoria.
                        </p>
                      )}
                      {isRecadastramento && valorAlterado && (
                        <Textarea
                          placeholder="Justificativa da alteração do valor mensal (obrigatória se alterar o direito adquirido)..."
                          value={justificativaValor}
                          onChange={(e) => setJustificativaValor(e.target.value)}
                          rows={2}
                          className="text-xs bg-white"
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {request.formadesconto === 2 && (
                <>
                  <div>
                    <span className="text-slate-500 block">Banco:</span>
                    <span className="font-semibold text-slate-800">{request.banco || '-'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Agência:</span>
                    <span className="text-slate-800">
                      {request.agencia || '-'} {request.dgagen ? `(Dígito: ${request.dgagen})` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Conta Corrente:</span>
                    <span className="text-slate-800">
                      {request.conta || '-'} {request.dgconta ? `(Dígito: ${request.dgconta})` : ''}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Dependentes / Beneficiários */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-teal-100 pb-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                <Users2 className="h-4 w-4 text-teal-600" />
                3. Dependentes e Beneficiários Inclusos ({dedupedDependentes.length})
              </h4>
              {dependentes.length > dedupedDependentes.length && (
                <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  {dependentes.length - dedupedDependentes.length} duplicado(s) ocultado(s) na
                  visualização
                </span>
              )}
            </div>
            {dedupedDependentes.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Nenhum dependente cadastrado na ficha.
              </p>
            ) : (
              <div className="space-y-1.5">
                {dedupedDependentes.map((dep, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2 rounded bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{dep.nome}</span>
                      {dep.cpf_dep && (
                        <span className="text-slate-500 ml-2 font-mono">
                          CPF: {formatCpf(dep.cpf_dep)}
                        </span>
                      )}
                      {dep.dtanasc && (
                        <span className="text-slate-500 ml-2">
                          Nasc: {new Date(dep.dtanasc).toLocaleDateString('pt-BR')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge className="text-[10px] bg-slate-200 text-slate-800 border-none">
                        Grau: {getGrauParentescoLabel(dep.grau_parentesco)}
                      </Badge>
                      <Badge className="text-[10px] bg-teal-100 text-teal-800 border-teal-200">
                        {getSituacaoLabel(dep.situacao)}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Declarações Confirmadas */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5 border-b border-teal-100 pb-1">
              <ShieldCheck className="h-4 w-4 text-teal-600" />
              4. Declarações e Confirmações
            </h4>
            <div className="space-y-1 text-xs">
              {request.modo === 'adesao' && (
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className={`h-4 w-4 ${
                      request.declaracao_maior_70 ? 'text-emerald-600' : 'text-slate-300'
                    }`}
                  />
                  <span className="text-slate-700">
                    Ciente de que sendo maior de 70 anos{' '}
                    <strong className="text-red-600">NÃO TEM DIREITO AO SEGURO</strong> (Auxílio
                    Funeral).
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`h-4 w-4 ${
                    request.declaracao_estatuto ? 'text-emerald-600' : 'text-slate-300'
                  }`}
                />
                <span className="text-slate-700">
                  Declara ter conhecimento do Estatuto Social e Regimento Interno, acatando todos os
                  itens.
                </span>
              </div>
            </div>
          </div>

          {/* Documentos e Assinatura Virtual */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5 border-b border-teal-100 pb-1">
              <FileText className="h-4 w-4 text-teal-600" />
              5. Validação de Identidade (Arquivos e Assinatura)
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Foto do Documento */}
              <div className="border border-slate-200 rounded p-2 text-center bg-slate-50/50 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block truncate">
                  Foto do Documento
                </span>
                {docUrl ? (
                  <div className="space-y-1">
                    {docUrl.toLowerCase().endsWith('.pdf') ? (
                      <div className="h-28 flex flex-col items-center justify-center bg-white border border-slate-200 rounded">
                        <FileText className="h-8 w-8 text-teal-600 mb-1" />
                        <span className="text-[10px] text-slate-500">Documento PDF</span>
                      </div>
                    ) : (
                      <img
                        src={docUrl}
                        alt="Foto do Documento"
                        className="h-28 w-full object-cover rounded border border-slate-200"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(request.documento_foto || 'documento', docUrl)
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:underline font-medium"
                    >
                      <Download className="h-3 w-3" /> Abrir / Baixar
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-6">Não anexado</p>
                )}
              </div>

              {/* Selfie Segurando Documento */}
              <div className="border border-slate-200 rounded p-2 text-center bg-slate-50/50 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block truncate">
                  Selfie c/ Documento
                </span>
                {selfieUrl ? (
                  <div className="space-y-1">
                    <img
                      src={selfieUrl}
                      alt="Selfie Segurando Documento"
                      className="h-28 w-full object-cover rounded border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(request.selfie_documento || 'selfie', selfieUrl)
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:underline font-medium"
                    >
                      <Download className="h-3 w-3" /> Abrir / Baixar
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-6">Não anexado</p>
                )}
              </div>

              {/* Assinatura Virtual */}
              <div className="border border-slate-200 rounded p-2 text-center bg-slate-50/50 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block truncate">
                  Assinatura Virtual
                </span>
                {assinaturaUrl ? (
                  <div className="space-y-1">
                    <div className="h-28 flex items-center justify-center bg-white border border-slate-200 rounded p-1">
                      <img
                        src={assinaturaUrl}
                        alt="Assinatura Virtual"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenAttachment(
                          request.assinatura_arquivo || 'assinatura',
                          assinaturaUrl,
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:underline font-medium"
                    >
                      <Download className="h-3 w-3" /> Ver Assinatura
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-6">Não anexado</p>
                )}
              </div>
            </div>
          </div>

          {/* Histórico da Decisão (se já decidido) */}
          {isFinalizado && (
            <div
              className={`rounded-lg border p-3 text-xs space-y-1 ${
                request.status === 'aprovada'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                {request.status === 'aprovada' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-600" />
                )}
                Ficha {request.status === 'aprovada' ? 'Homologada / Aprovada' : 'Rejeitada'} por:{' '}
                {request.decidido_por || request.aprovacao2_por || 'Sistema'}
              </div>
              {request.data_decisao && (
                <p className="text-slate-600">
                  Data da decisão: {new Date(request.data_decisao).toLocaleString('pt-BR')}
                </p>
              )}
              {request.motivo_rejeicao && (
                <p className="font-medium text-red-700 mt-1">
                  Motivo da Rejeição: {request.motivo_rejeicao}
                </p>
              )}
            </div>
          )}

          {/* Campo de Observação opcional para o próximo estágio */}
          {!isFinalizado && !rejectMode && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Observação do estágio (opcional):
              </Label>
              <Textarea
                placeholder="Ex: Documentação conferida; comprovante legível; dados validados..."
                value={observacaoEtapa}
                onChange={(e) => setObservacaoEtapa(e.target.value)}
                rows={2}
                className="text-xs bg-white"
              />
            </div>
          )}

          {/* Modo de Rejeição com Justificativa */}
          {rejectMode && (
            <div className="rounded-lg border border-red-300 bg-red-50/50 p-3 space-y-2 animate-fade-in">
              <Label className="text-xs font-bold text-red-800">
                Justificativa Obrigatória da Rejeição:
              </Label>
              <Textarea
                placeholder="Informe detalhadamente por que a ficha está sendo rejeitada..."
                value={motivoRejeicao}
                onChange={(e) => setMotivoRejeicao(e.target.value)}
                rows={3}
                className="text-xs bg-white border-red-200"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRejectMode(false)}
                  className="h-8 text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleReject}
                  disabled={isRejecting || !motivoRejeicao.trim()}
                  className="h-8 text-xs bg-red-600 hover:bg-red-700 text-white font-bold"
                >
                  {isRejecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    'Confirmar Rejeição'
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-slate-200 pt-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="text-xs">
              Fechar
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrint}
              disabled={isPrinting}
              className="text-xs gap-1.5 text-slate-700"
            >
              {isPrinting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5 text-slate-500" />
              )}
              Imprimir Ficha
            </Button>
            {request.status === 'aprovada' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRegeneratePdf}
                disabled={isRegenerating}
                className="text-xs gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                title="Regera a ficha em PDF e substitui o documento arquivado (inclui assinatura, documento oficial e selfie)"
              >
                {isRegenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
                )}
                Regerar ficha em PDF
              </Button>
            )}
          </div>

          {!isFinalizado && !rejectMode && (
            <div className="flex items-center gap-2">
              {/* Botão de Rejeição (disponível para todos os perfis autorizados enquanto não finalizado) */}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setRejectMode(true)}
                disabled={isApproving || isReviewing || isApprovingStage1}
                className="text-xs gap-1"
              >
                <XCircle className="h-4 w-4" />
                Rejeitar Ficha
              </Button>

              {/* ESTÁGIO 1: Apenas 'pendente' -> Atendente (ou Admin/Analista) revisa e avança */}
              {request.status === 'pendente' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleReview}
                  disabled={isReviewing}
                  className="text-xs bg-purple-700 hover:bg-purple-800 text-white font-bold gap-1.5 shadow"
                >
                  {isReviewing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Gravando Revisão...
                    </>
                  ) : (
                    <>
                      <ArrowRight className="h-4 w-4" />
                      Revisar e Enviar p/ 1ª Aprovação
                    </>
                  )}
                </Button>
              )}

              {/* ESTÁGIO 2: Status 'revisada' -> Analista ou Admin emite 1ª aprovação */}
              {request.status === 'revisada' && (
                <>
                  {isAtendente && !isAdmin && !isAnalista ? (
                    <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded border border-amber-200">
                      <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>Aguardando 1ª aprovação por Analista ou Administrador.</span>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleFirstApproval}
                      disabled={isApprovingStage1}
                      className="text-xs bg-blue-700 hover:bg-blue-800 text-white font-bold gap-1.5 shadow"
                    >
                      {isApprovingStage1 ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Gravando 1ª Aprovação...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Emitir 1ª Aprovação (Analista/Admin)
                        </>
                      )}
                    </Button>
                  )}
                </>
              )}

              {/* ESTÁGIO 3: Status 'aprovada_1' -> Apenas Admin homologa definitivamente */}
              {request.status === 'aprovada_1' && (
                <>
                  {!isAdmin ? (
                    <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded border border-amber-200">
                      <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>Aguardando homologação final exclusiva por Administrador.</span>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleApprove}
                      disabled={isApproving}
                      className="text-xs bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold gap-1.5 shadow"
                    >
                      {isApproving ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Homologando e Gravando Base...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          2ª APROVAÇÃO / HOMOLOGAR (Admin)
                        </>
                      )}
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

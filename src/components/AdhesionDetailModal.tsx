import React, { useState } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  UserCheck,
  CheckCircle2,
  XCircle,
  FileText,
  CreditCard,
  Building,
  Users2,
  ShieldCheck,
  Calendar,
  ExternalLink,
  Download,
  AlertTriangle,
  Loader2,
  Printer,
} from 'lucide-react'
import { AdhesionRequest } from '@/types/association'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { getSituacaoLabel, getGrauParentescoLabel } from '@/lib/constants/dependents'
import {
  getAdhesionFileUrl,
  approveAdhesionRequest,
  rejectAdhesionRequest,
} from '@/services/adhesions'
import { useAuth } from '@/contexts/AuthContext'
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
  const [rejectMode, setRejectMode] = useState(false)
  const [motivoRejeicao, setMotivoRejeicao] = useState('')
  const [isPrinting, setIsPrinting] = useState(false)
  // Ocupado enquanto anexo é baixado (blob) para abrir em nova aba
  const [attachmentBusy, setAttachmentBusy] = useState<string | null>(null)

  if (!request) return null

  const userName = user?.nome_completo || user?.name || user?.email || 'Administrador'
  const isPendente = request.status === 'pendente'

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
      const escape = (s?: string | null) =>
        s
          ? String(s)
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
          : '—'

      const currentDate = new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })

      const endereco = request.endereco
        ? `${request.endereco}, ${request.numero || 'S/N'}${request.compl ? ` - ${request.compl}` : ''} - ${request.bairro || ''}, ${request.cidade || ''}/${request.estado || ''} - CEP: ${request.cep || ''}`
        : 'Não informado'

      const dependentesRows =
        dependentes.length === 0
          ? '<p style="font-size: 8pt; color: #64748b; font-style: italic; margin: 4px 0;">Nenhum dependente cadastrado.</p>'
          : dependentes
              .map(
                (dep) => `
            <div style="display: flex; justify-content: space-between; padding: 4px 6px; background: #fff; border: 1px solid #e2e8f0; border-radius: 4px; margin-bottom: 4px; font-size: 7.5pt;">
              <div>
                <strong>${escape(dep.nome)}</strong>
                ${dep.cpf_dep ? `<span style="color: #64748b; font-family: monospace; margin-left: 8px;">CPF: ${escape(formatCpf(dep.cpf_dep))}</span>` : ''}
                ${dep.dtanasc ? `<span style="color: #64748b; margin-left: 8px;">Nasc: ${escape(new Date(dep.dtanasc).toLocaleDateString('pt-BR'))}</span>` : ''}
              </div>
              <div>
                <span class="badge-pill">Grau: ${escape(getGrauParentescoLabel(dep.grau_parentesco))}</span>
                <span class="badge-pill badge-pill-success" style="margin-left: 4px;">${escape(getSituacaoLabel(dep.situacao))}</span>
              </div>
            </div>
          `,
              )
              .join('')

      const html = `
        <div class="print-container">
          <!-- Cabeçalho -->
          <div class="inst-header">
            <div class="inst-header-left">
              <img src="/logo-campec.png" alt="Logo CAMPEC" class="inst-logo" />
              <div class="inst-titles">
                <h1>CAMPEC &bull; Associação dos Policiais Militares</h1>
                <p>Sistema Integrado de Gestão &bull; Ficha de Adesão e Cadastro</p>
                <h2>FICHA DE ${escape(request.modo === 'adesao' ? 'ADESÃO' : 'ATUALIZAÇÃO CADASTRAL')}</h2>
              </div>
            </div>

            <div class="inst-meta">
              <div>Protocolo: <strong class="font-mono">${escape(request.id)}</strong></div>
              <div>Status: <strong>${escape(request.status.toUpperCase())}</strong></div>
              <div>Emissão: <strong>${escape(currentDate)}</strong></div>
            </div>
          </div>

          <!-- Bloco 1: Dados Pessoais -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">1. Dados Pessoais do Titular</h3>
              <span class="badge-pill badge-pill-success">${escape(getCategoriaLabel(request.categoria, true))}</span>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome Completo:</span>
                <span class="data-value">${escape(request.nome)}</span>
              </div>
              <div>
                <span class="data-label">CPF:</span>
                <span class="data-value mono">${escape(formatCpf(request.cpf))}</span>
              </div>
              <div>
                <span class="data-label">Data de Nascimento:</span>
                <span class="data-value">${escape(request.dtanasc ? new Date(request.dtanasc).toLocaleDateString('pt-BR') : '—')}</span>
              </div>
              <div>
                <span class="data-label">Telefone / WhatsApp:</span>
                <span class="data-value">${escape(request.telefone || '—')}</span>
              </div>
              <div>
                <span class="data-label">E-mail:</span>
                <span class="data-value">${escape(request.email || '—')}</span>
              </div>
              <div>
                <span class="data-label">Forma de Pagamento:</span>
                <span class="data-value">${escape(getFormaDescontoLabel(request.formadesconto, true))}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Endereço Residencial:</span>
                <span class="data-value">${escape(endereco)}</span>
              </div>
            </div>
          </div>

          <!-- Bloco 2: Dependentes -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">2. Dependentes e Beneficiários (${dependentes.length})</h3>
            </div>
            ${dependentesRows}
          </div>

          <!-- Bloco 3: Declarações e Validação -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Declarações e Assinatura</h3>
            </div>
            <div style="font-size: 7.5pt; color: #334155; margin-bottom: 8px;">
              ${request.modo === 'adesao' ? '<div>✓ Ciente da regra de seguro para maiores de 70 anos.</div>' : ''}
              <div>✓ Declara ter conhecimento do Estatuto Social e Regimento Interno, acatando todos os termos.</div>
            </div>
            ${
              assinaturaUrl
                ? `
              <div style="text-align: center; margin-top: 6px;">
                <img src="${assinaturaUrl}" alt="Assinatura" style="max-height: 45px; max-width: 180px; object-fit: contain;" />
                <div style="border-top: 1px solid #64748b; width: 220px; margin: 2px auto 0; font-size: 7.5pt; font-weight: bold;">
                  ${escape(request.nome)}
                </div>
                <div style="font-size: 6.8pt; color: #64748b;">Assinatura Virtual Registrada no Cadastro</div>
              </div>
            `
                : ''
            }
          </div>

          <!-- Rodapé de Emissão -->
          <div class="signatures-block" style="margin-top: 8px; padding-top: 6px;">
            <div class="signatures-grid">
              <div>
                <div class="signature-line">${escape(request.nome)}</div>
                <div class="signature-role">Assinatura do Associado</div>
              </div>
              <div>
                <div class="signature-line">CAMPEC — Diretoria / Secretaria</div>
                <div class="signature-role">Responsável pelo Cadastro</div>
              </div>
            </div>
            <div class="doc-footer-note">
              Documento emitido eletronicamente em ${escape(currentDate)} &bull; Protocolo: ${escape(request.id)}
            </div>
          </div>
        </div>
      `

      await printDedicatedHtml(html, {
        title: `Ficha_Adesao_${request.nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: true,
        pageMargins: '6mm 10mm',
      })
    } catch (err) {
      console.error('Falha ao imprimir ficha de adesão:', err)
      window.print()
    } finally {
      setIsPrinting(false)
    }
  }

  const handleApprove = async () => {
    if (
      !window.confirm(
        `Confirma a APROVAÇÃO desta ficha para ${request.nome}? Os dados serão salvos no sistema.`,
      )
    ) {
      return
    }

    setIsApproving(true)
    try {
      const { archiveResult } = await approveAdhesionRequest(request, userName)
      const archivedMsg =
        archiveResult && archiveResult.archivedCount > 0
          ? ` Ficha em PDF e ${archiveResult.archivedCount} arquivo(s) foram gravados na pasta de documentos.`
          : ''
      toast({
        title: 'Ficha Aprovada com Sucesso!',
        description: `O associado ${request.nome} foi devidamente inserido/atualizado na base do sistema.${archivedMsg}`,
      })
      onSuccess()
      onClose()
    } catch (err: any) {
      toast({
        title: 'Erro ao aprovar ficha',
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

  const dependentes = request.dependentes_json || []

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
                        : request.status === 'aprovada'
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-red-100 text-red-800 border-red-300'
                    }
                  >
                    Status: {request.status.toUpperCase()}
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
                    ? `${request.endereco}, ${request.numero || 'S/N'} ${
                        request.compl ? `- ${request.compl}` : ''
                      } - ${request.bairro || ''}, ${request.cidade || ''}/${request.estado || ''} - CEP: ${
                        request.cep || ''
                      }`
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
            <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5 border-b border-teal-100 pb-1">
              <Users2 className="h-4 w-4 text-teal-600" />
              3. Dependentes e Beneficiários Inclusos ({dependentes.length})
            </h4>
            {dependentes.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Nenhum dependente cadastrado na ficha.
              </p>
            ) : (
              <div className="space-y-1.5">
                {dependentes.map((dep, idx) => (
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
          {!isPendente && (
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
                Ficha {request.status === 'aprovada' ? 'Aprovada' : 'Rejeitada'} por:{' '}
                {request.decidido_por || 'Sistema'}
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
          </div>

          {isPendente && !rejectMode && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setRejectMode(true)}
                disabled={isApproving}
                className="text-xs gap-1"
              >
                <XCircle className="h-4 w-4" />
                Rejeitar Ficha
              </Button>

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
                    Processando Aprovação...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    APROVAR FICHA
                  </>
                )}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

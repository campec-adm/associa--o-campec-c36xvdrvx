import { useState, useEffect } from 'react'
import {
  FileText,
  FileImage,
  PenTool,
  Loader2,
  Calendar,
  UserMinus,
  Eye,
  ThumbsUp,
  Gavel,
  Clock,
  ShieldAlert,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { SolicitacaoExclusao, Excluido } from '@/types/association'
import { getSolicitacaoDoExcluido, getExcluidoFileUrl } from '@/services/excluidos'
import { getSolicitacaoFileUrl } from '@/services/solicitacoesExclusao'
import { formatCpf } from '@/lib/cpf'
import { openBackendFileUrl } from '@/lib/publicUrls'

export interface ExcluidoPedidoExclusaoSectionProps {
  excluido: Excluido
}

const STATUS_PEDIDO_LABEL: Record<string, { label: string; cls: string }> = {
  pendente: { label: 'Pedido Recebido', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  em_revisao: { label: 'Em Revisão', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  aprovada_1: { label: '1ª Aprovação', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  aprovada_2: { label: '2ª Aprovação', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  atendida: {
    label: 'Atendida / Efetivada',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  },
  recusada: { label: 'Recusada', cls: 'bg-red-100 text-red-800 border-red-300' },
}

function fmtData(valor?: string): string {
  if (!valor) return '—'
  const d = new Date(valor)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('pt-BR')
}

/**
 * Seção "Pedido de Exclusão" da ficha do excluído: exibe o pedido original do portal
 * (solicitacoes_exclusao) vinculado via solicitacao_id, com motivo, datas, responsáveis
 * das etapas (revisão + 1ª/2ª aprovação) e os anexos arquivados (assinatura e documento).
 * Não renderiza nada quando não há solicitacao_id ou o pedido não existe mais.
 */
export function ExcluidoPedidoExclusaoSection({ excluido }: ExcluidoPedidoExclusaoSectionProps) {
  const { toast } = useToast()
  const [solicitacao, setSolicitacao] = useState<SolicitacaoExclusao | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let vivo = true
    setLoading(true)
    getSolicitacaoDoExcluido(excluido.solicitacao_id || '')
      .then((sol) => {
        if (vivo) setSolicitacao(sol)
      })
      .catch(() => {
        if (vivo) setSolicitacao(null)
      })
      .finally(() => {
        if (vivo) setLoading(false)
      })
    return () => {
      vivo = false
    }
  }, [excluido.solicitacao_id])

  const handleVisualizarArquivo = async (
    record: SolicitacaoExclusao | Excluido,
    field: 'assinatura' | 'documento',
    urlResolver: (rec: never, field: 'assinatura' | 'documento') => string,
  ) => {
    const filename = (record as unknown as Record<string, unknown>)[field] as string | undefined
    if (!filename) return
    const url = urlResolver(record as never, field)
    if (!url) return
    try {
      await openBackendFileUrl(url, { filename })
    } catch (err) {
      console.error('[ExcluidoPedidoExclusaoSection] Erro ao abrir anexo:', err)
      toast({
        title: 'Erro ao abrir anexo',
        description: 'Não foi possível carregar o anexo do servidor.',
        variant: 'destructive',
      })
    }
  }

  if (!excluido.solicitacao_id) return null

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-64" />
        <Skeleton className="h-3 w-52" />
      </div>
    )
  }

  // Pedido não existe mais (apagado ou id inválido): seção não renderiza.
  if (!solicitacao) return null

  const statusInfo = STATUS_PEDIDO_LABEL[solicitacao.status] || {
    label: solicitacao.status,
    cls: 'bg-slate-100 text-slate-700 border-slate-300',
  }

  const solicitadoEmFmt = fmtData(solicitacao.solicitado_em || solicitacao.created)
  const atendidoEmFmt = fmtData(solicitacao.atendido_em)

  const urlSolicitacao = (field: 'assinatura' | 'documento') =>
    getSolicitacaoFileUrl(solicitacao, field)
  const urlExcluido = (field: 'assinatura' | 'documento') => getExcluidoFileUrl(excluido, field)

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      {/* Cabeçalho da seção */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-2">
          <UserMinus className="h-4 w-4" />
          Pedido de Exclusão
        </h3>
        <Badge className={`border text-[11px] ${statusInfo.cls}`}>{statusInfo.label}</Badge>
      </div>

      {/* Motivo e datas principais */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div>
          <span className="text-slate-500 block mb-1">Motivo do Pedido</span>
          <span className="font-semibold text-red-700 text-sm">{solicitacao.motivo || '—'}</span>
        </div>
        <div>
          <span className="text-slate-500 block mb-1 flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-400" /> Data da Solicitação
          </span>
          <span className="font-medium text-slate-800">{solicitadoEmFmt}</span>
        </div>
        <div>
          <span className="text-slate-500 block mb-1 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" /> Atendimento / Efetivação
          </span>
          <span className="font-medium text-slate-800">
            {atendidoEmFmt !== '—' ? `${atendidoEmFmt}` : '—'}
          </span>
        </div>
        <div className="md:col-span-3">
          <span className="text-slate-500 block mb-1">Quem Solicitou</span>
          <span className="font-medium text-slate-800">
            {solicitacao.member_nome || '—'}
            {solicitacao.member_cpf ? ` (CPF ${formatCpf(solicitacao.member_cpf)})` : ''}
          </span>
        </div>
        {solicitacao.atendido_por && (
          <div>
            <span className="text-slate-500 block mb-1">Atendido / Efetivado por</span>
            <span className="font-medium text-slate-800">{solicitacao.atendido_por}</span>
          </div>
        )}
        {solicitacao.observacoes && (
          <div className="md:col-span-3">
            <span className="text-slate-500 block mb-1">Observações do Solicitante</span>
            <span className="text-slate-700 bg-slate-50 p-2 rounded border border-slate-100 block text-[11px]">
              {solicitacao.observacoes}
            </span>
          </div>
        )}
      </div>

      {/* Trilha de responsáveis: revisão e aprovações */}
      {(solicitacao.revisado_por || solicitacao.aprovacao1_por || solicitacao.aprovacao2_por) && (
        <div className="space-y-1.5 border-t border-slate-100 pt-3">
          {solicitacao.revisado_por && (
            <div className="text-xs text-slate-600 flex items-start gap-1.5">
              <Eye className="h-3.5 w-3.5 text-teal-700 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">Revisão:</strong> {solicitacao.revisado_por}
                {solicitacao.data_revisao ? `, em ${fmtData(solicitacao.data_revisao)}` : ''}
                {solicitacao.revisao_observacao ? ` — "${solicitacao.revisao_observacao}"` : ''}
              </span>
            </div>
          )}
          {solicitacao.aprovacao1_por && (
            <div className="text-xs text-slate-600 flex items-start gap-1.5">
              <ThumbsUp className="h-3.5 w-3.5 text-teal-700 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">1ª Aprovação:</strong>{' '}
                {solicitacao.aprovacao1_por}
                {solicitacao.aprovacao1_data ? `, em ${fmtData(solicitacao.aprovacao1_data)}` : ''}
                {solicitacao.aprovacao1_observacao
                  ? ` — "${solicitacao.aprovacao1_observacao}"`
                  : ''}
              </span>
            </div>
          )}
          {solicitacao.aprovacao2_por && (
            <div className="text-xs text-slate-600 flex items-start gap-1.5">
              <Gavel className="h-3.5 w-3.5 text-teal-700 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">2ª Aprovação:</strong>{' '}
                {solicitacao.aprovacao2_por}
                {solicitacao.aprovacao2_data ? `, em ${fmtData(solicitacao.aprovacao2_data)}` : ''}
                {solicitacao.aprovacao2_observacao
                  ? ` — "${solicitacao.aprovacao2_observacao}"`
                  : ''}
              </span>
            </div>
          )}
          {!solicitacao.revisado_por &&
            !solicitacao.aprovacao1_por &&
            !solicitacao.aprovacao2_por && (
              <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5" />
                Pedido atendido antes do fluxo de estágios (sem revisão/aprovações registradas).
              </p>
            )}
        </div>
      )}

      {/* Anexos de legalização */}
      <div className="border-t border-slate-100 pt-3">
        <p className="text-[11px] font-semibold text-slate-700 mb-2">Anexos de legalização:</p>
        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const filenameSolAssinatura = solicitacao.assinatura
            const filenameSolDocumento = solicitacao.documento
            const filenameExcAssinatura = excluido.assinatura
            const filenameExcDocumento = excluido.documento

            return (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!filenameSolAssinatura && !filenameExcAssinatura}
                  onClick={() =>
                    handleVisualizarArquivo(
                      filenameSolAssinatura ? solicitacao : excluido,
                      'assinatura',
                      filenameSolAssinatura
                        ? (rec) => getSolicitacaoFileUrl(rec, 'assinatura')
                        : (rec) => getExcluidoFileUrl(rec, 'assinatura'),
                    )
                  }
                  className="h-7 text-[11px] border-teal-300 text-teal-800 hover:bg-teal-50 gap-1.5"
                >
                  {filenameSolAssinatura || filenameExcAssinatura ? (
                    <PenTool className="h-3 w-3 text-teal-700" />
                  ) : (
                    <Loader2 className="h-3 w-3 text-slate-300" />
                  )}
                  <span>Assinatura</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!filenameSolDocumento && !filenameExcDocumento}
                  onClick={() =>
                    handleVisualizarArquivo(
                      filenameSolDocumento ? solicitacao : excluido,
                      'documento',
                      filenameSolDocumento
                        ? (rec) => getSolicitacaoFileUrl(rec, 'documento')
                        : (rec) => getExcluidoFileUrl(rec, 'documento'),
                    )
                  }
                  className="h-7 text-[11px] border-blue-300 text-blue-800 hover:bg-blue-50 gap-1.5"
                >
                  {filenameSolDocumento || filenameExcDocumento ? (
                    <FileText className="h-3 w-3 text-blue-700" />
                  ) : (
                    <FileImage className="h-3 w-3 text-slate-300" />
                  )}
                  <span>Documento (CNH)</span>
                </Button>

                {!filenameSolAssinatura && !filenameExcAssinatura && (
                  <span className="text-[11px] text-slate-400">Assinatura não arquivada</span>
                )}
                {!filenameSolDocumento && !filenameExcDocumento && (
                  <span className="text-[11px] text-slate-400">Documento não arquivado</span>
                )}
              </>
            )
          })()}
        </div>
      </div>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Excluido, SolicitacaoExclusao } from '@/types/association'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Download, FileText } from 'lucide-react'
import {
  archiveExcluidoFichaPdf,
  generateExcluidoFichaPdfBlob,
  getExcluidoFichaFileName,
} from '@/services/excluidoPdfService'
import { getSolicitacaoDoExcluido } from '@/services/excluidos'
import { useToast } from '@/hooks/use-toast'

interface ExcluidoPedidoExclusaoSectionProps {
  excluido: Excluido
  /** Opcional: quando ausente, é buscada via solicitacao_id (getSolicitacaoDoExcluido). */
  solicitacao?: SolicitacaoExclusao | null
  loading?: boolean
  /** Recarrega a ficha do excluído após arquivar a ficha em PDF (botão/rotina). */
  onChanged?: () => void
}

type PdfAction = 'arquivar' | 'baixar'

export function ExcluidoPedidoExclusaoSection({
  excluido,
  solicitacao,
  loading = false,
  onChanged,
}: ExcluidoPedidoExclusaoSectionProps) {
  const { toast } = useToast()

  // Sem a prop `solicitacao` (ex.: ficha do excluído em /excluidos), busca o
  // pedido via solicitacao_id da própria ficha — mesmo comportamento da rotina
  // retroativa. Com a prop definida (mesmo null), usa a prop.
  const propFornecida = solicitacao !== undefined
  const [solicitacaoBuscada, setSolicitacaoBuscada] = useState<SolicitacaoExclusao | null>(null)
  const [buscandoSolicitacao, setBuscandoSolicitacao] = useState(false)

  useEffect(() => {
    if (propFornecida) return
    let ativo = true
    setSolicitacaoBuscada(null)
    if (excluido.solicitacao_id) {
      setBuscandoSolicitacao(true)
      getSolicitacaoDoExcluido(excluido.solicitacao_id)
        .then((s) => {
          if (ativo) setSolicitacaoBuscada(s)
        })
        .catch(() => {
          if (ativo) setSolicitacaoBuscada(null)
        })
        .finally(() => {
          if (ativo) setBuscandoSolicitacao(false)
        })
    } else {
      setBuscandoSolicitacao(false)
    }
    return () => {
      ativo = false
    }
  }, [propFornecida, excluido.solicitacao_id])

  // Durante a busca, trata como "sem pedido" apenas na exibição; a ficha em PDF
  // usa a solicitação encontrada (solicitacaoEfetiva) nos handlers.
  const solicitacaoEfetiva = propFornecida ? solicitacao! : solicitacaoBuscada

  const temPedido = !!solicitacaoEfetiva

  const statusTexto = temPedido
    ? (solicitacaoEfetiva as SolicitacaoExclusao).status
    : excluido.motivo
      ? 'Efetivada pela retaguarda'
      : 'Excluído sem pedido vinculado'

  const badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' = temPedido
    ? solicitacaoEfetiva?.status === 'atendida'
      ? 'default'
      : 'secondary'
    : 'outline'

  const arquivoPdf =
    excluido.ficha_pdf && excluido.ficha_pdf.length > 0 ? excluido.ficha_pdf[0] : null

  const protocolo = useMemo(
    () => solicitacaoEfetiva?.id || excluido.id || '—',
    [solicitacaoEfetiva, excluido],
  )

  const dataEfetivacao = useMemo(() => {
    const raw = solicitacaoEfetiva?.atendido_em || excluido.data_exclusao || excluido.created
    if (!raw) return '—'
    const d = new Date(raw)
    return isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR')
  }, [solicitacaoEfetiva, excluido])

  const dataSolicitacao = useMemo(() => {
    const raw =
      solicitacaoEfetiva?.solicitado_em || solicitacaoEfetiva?.created || excluido.data_exclusao
    if (!raw) return '—'
    const d = new Date(raw)
    return isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR')
  }, [solicitacaoEfetiva, excluido])

  const dataRevisao = useMemo(() => {
    const raw = solicitacaoEfetiva?.data_revisao
    if (!raw) return null
    const d = new Date(raw)
    return isNaN(d.getTime()) ? null : d.toLocaleString('pt-BR')
  }, [solicitacaoEfetiva])

  const dataAprovacao1 = useMemo(() => {
    const raw = solicitacaoEfetiva?.aprovacao1_data
    if (!raw) return null
    const d = new Date(raw)
    return isNaN(d.getTime()) ? null : d.toLocaleString('pt-BR')
  }, [solicitacaoEfetiva])

  const dataAprovacao2 = useMemo(() => {
    const raw = solicitacaoEfetiva?.aprovacao2_data
    if (!raw) return null
    const d = new Date(raw)
    return isNaN(d.getTime()) ? null : d.toLocaleString('pt-BR')
  }, [solicitacaoEfetiva])

  const [pdfBusy, setPdfBusy] = useState<PdfAction | null>(null)

  const isBusy = pdfBusy !== null || buscandoSolicitacao

  const handleArquivar = async () => {
    setPdfBusy('arquivar')
    try {
      const result = await archiveExcluidoFichaPdf(excluido, solicitacaoEfetiva, excluido.id)
      if (result.ok) {
        toast({
          title: 'Ficha em PDF arquivada',
          description: result.message,
        })
        onChanged?.()
      } else {
        toast({
          title: 'Falha ao arquivar ficha em PDF',
          description: result.message,
          variant: 'destructive',
        })
      }
      return result.ok
    } catch (err) {
      console.error('[ExcluidoPedidoExclusaoSection] Erro ao arquivar ficha em PDF:', err)
      toast({
        title: 'Falha ao arquivar ficha em PDF',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
      return false
    } finally {
      setPdfBusy(null)
    }
  }

  const handleBaixar = async () => {
    setPdfBusy('baixar')
    try {
      const blob = await generateExcluidoFichaPdfBlob(excluido, solicitacaoEfetiva)
      const fileName = getExcluidoFichaFileName(excluido)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast({ title: 'Ficha em PDF baixada', description: fileName })
      return true
    } catch (err) {
      console.error('[ExcluidoPedidoExclusaoSection] Erro ao baixar ficha em PDF:', err)
      toast({
        title: 'Falha ao baixar ficha em PDF',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
      return false
    } finally {
      setPdfBusy(null)
    }
  }

  const handlePdfAction = async (action: PdfAction) => {
    if (action === 'arquivar') return handleArquivar()
    return handleBaixar()
  }

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-56" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          <FileText className="h-4 w-4 text-rose-700" />
          Pedido de Exclusão
        </CardTitle>
        <div className="flex items-center gap-2">
          {arquivoPdf && (
            <Badge variant="default" className="bg-emerald-600">
              Ficha em PDF arquivada
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => handlePdfAction('arquivar')}
            className="gap-1.5"
            title="Gera o formulário A4 completo e arquiva na ficha (idempotente: regerar substitui)"
          >
            <FileText className="h-4 w-4" />
            {pdfBusy === 'arquivar' ? 'Arquivando…' : 'Gerar/Arquivar ficha em PDF'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => handlePdfAction('baixar')}
            className="gap-1.5"
            title="Baixa o formulário A4 completo sem arquivar"
          >
            <Download className="h-4 w-4" />
            {pdfBusy === 'baixar' ? 'Gerando…' : 'Baixar PDF'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!temPedido && !buscandoSolicitacao && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Exclusão efetivada diretamente pela retaguarda, sem pedido na fila — a ficha em PDF usa
            os dados e anexos da própria ficha do excluído e traz o status "Efetivada pela
            retaguarda".
          </div>
        )}
        {buscandoSolicitacao && (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Buscando pedido de exclusão vinculado…
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-2">
          <div>
            <span className="text-xs text-muted-foreground uppercase">Status</span>
            <p className="font-medium">{statusTexto}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Protocolo</span>
            <p className="font-medium font-mono text-xs">{protocolo}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Motivo</span>
            <p className="font-medium">{solicitacaoEfetiva?.motivo || excluido.motivo || '—'}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Solicitado em</span>
            <p className="font-medium">{dataSolicitacao}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Efetivado em</span>
            <p className="font-medium">{dataEfetivacao}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Responsável</span>
            <p className="font-medium">
              {solicitacaoEfetiva?.atendido_por || excluido.operador || '—'}
            </p>
          </div>
          {dataRevisao && (
            <div>
              <span className="text-xs text-muted-foreground uppercase">Revisão</span>
              <p className="font-medium">
                {solicitacaoEfetiva?.revisado_por} — {dataRevisao}
              </p>
            </div>
          )}
          {dataAprovacao1 && (
            <div>
              <span className="text-xs text-muted-foreground uppercase">1ª Aprovação</span>
              <p className="font-medium">
                {solicitacaoEfetiva?.aprovacao1_por} — {dataAprovacao1}
              </p>
            </div>
          )}
          {dataAprovacao2 && (
            <div>
              <span className="text-xs text-muted-foreground uppercase">2ª Aprovação</span>
              <p className="font-medium">
                {solicitacaoEfetiva?.aprovacao2_por} — {dataAprovacao2}
              </p>
            </div>
          )}
          {(solicitacaoEfetiva?.observacoes || excluido.verificacoes_exclusao) && (
            <div className="md:col-span-2">
              <span className="text-xs text-muted-foreground uppercase">
                Observações / Pendências
              </span>
              <p className="font-medium">
                {solicitacaoEfetiva?.observacoes || excluido.verificacoes_exclusao}
              </p>
            </div>
          )}
          {arquivoPdf && (
            <div className="md:col-span-2">
              <span className="text-xs text-muted-foreground uppercase">
                Ficha em PDF arquivada
              </span>
              <p className="font-medium text-xs">{excluido.ficha_pdf_descricao || '—'}</p>
              <p className="text-xs text-muted-foreground">
                Gerada em{' '}
                {excluido.ficha_pdf_gerada_em
                  ? new Date(excluido.ficha_pdf_gerada_em).toLocaleString('pt-BR')
                  : '—'}
              </p>
            </div>
          )}
        </div>
        {!temPedido && !buscandoSolicitacao && excluido.verificacoes_exclusao && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            <strong>Pendências na verificação:</strong> {excluido.verificacoes_exclusao}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

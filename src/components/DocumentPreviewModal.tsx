import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FileText,
  FileImage,
  ExternalLink,
  Download,
  Edit2,
  Calendar,
  User,
  Clock,
  Loader2,
  AlertCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AssociationDocument } from '@/types/association'
import { getDocumentFileUrl, fetchDocumentBlob } from '@/services/documents'
import { openBackendFileUrl, fetchBackendFileBlob } from '@/lib/publicUrls'
import { formatCpf } from '@/services/dependents'

interface DocumentPreviewModalProps {
  document: AssociationDocument | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit?: (doc: AssociationDocument) => void
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`
}

export function DocumentPreviewModal({
  document: doc,
  open,
  onOpenChange,
  onEdit,
}: DocumentPreviewModalProps) {
  const navigate = useNavigate()

  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [downloadProgress, setDownloadProgress] = useState<{
    loaded: number
    total: number | null
    percent: number | null
  }>({ loaded: 0, total: null, percent: null })

  const isPdf = !!doc?.arquivo && doc.arquivo.toLowerCase().endsWith('.pdf')
  const isImage = !!doc?.arquivo && /\.(jpe?g|png|webp|gif|bmp)$/i.test(doc.arquivo)
  const viewUrl = doc ? getDocumentFileUrl(doc, false) : ''
  const member = doc?.expand?.member
  const [tabBusy, setTabBusy] = useState(false)

  // Caminho PRINCIPAL para abrir documento do backend em nova aba: baixa via fetch
  // autenticado dentro do app e abre via URL de blob local (URL.createObjectURL).
  // NUNCA navegar direto para a URL do backend: o domínio interno é bloqueado pelo
  // navegador na navegação de topo (a aba reservada mostra o progresso do download).
  const handleOpenTab = () => {
    if (!doc || !viewUrl || tabBusy) return
    setTabBusy(true)
    void openBackendFileUrl(viewUrl, { filename: doc.arquivo })
      .catch(() => false)
      .finally(() => setTabBusy(false))
  }

  // Download via blob autenticado (o link direto para o backend não é abrível no navegador).
  const handleDownload = async () => {
    if (!doc || !viewUrl) return
    try {
      const blob = await fetchBackendFileBlob(viewUrl)
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = doc.arquivo || 'documento'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
    } catch (err) {
      console.error('Erro ao baixar documento:', err)
    }
  }

  useEffect(() => {
    if (!open || !doc || !isPdf) {
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      setPdfLoading(false)
      setPdfError(null)
      setDownloadProgress({ loaded: 0, total: null, percent: null })
      return
    }

    const abortController = new AbortController()
    let activeUrl: string | null = null

    setPdfLoading(true)
    setPdfError(null)
    setDownloadProgress({ loaded: 0, total: null, percent: null })

    // Timeout de segurança de 15 segundos para evitar ficar preso indefinidamente no "Carregando..."
    const timeoutId = window.setTimeout(() => {
      abortController.abort()
      setPdfLoading(false)
      setPdfError(
        'O download do arquivo excedeu o tempo limite de resposta (15s). Como este documento é pesado, abra-o diretamente no navegador pelo botão abaixo para visualizar sem carregar em memória.',
      )
    }, 15000)

    fetchDocumentBlob(doc, {
      signal: abortController.signal,
      onProgress: (loaded, total) => {
        const percent =
          total && total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null
        setDownloadProgress({ loaded, total, percent })
      },
    })
      .then((blob) => {
        window.clearTimeout(timeoutId)
        if (!abortController.signal.aborted) {
          const url = URL.createObjectURL(blob)
          activeUrl = url
          setPdfBlobUrl(url)
          setPdfLoading(false)
        }
      })
      .catch((err) => {
        window.clearTimeout(timeoutId)
        if (abortController.signal.aborted) return
        console.error('Erro ao carregar PDF do documento:', err)
        setPdfError(
          'Não foi possível carregar a pré-visualização em memória do PDF. Use o botão "Abrir em Nova Aba" para visualizá-lo diretamente e sem esperas no navegador.',
        )
        setPdfLoading(false)
      })

    return () => {
      window.clearTimeout(timeoutId)
      abortController.abort()
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl)
      }
      setPdfBlobUrl((prev) => {
        if (prev && prev !== activeUrl) {
          URL.revokeObjectURL(prev)
        }
        return null
      })
    }
  }, [open, doc?.id, doc?.arquivo, isPdf, retryKey])

  if (!doc) return null

  const badgeClass =
    doc.tipo === 'Ficha de Adesão'
      ? 'bg-blue-50 text-blue-700 border-blue-200'
      : doc.tipo === 'Ficha de Recadastramento'
        ? 'bg-purple-50 text-purple-700 border-purple-200'
        : doc.tipo === 'Pedido de Benefício'
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-slate-50 text-slate-700 border-slate-200'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-6 rounded-xl overflow-hidden shadow-2xl">
        <DialogHeader className="space-y-2 border-b border-slate-100 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pr-6">
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              {isPdf ? (
                <FileText className="h-5 w-5 text-red-500 shrink-0" />
              ) : (
                <FileImage className="h-5 w-5 text-blue-500 shrink-0" />
              )}
              <span className="truncate">{doc.arquivo}</span>
            </DialogTitle>
            <Badge variant="outline" className={`text-xs font-semibold shrink-0 ${badgeClass}`}>
              {doc.tipo}
            </Badge>
          </div>

          {/* Metadados do Documento */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600 pt-1">
            <div className="flex items-center gap-1.5 truncate">
              <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="text-slate-500">Associado:</span>
              {member ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    navigate(`/associados/${member.id}`)
                  }}
                  className="font-semibold text-[#0F3A4D] hover:underline truncate"
                  title="Abrir ficha do associado"
                >
                  {member.nome}
                </button>
              ) : doc.cpf_titular ? (
                <span className="font-mono text-slate-700">{formatCpf(doc.cpf_titular)}</span>
              ) : (
                <span className="text-slate-400 italic">Não vinculado</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="text-slate-500">Data Doc:</span>
              <span className="font-medium text-slate-800">
                {doc.data_documento
                  ? new Date(doc.data_documento).toLocaleDateString('pt-BR')
                  : 'Não informada'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="text-slate-500">Upload:</span>
              <span className="text-slate-700">
                {new Date(doc.created).toLocaleDateString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                })}
              </span>
            </div>
          </div>

          {doc.descricao && (
            <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded border border-slate-100 mt-1">
              <strong>Descrição:</strong> {doc.descricao}
            </p>
          )}
        </DialogHeader>

        {/* Banner de atalho para abertura rápida */}
        <div className="flex items-center justify-between bg-teal-50/80 border border-teal-200/80 px-3 py-2 rounded-lg text-xs text-teal-950">
          <div className="flex items-center gap-2 truncate pr-2">
            <Sparkles className="h-4 w-4 text-[#2E9E6B] shrink-0" />
            <span className="truncate">Prefere ver em tela cheia sem carregar em memória?</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={handleOpenTab}
            className="h-7 px-3 text-xs bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white shrink-0 gap-1.5 shadow-xs"
          >
            {tabBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5" />
            )}
            Abrir Direto em Nova Aba
          </Button>
        </div>

        {/* Área de Visualização do Arquivo */}
        <div className="flex-1 min-h-[350px] max-h-[58vh] overflow-auto my-2 rounded-lg border border-slate-200 bg-slate-50/60 p-1 flex items-center justify-center">
          {isPdf ? (
            pdfLoading ? (
              <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 text-slate-500 max-w-sm w-full">
                <Loader2 className="h-9 w-9 animate-spin text-[#0F3A4D]" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    Carregando visualizador seguro de PDF...
                  </p>
                  <p className="text-xs text-slate-500">
                    {downloadProgress.total
                      ? `${formatBytes(downloadProgress.loaded)} de ${formatBytes(downloadProgress.total)} baixados`
                      : downloadProgress.loaded > 0
                        ? `${formatBytes(downloadProgress.loaded)} recebidos...`
                        : 'Conectando ao servidor e preparando arquivo...'}
                  </p>
                </div>

                {/* Barra de progresso real */}
                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                  {downloadProgress.percent !== null ? (
                    <div
                      className="bg-[#2E9E6B] h-2 transition-all duration-200 ease-out rounded-full"
                      style={{ width: `${downloadProgress.percent}%` }}
                    />
                  ) : (
                    <div className="bg-[#0F3A4D] h-2 w-1/2 animate-pulse rounded-full" />
                  )}
                </div>

                {downloadProgress.percent !== null && (
                  <span className="text-[11px] font-mono font-medium text-slate-600">
                    {downloadProgress.percent}%
                  </span>
                )}

                <div className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleOpenTab}
                    className="text-xs gap-1.5 border-teal-300 text-teal-800 hover:bg-teal-50"
                  >
                    {tabBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}{' '}
                    Não quer esperar? Abrir em Nova Aba
                  </Button>
                </div>
              </div>
            ) : pdfError ? (
              <div className="p-6 text-center text-xs text-slate-600 space-y-3 max-w-md">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 text-amber-700 mx-auto">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800">
                  Visualização embutida indisponível ou demorada
                </p>
                <p className="text-slate-500">{pdfError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleOpenTab}
                    className="text-xs gap-1.5 bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white"
                  >
                    {tabBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}{' '}
                    Abrir em Nova Aba (Recomendado)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRetryKey((k) => k + 1)}
                    className="text-xs gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente no modal
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownload()}
                    className="text-xs gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" /> Baixar Arquivo
                  </Button>
                </div>
              </div>
            ) : pdfBlobUrl ? (
              <iframe
                src={pdfBlobUrl}
                title={doc.arquivo}
                className="w-full h-full min-h-[460px] rounded border-0 bg-white"
              />
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhum arquivo disponível para pré-visualização.
              </div>
            )
          ) : isImage ? (
            <div className="p-2 flex items-center justify-center w-full h-full">
              <img
                src={viewUrl}
                alt={doc.arquivo}
                className="max-h-[52vh] max-w-full object-contain rounded shadow-xs"
              />
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500 space-y-3">
              <FileText className="h-10 w-10 mx-auto text-slate-400" />
              <p className="text-sm font-semibold text-slate-700">
                Pré-visualização embutida indisponível para este tipo de arquivo
              </p>
              <p className="text-slate-500 max-w-md mx-auto">
                Utilize os botões abaixo para visualizar em uma nova aba do navegador ou realizar o
                download do arquivo.
              </p>
            </div>
          )}
        </div>

        {/* Rodapé com Ações */}
        <DialogFooter className="border-t border-slate-100 pt-3 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenTab}
              className="text-xs gap-1.5 text-teal-800 border-teal-200 hover:bg-teal-50"
            >
              {tabBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}{' '}
              Abrir em Nova Aba
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleDownload()}
              className="text-xs gap-1.5 text-slate-700 border-slate-200 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" /> Baixar Arquivo
            </Button>

            {onEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false)
                  onEdit(doc)
                }}
                className="text-xs gap-1.5 text-slate-700 border-slate-200 hover:bg-slate-100"
              >
                <Edit2 className="h-3.5 w-3.5" /> Editar
              </Button>
            )}
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs h-8 px-4 w-full sm:w-auto"
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

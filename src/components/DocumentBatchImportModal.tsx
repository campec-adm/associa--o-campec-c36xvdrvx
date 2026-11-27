import React, { useState, useRef, useMemo, useEffect } from 'react'
import {
  FolderArchive,
  UploadCloud,
  FileText,
  FileImage,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  X,
  Search,
  Loader2,
  UserCheck,
  UserX,
  HelpCircle,
  Download,
  RotateCcw,
  StopCircle,
  Clock,
  Gauge,
  ChevronLeft,
  ChevronRight,
  Filter,
  Info,
  Calendar,
} from 'lucide-react'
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
import { Progress } from '@/components/ui/progress'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import {
  extractCpfFromFilename,
  inferDocumentType,
  lookupMembersByCpfs,
  createDocument,
  createExcluidoDocumentoExtra,
} from '@/services/documents'
import { formatCpf } from '@/services/dependents'
import {
  isRateLimitError,
  formatImportErrorReason,
  delay,
  downloadDocumentFailuresCsv,
  DocumentImportItemFailure,
} from '@/services/batchImport'
import { DocumentTipo, Member } from '@/types/association'

interface DocumentBatchImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

export interface BatchItem {
  id: string
  file: File
  cpfDetected: string | null
  member: Member | null
  /** CPF pertence a um associado EXCLUÍDO — arquivo é gravado na ficha excluidos (v0.0.328) */
  excluido: { id: string; nome: string } | null
  status: 'valid' | 'not_found' | 'invalid_cpf'
  tipo: DocumentTipo
  descricao?: string
  dataDocumento?: string
}

interface UploadProgressState {
  processed: number
  total: number
  successCount: number
  failedCount: number
  speedPerSec: number
  percent: number
  statusText?: string
  currentFileName?: string
}

interface ImportSummaryResult {
  sent: number
  failed: number
  failures: DocumentImportItemFailure[]
}

type PreviewFilterType = 'all' | 'valid' | 'not_found' | 'invalid_cpf'

const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB
const ITEMS_PER_PAGE = 50
const BATCH_PAUSE_MS = 250 // pausa leve entre envios sucessivos para controle de ritmo
const MAX_RETRIES = 5
const INITIAL_BACKOFF_MS = 1000
const MAX_BACKOFF_MS = 10000

export function DocumentBatchImportModal({
  open,
  onOpenChange,
  onSuccess,
}: DocumentBatchImportModalProps) {
  const { user } = useAuth()
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const [items, setItems] = useState<BatchItem[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [analyzingProgress, setAnalyzingProgress] = useState<{
    current: number
    total: number
  } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [importing, setImporting] = useState(false)
  const [isReprocessing, setIsReprocessing] = useState(false)
  const [wasCancelled, setWasCancelled] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null)
  const [summary, setSummary] = useState<ImportSummaryResult | null>(null)

  // Controle de paginação, busca e filtro na prévia
  const [previewPage, setPreviewPage] = useState(1)
  const [previewFilter, setPreviewFilter] = useState<PreviewFilterType>('all')
  const [previewSearch, setPreviewSearch] = useState('')

  // Itens que falharam na sessão atual para permitir reprocessamento seletivo
  const [failedItems, setFailedItems] = useState<BatchItem[]>([])

  const resetState = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setItems([])
    setAnalyzing(false)
    setAnalyzingProgress(null)
    setIsDragging(false)
    setImporting(false)
    setIsReprocessing(false)
    setWasCancelled(false)
    setUploadProgress(null)
    setSummary(null)
    setPreviewPage(1)
    setPreviewFilter('all')
    setPreviewSearch('')
    setFailedItems([])
  }

  // Abort on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
  }, [])

  const handleOpenChange = (newOpen: boolean) => {
    if (!importing) {
      if (!newOpen) resetState()
      onOpenChange(newOpen)
    }
  }

  const handleCancelImport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      setWasCancelled(true)
      toast({
        title: 'Cancelando importação...',
        description:
          'Interrompendo a fila com segurança. Os arquivos já gravados não serão perdidos.',
      })
    }
  }

  const processFiles = async (fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList)
    if (rawFiles.length === 0) return

    setAnalyzing(true)
    setAnalyzingProgress({ current: 0, total: rawFiles.length })

    try {
      const candidates: {
        file: File
        cpf: string | null
        tipo: DocumentTipo
        id: string
      }[] = []

      // 1. Filtra por extensão/tamanho e deduz tipo + extrai CPF de forma rápida (não bloqueante)
      for (let i = 0; i < rawFiles.length; i++) {
        const file = rawFiles[i]
        const isSupported =
          ALLOWED_MIME_TYPES.includes(file.type) || file.name.match(/\.(pdf|jpe?g|png|webp)$/i)
        if (!isSupported || file.size > MAX_FILE_SIZE) {
          continue
        }

        const cpf = extractCpfFromFilename(file.name)
        const tipo = inferDocumentType(file.name)
        candidates.push({
          file,
          cpf,
          tipo,
          id: `${file.name}-${file.size}-${Math.random()}`,
        })
      }

      setAnalyzingProgress({ current: candidates.length, total: candidates.length })

      // 2. Extrai lista de CPFs únicos válidos para busca no banco em blocos
      const cpfsToLookup = Array.from(
        new Set(
          candidates
            .map((c) => c.cpf)
            .filter((c): c is string => typeof c === 'string' && c.length === 11),
        ),
      )

      // Consulta associados E excluídos em blocos de até 40 no PocketBase (v0.0.328)
      const lookupMap = await lookupMembersByCpfs(cpfsToLookup)

      // 3. Monta os itens processados
      const processedItems: BatchItem[] = candidates.map((cand) => {
        if (!cand.cpf) {
          return {
            id: cand.id,
            file: cand.file,
            cpfDetected: null,
            member: null,
            excluido: null,
            status: 'invalid_cpf',
            tipo: cand.tipo,
          }
        }

        const res = lookupMap[cand.cpf]
        if (res?.isExcluido && res.excluido) {
          return {
            id: cand.id,
            file: cand.file,
            cpfDetected: cand.cpf,
            member: null,
            excluido: res.excluido,
            status: 'valid',
            tipo: cand.tipo,
          }
        }
        const foundMember = res?.member || null
        return {
          id: cand.id,
          file: cand.file,
          cpfDetected: cand.cpf,
          member: foundMember,
          excluido: null,
          status: foundMember ? 'valid' : 'not_found',
          tipo: cand.tipo,
        }
      })

      // Atualiza a lista mantendo a página 1 e resetando filtros
      setItems(processedItems)
      setPreviewPage(1)
      setSummary(null)
      setFailedItems([])
      setWasCancelled(false)

      toast({
        title: 'Arquivos analisados com sucesso',
        description: `${processedItems.length} arquivo(s) preparado(s) para conferência.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao analisar arquivos',
        description: 'Falha ao consultar associados correspondentes aos arquivos.',
        variant: 'destructive',
      })
    } finally {
      setAnalyzing(false)
      setAnalyzingProgress(null)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer?.files?.length) {
      processFiles(e.dataTransfer.files)
    }
  }

  const updateItemTipo = (id: string, tipo: DocumentTipo) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, tipo } : item)))
  }

  const updateItemDataDocumento = (id: string, dataDocumento: string) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, dataDocumento } : item)))
  }

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }

  // Contadores globais em memória
  const validCount = useMemo(() => items.filter((i) => i.status === 'valid').length, [items])
  const notFoundCount = useMemo(() => items.filter((i) => i.status === 'not_found').length, [items])
  const invalidCpfCount = useMemo(
    () => items.filter((i) => i.status === 'invalid_cpf').length,
    [items],
  )

  // Filtragem e busca para exibição paginada sem sobrecarregar a DOM
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Filtro de status
      if (previewFilter !== 'all' && item.status !== previewFilter) {
        return false
      }
      // Busca por nome de arquivo ou CPF ou associado
      if (previewSearch.trim()) {
        const q = previewSearch.trim().toLowerCase()
        const matchName = item.file.name.toLowerCase().includes(q)
        const matchCpf = item.cpfDetected?.includes(q)
        const matchMember = item.member?.nome.toLowerCase().includes(q)
        if (!matchName && !matchCpf && !matchMember) return false
      }
      return true
    })
  }, [items, previewFilter, previewSearch])

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE))
  const paginatedItems = useMemo(() => {
    const start = (previewPage - 1) * ITEMS_PER_PAGE
    return filteredItems.slice(start, start + ITEMS_PER_PAGE)
  }, [filteredItems, previewPage])

  // Reset da página se mudar busca/filtro
  useEffect(() => {
    setPreviewPage(1)
  }, [previewFilter, previewSearch])

  /**
   * Executa a rotina de envio com controle de ritmo, backoff e retry automático
   */
  const executeUploadQueue = async (itemsToUpload: BatchItem[], isRetry = false) => {
    if (itemsToUpload.length === 0) return

    const controller = new AbortController()
    abortControllerRef.current = controller
    const signal = controller.signal

    setImporting(true)
    setIsReprocessing(isRetry)
    setWasCancelled(false)

    const userName = user?.nome_completo || user?.name || user?.email || 'Importador em Lote'
    const totalToUpload = itemsToUpload.length
    let successCount = 0
    const sessionFailures: DocumentImportItemFailure[] = []
    const rejectedBatchItems: BatchItem[] = []

    const startTime = Date.now()

    const updateProgressUi = (processed: number, statusText?: string, currentFileName?: string) => {
      const elapsedSeconds = Math.max((Date.now() - startTime) / 1000, 0.1)
      const speed = Math.round((processed / elapsedSeconds) * 10) / 10
      const percent = totalToUpload > 0 ? Math.round((processed / totalToUpload) * 100) : 100

      setUploadProgress({
        processed,
        total: totalToUpload,
        successCount,
        failedCount: sessionFailures.length,
        speedPerSec: speed,
        percent,
        statusText,
        currentFileName,
      })
    }

    updateProgressUi(0, 'Iniciando fila de upload...')

    try {
      for (let i = 0; i < itemsToUpload.length; i++) {
        if (signal.aborted) {
          setWasCancelled(true)
          break
        }

        const item = itemsToUpload[i]
        updateProgressUi(i, undefined, item.file.name)

        let attempts = 0
        let success = false
        let lastError: unknown = null

        while (attempts < MAX_RETRIES && !success) {
          if (signal.aborted) {
            setWasCancelled(true)
            break
          }

          attempts++
          try {
            if (item.excluido) {
              // CPF de excluído: grava na própria ficha (coleção excluidos), campo lista documento_extra
              await createExcluidoDocumentoExtra({
                excluidoId: item.excluido.id,
                arquivo: item.file,
                descricao: `Importado em lote (${item.file.name})`,
                registradoPor: userName,
                dataDocumento: item.dataDocumento,
              })
            } else {
              await createDocument({
                memberId: item.member!.id,
                cpf_titular: item.member!.cpf || item.cpfDetected || undefined,
                tipo: item.tipo,
                arquivo: item.file,
                descricao: `Importado em lote (${item.file.name})`,
                data_documento: item.dataDocumento,
                registrado_por: userName,
              })
            }
            success = true
            successCount++
          } catch (err: unknown) {
            lastError = err

            // Interrompe imediatamente se o usuário cancelou
            if (err instanceof DOMException && err.name === 'AbortError') {
              setWasCancelled(true)
              break
            }

            // Verifica se é rate limit 429 ou erro temporário de conexão
            const is429 = isRateLimitError(err)
            const isTempError =
              is429 ||
              (err instanceof Error &&
                (err.message.includes('fetch') ||
                  err.message.includes('network') ||
                  err.message.includes('timeout')))

            if (isTempError && attempts < MAX_RETRIES) {
              const baseBackoff = Math.min(
                INITIAL_BACKOFF_MS * Math.pow(2, attempts - 1),
                MAX_BACKOFF_MS,
              )
              const jitter = Math.random() * 300
              const waitTime = Math.round(baseBackoff + jitter)

              updateProgressUi(
                i,
                `Aguardando ${(waitTime / 1000).toFixed(1)}s para retentar ${item.file.name} (tentativa ${attempts}/${MAX_RETRIES})...`,
                item.file.name,
              )

              try {
                await delay(waitTime, signal)
              } catch {
                setWasCancelled(true)
                break
              }
              continue
            }

            // Para outros erros (ex.: validação, tamanho inválido pelo servidor), não retenta 5x
            break
          }
        }

        if (signal.aborted) {
          setWasCancelled(true)
          break
        }

        if (!success && lastError) {
          const reason = formatImportErrorReason(lastError, attempts)
          const statusHttp = (lastError as { status?: number })?.status
          sessionFailures.push({
            fileName: item.file.name,
            cpfDetected: item.cpfDetected,
            memberFound: item.member?.nome || null,
            tipo: item.tipo,
            reason,
            attempts,
            statusHttp,
          })
          rejectedBatchItems.push(item)
        }

        // Atualiza progresso após conclusão de cada arquivo
        updateProgressUi(i + 1, undefined, undefined)

        // Pausa leve programada entre envios para controle de ritmo
        if (i < itemsToUpload.length - 1 && BATCH_PAUSE_MS > 0) {
          try {
            await delay(BATCH_PAUSE_MS, signal)
          } catch {
            setWasCancelled(true)
            break
          }
        }
      }

      // Se for a importação primária inicial, também registra os arquivos que foram ignorados por falta de CPF ou associado não encontrado
      if (!isRetry) {
        const ignoredPrecheck = items.filter(
          (it) => it.status !== 'valid' || (!it.member && !it.excluido),
        )
        for (const ig of ignoredPrecheck) {
          sessionFailures.push({
            fileName: ig.file.name,
            cpfDetected: ig.cpfDetected,
            memberFound: null,
            tipo: ig.tipo,
            reason:
              ig.status === 'invalid_cpf'
                ? 'CPF não detectado no nome do arquivo'
                : `CPF ${formatCpf(ig.cpfDetected)} não encontrado no cadastro de associados`,
            attempts: 0,
          })
        }
      }

      setSummary({
        sent: successCount,
        failed: sessionFailures.length,
        failures: sessionFailures,
      })

      // Armazena itens rejeitados que podem ser reprocessados (aqueles que tinham membro válido mas falharam no upload)
      setFailedItems(rejectedBatchItems)

      if (successCount > 0) {
        onSuccess()
      }

      toast({
        title: isRetry ? 'Reprocessamento finalizado' : 'Importação em lote concluída',
        description: `${successCount} arquivo(s) importado(s) com sucesso. ${sessionFailures.length} com pendência ou ignorados.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro na importação',
        description: 'Ocorreu um erro inesperado durante o processo de envio dos arquivos.',
        variant: 'destructive',
      })
    } finally {
      setImporting(false)
      setIsReprocessing(false)
      abortControllerRef.current = null
    }
  }

  const handleStartImport = () => {
    // v0.0.392: inclui itens de associados EXCLUÍDOS (member null, excluido preenchido)
    const validItems = items.filter((it) => it.status === 'valid' && (it.member || it.excluido))
    executeUploadQueue(validItems, false)
  }

  const handleReprocessRejected = () => {
    if (failedItems.length === 0) {
      toast({
        title: 'Nenhum arquivo para reprocessar',
        description:
          'Apenas arquivos com associado identificado e que falharam durante a conexão podem ser reenviados automaticamente.',
      })
      return
    }
    executeUploadQueue(failedItems, true)
  }

  const handleDownloadCsv = () => {
    if (!summary || summary.failures.length === 0) return
    downloadDocumentFailuresCsv(summary.failures)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col overflow-hidden p-6 border-t-4 border-t-[#2E9E6B] shadow-2xl">
        <DialogHeader className="shrink-0 pb-2">
          <DialogTitle className="text-[#0F3A4D] flex items-center gap-2 text-xl font-bold">
            <FolderArchive className="h-6 w-6 text-[#2E9E6B]" />
            Importador em Lote de Documentos Digitalizados
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Importação com detecção automática de CPF, controle de ritmo com retry 429, prévia
            paginada e relatório completo de falhas.
          </DialogDescription>
        </DialogHeader>

        {/* ORIENTAÇÃO AO USUÁRIO: Recomendações para grandes volumes */}
        <div className="rounded-lg bg-teal-50/70 border border-teal-200 p-2.5 text-xs text-teal-950 flex items-start gap-2.5 shrink-0">
          <Info className="h-4 w-4 text-[#2E9E6B] shrink-0 mt-0.5" />
          <div className="space-y-0.5 text-[11px] leading-relaxed">
            <span className="font-semibold text-[#0F3A4D]">
              Dica para grandes volumes (acervo de milhares de arquivos):
            </span>
            <p className="text-slate-600">
              Para máxima agilidade e evitar esgotar a memória do navegador, recomendamos enviar os
              arquivos em <strong>lotes de centenas de arquivos por sessão</strong> (ex.: pastas com
              200 a 500 PDFs). O resumo final de cada sessão mantém o controle detalhado dos
              arquivos importados e dos ignorados.
            </p>
          </div>
        </div>

        {/* CORPO DO MODAL */}
        <div className="flex-1 overflow-y-auto space-y-4 py-2 pr-1">
          {/* Caso 1: Importação em andamento */}
          {importing && uploadProgress && (
            <div className="flex flex-col items-center gap-3 py-6 px-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
              <div className="text-center">
                <h3 className="text-base font-bold text-[#1A2B3C]">
                  {isReprocessing
                    ? 'Reprocessando apenas os arquivos rejeitados...'
                    : 'Importando documentos digitalizados em lote...'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Envio seguro com controle de ritmo, pausa preventiva e backoff exponencial contra
                  sobrecarga (429).
                </p>
              </div>

              <div className="w-full max-w-xl mt-2 space-y-2">
                <Progress value={uploadProgress.percent} className="h-2.5 bg-slate-200" />
                <div className="flex justify-between items-center text-xs font-medium text-slate-600">
                  <span className="font-bold text-[#0F3A4D]">
                    {uploadProgress.processed} de {uploadProgress.total} arquivos (
                    {uploadProgress.percent}%)
                  </span>
                  <span className="flex items-center gap-1 text-slate-500 font-mono">
                    <Gauge className="h-3.5 w-3.5 text-teal-600" />
                    {uploadProgress.speedPerSec} arq/s
                  </span>
                </div>

                {uploadProgress.currentFileName && (
                  <div className="text-[11px] text-slate-500 truncate font-mono">
                    Enviando agora:{' '}
                    <span className="font-semibold text-slate-800">
                      {uploadProgress.currentFileName}
                    </span>
                  </div>
                )}

                {uploadProgress.statusText && (
                  <div className="flex items-center gap-2 rounded bg-amber-50 px-3 py-1.5 text-xs text-amber-800 border border-amber-200 animate-pulse">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{uploadProgress.statusText}</span>
                  </div>
                )}

                {/* Placares em andamento */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-center text-xs">
                  <div className="rounded bg-white p-2 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Total a Enviar</div>
                    <div className="text-sm font-bold text-slate-800">{uploadProgress.total}</div>
                  </div>
                  <div className="rounded bg-white p-2 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Gravados com Sucesso</div>
                    <div className="text-sm font-bold text-emerald-600">
                      {uploadProgress.successCount}
                    </div>
                  </div>
                  <div className="rounded bg-white p-2 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Falhas nesta Rodada</div>
                    <div className="text-sm font-bold text-rose-600">
                      {uploadProgress.failedCount}
                    </div>
                  </div>
                  <div className="rounded bg-white p-2 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Restantes</div>
                    <div className="text-sm font-bold text-blue-600">
                      {Math.max(0, uploadProgress.total - uploadProgress.processed)}
                    </div>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelImport}
                className="mt-2 text-rose-700 border-rose-300 hover:bg-rose-50 gap-1.5 text-xs"
              >
                <StopCircle className="h-4 w-4" /> Cancelar Importação
              </Button>
            </div>
          )}

          {/* Caso 2: Resumo pós-importação (concluído ou cancelado) */}
          {!importing && summary && (
            <div className="space-y-4 py-2">
              <div className="flex flex-col items-center gap-2 text-center">
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full ${
                    wasCancelled
                      ? 'bg-amber-100 text-amber-700'
                      : summary.failed > 0
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {wasCancelled ? (
                    <AlertTriangle className="h-6 w-6" />
                  ) : summary.failed > 0 ? (
                    <AlertTriangle className="h-6 w-6" />
                  ) : (
                    <CheckCircle2 className="h-6 w-6" />
                  )}
                </div>
                <h3 className="text-lg font-bold text-[#1A2B3C]">
                  {wasCancelled
                    ? 'Importação Interrompida pelo Usuário'
                    : summary.failed > 0
                      ? 'Processamento Finalizado com Pendências'
                      : 'Importação Concluída com Sucesso!'}
                </h3>
                <p className="text-xs text-slate-500 max-w-lg">
                  {wasCancelled
                    ? 'O envio foi cancelado. Todos os documentos arquivados até o momento da pausa foram gravados com segurança no sistema.'
                    : summary.failed > 0
                      ? `${summary.sent} documento(s) gravado(s). Abaixo você pode baixar o relatório de falhas em CSV ou reenviar as que falharam no upload.`
                      : `${summary.sent} documento(s) associado(s) e arquivado(s) com sucesso na base de dados.`}
                </p>
              </div>

              {/* Indicadores do resumo */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 w-full rounded-xl bg-slate-50 p-3 text-xs border border-slate-200 text-center">
                <div className="border-r pr-2">
                  <div className="text-slate-500">Documentos Gravados</div>
                  <div className="text-base font-bold text-emerald-600">{summary.sent}</div>
                </div>
                <div className="border-r pr-2">
                  <div className="text-slate-500">Falhas / Rejeitados</div>
                  <div
                    className={`text-base font-bold ${summary.failed > 0 ? 'text-rose-600' : 'text-slate-400'}`}
                  >
                    {summary.failed}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Prontos p/ Reprocessar</div>
                  <div className="text-base font-bold text-blue-600">{failedItems.length}</div>
                </div>
              </div>

              {/* Seção detalhada de falhas e botão de exportação CSV */}
              {summary.failures.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/20 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 pb-2">
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-rose-600" />
                      <h4 className="text-xs font-bold text-rose-900 uppercase tracking-wider">
                        Relatório Detalhado de Arquivos Não Importados ({summary.failures.length})
                      </h4>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleDownloadCsv}
                        className="h-7 text-xs border-slate-300 text-slate-700 hover:bg-slate-100 gap-1.5"
                        title="Baixar planilha CSV com o motivo da rejeição de cada arquivo"
                      >
                        <Download className="h-3.5 w-3.5 text-[#0F3A4D]" />
                        Baixar relatório (CSV)
                      </Button>

                      {failedItems.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleReprocessRejected}
                          disabled={importing}
                          className="h-7 text-xs bg-[#0F3A4D] hover:bg-[#154b63] text-white gap-1.5"
                          title="Tentar reenviar apenas os arquivos que tiveram falha de conexão ou rate limit"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reprocessar rejeitadas ({failedItems.length})
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Tabela de Falhas */}
                  <div className="max-h-56 overflow-y-auto border rounded-lg border-rose-200 bg-white">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-rose-50 text-rose-900 font-semibold border-b border-rose-200 z-10">
                        <tr>
                          <th className="px-2.5 py-1.5">Arquivo</th>
                          <th className="px-2.5 py-1.5 w-32 font-mono">CPF Detectado</th>
                          <th className="px-2.5 py-1.5">Associado</th>
                          <th className="px-2.5 py-1.5 w-20 text-center">Tentativas</th>
                          <th className="px-2.5 py-1.5">Motivo da Rejeição</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100">
                        {summary.failures.map((f, idx) => (
                          <tr key={`${f.fileName}-${idx}`} className="hover:bg-rose-50/40">
                            <td
                              className="px-2.5 py-2 font-medium text-slate-800 truncate max-w-[220px]"
                              title={f.fileName}
                            >
                              {f.fileName}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-slate-600 whitespace-nowrap">
                              {f.cpfDetected ? (
                                formatCpf(f.cpfDetected)
                              ) : (
                                <span className="text-amber-600 italic">Não detectado</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-slate-700 truncate max-w-[150px]">
                              {f.memberFound || '-'}
                            </td>
                            <td className="px-2.5 py-2 text-center font-mono text-slate-500">
                              {f.attempts > 0 ? `${f.attempts}x` : '-'}
                            </td>
                            <td className="px-2.5 py-2 text-rose-700 font-medium">{f.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <HelpCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>
                      Dica: Se a causa de erro foi limitação temporária do servidor (429 / rede),
                      clique em <strong>Reprocessar rejeitadas</strong> para reenviar sem precisar
                      recarregar os arquivos.
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Caso 3: Prévia e Seleção Inicial de Arquivos */}
          {!importing && !summary && (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-[#2E9E6B] bg-[#E6F7EF]'
                    : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-xs border border-slate-200 text-[#2E9E6B] mb-2">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="text-xs font-semibold text-slate-700">
                  Arraste múltiplos arquivos aqui ou{' '}
                  <span className="text-[#0F3A4D] underline">clique para selecionar</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Formatos: PDF, JPG, PNG, WEBP (até 20 MB por arquivo) &bull; Nome deve conter o
                  CPF do associado
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    processFiles(e.target.files)
                    e.target.value = ''
                  }
                }}
              />

              {analyzing && (
                <div className="rounded-lg bg-teal-50 border border-teal-200 p-4 text-xs flex items-center justify-center gap-3">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F3A4D]" />
                  <div className="text-left">
                    <span className="font-semibold text-[#0F3A4D] block">
                      Analisando nomes de arquivos e consultando associados no banco de dados...
                    </span>
                    {analyzingProgress && (
                      <span className="text-[11px] text-teal-700">
                        {analyzingProgress.current} arquivo(s) válidos detectados.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Tabela de prévia com Paginação e Filtros para Grandes Volumes */}
              {items.length > 0 && !analyzing && (
                <div className="space-y-3">
                  {/* Métricas do lote e contadores globais */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-100 rounded-lg text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-700">
                        Total analisado: {items.length}
                      </span>
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 gap-1">
                        <UserCheck className="h-3 w-3" /> {validCount} prontos para envio
                      </Badge>
                      {notFoundCount > 0 && (
                        <Badge className="bg-red-100 text-red-800 border-red-200 hover:bg-red-100 gap-1">
                          <UserX className="h-3 w-3" /> {notFoundCount} CPF não cadastrado
                        </Badge>
                      )}
                      {invalidCpfCount > 0 && (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-100 gap-1">
                          <HelpCircle className="h-3 w-3" /> {invalidCpfCount} sem CPF no nome
                        </Badge>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setItems([])}
                      className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                    >
                      Limpar lista
                    </Button>
                  </div>

                  {/* Barra de Busca e Filtros de visualização */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
                      <Search className="h-3.5 w-3.5 text-slate-400" />
                      <Input
                        placeholder="Buscar por arquivo, CPF ou associado..."
                        value={previewSearch}
                        onChange={(e) => setPreviewSearch(e.target.value)}
                        className="h-7 text-xs"
                      />
                      {previewSearch && (
                        <button
                          type="button"
                          onClick={() => setPreviewSearch('')}
                          className="text-slate-400 hover:text-slate-600 text-xs"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      <Filter className="h-3 w-3 text-slate-400" />
                      <span className="text-slate-500 text-[11px]">Exibir:</span>
                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('all')}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                            previewFilter === 'all'
                              ? 'bg-white shadow-xs font-bold text-slate-800'
                              : 'text-slate-600'
                          }`}
                        >
                          Todos ({items.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('valid')}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                            previewFilter === 'valid'
                              ? 'bg-white shadow-xs font-bold text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Prontos ({validCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('not_found')}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                            previewFilter === 'not_found'
                              ? 'bg-white shadow-xs font-bold text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Não cadastrados ({notFoundCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('invalid_cpf')}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                            previewFilter === 'invalid_cpf'
                              ? 'bg-white shadow-xs font-bold text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Sem CPF ({invalidCpfCount})
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tabela Paginada */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-[#F1F5F9] text-slate-700 font-semibold sticky top-0 border-b border-slate-200 z-10">
                          <tr>
                            <th className="p-2.5">Arquivo</th>
                            <th className="p-2.5">CPF Detectado</th>
                            <th className="p-2.5">Associado Encontrado</th>
                            <th className="p-2.5">Tipo Inferido</th>
                            <th className="p-2.5">Data Doc.</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5 text-right">Remover</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedItems.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="p-6 text-center text-slate-400">
                                Nenhum documento encontrado para o filtro selecionado.
                              </td>
                            </tr>
                          ) : (
                            paginatedItems.map((item) => {
                              const isPdf =
                                item.file.type.includes('pdf') || item.file.name.endsWith('.pdf')
                              return (
                                <tr
                                  key={item.id}
                                  className={`hover:bg-slate-50 transition-colors ${
                                    item.status === 'not_found'
                                      ? 'bg-red-50/40 border-l-4 border-l-red-500'
                                      : item.status === 'invalid_cpf'
                                        ? 'bg-amber-50/30'
                                        : ''
                                  }`}
                                >
                                  <td className="p-2.5 max-w-[190px]">
                                    <div className="flex items-center gap-1.5">
                                      {isPdf ? (
                                        <FileText className="h-4 w-4 text-red-600 shrink-0" />
                                      ) : (
                                        <FileImage className="h-4 w-4 text-blue-600 shrink-0" />
                                      )}
                                      <span
                                        className="font-medium text-slate-800 truncate"
                                        title={item.file.name}
                                      >
                                        {item.file.name}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">
                                    {item.cpfDetected ? (
                                      formatCpf(item.cpfDetected)
                                    ) : (
                                      <span className="text-amber-600 font-medium">
                                        Não detectado
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2.5">
                                    {item.member ? (
                                      <div>
                                        <span className="font-semibold text-slate-900 block truncate max-w-[170px]">
                                          {item.member.nome}
                                        </span>
                                      </div>
                                    ) : item.excluido ? (
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold text-slate-900 block truncate max-w-[150px]">
                                          {item.excluido.nome}
                                        </span>
                                        <span className="inline-flex items-center rounded-full border border-orange-300 bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-orange-800">
                                          Excluído
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-red-600 font-medium text-[11px]">
                                        {item.status === 'invalid_cpf'
                                          ? 'Sem CPF no nome'
                                          : 'Associado não cadastrado'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2.5">
                                    <Select
                                      value={item.tipo}
                                      onValueChange={(val) =>
                                        updateItemTipo(item.id, val as DocumentTipo)
                                      }
                                    >
                                      <SelectTrigger className="h-7 text-[11px] w-[160px]">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="Ficha de Adesão">
                                          Ficha de Adesão
                                        </SelectItem>
                                        <SelectItem value="Ficha de Recadastramento">
                                          Ficha de Recadastramento
                                        </SelectItem>
                                        <SelectItem value="Pedido de Benefício">
                                          Pedido de Benefício
                                        </SelectItem>
                                        <SelectItem value="Outro">Outro</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </td>
                                  <td className="p-2.5">
                                    <Input
                                      type="date"
                                      value={item.dataDocumento || ''}
                                      onChange={(e) =>
                                        updateItemDataDocumento(item.id, e.target.value)
                                      }
                                      className="h-7 text-[11px] w-[125px] px-1.5"
                                      title="Data de emissão/assinatura do documento (opcional)"
                                    />
                                  </td>
                                  <td className="p-2.5 whitespace-nowrap">
                                    {item.status === 'valid' ? (
                                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                        <CheckCircle2 className="h-3 w-3" /> Pronto
                                      </span>
                                    ) : item.status === 'not_found' ? (
                                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-red-100 text-red-800">
                                        <XCircle className="h-3 w-3" /> Não cadastrado
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800">
                                        <AlertTriangle className="h-3 w-3" /> Sem CPF
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2.5 text-right">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => removeItem(item.id)}
                                      className="h-6 w-6 text-slate-400 hover:text-red-600"
                                      title="Remover da lista"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                </tr>
                              )
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Paginação da prévia */}
                    <div className="flex items-center justify-between p-2.5 border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <div>
                        Mostrando{' '}
                        <span className="font-semibold text-slate-800">
                          {filteredItems.length === 0 ? 0 : (previewPage - 1) * ITEMS_PER_PAGE + 1}
                        </span>{' '}
                        a{' '}
                        <span className="font-semibold text-slate-800">
                          {Math.min(previewPage * ITEMS_PER_PAGE, filteredItems.length)}
                        </span>{' '}
                        de{' '}
                        <span className="font-semibold text-slate-800">{filteredItems.length}</span>{' '}
                        {filteredItems.length !== items.length && `(filtrados de ${items.length})`}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewPage <= 1}
                          onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                          className="h-7 text-xs px-2 gap-1"
                        >
                          <ChevronLeft className="h-3 w-3" /> Anterior
                        </Button>
                        <span className="text-xs font-semibold px-1 text-slate-700">
                          Página {previewPage} de {totalPages}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewPage >= totalPages}
                          onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                          className="h-7 text-xs px-2 gap-1"
                        >
                          Próxima <ChevronRight className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Aviso do comportamento de envio */}
                  <div className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded border border-slate-200 flex items-center justify-between">
                    <div>
                      <strong>Atenção:</strong> Apenas os arquivos com associado localizado no banco
                      serão importados ({validCount}). Arquivos sem CPF ou sem associado (
                      {notFoundCount + invalidCpfCount}) serão ignorados e constarão no relatório
                      para download.
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RODAPÉ DO MODAL */}
        <DialogFooter className="shrink-0 pt-3 border-t border-slate-100 flex items-center justify-between">
          {!importing && summary ? (
            <div className="flex w-full items-center justify-between">
              <div>
                {failedItems.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleReprocessRejected}
                    className="text-xs border-teal-300 text-[#0F3A4D] hover:bg-teal-50 gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reprocessar {failedItems.length} rejeitada(s)
                  </Button>
                )}
              </div>
              <Button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs"
              >
                Concluir e Fechar
              </Button>
            </div>
          ) : !importing ? (
            <div className="flex w-full items-center justify-between">
              <Button
                type="button"
                variant="outline"
                disabled={analyzing}
                onClick={() => handleOpenChange(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={analyzing || validCount === 0}
                onClick={handleStartImport}
                className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs gap-1.5 shadow-sm"
              >
                Confirmar Importação ({validCount})
              </Button>
            </div>
          ) : (
            <div className="flex w-full items-center justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={handleCancelImport}
                className="text-xs text-rose-700 border-rose-300 hover:bg-rose-50"
              >
                Parar Processamento
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

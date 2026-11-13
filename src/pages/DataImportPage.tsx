import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Trash2,
  ShieldAlert,
  ArrowRight,
  ArrowLeft,
  Download,
  Database,
  Layers,
  Sparkles,
  Info,
  Check,
  Ban,
  FileCheck,
  Receipt,
  Users,
} from 'lucide-react'
import { PaymentFileImportSection } from '@/components/PaymentFileImportSection'
import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import {
  IMPORTABLE_COLLECTIONS,
  ImportCollectionDefinition,
  parseCsvText,
  autoMapColumns,
  validateImportRows,
  executeImport,
  truncateCollectionApi,
  downloadImportFailuresCsv,
  downloadImportInformativeExceptionsCsv,
  ValidationSummary,
  ImportExecutionResult,
} from '@/services/dataImport'

export function DataImportPage() {
  const { toast } = useToast()
  const { user } = useAuth()

  // Suporte a aba via query param: por padrão abre em 'collections' (Importação de Bases & Associados - Opção B).
  // Suporta ?aba=baixa / ?aba=payments_file para abrir direto na Baixa de Mensalidades por Arquivo.
  const getInitialTab = (): 'collections' | 'payments_file' => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const aba = params.get('aba') || params.get('tab') || params.get('modo')
      if (
        aba === 'baixa' ||
        aba === 'baixas' ||
        aba === 'mensalidades' ||
        aba === 'payments_file'
      ) {
        return 'payments_file'
      }
      if (aba === 'collections' || aba === 'bases' || aba === 'associados' || aba === 'antigo') {
        return 'collections'
      }
    }
    // Rota sem parâmetro: padrão é Importação de Bases & Associados
    return 'collections'
  }

  // Modo da tela: 'collections' (Importação de Bases & Associados - padrão) ou 'payments_file' (Baixa de Mensalidades por Arquivo - secundária)
  const [activeTabMode, setActiveTabMode] = useState<'collections' | 'payments_file'>(getInitialTab)

  // 1. Estado da Coleção Selecionada
  const [selectedColId, setSelectedColId] = useState<string>('members')
  const [collectionCounts, setCollectionCounts] = useState<Record<string, number>>({})
  const [isLoadingCounts, setIsLoadingCounts] = useState(false)

  // 2. Opção de Zerar antes de importar
  const [shouldTruncate, setShouldTruncate] = useState(false)
  const [truncateModalOpen, setTruncateModalOpen] = useState(false)
  const [truncateConfirmInput, setTruncateConfirmInput] = useState('')
  const [isTruncateConfirmed, setIsTruncateConfirmed] = useState(false)

  // Zeramento imediato (independente da importação) + último erro real do servidor
  const [isTruncatingNow, setIsTruncatingNow] = useState(false)
  const [truncateNowMode, setTruncateNowMode] = useState(false)
  const [truncateNowResult, setTruncateNowResult] = useState<{
    ok: boolean
    deletedCount: number
    message: string
  } | null>(null)
  const [lastTruncateError, setLastTruncateError] = useState<string>('')

  // 3. Etapas do fluxo (1: Seleção/Upload, 2: Mapeamento & Pré-visualização, 3: Validação, 4: Execução & Relatório)
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1)

  // 4. Arquivo CSV carregado
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState<number>(0)
  const [csvHeaders, setCsvHeaders] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([])
  const [csvDelimiter, setCsvDelimiter] = useState<string>(';')

  // 5. Mapeamento de Colunas (Campo do Sistema -> Coluna do CSV)
  const [mappings, setMappings] = useState<Record<string, string>>({})

  // 6. Resultado da Validação Prévia
  const [validation, setValidation] = useState<ValidationSummary | null>(null)
  const [isValidating, setIsValidating] = useState<boolean>(false)
  const [ignoreValidationErrors, setIgnoreValidationErrors] = useState<boolean>(true)
  const [previewErrorFilter, setPreviewErrorFilter] = useState<'all' | 'errors' | 'warnings'>('all')
  const [previewExceptionsFilter, setPreviewExceptionsFilter] = useState<
    'all' | 'ja_paga' | 'pendente_atualizar'
  >('all')
  const [previewMembersExceptionsFilter, setPreviewMembersExceptionsFilter] = useState<
    'all' | 'atualizacao' | 'novo'
  >('all')
  const [previewDependentsExceptionsFilter, setPreviewDependentsExceptionsFilter] = useState<
    'all' | 'atualizacao' | 'novo'
  >('all')

  // 7. Execução e Progresso
  const [isExecuting, setIsExecuting] = useState(false)
  const [progressState, setProgressState] = useState<{
    processed: number
    total: number
    inserted: number
    updated?: number
    alreadyPaidSkipped?: number
    membersUpdatedCount?: number
    dependentsUpdatedCount?: number
    failed: number
    ignored: number
    percent: number
    currentBatch: number
    totalBatches: number
    currentBatchSize?: number
    speedLinesPerSec?: number
    statusText?: string
    lastProcessedLine?: number
    consecutiveRateLimits?: number
  }>({
    processed: 0,
    total: 0,
    inserted: 0,
    updated: 0,
    alreadyPaidSkipped: 0,
    membersUpdatedCount: 0,
    dependentsUpdatedCount: 0,
    failed: 0,
    ignored: 0,
    percent: 0,
    currentBatch: 0,
    totalBatches: 0,
    currentBatchSize: 500,
  })
  const [importResult, setImportResult] = useState<ImportExecutionResult | null>(null)
  const [startFromLineInput, setStartFromLineInput] = useState<string>('')
  const [truncateExecutionLog, setTruncateExecutionLog] = useState<{
    executed: boolean
    deletedCount: number
  }>({ executed: false, deletedCount: 0 })

  const abortControllerRef = useRef<AbortController | null>(null)

  // Retomada (linha > 2) com zeramento marcado: o truncate é intencionalmente ignorado
  const parsedStartLine = parseInt(startFromLineInput.trim(), 10)
  const isResumeWithTruncate =
    shouldTruncate && isTruncateConfirmed && !isNaN(parsedStartLine) && parsedStartLine > 2

  const activeCollection: ImportCollectionDefinition = useMemo(() => {
    return IMPORTABLE_COLLECTIONS.find((c) => c.id === selectedColId) || IMPORTABLE_COLLECTIONS[0]
  }, [selectedColId])

  // Sincroniza query param com a aba selecionada:
  // Como 'collections' é o padrão, a URL sem parâmetro (?aba) exibe Importação de Bases & Associados.
  // Ao alternar para a Baixa de Mensalidades, define ?aba=baixa para manter o estado persistido e linkável.
  const handleTabChange = (mode: 'collections' | 'payments_file') => {
    setActiveTabMode(mode)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (mode === 'payments_file') {
        url.searchParams.set('aba', 'baixa')
      } else {
        url.searchParams.delete('aba')
        url.searchParams.delete('tab')
        url.searchParams.delete('modo')
      }
      window.history.replaceState({}, '', url.toString())
    }
  }

  // Carrega contagens de registros das coleções
  const loadCounts = async () => {
    setIsLoadingCounts(true)
    const countsMap: Record<string, number> = {}
    try {
      await Promise.all(
        IMPORTABLE_COLLECTIONS.map(async (col) => {
          try {
            const res = await pb.collection(col.collectionName).getList(1, 1, { requestKey: null })
            countsMap[col.id] = res.totalItems
          } catch {
            countsMap[col.id] = 0
          }
        }),
      )
      setCollectionCounts(countsMap)
    } finally {
      setIsLoadingCounts(false)
    }
  }

  useEffect(() => {
    loadCounts()
  }, [])

  // Limpa estados ao trocar de coleção no passo 1
  const handleSelectCollection = (colId: string) => {
    setSelectedColId(colId)
    setFileName('')
    setFileSize(0)
    setCsvHeaders([])
    setCsvRows([])
    setMappings({})
    setValidation(null)
    setImportResult(null)
    setStartFromLineInput('')
    setShouldTruncate(false)
    setIsTruncateConfirmed(false)
    setTruncateNowMode(false)
    setTruncateNowResult(null)
    setLastTruncateError('')
    setCurrentStep(1)
  }

  // Upload e Parse do CSV
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setFileName(file.name)
    setFileSize(file.size)

    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string
        const parsed = parseCsvText(text)
        setCsvHeaders(parsed.headers)
        setCsvRows(parsed.rows)
        setCsvDelimiter(parsed.delimiter)

        // Mapeamento automático inicial
        const auto = autoMapColumns(activeCollection, parsed.headers)
        setMappings(auto)

        toast({
          title: 'Arquivo CSV carregado',
          description: `${parsed.rows.length.toLocaleString('pt-BR')} linhas identificadas (separador "${parsed.delimiter}").`,
        })

        setCurrentStep(2)
      } catch (err: unknown) {
        toast({
          title: 'Falha ao processar CSV',
          description: err instanceof Error ? err.message : 'Arquivo corrompido ou vazio.',
          variant: 'destructive',
        })
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  // Altera mapeamento de um campo específico
  const handleMappingSelect = (fieldKey: string, csvColName: string) => {
    setMappings((prev) => ({
      ...prev,
      [fieldKey]: csvColName === '__none__' ? '' : csvColName,
    }))
  }

  // Aplica auto-mapeamento
  const handleResetAutoMapping = () => {
    const auto = autoMapColumns(activeCollection, csvHeaders)
    setMappings(auto)
    toast({
      title: 'Mapeamento Automático Aplicado',
      description: 'Campos associados automaticamente por similaridade de nome.',
    })
  }

  // Avança para o Passo 3 (Validação Prévia)
  const handleGoToValidation = async () => {
    // Checa campos obrigatórios mapeados
    const missingRequired = activeCollection.fields
      .filter((f) => f.required && !mappings[f.key])
      .map((f) => f.label)

    if (missingRequired.length > 0) {
      toast({
        title: 'Mapeamento Incompleto',
        description: `Os seguintes campos obrigatórios precisam estar mapeados: ${missingRequired.join(', ')}`,
        variant: 'destructive',
      })
      return
    }

    try {
      setIsValidating(true)
      const valSummary = await validateImportRows(activeCollection, csvRows, mappings)
      setValidation(valSummary)
      setCurrentStep(3)
    } catch (err) {
      toast({
        title: 'Erro na validação prévia',
        description: err instanceof Error ? err.message : 'Falha ao analisar as linhas do arquivo.',
        variant: 'destructive',
      })
    } finally {
      setIsValidating(false)
    }
  }

  // Executa o processo de importação (com suporte opcional a retomada a partir de linha específica)
  const handleStartImport = async (overrideStartRowIndex?: number) => {
    if (shouldTruncate && !isTruncateConfirmed) {
      toast({
        title: 'Confirmação Necessária',
        description: 'Você marcou a opção de zerar a coleção, mas ainda não confirmou com "ZERAR".',
        variant: 'destructive',
      })
      setTruncateModalOpen(true)
      return
    }

    // Calcula índice de linha inicial (0-based dentro do array csvRows)
    let startIndex = 0
    if (overrideStartRowIndex !== undefined) {
      startIndex = Math.max(0, Math.min(overrideStartRowIndex, csvRows.length))
    } else if (startFromLineInput.trim()) {
      const parsedLine = parseInt(startFromLineInput.trim(), 10)
      if (!isNaN(parsedLine) && parsedLine >= 2) {
        // Linha 2 do CSV equivale ao índice 0 do array de dados
        startIndex = Math.max(0, Math.min(parsedLine - 2, csvRows.length))
      }
    }

    setIsExecuting(true)
    setCurrentStep(4)
    setImportResult(null)
    setTruncateExecutionLog({ executed: false, deletedCount: 0 })

    const abortController = new AbortController()
    abortControllerRef.current = abortController

    try {
      // 1. Se zerar estiver marcado (apenas quando não estiver retomando do meio), executa truncate
      if (shouldTruncate && isTruncateConfirmed && startIndex === 0) {
        toast({
          title: 'Zerando Coleção...',
          description: `Apagando registros existentes da coleção ${activeCollection.title}...`,
        })
        const truncRes = await truncateCollectionApi(activeCollection.collectionName, 'ZERAR')
        setTruncateExecutionLog({
          executed: true,
          deletedCount: truncRes.deletedCount,
        })
      }

      // 2. Executa a carga em lotes adaptativos
      const operatorName = user?.name || user?.nome_completo || user?.email || 'Importador CSV'
      const result = await executeImport({
        collectionDef: activeCollection,
        rows: csvRows,
        mappings,
        ignoreErrors: ignoreValidationErrors,
        batchSize: 500,
        startRowIndex: startIndex,
        operatorName,
        fileName: fileName || `${activeCollection.id}_import.csv`,
        onProgress: (p) => setProgressState(p),
        signal: abortController.signal,
      })

      setImportResult(result)
      await loadCounts()

      if (result.isCancelled) {
        const resumeInfo = result.resumeFromCsvLine
          ? ` Último lote/linha processada: ${result.lastLineProcessed ?? 'N/A'}. Retome a partir da linha ${result.resumeFromCsvLine}.`
          : ''
        toast({
          title: result.abortedByRateLimit
            ? 'Limite do Servidor Atingido (429)'
            : 'Importação Interrompida',
          description: `${result.inserted} registros foram inseridos com sucesso.${resumeInfo}`,
          variant: 'destructive',
        })
      } else {
        const customDescription =
          activeCollection.id === 'payments'
            ? `${result.inserted.toLocaleString('pt-BR')} criadas, ${result.updated.toLocaleString('pt-BR')} relacionadas/atualizadas e ${result.alreadyPaidSkipped.toLocaleString('pt-BR')} já pagas (não duplicadas).`
            : activeCollection.id === 'dependents'
              ? `${result.inserted.toLocaleString('pt-BR')} novos dependentes incluídos, ${(result.dependentsUpdatedCount ?? result.updated ?? 0).toLocaleString('pt-BR')} já cadastrados atualizados.`
              : activeCollection.id === 'members'
                ? `${result.inserted.toLocaleString('pt-BR')} novos associados incluídos, ${(result.membersUpdatedCount ?? result.updated ?? 0).toLocaleString('pt-BR')} já cadastrados atualizados.`
                : `${result.inserted.toLocaleString('pt-BR')} registros importados na coleção ${activeCollection.title}.`

        toast({
          title: 'Importação Finalizada!',
          description: customDescription,
        })
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro durante a importação',
        description: err instanceof Error ? err.message : 'Falha na comunicação com o banco.',
        variant: 'destructive',
      })
    } finally {
      setIsExecuting(false)
      abortControllerRef.current = null
    }
  }

  // Cancela a importação em andamento
  const handleCancelImport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      toast({
        title: 'Cancelando importação...',
        description: 'Aguarde o encerramento do lote em execução.',
      })
    }
  }

  // Confirmação forte de zeramento
  const handleConfirmTruncateModal = () => {
    if (truncateConfirmInput.trim().toUpperCase() !== 'ZERAR') {
      toast({
        title: 'Texto Incorreto',
        description: 'Digite exatamente ZERAR para confirmar a exclusão total da coleção.',
        variant: 'destructive',
      })
      return
    }
    setTruncateModalOpen(false)
    setTruncateConfirmInput('')
    // Modo "Zerar agora": o modal confirmado dispara o truncate imediatamente
    if (truncateNowMode) {
      setTruncateNowMode(false)
      void handleTruncateNow()
      return
    }
    setIsTruncateConfirmed(true)
    toast({
      title: 'Zeramento Confirmado',
      description: `A coleção ${activeCollection.title} será completamente esvaziada antes de iniciar a importação.`,
    })
  }

  // Zeramento imediato independente: chama o truncate agora, sem esperar a importação
  const handleTruncateNow = async () => {
    setIsTruncatingNow(true)
    setTruncateNowResult(null)
    setLastTruncateError('')
    try {
      const res = await truncateCollectionApi(activeCollection.collectionName, 'ZERAR')
      setTruncateNowResult({
        ok: true,
        deletedCount: res.deletedCount ?? 0,
        message: res.message || 'Coleção zerada com sucesso.',
      })
      await loadCounts()
      toast({
        title: 'Coleção Zerada',
        description: `${(res.deletedCount ?? 0).toLocaleString('pt-BR')} registros foram apagados de ${activeCollection.title}.`,
      })
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : null
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Falha de comunicação com o servidor ao zerar a coleção.'
      setLastTruncateError(status ? `[HTTP ${status}] ${msg}` : msg)
      toast({
        title: status ? `Falha ao zerar coleção (HTTP ${status})` : 'Falha ao zerar coleção',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setIsTruncatingNow(false)
    }
  }

  // Filtragem dos erros para tabela da validação
  const filteredValidationErrors = useMemo(() => {
    if (!validation) return []
    if (previewErrorFilter === 'all') return validation.errors
    if (previewErrorFilter === 'errors')
      return validation.errors.filter((e) => e.severity === 'error')
    return validation.errors.filter((e) => e.severity === 'warning')
  }, [validation, previewErrorFilter])

  return (
    <div className="space-y-6 pb-12">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Importação de Dados
            </h1>
            <Badge
              variant="outline"
              className="border-amber-400 bg-amber-50 text-amber-800 font-semibold text-xs"
            >
              <ShieldAlert className="mr-1 h-3 w-3" /> Acesso Administrador
            </Badge>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Carga em massa e atualização de bases operacionais via arquivos CSV com mapeamento
            inteligente, validação de CPF, suporte a formatos brasileiros e opção de zeramento
            seguro.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeTabMode === 'collections' && (
            <Button
              variant="outline"
              size="sm"
              onClick={loadCounts}
              disabled={isLoadingCounts || isExecuting}
              className="text-xs"
            >
              <RefreshCw
                className={`mr-1.5 h-3.5 w-3.5 ${isLoadingCounts ? 'animate-spin' : ''}`}
              />
              Recarregar Registros
            </Button>
          )}
        </div>
      </div>

      {/* Seletor de Modo Principal: Importação de Bases em primeiro lugar (padrão - Opção B) */}
      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => handleTabChange('collections')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-all cursor-pointer ${
            activeTabMode === 'collections'
              ? 'border-[#0F3A4D] text-[#0F3A4D] bg-[#0F3A4D]/5 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="h-4 w-4 text-[#0F3A4D]" />
          <span>Importação de Bases & Associados</span>
          <Badge className="bg-[#0F3A4D]/10 text-[#0F3A4D] text-[10px] font-bold border-[#0F3A4D]/20">
            Padrão
          </Badge>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('payments_file')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-all cursor-pointer ${
            activeTabMode === 'payments_file'
              ? 'border-teal-600 text-teal-800 bg-teal-50/40 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Receipt className="h-4 w-4 text-teal-600" />
          <span>Baixa de Mensalidades por Arquivo</span>
          <span className="text-[11px] text-slate-400 font-normal">(Secundária • /?aba=baixa)</span>
        </button>
      </div>

      {/* ========================================================= */}
      {/* MODO SECUNDÁRIO: BAIXA DE MENSALIDADES POR ARQUIVO        */}
      {/* ========================================================= */}
      {activeTabMode === 'payments_file' && <PaymentFileImportSection />}

      {/* ========================================================= */}
      {/* MODO PADRÃO: IMPORTAÇÃO DE COLEÇÕES / BASES               */}
      {/* ========================================================= */}
      {activeTabMode === 'collections' && (
        <div className="space-y-6">
          {/* Stepper / Indicador de Etapas */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { num: 1, label: '1. Coleção & Arquivo', desc: 'Destino, CSV e zeramento' },
              { num: 2, label: '2. Mapeamento & Prévia', desc: 'Associação de colunas' },
              { num: 3, label: '3. Validação Prévia', desc: 'Conferência de CPFs e datas' },
              { num: 4, label: '4. Execução & Relatório', desc: 'Processamento em lotes' },
            ].map((s) => {
              const isActive = currentStep === s.num
              const isPassed = currentStep > s.num
              return (
                <div
                  key={s.num}
                  className={`p-3 rounded-xl border transition-all ${
                    isActive
                      ? 'bg-teal-50/70 border-teal-600 shadow-sm ring-1 ring-teal-600/30'
                      : isPassed
                        ? 'bg-slate-50 border-slate-300 text-slate-700'
                        : 'bg-white border-slate-200 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        isActive
                          ? 'bg-[#0F3A4D] text-white'
                          : isPassed
                            ? 'bg-[#2E9E6B] text-white'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {isPassed ? <Check className="h-3.5 w-3.5" /> : s.num}
                    </span>
                    <div className="truncate">
                      <div
                        className={`text-xs font-bold ${isActive ? 'text-[#0F3A4D]' : 'text-slate-800'}`}
                      >
                        {s.label}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{s.desc}</div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* ========================================================= */}
          {/* ETAPA 1: SELEÇÃO DA COLEÇÃO, OPÇÃO DE ZERAR E UPLOAD CSV */}
          {/* ========================================================= */}
          {currentStep === 1 && (
            <div className="space-y-6">
              {/* Card Seletor de Coleção */}
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Database className="h-4 w-4 text-[#0F3A4D]" />
                    1. Selecione a Coleção de Destino
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Escolha qual base operacional você deseja carregar ou atualizar. Apenas tabelas
                    operacionais autorizadas estão disponíveis.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {IMPORTABLE_COLLECTIONS.map((col) => {
                      const isSelected = selectedColId === col.id
                      const count = collectionCounts[col.id] ?? 0
                      return (
                        <button
                          type="button"
                          key={col.id}
                          onClick={() => handleSelectCollection(col.id)}
                          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                            isSelected
                              ? 'border-teal-600 bg-teal-50/50 ring-2 ring-teal-500/20 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-bold text-sm text-slate-900">{col.title}</div>
                            <Badge
                              variant="secondary"
                              className={`text-[10px] ${
                                count > 0
                                  ? 'bg-teal-100/70 text-teal-800 font-semibold'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {count.toLocaleString('pt-BR')} reg.
                            </Badge>
                          </div>
                          <div className="text-xs text-slate-500 mt-1 line-clamp-2">
                            {col.description}
                          </div>
                          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                            <Layers className="h-3 w-3 text-slate-400" />
                            <code>{col.collectionName}</code>
                            <span className="text-slate-300">•</span>
                            <span>{col.fields.length} campos</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  {/* Informações da Coleção Selecionada */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Info className="h-4 w-4 text-[#0F3A4D] shrink-0" />
                      <span>
                        Coleção ativa: <strong>{activeCollection.title}</strong> (
                        <code>{activeCollection.collectionName}</code>). Contém atualmente{' '}
                        <strong>
                          {(collectionCounts[activeCollection.id] ?? 0).toLocaleString('pt-BR')}
                        </strong>{' '}
                        registros.
                      </span>
                    </div>
                    {activeCollection.isPersonCollection && (
                      <Badge
                        variant="outline"
                        className="border-teal-400 bg-teal-50 text-teal-800 text-[10px] shrink-0"
                      >
                        Validação estrita de CPF ativa
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Opção Destrutiva de Zerar Coleção */}
              <Card
                className={`border transition-all ${
                  shouldTruncate
                    ? 'border-amber-400 bg-amber-50/30 ring-2 ring-amber-400/20'
                    : 'border-slate-200'
                }`}
              >
                <CardContent className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Trash2
                          className={`h-4 w-4 ${shouldTruncate ? 'text-amber-600' : 'text-slate-400'}`}
                        />
                        <Label
                          htmlFor="switch-truncate"
                          className="font-bold text-sm text-slate-900 cursor-pointer"
                        >
                          Zerar coleção antes de importar (Limpeza Total)
                        </Label>
                        {isTruncateConfirmed && (
                          <Badge className="bg-amber-600 text-white text-[10px]">
                            ZERAR Confirmado
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 max-w-2xl">
                        Se você pretende atualizar toda a base do zero, esta opção exclui{' '}
                        <strong>
                          todos os{' '}
                          {(collectionCounts[activeCollection.id] ?? 0).toLocaleString('pt-BR')}{' '}
                          registros
                        </strong>{' '}
                        da coleção <strong>{activeCollection.title}</strong> antes de inserir as
                        novas linhas do CSV. Requer confirmação digitando <strong>ZERAR</strong>.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <Switch
                        id="switch-truncate"
                        checked={shouldTruncate}
                        onCheckedChange={(checked) => {
                          setShouldTruncate(checked)
                          if (checked) {
                            setTruncateModalOpen(true)
                          } else {
                            setIsTruncateConfirmed(false)
                          }
                        }}
                      />
                      {shouldTruncate && !isTruncateConfirmed && (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => setTruncateModalOpen(true)}
                          className="text-xs"
                        >
                          Confirmar ZERAR
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-slate-800">Zerar agora (sem importar)</p>
                      <p className="text-[11px] text-slate-600 max-w-2xl">
                        Apaga imediatamente todos os registros da coleção{' '}
                        <strong>{activeCollection.title}</strong>, sem precisar iniciar nenhuma
                        importação. Requer confirmação digitando <strong>ZERAR</strong>.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={isTruncatingNow}
                      onClick={() => {
                        setTruncateNowMode(true)
                        setTruncateNowResult(null)
                        setLastTruncateError('')
                        setTruncateModalOpen(true)
                      }}
                      className="text-xs shrink-0"
                    >
                      {isTruncatingNow ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          Zerando...
                        </>
                      ) : (
                        <>
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Zerar coleção
                        </>
                      )}
                    </Button>
                  </div>

                  {truncateNowResult?.ok && (
                    <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 flex items-start gap-2.5 text-xs">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      <p className="text-emerald-900">
                        <strong>Zeramento executado:</strong>{' '}
                        {truncateNowResult.deletedCount.toLocaleString('pt-BR')} registros foram
                        apagados da coleção {activeCollection.title}. A contagem exibida nos cards
                        foi atualizada.
                      </p>
                    </div>
                  )}

                  {lastTruncateError && (
                    <div className="p-3 rounded-lg border border-red-300 bg-red-50 flex items-start gap-2.5 text-xs">
                      <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-red-900">
                        <strong>Falha ao zerar a coleção:</strong> {lastTruncateError}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Upload do Arquivo CSV */}
              <Card className="border-dashed border-2 border-slate-300 hover:border-teal-500 bg-white transition-all shadow-sm">
                <CardContent className="p-8">
                  <div className="flex flex-col items-center justify-center text-center space-y-4">
                    <div className="rounded-full bg-teal-50 p-4 text-[#0F3A4D] ring-8 ring-teal-50/50">
                      <UploadCloud className="h-8 w-8" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-slate-900">
                        Selecione ou arraste o arquivo CSV da coleção {activeCollection.title}
                      </h3>
                      <p className="text-xs text-slate-500 max-w-md">
                        Aceita arquivos com separador ponto e vírgula (<code>;</code>) ou vírgula (
                        <code>,</code>), com ou sem BOM UTF-8. Compatível com planilhas exportadas
                        pelo módulo de Exportação.
                      </p>
                    </div>

                    <div className="pt-2">
                      <label className="cursor-pointer">
                        <input
                          type="file"
                          accept=".csv,text/csv,text/plain"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                        <Button
                          type="button"
                          asChild
                          className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white shadow-sm cursor-pointer"
                        >
                          <span>
                            <FileSpreadsheet className="mr-2 h-4 w-4" />
                            Escolher Arquivo CSV
                          </span>
                        </Button>
                      </label>
                    </div>

                    <div className="text-[11px] text-slate-400 flex items-center gap-3 pt-2">
                      <span>✓ Detecção automática de colunas</span>
                      <span>•</span>
                      <span>✓ Sanitização de CPF e valores</span>
                      <span>•</span>
                      <span>✓ Lotes de 500 registros</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA 2: MAPEAMENTO DE COLUNAS & PRÉ-VISUALIZAÇÃO         */}
          {/* ========================================================= */}
          {currentStep === 2 && (
            <div className="space-y-6">
              {/* Card Resumo do Arquivo */}
              <Card className="border-slate-200 bg-white shadow-sm">
                <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-teal-100 p-2.5 text-[#0F3A4D]">
                      <FileSpreadsheet className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                        <span>{fileName}</span>
                        <Badge variant="secondary" className="text-[10px]">
                          {(fileSize / 1024).toFixed(1)} KB
                        </Badge>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        <strong>{csvRows.length.toLocaleString('pt-BR')}</strong> linhas de dados
                        identificadas • <strong>{csvHeaders.length}</strong> colunas no arquivo •
                        Separador: <code>{csvDelimiter === '\t' ? 'TAB' : csvDelimiter}</code>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleResetAutoMapping}
                      className="text-xs text-slate-700"
                    >
                      <Sparkles className="mr-1.5 h-3.5 w-3.5 text-teal-600" />
                      Reaplicar Mapeamento Automático
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCurrentStep(1)}
                      className="text-xs text-slate-600"
                    >
                      <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                      Trocar Arquivo
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Grid de Associação de Colunas */}
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Layers className="h-4 w-4 text-[#0F3A4D]" />
                        2. Mapeamento de Colunas ({activeCollection.title})
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        Associe cada campo do sistema à coluna correspondente no seu arquivo CSV.
                        Campos obrigatórios possuem asterisco (*).
                      </CardDescription>
                    </div>
                    <div className="text-xs text-slate-600">
                      Mapeados:{' '}
                      <strong>
                        {Object.values(mappings).filter(Boolean).length} de{' '}
                        {activeCollection.fields.length}
                      </strong>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {activeCollection.fields.map((field) => {
                      const mappedCol = mappings[field.key] || ''
                      const isMapped = Boolean(mappedCol)
                      return (
                        <div
                          key={field.key}
                          className={`p-3 rounded-lg border text-xs space-y-1.5 transition-all ${
                            field.required && !isMapped
                              ? 'border-red-300 bg-red-50/40'
                              : isMapped
                                ? 'border-teal-200 bg-teal-50/30'
                                : 'border-slate-200 bg-slate-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-800 truncate">
                              {field.label}
                              {field.required && <span className="text-red-500 ml-0.5">*</span>}
                            </span>
                            <code className="text-[10px] text-slate-400">{field.key}</code>
                          </div>

                          <Select
                            value={mappedCol || '__none__'}
                            onValueChange={(val) => handleMappingSelect(field.key, val)}
                          >
                            <SelectTrigger className="h-8 text-xs bg-white">
                              <SelectValue placeholder="Selecione coluna CSV..." />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              <SelectItem
                                value="__none__"
                                className="text-xs text-slate-400 italic"
                              >
                                (Não importar este campo)
                              </SelectItem>
                              {csvHeaders.map((header) => (
                                <SelectItem key={header} value={header} className="text-xs">
                                  {header}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          {isMapped && csvRows[0] && (
                            <div className="text-[11px] text-slate-500 truncate pt-0.5">
                              Exemplo (1ª linha):{' '}
                              <span className="font-mono text-slate-700 font-medium">
                                {csvRows[0][mappedCol] || '(vazio)'}
                              </span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Botões de Ação */}
                  <div className="pt-4 flex items-center justify-between border-t border-slate-200">
                    <Button variant="outline" onClick={() => setCurrentStep(1)} className="text-xs">
                      <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                      Voltar
                    </Button>

                    <Button
                      onClick={handleGoToValidation}
                      disabled={isValidating}
                      className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs font-semibold shadow-sm"
                    >
                      {isValidating ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          Validando...
                        </>
                      ) : (
                        <>
                          Avançar para Validação Prévia
                          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA 3: VALIDAÇÃO PRÉVIA & CONFERÊNCIA ANTES DE IMPORTAR  */}
          {/* ========================================================= */}
          {currentStep === 3 && validation && (
            <div className="space-y-6">
              {/* Card Resumo da Validação */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <Card className="border-slate-200">
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="rounded-lg bg-slate-100 p-2.5 text-slate-700">
                      <FileCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 uppercase">
                        Total de Linhas
                      </div>
                      <div className="text-xl font-bold text-slate-900">
                        {validation.totalRows.toLocaleString('pt-BR')}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-teal-200 bg-teal-50/40">
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="rounded-lg bg-teal-100 p-2.5 text-teal-700">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-teal-700 uppercase">
                        Linhas Válidas
                      </div>
                      <div className="text-xl font-bold text-teal-900">
                        {validation.validRowsCount.toLocaleString('pt-BR')}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-red-200 bg-red-50/40">
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="rounded-lg bg-red-100 p-2.5 text-red-700">
                      <XCircle className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-red-700 uppercase">
                        Linhas com Erro
                      </div>
                      <div className="text-xl font-bold text-red-900">
                        {validation.errorRowsCount.toLocaleString('pt-BR')}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-amber-200 bg-amber-50/40">
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="rounded-lg bg-amber-100 p-2.5 text-amber-700">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-amber-700 uppercase">
                        Alertas / Avisos
                      </div>
                      <div className="text-xl font-bold text-amber-900">
                        {validation.warningRowsCount.toLocaleString('pt-BR')}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* AVISO EXPLÍCITO: retomada a partir de linha > 2 NÃO executa o zeramento */}
              {isResumeWithTruncate && (
                <div className="p-4 rounded-xl border border-orange-400 bg-orange-50/80 text-orange-950 flex items-start gap-3 text-xs">
                  <AlertTriangle className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold flex items-center gap-2 flex-wrap">
                      <span>Zeramento NÃO será executado nesta importação</span>
                      <Badge className="bg-orange-600 text-white text-[10px]">
                        Retomada da Linha {parsedStartLine}
                      </Badge>
                      <Badge className="bg-slate-600 text-white text-[10px]">
                        ZERAR Confirmado (opção marcada)
                      </Badge>
                    </div>
                    <p>
                      A opção <strong>&quot;Zerar coleção antes de importar&quot;</strong> está
                      ativa, mas a importação começa na linha <strong>{parsedStartLine}</strong> do
                      CSV (retomada). Nesse modo o zeramento é{' '}
                      <strong>intencionalmente ignorado</strong> para não apagar os registros já
                      importados. Se você realmente deseja zerar, use o botão{' '}
                      <strong>&quot;Zerar coleção&quot;</strong> na etapa 1 ou limpe o campo
                      &quot;Iniciar da Linha&quot; para recomeçar do início.
                    </p>
                  </div>
                </div>
              )}

              {/* Aviso se houver zeramento engatilhado */}
              {shouldTruncate && isTruncateConfirmed && !isResumeWithTruncate && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50/70 text-amber-950 flex items-start gap-3 text-xs">
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold flex items-center gap-2">
                      <span>ATENÇÃO: Ação de Zeramento Ativada</span>
                      <Badge className="bg-amber-600 text-white text-[10px]">Confirmação OK</Badge>
                    </div>
                    <p>
                      Ao clicar em <strong>&quot;Iniciar Importação&quot;</strong>, todos os{' '}
                      <strong>
                        {(collectionCounts[activeCollection.id] ?? 0).toLocaleString('pt-BR')}{' '}
                        registros
                      </strong>{' '}
                      da coleção <strong>{activeCollection.title}</strong> serão apagados do banco
                      antes da inclusão das novas linhas.
                    </p>
                  </div>
                </div>
              )}

              {/* Card Especial de Atualização de Dependentes Já Cadastrados (dependents) */}
              {activeCollection.id === 'dependents' && validation.dependentsPreview && (
                <Card className="border-indigo-300 bg-indigo-50/30 shadow-sm">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-bold text-indigo-950 flex items-center gap-2">
                          <Users className="h-4 w-4 text-indigo-700" />
                          Prévia de Atualização de Dependentes Existentes
                        </CardTitle>
                        <CardDescription className="text-xs text-indigo-800">
                          Identificação em cascata: 1º CPF do dependente + CPF titular; 2º Controle
                          + CPF titular; 3º Nome exato + CPF titular. Registros já existentes serão
                          atualizados sem duplicar.
                        </CardDescription>
                      </div>
                      <Badge className="bg-indigo-700 text-white text-[10px] w-fit font-semibold">
                        Atualização Automática Ativa
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Contadores da prévia de dependentes */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-white border border-teal-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-teal-800 uppercase">
                            Novos Dependentes a Criar
                          </span>
                          <Badge
                            variant="outline"
                            className="border-teal-300 text-teal-700 text-[10px]"
                          >
                            novos
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-teal-950 mt-1">
                          {validation.dependentsPreview.novosCriados.toLocaleString('pt-BR')}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Não encontrados para o titular; serão inseridos como novos dependentes.
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-white border border-indigo-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-indigo-800 uppercase">
                            Já Cadastrados — Serão Atualizados
                          </span>
                          <Badge
                            variant="outline"
                            className="border-indigo-300 text-indigo-700 text-[10px]"
                          >
                            atualização
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-indigo-950 mt-1">
                          {validation.dependentsPreview.jaCadastradosAtualizados.toLocaleString(
                            'pt-BR',
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Localizados por CPF, Controle ou Nome no mesmo titular; dados serão
                          atualizados.
                        </p>
                      </div>
                    </div>

                    {/* Tabela de Exceções Informativas de Dependentes */}
                    {validation.dependentsPreview.excecoesInfo.length > 0 && (
                      <div className="border border-indigo-200/80 rounded-lg bg-white overflow-hidden">
                        <div className="p-3 bg-indigo-50/70 border-b border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                            <Info className="h-3.5 w-3.5 text-indigo-700" />
                            Dependentes que serão Atualizados (
                            {validation.dependentsPreview.excecoesInfo.length})
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant={
                                previewDependentsExceptionsFilter === 'all' ? 'default' : 'outline'
                              }
                              onClick={() => setPreviewDependentsExceptionsFilter('all')}
                              className="h-6 text-[10px] px-2"
                            >
                              Todos ({validation.dependentsPreview.excecoesInfo.length})
                            </Button>
                            <Button
                              size="sm"
                              variant={
                                previewDependentsExceptionsFilter === 'atualizacao'
                                  ? 'default'
                                  : 'outline'
                              }
                              onClick={() => setPreviewDependentsExceptionsFilter('atualizacao')}
                              className="h-6 text-[10px] px-2"
                            >
                              Atualizados ({validation.dependentsPreview.jaCadastradosAtualizados})
                            </Button>
                          </div>
                        </div>

                        <div className="max-h-60 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2 px-3 font-semibold w-16">Linha</th>
                                <th className="py-2 px-3 font-semibold w-28">CPF Titular</th>
                                <th className="py-2 px-3 font-semibold w-28">CPF Dep.</th>
                                <th className="py-2 px-3 font-semibold w-20">Controle</th>
                                <th className="py-2 px-3 font-semibold">Nome Dependente</th>
                                <th className="py-2 px-3 font-semibold">Ação Prevista</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {validation.dependentsPreview.excecoesInfo
                                .filter((exc) =>
                                  previewDependentsExceptionsFilter === 'all'
                                    ? true
                                    : exc.tipo === previewDependentsExceptionsFilter,
                                )
                                .slice(0, 100)
                                .map((exc, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50/70">
                                    <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                      #{exc.lineIndex}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-800">
                                      {exc.cpfTitular || '-'}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-800">
                                      {exc.cpfDep || '-'}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700">
                                      {exc.controle ?? '-'}
                                    </td>
                                    <td className="py-2 px-3 text-slate-800 truncate max-w-[200px]">
                                      {exc.nomeDependente || '-'}
                                    </td>
                                    <td className="py-2 px-3">
                                      <Badge
                                        variant="outline"
                                        className="text-[10px] font-medium border-indigo-300 bg-indigo-50 text-indigo-800"
                                      >
                                        {exc.motivo}
                                      </Badge>
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                          {validation.dependentsPreview.excecoesInfo.length > 100 && (
                            <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                              Exibindo os primeiros 100 de{' '}
                              {validation.dependentsPreview.excecoesInfo.length} dependentes
                              atualizados.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Card Especial de Atualização de Associados Já Cadastrados (members) */}
              {activeCollection.id === 'members' && validation.membersPreview && (
                <Card className="border-blue-300 bg-blue-50/30 shadow-sm">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-bold text-blue-950 flex items-center gap-2">
                          <Users className="h-4 w-4 text-blue-700" />
                          Prévia de Atualização de Associados Existentes
                        </CardTitle>
                        <CardDescription className="text-xs text-blue-800">
                          Identificação prévia por CPF ou Código/Controle. Registros já cadastrados
                          serão atualizados com os novos dados mapeados sem gerar duplicidade.
                        </CardDescription>
                      </div>
                      <Badge className="bg-blue-700 text-white text-[10px] w-fit font-semibold">
                        Atualização Automática Ativa
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Contadores da prévia de associados */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-white border border-teal-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-teal-800 uppercase">
                            Novos Associados a Criar
                          </span>
                          <Badge
                            variant="outline"
                            className="border-teal-300 text-teal-700 text-[10px]"
                          >
                            novos
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-teal-950 mt-1">
                          {validation.membersPreview.novosCriados.toLocaleString('pt-BR')}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          CPF ou controle não localizados na base; serão inseridos como novos
                          registros.
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-white border border-blue-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-blue-800 uppercase">
                            Já Cadastrados — Serão Atualizados
                          </span>
                          <Badge
                            variant="outline"
                            className="border-blue-300 text-blue-700 text-[10px]"
                          >
                            atualização
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-blue-950 mt-1">
                          {validation.membersPreview.jaCadastradosAtualizados.toLocaleString(
                            'pt-BR',
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Localizados por CPF ou Controle; campos mapeados do CSV serão atualizados.
                        </p>
                      </div>
                    </div>

                    {/* Tabela de Exceções Informativas de Associados */}
                    {validation.membersPreview.excecoesInfo.length > 0 && (
                      <div className="border border-blue-200/80 rounded-lg bg-white overflow-hidden">
                        <div className="p-3 bg-blue-50/70 border-b border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                            <Info className="h-3.5 w-3.5 text-blue-700" />
                            Associados que serão Atualizados (
                            {validation.membersPreview.excecoesInfo.length})
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant={
                                previewMembersExceptionsFilter === 'all' ? 'default' : 'outline'
                              }
                              onClick={() => setPreviewMembersExceptionsFilter('all')}
                              className="h-6 text-[10px] px-2"
                            >
                              Todos ({validation.membersPreview.excecoesInfo.length})
                            </Button>
                            <Button
                              size="sm"
                              variant={
                                previewMembersExceptionsFilter === 'atualizacao'
                                  ? 'default'
                                  : 'outline'
                              }
                              onClick={() => setPreviewMembersExceptionsFilter('atualizacao')}
                              className="h-6 text-[10px] px-2"
                            >
                              Atualizados ({validation.membersPreview.jaCadastradosAtualizados})
                            </Button>
                          </div>
                        </div>

                        <div className="max-h-60 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2 px-3 font-semibold w-16">Linha</th>
                                <th className="py-2 px-3 font-semibold w-28">CPF</th>
                                <th className="py-2 px-3 font-semibold w-20">Controle</th>
                                <th className="py-2 px-3 font-semibold">Nome</th>
                                <th className="py-2 px-3 font-semibold">Ação Prevista</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {validation.membersPreview.excecoesInfo
                                .filter((exc) =>
                                  previewMembersExceptionsFilter === 'all'
                                    ? true
                                    : exc.tipo === previewMembersExceptionsFilter,
                                )
                                .slice(0, 100)
                                .map((exc, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50/70">
                                    <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                      #{exc.lineIndex}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-800">
                                      {exc.cpf || '-'}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700">
                                      {exc.controle ?? '-'}
                                    </td>
                                    <td className="py-2 px-3 text-slate-800 truncate max-w-[200px]">
                                      {exc.nomeAssociado || '-'}
                                    </td>
                                    <td className="py-2 px-3">
                                      <Badge
                                        variant="outline"
                                        className="text-[10px] font-medium border-blue-300 bg-blue-50 text-blue-800"
                                      >
                                        {exc.motivo}
                                      </Badge>
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                          {validation.membersPreview.excecoesInfo.length > 100 && (
                            <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                              Exibindo as primeiras 100 de{' '}
                              {validation.membersPreview.excecoesInfo.length} exceções informativas.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Card Especial de Deduplicação de Mensalidades (payments) */}
              {activeCollection.id === 'payments' && validation.paymentsPreview && (
                <Card className="border-teal-300 bg-teal-50/30 shadow-sm">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-bold text-teal-950 flex items-center gap-2">
                          <Receipt className="h-4 w-4 text-teal-700" />
                          Prévia de Deduplicação Inteligente (Mensalidades)
                        </CardTitle>
                        <CardDescription className="text-xs text-teal-800">
                          Cruzamento antecipado com o banco por associado e mês de referência para
                          evitar duplicidades.
                        </CardDescription>
                      </div>
                      <Badge className="bg-teal-700 text-white text-[10px] w-fit font-semibold">
                        Regra de Deduplicação Ativa
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Contadores da prévia */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 rounded-lg bg-white border border-teal-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-teal-800 uppercase">
                            Novas a Criar
                          </span>
                          <Badge
                            variant="outline"
                            className="border-teal-300 text-teal-700 text-[10px]"
                          >
                            inserted
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-teal-950 mt-1">
                          {validation.paymentsPreview.novasCriadas.toLocaleString('pt-BR')}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Sem registro prévio na mesma competência.
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-white border border-blue-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-blue-800 uppercase">
                            Relacionadas / Atualizadas
                          </span>
                          <Badge
                            variant="outline"
                            className="border-blue-300 text-blue-700 text-[10px]"
                          >
                            updated
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-blue-950 mt-1">
                          {validation.paymentsPreview.relacionadasAtualizadas.toLocaleString(
                            'pt-BR',
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Lançamento pendente localizado e associado sem duplicar.
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-white border border-emerald-200 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-emerald-800 uppercase">
                            Já Paga — Não Duplicada
                          </span>
                          <Badge
                            variant="outline"
                            className="border-emerald-300 text-emerald-700 text-[10px]"
                          >
                            alreadyPaidSkipped
                          </Badge>
                        </div>
                        <div className="text-2xl font-bold text-emerald-950 mt-1">
                          {validation.paymentsPreview.jaPagasNaoDuplicadas.toLocaleString('pt-BR')}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Mensalidade quitada no sistema protegida de duplicidade.
                        </p>
                      </div>
                    </div>

                    {/* Tabela de Exceções Informativas de Mensalidades */}
                    {validation.paymentsPreview.excecoesInfo.length > 0 && (
                      <div className="border border-teal-200/80 rounded-lg bg-white overflow-hidden">
                        <div className="p-3 bg-teal-50/70 border-b border-teal-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                            <Info className="h-3.5 w-3.5 text-teal-700" />
                            Exceções Informativas da Coleção (
                            {validation.paymentsPreview.excecoesInfo.length})
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant={previewExceptionsFilter === 'all' ? 'default' : 'outline'}
                              onClick={() => setPreviewExceptionsFilter('all')}
                              className="h-6 text-[10px] px-2"
                            >
                              Todas ({validation.paymentsPreview.excecoesInfo.length})
                            </Button>
                            <Button
                              size="sm"
                              variant={
                                previewExceptionsFilter === 'ja_paga' ? 'default' : 'outline'
                              }
                              onClick={() => setPreviewExceptionsFilter('ja_paga')}
                              className="h-6 text-[10px] px-2"
                            >
                              Já Pagas ({validation.paymentsPreview.jaPagasNaoDuplicadas})
                            </Button>
                            <Button
                              size="sm"
                              variant={
                                previewExceptionsFilter === 'pendente_atualizar'
                                  ? 'default'
                                  : 'outline'
                              }
                              onClick={() => setPreviewExceptionsFilter('pendente_atualizar')}
                              className="h-6 text-[10px] px-2"
                            >
                              Atualizadas ({validation.paymentsPreview.relacionadasAtualizadas})
                            </Button>
                          </div>
                        </div>

                        <div className="max-h-60 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2 px-3 font-semibold w-16">Linha</th>
                                <th className="py-2 px-3 font-semibold w-28">Associado/CPF</th>
                                <th className="py-2 px-3 font-semibold">Nome</th>
                                <th className="py-2 px-3 font-semibold w-24">Competência</th>
                                <th className="py-2 px-3 font-semibold">Ação Prevista</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {validation.paymentsPreview.excecoesInfo
                                .filter((exc) =>
                                  previewExceptionsFilter === 'all'
                                    ? true
                                    : exc.tipo === previewExceptionsFilter,
                                )
                                .slice(0, 100)
                                .map((exc, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50/70">
                                    <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                      #{exc.lineIndex}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-800">
                                      {exc.cpfOrId}
                                    </td>
                                    <td className="py-2 px-3 text-slate-800 truncate max-w-[160px]">
                                      {exc.nomeAssociado || '-'}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700">
                                      {exc.mesReferencia}
                                    </td>
                                    <td className="py-2 px-3">
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] font-medium ${
                                          exc.tipo === 'ja_paga'
                                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                            : 'border-blue-300 bg-blue-50 text-blue-800'
                                        }`}
                                      >
                                        {exc.motivo}
                                      </Badge>
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                          {validation.paymentsPreview.excecoesInfo.length > 100 && (
                            <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                              Exibindo as primeiras 100 de{' '}
                              {validation.paymentsPreview.excecoesInfo.length} exceções
                              informativas.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Opção de Ignorar Linhas com Erro */}
              <Card className="border-slate-200">
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="switch-ignore-errors"
                      className="font-bold text-slate-900 cursor-pointer"
                    >
                      Ignorar linhas com erro e importar as válidas
                    </Label>
                    <p className="text-slate-500">
                      Se ativado, as linhas com problemas de validação (ex.: CPF inválido) serão
                      puladas e salvas em um relatório CSV para correção posterior, sem abortar toda
                      a operação.
                    </p>
                  </div>
                  <Switch
                    id="switch-ignore-errors"
                    checked={ignoreValidationErrors}
                    onCheckedChange={setIgnoreValidationErrors}
                  />
                </CardContent>
              </Card>

              {/* Lista Detalhada de Erros de Validação (se houver) */}
              {validation.errors.length > 0 && (
                <Card className="border-slate-200 shadow-sm">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          Inconsistências Detectadas ({validation.errors.length})
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          Revise os detalhes abaixo antes de autorizar a importação.
                        </CardDescription>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant={previewErrorFilter === 'all' ? 'default' : 'outline'}
                          onClick={() => setPreviewErrorFilter('all')}
                          className="h-7 text-[11px]"
                        >
                          Todos ({validation.errors.length})
                        </Button>
                        <Button
                          size="sm"
                          variant={previewErrorFilter === 'errors' ? 'default' : 'outline'}
                          onClick={() => setPreviewErrorFilter('errors')}
                          className="h-7 text-[11px]"
                        >
                          Somente Erros ({validation.errorRowsCount})
                        </Button>
                        <Button
                          size="sm"
                          variant={previewErrorFilter === 'warnings' ? 'default' : 'outline'}
                          onClick={() => setPreviewErrorFilter('warnings')}
                          className="h-7 text-[11px]"
                        >
                          Avisos ({validation.warningRowsCount})
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-0">
                    <div className="max-h-72 overflow-y-auto border-t border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3 font-semibold w-16">Linha</th>
                            <th className="py-2 px-3 font-semibold w-24">Gravidade</th>
                            <th className="py-2 px-3 font-semibold w-36">Campo</th>
                            <th className="py-2 px-3 font-semibold">Mensagem</th>
                            <th className="py-2 px-3 font-semibold">Valor Encontrado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredValidationErrors.slice(0, 100).map((err, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                #{err.lineIndex}
                              </td>
                              <td className="py-2 px-3">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-semibold ${
                                    err.severity === 'error'
                                      ? 'border-red-300 bg-red-50 text-red-700'
                                      : 'border-amber-300 bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {err.severity === 'error' ? 'Erro' : 'Aviso'}
                                </Badge>
                              </td>
                              <td className="py-2 px-3 font-medium text-slate-800 truncate max-w-[140px]">
                                {err.fieldLabel}
                              </td>
                              <td className="py-2 px-3 text-slate-700">{err.message}</td>
                              <td className="py-2 px-3 font-mono text-slate-500 truncate max-w-[160px]">
                                {err.value || '(em branco)'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {filteredValidationErrors.length > 100 && (
                        <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                          Exibindo os primeiros 100 de {filteredValidationErrors.length} registros
                          com inconsistência.
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Botões de Ação */}
              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                <Button variant="outline" onClick={() => setCurrentStep(2)} className="text-xs">
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Ajustar Mapeamento
                </Button>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
                    <span className="text-[11px] font-medium text-slate-500">
                      Iniciar da Linha:
                    </span>
                    <input
                      type="number"
                      min="2"
                      max={csvRows.length + 1}
                      placeholder="2 (início)"
                      value={startFromLineInput}
                      onChange={(e) => setStartFromLineInput(e.target.value)}
                      className="w-20 px-2 py-0.5 text-xs font-mono border rounded bg-white text-slate-800"
                      title="Permite retomar a importação a partir de uma linha do arquivo CSV caso tenha sido interrompido"
                    />
                  </div>

                  <Button
                    onClick={() => handleStartImport()}
                    disabled={validation.errorRowsCount > 0 && !ignoreValidationErrors}
                    className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs font-semibold shadow-sm"
                  >
                    <FileCheck className="mr-1.5 h-4 w-4" />
                    {shouldTruncate && isTruncateConfirmed
                      ? 'Confirmar Zeramento & Importar Agora'
                      : startFromLineInput.trim()
                        ? `Retomar da Linha ${startFromLineInput.trim()}`
                        : 'Iniciar Importação Agora'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA 4: EXECUÇÃO EM LOTES & RELATÓRIO FINAL              */}
          {/* ========================================================= */}
          {currentStep === 4 && (
            <div className="space-y-6">
              {/* Card de Progresso em Tempo Real */}
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      {isExecuting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin text-teal-600" />
                          Importação em Andamento ({activeCollection.title})
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" />
                          Importação Finalizada ({activeCollection.title})
                        </>
                      )}
                    </CardTitle>

                    {isExecuting && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={handleCancelImport}
                        className="text-xs"
                      >
                        <Ban className="mr-1.5 h-3.5 w-3.5" />
                        Interromper Operação
                      </Button>
                    )}
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    {isExecuting
                      ? `Processando lote ${progressState.currentBatch} de ${progressState.totalBatches || 1} (lote atual adaptativo: ${progressState.currentBatchSize ?? 500} reg.)...`
                      : 'O processamento foi concluído. Confira os totais e o relatório de falhas abaixo.'}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-6">
                  {/* Barra de Progresso e Status em Tempo Real */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800">
                          Progresso Geral: {progressState.percent}%
                        </span>
                        {progressState.speedLinesPerSec !== undefined &&
                          progressState.speedLinesPerSec > 0 && (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono text-slate-600"
                            >
                              {progressState.speedLinesPerSec} lin/s
                            </Badge>
                          )}
                        {progressState.currentBatchSize && (
                          <Badge
                            variant="secondary"
                            className={`text-[10px] font-mono ${
                              progressState.currentBatchSize < 500
                                ? 'bg-amber-100 text-amber-800 font-bold border border-amber-300'
                                : 'text-slate-600'
                            }`}
                          >
                            Lote: {progressState.currentBatchSize} reg.
                          </Badge>
                        )}
                      </div>
                      <span>
                        {progressState.processed.toLocaleString('pt-BR')} de{' '}
                        {progressState.total.toLocaleString('pt-BR')} linhas
                      </span>
                    </div>
                    <Progress value={progressState.percent} className="h-2.5 bg-slate-100" />
                    {progressState.statusText && (
                      <div className="text-xs text-amber-800 bg-amber-50/80 border border-amber-200/80 px-3 py-1.5 rounded-lg flex items-center gap-2 animate-pulse">
                        <Info className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span>{progressState.statusText}</span>
                      </div>
                    )}
                  </div>

                  {/* Indicadores dos Contadores */}
                  {activeCollection.id === 'payments' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        <div className="p-3 rounded-lg bg-teal-50 border border-teal-200">
                          <div className="text-[10px] font-semibold text-teal-700 uppercase">
                            Criadas (Novas)
                          </div>
                          <div className="text-lg font-bold text-teal-900 mt-1">
                            {progressState.inserted.toLocaleString('pt-BR')}
                          </div>
                          <div className="text-[10px] text-teal-700 font-mono">inserted</div>
                        </div>

                        <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                          <div className="text-[10px] font-semibold text-blue-700 uppercase">
                            Relacionadas / Atualizadas
                          </div>
                          <div className="text-lg font-bold text-blue-900 mt-1">
                            {(progressState.updated ?? 0).toLocaleString('pt-BR')}
                          </div>
                          <div className="text-[10px] text-blue-700 font-mono">updated</div>
                        </div>

                        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                          <div className="text-[10px] font-semibold text-emerald-700 uppercase">
                            Já Paga — Não Duplicada
                          </div>
                          <div className="text-lg font-bold text-emerald-900 mt-1">
                            {(progressState.alreadyPaidSkipped ?? 0).toLocaleString('pt-BR')}
                          </div>
                          <div className="text-[10px] text-emerald-700 font-mono">
                            alreadyPaidSkipped
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                          <div className="text-[10px] font-semibold text-red-700 uppercase">
                            Linhas com Erro
                          </div>
                          <div className="text-lg font-bold text-red-900 mt-1">
                            {progressState.failed.toLocaleString('pt-BR')}
                          </div>
                          <div className="text-[10px] text-red-700 font-mono">failed</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                          <div className="text-[10px] font-semibold text-slate-600 uppercase">
                            Linhas Ignoradas
                          </div>
                          <div className="text-lg font-bold text-slate-800 mt-1">
                            {progressState.ignored.toLocaleString('pt-BR')}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">ignored</div>
                        </div>

                        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                          <div className="text-[10px] font-semibold text-amber-700 uppercase">
                            Registros Zerados
                          </div>
                          <div className="text-lg font-bold text-amber-900 mt-1">
                            {truncateExecutionLog.executed
                              ? truncateExecutionLog.deletedCount.toLocaleString('pt-BR')
                              : '0'}
                          </div>
                          <div className="text-[10px] text-amber-700 font-mono">truncate</div>
                        </div>
                      </div>
                    </div>
                  ) : activeCollection.id === 'members' || activeCollection.id === 'dependents' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      <div className="p-3 rounded-lg bg-teal-50 border border-teal-200">
                        <div className="text-[10px] font-semibold text-teal-700 uppercase">
                          Novos Inseridos
                        </div>
                        <div className="text-lg font-bold text-teal-900 mt-1">
                          {progressState.inserted.toLocaleString('pt-BR')}
                        </div>
                        <div className="text-[10px] text-teal-700 font-mono">inserted</div>
                      </div>

                      <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                        <div className="text-[10px] font-semibold text-blue-700 uppercase">
                          Já Existentes — Atualizados
                        </div>
                        <div className="text-lg font-bold text-blue-900 mt-1">
                          {(activeCollection.id === 'dependents'
                            ? (progressState.dependentsUpdatedCount ?? progressState.updated ?? 0)
                            : (progressState.membersUpdatedCount ?? progressState.updated ?? 0)
                          ).toLocaleString('pt-BR')}
                        </div>
                        <div className="text-[10px] text-blue-700 font-mono">updated</div>
                      </div>

                      <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                        <div className="text-[10px] font-semibold text-red-700 uppercase">
                          Linhas com Erro
                        </div>
                        <div className="text-lg font-bold text-red-900 mt-1">
                          {progressState.failed.toLocaleString('pt-BR')}
                        </div>
                        <div className="text-[10px] text-red-700 font-mono">failed</div>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-semibold text-slate-600 uppercase">
                          Linhas Ignoradas
                        </div>
                        <div className="text-lg font-bold text-slate-800 mt-1">
                          {progressState.ignored.toLocaleString('pt-BR')}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">ignored</div>
                      </div>

                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                        <div className="text-[10px] font-semibold text-amber-700 uppercase">
                          Registros Zerados
                        </div>
                        <div className="text-lg font-bold text-amber-900 mt-1">
                          {truncateExecutionLog.executed
                            ? truncateExecutionLog.deletedCount.toLocaleString('pt-BR')
                            : '0'}
                        </div>
                        <div className="text-[10px] text-amber-700 font-mono">truncate</div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-lg bg-teal-50 border border-teal-200">
                        <div className="text-[11px] font-semibold text-teal-700 uppercase">
                          Importados com Sucesso
                        </div>
                        <div className="text-xl font-bold text-teal-900 mt-1">
                          {progressState.inserted.toLocaleString('pt-BR')}
                        </div>
                      </div>

                      <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                        <div className="text-[11px] font-semibold text-red-700 uppercase">
                          Linhas com Erro
                        </div>
                        <div className="text-xl font-bold text-red-900 mt-1">
                          {progressState.failed.toLocaleString('pt-BR')}
                        </div>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] font-semibold text-slate-600 uppercase">
                          Linhas Ignoradas
                        </div>
                        <div className="text-xl font-bold text-slate-800 mt-1">
                          {progressState.ignored.toLocaleString('pt-BR')}
                        </div>
                      </div>

                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                        <div className="text-[11px] font-semibold text-amber-700 uppercase">
                          Registros Zerados
                        </div>
                        <div className="text-xl font-bold text-amber-900 mt-1">
                          {truncateExecutionLog.executed
                            ? truncateExecutionLog.deletedCount.toLocaleString('pt-BR')
                            : '0'}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Banner de Retomada Inteligente em caso de interrupção ou 429 */}
                  {!isExecuting &&
                    importResult &&
                    (importResult.isCancelled || importResult.abortedByRateLimit) && (
                      <div className="p-4 rounded-xl border border-amber-300 bg-amber-50/80 text-amber-950 space-y-3">
                        <div className="flex items-start gap-3">
                          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="font-bold text-sm text-amber-900 flex items-center gap-2">
                              <span>
                                {importResult.abortedByRateLimit
                                  ? 'Importação Pausada por Limite de Requisições do Servidor (429)'
                                  : 'Importação Interrompida'}
                              </span>
                              {importResult.resumeFromCsvLine && (
                                <Badge className="bg-amber-600 text-white text-[10px]">
                                  Retomada Pronta: Linha {importResult.resumeFromCsvLine}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-amber-900">
                              Foram gravados com sucesso{' '}
                              <strong>
                                {importResult.inserted.toLocaleString('pt-BR')} registros
                              </strong>
                              . O último lote processou até a linha{' '}
                              <strong>{importResult.lastLineProcessed ?? 'N/A'}</strong> do arquivo
                              CSV.
                            </p>
                            {importResult.resumeFromCsvLine && (
                              <p className="text-xs text-amber-800">
                                Para continuar sem duplicar nenhum registro já salvo, você pode
                                clicar no botão{' '}
                                <strong>
                                  &quot;Retomar da Linha {importResult.resumeFromCsvLine}&quot;
                                </strong>{' '}
                                abaixo. O importador continuará diretamente de onde parou utilizando
                                ritmo adaptado e pausas generosas.
                              </p>
                            )}
                          </div>
                        </div>

                        {importResult.resumeFromCsvLine && (
                          <div className="pt-2 flex items-center gap-2">
                            <Button
                              size="sm"
                              onClick={() => {
                                if (importResult.resumeFromCsvLine) {
                                  setStartFromLineInput(String(importResult.resumeFromCsvLine))
                                  handleStartImport(importResult.resumeFromCsvLine - 2)
                                }
                              }}
                              className="bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shadow-sm"
                            >
                              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                              Retomar da Linha {importResult.resumeFromCsvLine} Agora
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Ações pós-conclusão */}
                  {!isExecuting && importResult && (
                    <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {activeCollection.id === 'payments' && (
                          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-2">
                            <Receipt className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                            <span>
                              Resumo de Deduplicação: <strong>{importResult.inserted}</strong> novas
                              criadas, <strong>{importResult.updated}</strong>{' '}
                              relacionadas/atualizadas,{' '}
                              <strong>{importResult.alreadyPaidSkipped}</strong> já pagas (não
                              duplicadas).
                            </span>
                          </div>
                        )}
                        {activeCollection.id === 'members' && (
                          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-2">
                            <Users className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                            <span>
                              Resumo de Associados: <strong>{importResult.inserted}</strong> novos
                              cadastrados,{' '}
                              <strong>
                                {importResult.membersUpdatedCount ?? importResult.updated ?? 0}
                              </strong>{' '}
                              já existentes — atualizados, <strong>{importResult.failed}</strong>{' '}
                              erros.
                            </span>
                          </div>
                        )}
                        {activeCollection.id === 'dependents' && (
                          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-2">
                            <Users className="h-3.5 w-3.5 text-indigo-700 shrink-0" />
                            <span>
                              Resumo de Dependentes: <strong>{importResult.inserted}</strong> novos
                              cadastrados,{' '}
                              <strong>
                                {importResult.dependentsUpdatedCount ?? importResult.updated ?? 0}
                              </strong>{' '}
                              já existentes — atualizados, <strong>{importResult.failed}</strong>{' '}
                              erros.
                            </span>
                          </div>
                        )}
                        {importResult.failures.length > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              downloadImportFailuresCsv(
                                importResult.failures,
                                activeCollection.collectionName,
                              )
                            }
                            className="text-xs border-red-300 text-red-800 hover:bg-red-50"
                          >
                            <Download className="mr-1.5 h-3.5 w-3.5" />
                            Baixar Relatório de Falhas CSV ({importResult.failures.length})
                          </Button>
                        )}
                        {importResult.informativeExceptions &&
                          importResult.informativeExceptions.length > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                downloadImportInformativeExceptionsCsv(
                                  importResult.informativeExceptions,
                                  activeCollection.collectionName,
                                )
                              }
                              className="text-xs border-blue-300 text-blue-800 hover:bg-blue-50"
                            >
                              <Download className="mr-1.5 h-3.5 w-3.5" />
                              Baixar Exceções Informativas CSV (
                              {importResult.informativeExceptions.length})
                            </Button>
                          )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSelectCollection(selectedColId)}
                          className="text-xs"
                        >
                          Nova Importação
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Tabela de Exceções Informativas na Execução (Associados, Dependentes e Mensalidades) */}
              {!isExecuting &&
                importResult &&
                (activeCollection.id === 'members' ||
                  activeCollection.id === 'dependents' ||
                  activeCollection.id === 'payments') &&
                importResult.informativeExceptions &&
                importResult.informativeExceptions.length > 0 && (
                  <Card className="border-blue-200 shadow-sm">
                    <CardHeader className="pb-3 bg-blue-50/40 rounded-t-xl">
                      <CardTitle className="text-sm font-bold text-blue-900 flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-blue-600" />
                        {activeCollection.id === 'dependents'
                          ? 'Dependentes Já Cadastrados — Atualizados com Sucesso'
                          : activeCollection.id === 'members'
                            ? 'Associados Já Cadastrados — Atualizados com Sucesso'
                            : 'Mensalidades — Exceções Informativas e Registros Tratados'}{' '}
                        ({importResult.informativeExceptions.length})
                      </CardTitle>
                      <CardDescription className="text-xs text-blue-700">
                        {activeCollection.id === 'dependents'
                          ? 'Os seguintes dependentes foram localizados na base de dados (CPF dependente, controle ou nome dentro do titular) e tiveram seus campos atualizados conforme o CSV (fora da lista de erros).'
                          : activeCollection.id === 'members'
                            ? 'Os seguintes associados foram localizados na base de dados por CPF ou Código e tiveram seus campos atualizados conforme o arquivo CSV (fora da lista de erros).'
                            : 'Mensalidades já pagas anteriormente (não duplicadas) ou mensalidades pendentes localizadas e relacionadas/atualizadas conforme o arquivo CSV (fora da lista de erros).'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                      <div className="max-h-72 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="py-2 px-3 font-semibold w-16">Linha</th>
                              <th className="py-2 px-3 font-semibold w-64">Identificador</th>
                              <th className="py-2 px-3 font-semibold">Status / Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {importResult.informativeExceptions.slice(0, 100).map((exc, idx) => (
                              <tr key={idx} className="hover:bg-slate-50/80">
                                <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                  #{exc.lineIndex}
                                </td>
                                <td className="py-2 px-3 font-semibold text-slate-900 truncate max-w-[240px]">
                                  {exc.nameOrKey}
                                </td>
                                <td className="py-2 px-3">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] font-medium ${
                                      exc.tipo === 'payment_already_paid'
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                        : 'border-blue-300 bg-blue-50 text-blue-800'
                                    }`}
                                  >
                                    {exc.reason}
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {importResult.informativeExceptions.length > 100 && (
                          <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                            Exibindo os primeiros 100 de {importResult.informativeExceptions.length}{' '}
                            registros informativos.
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

              {/* Tabela de Falhas na Execução (se houver) */}
              {!isExecuting && importResult && importResult.failures.length > 0 && (
                <Card className="border-red-200 shadow-sm">
                  <CardHeader className="pb-3 bg-red-50/40 rounded-t-xl">
                    <CardTitle className="text-sm font-bold text-red-900 flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-red-600" />
                      Detalhes das Linhas Não Importadas ({importResult.failures.length})
                    </CardTitle>
                    <CardDescription className="text-xs text-red-700">
                      As seguintes linhas falharam durante a inserção e foram ignoradas conforme a
                      sua configuração.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3 font-semibold w-16">Linha</th>
                            <th className="py-2 px-3 font-semibold w-48">Identificador</th>
                            <th className="py-2 px-3 font-semibold">Motivo do Erro</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importResult.failures.slice(0, 100).map((f, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 font-mono font-medium text-slate-700">
                                #{f.lineIndex}
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-900 truncate max-w-[200px]">
                                {f.nameOrKey}
                              </td>
                              <td className="py-2 px-3 text-red-700 font-medium">{f.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {importResult.failures.length > 100 && (
                        <div className="p-2 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                          Exibindo as primeiras 100 de {importResult.failures.length} falhas. Baixe
                          a planilha completa acima.
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* MODAL DE CONFIRMAÇÃO FORTE PARA ZERAR COLEÇÃO             */}
          {/* ========================================================= */}
          <AlertDialog open={truncateModalOpen} onOpenChange={setTruncateModalOpen}>
            <AlertDialogContent className="max-w-md">
              <AlertDialogHeader>
                <div className="mx-auto rounded-full bg-red-100 p-3 text-red-600 w-fit mb-2">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <AlertDialogTitle className="text-center text-lg font-bold text-slate-900">
                  Confirmar Limpeza Total da Base
                </AlertDialogTitle>
                <AlertDialogDescription className="text-center text-xs text-slate-600 space-y-2">
                  <p>
                    Você solicitou <strong>zerar todos os registros</strong> da coleção{' '}
                    <strong className="text-red-700 font-bold">{activeCollection.title}</strong>
                    {truncateNowMode
                      ? ' agora, imediatamente (sem importar nada).'
                      : ' antes de importar.'}
                  </p>
                  <p className="bg-red-50 text-red-900 p-2.5 rounded-lg border border-red-200 text-left font-medium">
                    Esta ação é irreversível. Todos os dados atuais desta coleção serão
                    permanentemente excluídos. Recomenda-se realizar uma exportação prévia na tela
                    de Exportação de Dados antes de prosseguir.
                  </p>
                  <p className="pt-1">
                    Para autorizar, digite a palavra{' '}
                    <strong className="text-red-600 font-mono">ZERAR</strong> abaixo:
                  </p>
                </AlertDialogDescription>
              </AlertDialogHeader>

              <div className="py-2">
                <Input
                  value={truncateConfirmInput}
                  onChange={(e) => setTruncateConfirmInput(e.target.value)}
                  placeholder="Digite ZERAR"
                  className="text-center font-mono font-bold tracking-widest uppercase border-red-300 focus-visible:ring-red-500"
                />
              </div>

              <AlertDialogFooter className="sm:justify-between gap-2">
                <AlertDialogCancel
                  onClick={() => {
                    setShouldTruncate(false)
                    setIsTruncateConfirmed(false)
                    setTruncateConfirmInput('')
                  }}
                  className="text-xs"
                >
                  Cancelar e Manter Dados
                </AlertDialogCancel>
                <AlertDialogAction
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    handleConfirmTruncateModal()
                  }}
                  disabled={
                    truncateConfirmInput.trim().toUpperCase() !== 'ZERAR' || isTruncatingNow
                  }
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                >
                  {isTruncatingNow ? (
                    <>
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      Zerando...
                    </>
                  ) : truncateNowMode ? (
                    'Confirmar e Zerar Agora'
                  ) : (
                    'Confirmar e Ativar Zeramento'
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  )
}

export default DataImportPage

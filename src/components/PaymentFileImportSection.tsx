import React, { useState, useMemo, useRef } from 'react'
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  ArrowRight,
  ArrowLeft,
  FileCheck,
  Sparkles,
  Info,
  ShieldCheck,
  Check,
  Layers,
  HelpCircle,
  DollarSign,
  Calendar,
  CreditCard,
  UserX,
  FileWarning,
  Copy,
  Clock,
  RotateCcw,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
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
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { exportXlsx } from '@/lib/exportXlsx'
import { parseCsvText } from '@/services/dataImport'
import {
  autoMapPaymentFileColumns,
  previewPaymentFile,
  executePaymentFileBatch,
  downloadPaymentExceptionsCsv,
  downloadPaymentExceptionsXlsx,
  PaymentFilePreviewResult,
  PaymentBatchExecutionResult,
  PaymentExceptionType,
  EXCEPTION_TYPE_LABELS,
  PAYMENT_INTEREST_TOLERANCE,
} from '@/services/paymentImport'
import { formatCpf } from '@/lib/cpf'

export function PaymentFileImportSection() {
  const { toast } = useToast()
  const { user } = useAuth()

  // Etapas:
  // 1: Upload do CSV
  // 2: Mapeamento de colunas
  // 3: Prévia Obrigatória (Baixas vs Exceções)
  // 4: Execução & Resultado Final
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1)

  // Arquivo CSV
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState<number>(0)
  const [csvHeaders, setCsvHeaders] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([])
  const [csvDelimiter, setCsvDelimiter] = useState<string>(';')

  // Mapeamentos específicos
  const [cpfCol, setCpfCol] = useState<string>('')
  const [mesRefCol, setMesRefCol] = useState<string>('')
  const [valorCol, setValorCol] = useState<string>('')
  const [dataPagCol, setDataPagCol] = useState<string>('')
  const [codigoCol, setCodigoCol] = useState<string>('')

  // Prévia
  const [isLoadingPreview, setIsLoadingPreview] = useState(false)
  const [previewResult, setPreviewResult] = useState<PaymentFilePreviewResult | null>(null)
  const [previewFilter, setPreviewFilter] = useState<'todos' | 'baixas' | PaymentExceptionType>(
    'todos',
  )
  const [previewSearch, setPreviewSearch] = useState('')

  // Opção de aceitar divergência de valor como pagamento parcial
  const [acceptDivergentAsPartial, setAcceptDivergentAsPartial] = useState(false)

  // Modal de Confirmação da Baixa
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)

  // Execução
  const [isExecuting, setIsExecuting] = useState(false)
  const [executionProgress, setExecutionProgress] = useState({
    processed: 0,
    total: 0,
    percent: 0,
    sucesso: 0,
    falha: 0,
  })
  const [executionResult, setExecutionResult] = useState<PaymentBatchExecutionResult | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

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
        const auto = autoMapPaymentFileColumns(parsed.headers)
        if (auto.cpfCol) setCpfCol(auto.cpfCol)
        if (auto.mesRefCol) setMesRefCol(auto.mesRefCol)
        if (auto.valorCol) setValorCol(auto.valorCol)
        if (auto.dataPagCol) setDataPagCol(auto.dataPagCol)
        if (auto.codigoCol) setCodigoCol(auto.codigoCol)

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

  // Reaplicar mapeamento automático
  const handleResetAutoMapping = () => {
    const auto = autoMapPaymentFileColumns(csvHeaders)
    if (auto.cpfCol) setCpfCol(auto.cpfCol)
    if (auto.mesRefCol) setMesRefCol(auto.mesRefCol)
    if (auto.valorCol) setValorCol(auto.valorCol)
    if (auto.dataPagCol) setDataPagCol(auto.dataPagCol)
    if (auto.codigoCol) setCodigoCol(auto.codigoCol)
    toast({
      title: 'Mapeamento Sugerido Aplicado',
      description: 'Campos associados automaticamente pelas colunas do arquivo padrão.',
    })
  }

  // Gerar Prévia Obrigatória
  const handleGeneratePreview = async () => {
    if (!cpfCol || !mesRefCol || !valorCol || !dataPagCol || !codigoCol) {
      toast({
        title: 'Mapeamento Incompleto',
        description:
          'Todas as 5 colunas (CPF, Mês Ref., Valor, Data Pagto e Código) são obrigatórias.',
        variant: 'destructive',
      })
      return
    }

    setIsLoadingPreview(true)
    try {
      const result = await previewPaymentFile({
        fileName,
        rows: csvRows,
        mappings: {
          cpfCol,
          mesRefCol,
          valorCol,
          dataPagCol,
          codigoCol,
        },
      })
      setPreviewResult(result)
      setCurrentStep(3)
      toast({
        title: 'Prévia Gerada com Sucesso',
        description: `${result.linhasValidasParaBaixa.length} baixas aplicáveis e ${result.excecoes.length} exceções identificadas.`,
      })
    } catch (err: unknown) {
      toast({
        title: 'Erro ao gerar prévia',
        description: err instanceof Error ? err.message : 'Falha na verificação dos registros.',
        variant: 'destructive',
      })
    } finally {
      setIsLoadingPreview(false)
    }
  }

  // Confirmar e Executar Baixas
  const handleConfirmAndExecute = async () => {
    if (!previewResult) return
    setConfirmModalOpen(false)
    setIsExecuting(true)
    setCurrentStep(4)
    setExecutionResult(null)

    const abortController = new AbortController()
    abortControllerRef.current = abortController

    const operadorNome = user?.nome_completo || user?.name || user?.email || 'Administrador'

    try {
      const res = await executePaymentFileBatch(previewResult, {
        fileName,
        operadorNome,
        operadorEmail: user?.email,
        baixarComDivergenciaValor: acceptDivergentAsPartial,
        onProgress: (p) => setExecutionProgress(p),
        signal: abortController.signal,
      })

      setExecutionResult(res)
      toast({
        title: 'Processamento de Baixas Concluído!',
        description:
          res.pendenciasAsaasGravadas > 0
            ? `${res.baixasAplicadas - res.pendenciasAsaasGravadas} mensalidade(s) baixada(s) como pago; ${res.pendenciasAsaasGravadas} competência(s) Asaas/Boleto gravada(s) como PENDENTE (aguardando baixa pelo valor real do sync Asaas).`
            : `${res.baixasAplicadas} mensalidades foram marcadas como pagas com sucesso.`,
      })
    } catch (err: unknown) {
      toast({
        title: 'Erro na Execução das Baixas',
        description: err instanceof Error ? err.message : 'Falha ao atualizar registros no banco.',
        variant: 'destructive',
      })
    } finally {
      setIsExecuting(false)
      abortControllerRef.current = null
    }
  }

  // Reset completo
  const handleReset = () => {
    setCurrentStep(1)
    setFileName('')
    setFileSize(0)
    setCsvHeaders([])
    setCsvRows([])
    setCpfCol('')
    setMesRefCol('')
    setValorCol('')
    setDataPagCol('')
    setCodigoCol('')
    setPreviewResult(null)
    setExecutionResult(null)
    setAcceptDivergentAsPartial(false)
  }

  // Filtragem na prévia
  const filteredCandidates = useMemo(() => {
    if (!previewResult) return []
    if (previewFilter !== 'todos' && previewFilter !== 'baixas') return []
    if (!previewSearch.trim()) return previewResult.linhasValidasParaBaixa

    const q = previewSearch.toLowerCase()
    return previewResult.linhasValidasParaBaixa.filter(
      (c) =>
        c.cpf.includes(q) ||
        c.nomeAssociado.toLowerCase().includes(q) ||
        c.mesReferencia.includes(q) ||
        c.codigo.includes(q) ||
        c.origemUnificada.toLowerCase().includes(q),
    )
  }, [previewResult, previewFilter, previewSearch])

  const filteredExceptions = useMemo(() => {
    if (!previewResult) return []
    if (previewFilter === 'baixas') return []
    if (previewFilter === 'registro_duplicado') return [] // exceção executável — não aparece na prévia

    let list = previewResult.excecoes
    if (previewFilter !== 'todos') {
      list = list.filter((e) => e.tipo === previewFilter)
    }

    if (previewSearch.trim()) {
      const q = previewSearch.toLowerCase()
      list = list.filter(
        (e) =>
          e.cpf.includes(q) ||
          (e.nomeAssociado && e.nomeAssociado.toLowerCase().includes(q)) ||
          e.mesReferencia.includes(q) ||
          e.motivo.toLowerCase().includes(q),
      )
    }

    return list
  }, [previewResult, previewFilter, previewSearch])

  // Contagem de divergentes que seriam baixados com a opção ligada
  const divergentApplicableCount = useMemo(() => {
    if (!previewResult) return 0
    return previewResult.excecoes.filter(
      (e) => e.tipo === 'valor_divergente' && e.paymentIdPendente && e.valorPago > 0,
    ).length
  }, [previewResult])

  return (
    <div className="space-y-6">
      {/* Indicador de Passos */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { num: 1, label: '1. Arquivo CSV', desc: 'Upload do fechamento mensal' },
          { num: 2, label: '2. Colunas & Códigos', desc: 'Mapeamento de campos e formas' },
          { num: 3, label: '3. Prévia Obrigatória', desc: 'Conferência de baixas e exceções' },
          { num: 4, label: '4. Execução & Relatório', desc: 'Gravação segura e auditoria' },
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

      {/* ========================================== */}
      {/* PASSO 1: UPLOAD DO CSV                     */}
      {/* ========================================== */}
      {currentStep === 1 && (
        <div className="space-y-6">
          {/* Card Explicativo das Regras e Códigos */}
          <Card className="border-slate-200 bg-white shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#0F3A4D]" />
                Layout Oficial de Baixa de Mensalidades
              </CardTitle>
              <CardDescription className="text-xs text-slate-600">
                O arquivo de fechamento mensal deve conter exatamente os dados da arrecadação
                bancária e folha de pagamento da associação.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    CPF
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Com ou sem pontuação (ex: <code>00978713893</code>)
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    mesReferencia
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Formato AAAAMM (ex.: <code>202609</code> para Set/2026)
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    valorMensal
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Valor pago no arquivo (ex.: <code>105.00</code>, <code>148.00</code>)
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    datapagamento
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Formato AAAAMMDD (ex.: <code>20260905</code>)
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    CODIGO
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    02 (Sede), 06 (Débito), 11 (Func.), 88 (Holerite), 99 (Boleto)
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-semibold">Regras de Proteção e Idempotência:</span>
                  <p className="text-amber-800 text-[11px]">
                    1. A prévia é <strong>obrigatória</strong> e nenhum lançamento é gravado antes
                    da sua confirmação explícita.
                    <br />
                    2. Tolerância a juros pequenos de até R$ {PAYMENT_INTEREST_TOLERANCE.toFixed(
                      2,
                    )}{' '}
                    é aplicada automaticamente com anotação na observação.
                    <br />
                    3. Arquivos reprocessados não duplicam baixa: mensalidades já pagas entram para
                    a lista de exceções.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Área de Upload */}
          <Card className="border-dashed border-2 border-slate-300 hover:border-teal-500 bg-white transition-all shadow-sm">
            <CardContent className="p-8">
              <div className="flex flex-col items-center justify-center text-center space-y-4">
                <div className="rounded-full bg-teal-50 p-4 text-[#0F3A4D] ring-8 ring-teal-50/50">
                  <UploadCloud className="h-8 w-8" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900">
                    Selecione o arquivo CSV de Baixa de Mensalidades
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md">
                    Aceita arquivos com separador ponto e vírgula (<code>;</code>) ou vírgula (
                    <code>,</code>), codificação UTF-8 ou ANSI.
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
                        Escolher Arquivo de Baixa
                      </span>
                    </Button>
                  </label>
                </div>

                <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-center gap-3 pt-2">
                  <span>✓ Status sempre fixado em "pago"</span>
                  <span>•</span>
                  <span>✓ Forma de Cobrança e Origem unificadas pelo CODIGO</span>
                  <span>•</span>
                  <span>✓ Prévia obrigatória sem gravação prévia</span>
                  <span>•</span>
                  <span>✓ Tolerância de juros de até R$ 5,00</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================== */}
      {/* PASSO 2: MAPEAMENTO DE COLUNAS & PRÉVIA    */}
      {/* ========================================== */}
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
                    <strong>{csvRows.length.toLocaleString('pt-BR')}</strong> linhas no arquivo •{' '}
                    <strong>{csvHeaders.length}</strong> colunas identificadas • Separador:{' '}
                    <code>{csvDelimiter === '\t' ? 'TAB' : csvDelimiter}</code>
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
                  Reaplicar Mapeamento Sugerido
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

          {/* Mapeamento das 5 Colunas Requeridas */}
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#0F3A4D]" />
                Associação de Colunas do Arquivo
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                O arquivo é composto por exatamente 5 colunas oficiais (o status é sempre pago, sem
                necessidade de mapeamento; Forma e Origem derivam do CODIGO).
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* 1. CPF */}
                <div
                  className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                    cpfCol ? 'border-teal-300 bg-teal-50/30' : 'border-red-300 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">1. CPF do Associado *</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      CPF
                    </Badge>
                  </div>
                  <Select value={cpfCol} onValueChange={setCpfCol}>
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Selecione coluna..." />
                    </SelectTrigger>
                    <SelectContent>
                      {csvHeaders.map((h) => (
                        <SelectItem key={h} value={h} className="text-xs">
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {cpfCol && csvRows[0] && (
                    <div className="text-[11px] text-slate-500 truncate pt-1">
                      1ª linha:{' '}
                      <span className="font-mono font-medium text-slate-800">
                        {csvRows[0][cpfCol] || '(vazio)'}
                      </span>
                    </div>
                  )}
                </div>

                {/* 2. Mês Referência */}
                <div
                  className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                    mesRefCol ? 'border-teal-300 bg-teal-50/30' : 'border-red-300 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">2. Mês de Referência *</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      mesReferencia
                    </Badge>
                  </div>
                  <Select value={mesRefCol} onValueChange={setMesRefCol}>
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Selecione coluna..." />
                    </SelectTrigger>
                    <SelectContent>
                      {csvHeaders.map((h) => (
                        <SelectItem key={h} value={h} className="text-xs">
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {mesRefCol && csvRows[0] && (
                    <div className="text-[11px] text-slate-500 truncate pt-1">
                      1ª linha:{' '}
                      <span className="font-mono font-medium text-slate-800">
                        {csvRows[0][mesRefCol] || '(vazio)'}
                      </span>{' '}
                      (AAAAMM)
                    </div>
                  )}
                </div>

                {/* 3. Valor Mensal */}
                <div
                  className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                    valorCol ? 'border-teal-300 bg-teal-50/30' : 'border-red-300 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">3. Valor Mensal Pago *</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      valorMensal
                    </Badge>
                  </div>
                  <Select value={valorCol} onValueChange={setValorCol}>
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Selecione coluna..." />
                    </SelectTrigger>
                    <SelectContent>
                      {csvHeaders.map((h) => (
                        <SelectItem key={h} value={h} className="text-xs">
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {valorCol && csvRows[0] && (
                    <div className="text-[11px] text-slate-500 truncate pt-1">
                      1ª linha:{' '}
                      <span className="font-mono font-medium text-slate-800">
                        {csvRows[0][valorCol] || '(vazio)'}
                      </span>
                    </div>
                  )}
                </div>

                {/* 4. Data de Pagamento */}
                <div
                  className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                    dataPagCol ? 'border-teal-300 bg-teal-50/30' : 'border-red-300 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">4. Data de Pagamento *</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      datapagamento
                    </Badge>
                  </div>
                  <Select value={dataPagCol} onValueChange={setDataPagCol}>
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Selecione coluna..." />
                    </SelectTrigger>
                    <SelectContent>
                      {csvHeaders.map((h) => (
                        <SelectItem key={h} value={h} className="text-xs">
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {dataPagCol && csvRows[0] && (
                    <div className="text-[11px] text-slate-500 truncate pt-1">
                      1ª linha:{' '}
                      <span className="font-mono font-medium text-slate-800">
                        {csvRows[0][dataPagCol] || '(vazio)'}
                      </span>{' '}
                      (AAAAMMDD)
                    </div>
                  )}
                </div>

                {/* 5. CODIGO (Origem / Forma unificadas) */}
                <div
                  className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                    codigoCol ? 'border-teal-300 bg-teal-50/30' : 'border-red-300 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">5. CODIGO (Origem / Forma) *</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      CODIGO
                    </Badge>
                  </div>
                  <Select value={codigoCol} onValueChange={setCodigoCol}>
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Selecione coluna..." />
                    </SelectTrigger>
                    <SelectContent>
                      {csvHeaders.map((h) => (
                        <SelectItem key={h} value={h} className="text-xs">
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {codigoCol && csvRows[0] && (
                    <div className="text-[11px] text-slate-500 truncate pt-1">
                      1ª linha:{' '}
                      <span className="font-mono font-medium text-slate-800">
                        {csvRows[0][codigoCol] || '(vazio)'}
                      </span>{' '}
                      (02=Sede, 06=Débito, 11=Func, 88=Holerite, 99=Boleto)
                    </div>
                  )}
                </div>
              </div>

              {/* Botões de Ação */}
              <div className="pt-4 flex items-center justify-between border-t border-slate-200">
                <Button variant="outline" onClick={() => setCurrentStep(1)} className="text-xs">
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Voltar
                </Button>

                <Button
                  onClick={handleGeneratePreview}
                  disabled={isLoadingPreview}
                  className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs font-semibold shadow-sm"
                >
                  {isLoadingPreview ? (
                    'Processando Prévia...'
                  ) : (
                    <>
                      Gerar Prévia de Baixas
                      <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================== */}
      {/* PASSO 3: PRÉVIA OBRIGATÓRIA & CONFERÊNCIA */}
      {/* ========================================== */}
      {currentStep === 3 && previewResult && (
        <div className="space-y-6">
          {/* Alerta de Confirmação Obrigatória */}
          <div className="rounded-xl border border-teal-300 bg-teal-50/60 p-4 text-xs text-teal-900 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-6 w-6 text-teal-700 shrink-0" />
              <div>
                <span className="font-bold text-sm block">
                  Modo Prévia: Nenhuma alteração foi gravada ainda
                </span>
                <span className="text-teal-800 text-xs">
                  Revise a relação de baixas aplicáveis e as exceções. As baixas só serão efetivadas
                  no banco de dados ao clicar em <strong>Confirmar Baixas</strong>.
                </span>
              </div>
            </div>
            <Button
              onClick={() => setConfirmModalOpen(true)}
              className="bg-[#2E9E6B] hover:bg-[#25855a] text-white text-xs font-bold shrink-0 shadow-sm"
            >
              <Check className="mr-1.5 h-4 w-4" />
              Confirmar Baixas
            </Button>
          </div>

          {/* Cards de Resumo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-slate-200">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-slate-100 p-2.5 text-slate-700">
                  <FileCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500 uppercase">
                    Total no Arquivo
                  </div>
                  <div className="text-xl font-bold text-slate-900">
                    {previewResult.totalLinhas.toLocaleString('pt-BR')} linhas
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Meses: {previewResult.mesesReferenciaIdentificados.join(', ') || 'N/A'}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-teal-200 bg-teal-50/30">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-teal-100 p-2.5 text-teal-700">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-medium text-teal-700 uppercase">
                    Baixas Aplicáveis
                  </div>
                  <div className="text-xl font-bold text-teal-900">
                    {previewResult.linhasValidasParaBaixa.length.toLocaleString('pt-BR')}
                  </div>
                  <div className="text-[11px] text-teal-700 font-medium">
                    Total: R${' '}
                    {previewResult.totalValorPrevistoBaixa.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-amber-200 bg-amber-50/30">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-amber-100 p-2.5 text-amber-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-medium text-amber-700 uppercase">
                    Total de Exceções
                  </div>
                  <div className="text-xl font-bold text-amber-900">
                    {previewResult.excecoes.length.toLocaleString('pt-BR')}
                  </div>
                  <div className="text-[11px] text-amber-700 font-medium">
                    Total: R${' '}
                    {previewResult.totalValorExcecoes.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500 uppercase">
                    Exportar Exceções
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">Baixar CSV detalhado</div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => downloadPaymentExceptionsCsv(previewResult.excecoes, fileName)}
                  disabled={previewResult.excecoes.length === 0}
                  className="text-xs"
                >
                  <Download className="mr-1 h-3.5 w-3.5 text-slate-600" />
                  CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => downloadPaymentExceptionsXlsx(previewResult.excecoes, fileName)}
                  disabled={previewResult.excecoes.length === 0}
                  className="text-xs"
                >
                  <Download className="mr-1 h-3.5 w-3.5 text-slate-600" />
                  XLS
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Cards de Exceções agrupadas por tipo */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setPreviewFilter('cpf_nao_encontrado')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'cpf_nao_encontrado'
                  ? 'border-red-500 bg-red-50 ring-2 ring-red-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <UserX className="h-3 w-3 text-red-500" />
                CPF Não Achado
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.cpf_nao_encontrado}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('sem_mensalidade_pendente')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'sem_mensalidade_pendente'
                  ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <Clock className="h-3 w-3 text-amber-500" />
                Sem Aberta (Já Paga)
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.sem_mensalidade_pendente}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('valor_divergente')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'valor_divergente'
                  ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <DollarSign className="h-3 w-3 text-orange-500" />
                Valor Divergente
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.valor_divergente}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('cpf_duplicado_arquivo')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'cpf_duplicado_arquivo'
                  ? 'border-purple-500 bg-purple-50 ring-2 ring-purple-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <Copy className="h-3 w-3 text-purple-500" />
                CPF Duplicado
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.cpf_duplicado_arquivo}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('data_fora_referencia')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'data_fora_referencia'
                  ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <Calendar className="h-3 w-3 text-blue-500" />
                Data Fora Mês
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.data_fora_referencia}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('registro_duplicado')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'registro_duplicado'
                  ? 'border-slate-500 bg-slate-100 ring-2 ring-slate-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <Copy className="h-3 w-3 text-slate-500" />
                Duplicado (flag)
              </div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {previewResult.excecoesPorTipo.registro_duplicado ?? 0}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewFilter('baixas')}
              className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                previewFilter === 'baixas'
                  ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-400/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-slate-500 text-[10px] uppercase font-bold flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 text-teal-600" />
                Apenas Baixas
              </div>
              <div className="text-base font-bold text-teal-800 mt-1">
                {previewResult.linhasValidasParaBaixa.length}
              </div>
            </button>
          </div>

          {/* Opção Especial: Baixar Divergentes como Pagamento Parcial */}
          {previewResult.excecoesPorTipo.valor_divergente > 0 && (
            <Card className="border-orange-300 bg-orange-50/40">
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-orange-600" />
                    <Label
                      htmlFor="switch-partial"
                      className="font-bold text-xs text-orange-950 cursor-pointer"
                    >
                      Permitir baixar mensalidades com valor divergente como pagamento
                      parcial/especial
                    </Label>
                    <Badge className="bg-orange-600 text-white text-[10px]">
                      {divergentApplicableCount} registros elegíveis
                    </Badge>
                  </div>
                  <p className="text-[11px] text-orange-900 max-w-2xl">
                    Se ativado, as mensalidades onde o associado pagou valor diferente (ex: R$ 0,10,
                    R$ 46,45 de folha parcial ou outros) serão baixadas com o{' '}
                    <strong>valor pago real</strong> e a diferença ficará detalhada na observação da
                    mensalidade.
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <Switch
                    id="switch-partial"
                    checked={acceptDivergentAsPartial}
                    onCheckedChange={setAcceptDivergentAsPartial}
                  />
                  <span className="text-xs font-semibold text-orange-950">
                    {acceptDivergentAsPartial ? 'Sim, baixar' : 'Não, reter'}
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Filtros e Tabela de Conferência */}
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-sm font-bold text-slate-900">
                    Conferência Detalhada (
                    {previewFilter === 'todos' ? 'Todas as Linhas' : previewFilter})
                  </CardTitle>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    placeholder="Buscar por CPF ou Nome..."
                    className="h-8 w-48 text-xs px-2.5 rounded-md border border-slate-300 bg-white"
                  />
                  {previewFilter !== 'todos' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPreviewFilter('todos')}
                      className="text-xs text-slate-600 h-8"
                    >
                      Limpar filtro
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              <div className="max-h-[460px] overflow-y-auto border-t border-slate-200">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 z-10 text-slate-600 font-semibold text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3 text-left w-14">Linha</th>
                      <th className="py-2.5 px-3 text-left w-28">CPF</th>
                      <th className="py-2.5 px-3 text-center w-24">mesReferencia</th>
                      <th className="py-2.5 px-3 text-right w-24">valorMensal</th>
                      <th className="py-2.5 px-3 text-center w-28">datapagamento</th>
                      <th className="py-2.5 px-3 text-left w-32">CODIGO</th>
                      <th className="py-2.5 px-3 text-left">Situação / Motivo da Exceção</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {/* Baixas aplicáveis */}
                    {filteredCandidates.map((c) => (
                      <tr key={`cand_${c.lineIndex}`} className="hover:bg-teal-50/40">
                        <td className="py-2 px-3 font-mono text-slate-400">{c.lineIndex}</td>
                        <td className="py-2 px-3 font-mono font-medium text-slate-800">
                          <div>{formatCpf(c.cpf)}</div>
                          <div className="text-[10px] font-sans text-slate-500 truncate max-w-[180px]">
                            {c.nomeAssociado}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-medium text-slate-700">
                          {c.mesReferencia.replace('-', '')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-teal-800">
                          R$ {c.valorPago.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-center font-mono text-slate-700">
                          {c.dataPagamentoCompact ||
                            c.dataPagamentoIso.slice(0, 10).replace(/-/g, '')}
                        </td>
                        <td className="py-2 px-3">
                          <Badge variant="outline" className="text-[10px] font-mono bg-slate-50">
                            {c.codigo} - {c.origemUnificada}
                          </Badge>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5 text-teal-800 font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                            <span>Baixa Direta Aplicável</span>
                            {c.temDiferencaTolerada && (
                              <Badge className="bg-teal-700 text-white text-[9px] px-1 py-0 ml-1">
                                Juros R$ {Math.abs(c.diferenca).toFixed(2)}
                              </Badge>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}

                    {/* Exceções */}
                    {filteredExceptions.map((exc) => {
                      const isDivergenteComOpcao =
                        exc.tipo === 'valor_divergente' &&
                        acceptDivergentAsPartial &&
                        exc.paymentIdPendente

                      const displayMes = exc.mesReferencia
                        ? exc.mesReferencia.replace('-', '')
                        : '-'
                      const displayData = exc.dataPagamento
                        ? exc.dataPagamento.replace(/-/g, '')
                        : '-'

                      return (
                        <tr
                          key={`exc_${exc.lineIndex}`}
                          className={`hover:bg-slate-50 ${
                            isDivergenteComOpcao
                              ? 'bg-orange-50/30'
                              : exc.tipo === 'cpf_nao_encontrado'
                                ? 'bg-red-50/20'
                                : 'bg-amber-50/20'
                          }`}
                        >
                          <td className="py-2 px-3 font-mono text-slate-400">{exc.lineIndex}</td>
                          <td className="py-2 px-3 font-mono font-medium text-slate-800">
                            <div>{formatCpf(exc.cpf)}</div>
                            <div className="text-[10px] font-sans text-slate-500 truncate max-w-[180px]">
                              {exc.nomeAssociado || (
                                <span className="italic text-slate-400">Não localizado</span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-center font-mono text-slate-600">
                            {displayMes}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                            R$ {exc.valorPago.toFixed(2)}
                            {exc.valorEsperado !== undefined && (
                              <div className="text-[10px] text-slate-400 font-normal">
                                Esp: R$ {exc.valorEsperado.toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center font-mono text-slate-600">
                            {displayData}
                          </td>
                          <td className="py-2 px-3">
                            <span className="text-slate-700 font-mono text-[11px]">
                              {exc.codigo ? `${exc.codigo} - ${exc.origemLabel || ''}` : '-'}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            {isDivergenteComOpcao ? (
                              <div className="flex items-center gap-1.5 text-orange-900 font-semibold text-[11px]">
                                <DollarSign className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                                <span>Será baixado como parcial/divergente</span>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 text-amber-900 font-semibold text-[11px]">
                                  <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                  <span>{exc.tipoLabel}</span>
                                </div>
                                <div className="text-[10px] text-slate-600 leading-tight">
                                  {exc.motivo}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}

                    {filteredCandidates.length === 0 && filteredExceptions.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Nenhum registro encontrado para o filtro selecionado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Barra de Rodapé da Prévia com Botões de Ação */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <Button variant="outline" onClick={() => setCurrentStep(2)} className="text-xs">
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Voltar ao Mapeamento
                </Button>

                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => setConfirmModalOpen(true)}
                    className="bg-[#2E9E6B] hover:bg-[#25855a] text-white text-xs font-bold shadow-sm"
                  >
                    <Check className="mr-1.5 h-4 w-4" />
                    Confirmar Baixas (
                    {previewResult.linhasValidasParaBaixa.length +
                      (acceptDivergentAsPartial ? divergentApplicableCount : 0)}{' '}
                    lançamentos)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================== */}
      {/* PASSO 4: EXECUÇÃO & RELATÓRIO FINAL        */}
      {/* ========================================== */}
      {currentStep === 4 && (
        <div className="space-y-6">
          {isExecuting && (
            <Card className="border-teal-200 bg-teal-50/40">
              <CardContent className="p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-slate-900">
                      Gravando Baixas no Banco de Dados...
                    </h3>
                    <p className="text-xs text-slate-600">
                      Atualizando status para "pago", gravando valores, datas e observações com
                      auditoria.
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-mono font-bold text-teal-800">
                      {executionProgress.percent}%
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {executionProgress.processed} de {executionProgress.total}
                    </div>
                  </div>
                </div>

                <Progress value={executionProgress.percent} className="h-2.5 bg-slate-200" />
              </CardContent>
            </Card>
          )}

          {executionResult && (
            <div className="space-y-6">
              {/* Card de Sucesso */}
              <div className="rounded-xl border border-teal-300 bg-teal-50/70 p-5 text-teal-950 space-y-3">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-7 w-7 text-teal-700 shrink-0" />
                  <div>
                    <h3 className="text-base font-bold">
                      Baixa de Mensalidades Concluída com Sucesso!
                    </h3>
                    <p className="text-xs text-teal-800">
                      Arquivo: <strong>{executionResult.fileName}</strong> • Operador:{' '}
                      <strong>{executionResult.operador}</strong> • Data:{' '}
                      {new Date(executionResult.dataHoraExecucao).toLocaleString('pt-BR')}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                  <div className="bg-white/80 p-3 rounded-lg border border-teal-200">
                    <div className="text-[10px] uppercase font-bold text-teal-700">
                      Baixas Aplicadas
                    </div>
                    <div className="text-xl font-bold text-teal-900 mt-0.5">
                      {executionResult.baixasAplicadas - executionResult.pendenciasAsaasGravadas}
                    </div>
                    {(executionResult.baixasComDivergencia > 0 ||
                      executionResult.pendenciasAsaasGravadas > 0) && (
                      <div className="text-[10px] text-orange-700 mt-0.5">
                        {executionResult.pendenciasAsaasGravadas > 0 &&
                          `(${executionResult.pendenciasAsaasGravadas} Asaas/Boleto como PENDENTE)`}
                        {executionResult.baixasComDivergencia > 0 &&
                          ` (${executionResult.baixasComDivergencia} aceitas como parciais)`}
                      </div>
                    )}
                  </div>

                  <div className="bg-white/80 p-3 rounded-lg border border-teal-200">
                    <div className="text-[10px] uppercase font-bold text-teal-700">
                      Total Arrecadado
                    </div>
                    <div className="text-xl font-bold text-teal-900 mt-0.5">
                      R${' '}
                      {executionResult.totalValorBaixado.toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>

                  <div className="bg-white/80 p-3 rounded-lg border border-teal-200">
                    <div className="text-[10px] uppercase font-bold text-teal-700">
                      Exceções Não Baixadas
                    </div>
                    <div className="text-xl font-bold text-amber-900 mt-0.5">
                      {executionResult.excecoesNaoBaixadas.length}
                    </div>
                  </div>

                  <div className="bg-white/80 p-3 rounded-lg border border-teal-200 flex flex-col justify-between">
                    <div className="text-[10px] uppercase font-bold text-teal-700">
                      Exportar Relatório
                    </div>
                    <div className="mt-1 flex flex-col gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadPaymentExceptionsCsv(
                            executionResult.excecoesNaoBaixadas,
                            executionResult.fileName,
                          )
                        }
                        className="text-xs"
                      >
                        <Download className="mr-1 h-3.5 w-3.5" />
                        Baixar CSV de Exceções
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadPaymentExceptionsXlsx(
                            executionResult.excecoesNaoBaixadas,
                            executionResult.fileName,
                          )
                        }
                        className="text-xs"
                      >
                        <Download className="mr-1 h-3.5 w-3.5" />
                        Baixar XLS de Exceções
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tabela de Exceções Finais */}
              {executionResult.excecoesNaoBaixadas.length > 0 && (
                <Card className="border-slate-200">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      Relação de Linhas Mantidas como Exceção (
                      {executionResult.excecoesNaoBaixadas.length})
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Nenhum lançamento foi gerado ou alterado para estas linhas. Utilize a relação
                      abaixo para decisão e cobrança manual.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="max-h-96 overflow-y-auto border-t border-slate-200">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 sticky top-0 text-slate-600 text-[11px] font-semibold border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 text-left w-14">Linha</th>
                            <th className="py-2.5 px-3 text-left w-28">CPF</th>
                            <th className="py-2.5 px-3 text-center w-24">mesReferencia</th>
                            <th className="py-2.5 px-3 text-right w-24">valorMensal</th>
                            <th className="py-2.5 px-3 text-center w-24">datapagamento</th>
                            <th className="py-2.5 px-3 text-left w-32">CODIGO</th>
                            <th className="py-2.5 px-3 text-left">Situação / Motivo da Exceção</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {executionResult.excecoesNaoBaixadas.map((exc, idx) => (
                            <tr key={`exc_final_${idx}`} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-mono text-slate-400">
                                {exc.lineIndex}
                              </td>
                              <td className="py-2 px-3 font-mono font-medium text-slate-800">
                                <div>{formatCpf(exc.cpf)}</div>
                                <div className="text-[10px] font-sans text-slate-500 truncate max-w-[180px]">
                                  {exc.nomeAssociado || (
                                    <span className="text-slate-400 italic">Não localizado</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-slate-600">
                                {exc.mesReferencia ? exc.mesReferencia.replace('-', '') : '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                                R$ {exc.valorPago.toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-slate-600">
                                {exc.dataPagamento ? exc.dataPagamento.replace(/-/g, '') : '-'}
                              </td>
                              <td className="py-2 px-3 text-left font-mono text-[11px] text-slate-700">
                                {exc.codigo ? `${exc.codigo} - ${exc.origemLabel || ''}` : '-'}
                              </td>
                              <td className="py-2 px-3">
                                <div className="space-y-0.5">
                                  <span className="font-semibold text-amber-900 block">
                                    {exc.tipoLabel}
                                  </span>
                                  <span className="text-[11px] text-slate-600 block">
                                    {exc.motivo}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Ação para Novo Arquivo */}
              <div className="flex justify-end">
                <Button
                  onClick={handleReset}
                  className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs font-semibold"
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  Importar Outro Arquivo de Fechamento
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Confirmação Forte antes de Gravar Baixas */}
      <AlertDialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-teal-600" />
              Confirmar Baixa de Mensalidades?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-600 space-y-2">
              <p>
                Você está prestes a efetivar{' '}
                <strong>
                  {previewResult?.linhasValidasParaBaixa.length || 0} baixas diretas
                  {acceptDivergentAsPartial && divergentApplicableCount > 0
                    ? ` + ${divergentApplicableCount} baixas com valor divergente/parcial`
                    : ''}
                </strong>{' '}
                no banco de dados.
              </p>
              <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                • Status das mensalidades: fixado sempre como <strong>pago</strong> (status único)
                <br />• Origem e Forma de Cobrança unificadas derivadas do <strong>CODIGO</strong>
                <br />• Auditoria com identificador de operador, arquivo e código
                <br />• Linhas de exceção não serão alteradas e permanecerão no relatório
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmAndExecute}
              className="bg-[#2E9E6B] hover:bg-[#25855a] text-white text-xs font-bold"
            >
              Sim, Confirmar e Gravar Baixas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

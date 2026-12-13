import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  FileSpreadsheet,
  RefreshCw,
  Search,
  Filter,
  Calendar,
  Layers,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Clock,
  User,
  FileText,
  HelpCircle,
  Database,
  Users,
  UserX,
  CreditCard,
  ShieldAlert,
} from 'lucide-react'
import { Trash2, AlertCircle, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import {
  getImportLogs,
  getAllImportLogsForExport,
  getImportTipoLabel,
  ImportLogRecord,
  ImportLogTipo,
  ImportLogDetailItem,
} from '@/services/importLogs'
import {
  getCorruptedPaymentsPreview,
  executeCorruptedPaymentsCleanup,
  CorruptedPaymentRecord,
  CleanupProgress,
} from '@/services/corruptedPaymentsCleanup'
import { formatCompetenciaExtenso } from '@/lib/competencia'
import { formatCpf } from '@/lib/cpf'
import { cn } from '@/lib/utils'
import { exportXlsx } from '@/lib/exportXlsx'

export default function ImportHistoryReportPage() {
  const { toast } = useToast()
  const { user, perfil } = useAuth()
  const isAdmin = perfil === 'admin'

  const [loading, setLoading] = useState(true)
  const [logs, setLogs] = useState<ImportLogRecord[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 15

  // Filtros
  const [tipoFilter, setTipoFilter] = useState<ImportLogTipo | 'todos'>('todos')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [termoBusca, setTermoBusca] = useState('')

  // Drill-down Modal
  const [selectedLog, setSelectedLog] = useState<ImportLogRecord | null>(null)
  const [drillModalOpen, setDrillModalOpen] = useState(false)
  const [drillSearch, setDrillSearch] = useState('')
  const [drillTipoFilter, setDrillTipoFilter] = useState<'todos' | 'erro' | 'excecao'>('todos')
  const [drillPage, setDrillPage] = useState(1)
  const drillPageSize = 20

  const [exportingCsv, setExportingCsv] = useState(false)

  // Estado da ferramenta de Limpeza de Lançamentos Corrompidos (22/10/2026)
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [previewTotalCount, setPreviewTotalCount] = useState<number | null>(null)
  const [previewSamples, setPreviewSamples] = useState<CorruptedPaymentRecord[]>([])
  const [previewFilterDesc, setPreviewFilterDesc] = useState('')
  const [isCleaning, setIsCleaning] = useState(false)
  const [cleanupProgress, setCleanupProgress] = useState<CleanupProgress | null>(null)
  const [cleanupSuccessSummary, setCleanupSuccessSummary] = useState<string | null>(null)
  const cleanupAbortControllerRef = React.useRef<AbortController | null>(null)

  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getImportLogs({
        tipo: tipoFilter,
        dataInicio: dataInicio || undefined,
        dataFim: dataFim || undefined,
        page: currentPage,
        perPage: pageSize,
      })
      setLogs(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error('[ImportHistory] Erro ao carregar histórico de importações:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar histórico',
        description: 'Não foi possível carregar os registros de importações.',
      })
    } finally {
      setLoading(false)
    }
  }, [tipoFilter, dataInicio, dataFim, currentPage, toast])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Abre o modal e busca a prévia dos registros corrompidos
  const handleOpenCleanupDialog = async () => {
    setCleanupSuccessSummary(null)
    setCleanupProgress(null)
    setIsCleaning(false)
    setCleanupModalOpen(true)
    setLoadingPreview(true)

    try {
      const preview = await getCorruptedPaymentsPreview(20)
      setPreviewTotalCount(preview.totalCount)
      setPreviewSamples(preview.sampleRecords)
      setPreviewFilterDesc(preview.filterDescription)
    } catch (err) {
      console.error('[ImportHistory] Erro ao carregar prévia da carga corrompida:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar prévia',
        description: 'Não foi possível verificar os lançamentos corrompidos no banco.',
      })
      setPreviewTotalCount(0)
      setPreviewSamples([])
    } finally {
      setLoadingPreview(false)
    }
  }

  // Executa a exclusão em lote
  const handleConfirmCleanup = async () => {
    if (!previewTotalCount || previewTotalCount === 0) return

    const controller = new AbortController()
    cleanupAbortControllerRef.current = controller

    setIsCleaning(true)
    setCleanupProgress({
      deletedCount: 0,
      totalCount: previewTotalCount,
      failedCount: 0,
      percent: 0,
      statusText: 'Iniciando limpeza...',
    })

    try {
      const operadorNome = user?.nome_completo || user?.name || user?.email || 'Administrador'
      const result = await executeCorruptedPaymentsCleanup({
        operadorNome,
        batchSize: 25,
        batchPauseMs: 250,
        abortSignal: controller.signal,
        onProgress: (p) => setCleanupProgress(p),
      })

      if (result.success) {
        setCleanupSuccessSummary(
          `Limpeza concluída com sucesso! ${result.deletedCount.toLocaleString('pt-BR')} lançamentos corrompidos foram removidos.`,
        )
        toast({
          title: 'Limpeza de Carga Realizada',
          description: `${result.deletedCount} lançamentos corrompidos foram excluídos do banco de dados.`,
        })
        // Recarrega os dados do relatório para refletir o log de importação gravado
        await loadData()
      } else {
        toast({
          variant: 'destructive',
          title: 'Aviso na limpeza',
          description: `Removidos ${result.deletedCount} de ${result.totalTarget}. Falhas: ${result.failedCount}.`,
        })
      }
    } catch (err: unknown) {
      console.error('[ImportHistory] Falha na execução da limpeza:', err)
      toast({
        variant: 'destructive',
        title: 'Erro na limpeza',
        description: 'Ocorreu um erro durante a exclusão dos registros.',
      })
    } finally {
      setIsCleaning(false)
      cleanupAbortControllerRef.current = null
    }
  }

  const handleCancelRunningCleanup = () => {
    if (cleanupAbortControllerRef.current) {
      cleanupAbortControllerRef.current.abort()
      toast({
        title: 'Cancelamento solicitado',
        description: 'Interrompendo a limpeza com segurança ao término do item atual...',
      })
    }
  }

  // Filtragem local por termo de busca no nome do arquivo ou operador
  const filteredLogs = useMemo(() => {
    if (!termoBusca.trim()) return logs
    const q = termoBusca.toLowerCase().trim()
    return logs.filter(
      (log) =>
        (log.arquivo || '').toLowerCase().includes(q) ||
        (log.operador || '').toLowerCase().includes(q) ||
        getImportTipoLabel(log.tipo).toLowerCase().includes(q),
    )
  }, [logs, termoBusca])

  // Totalizadores acumulados dos itens exibidos
  const stats = useMemo(() => {
    return logs.reduce(
      (acc, cur) => {
        acc.totalLinhas += cur.linhas_lidas || 0
        acc.totalCriados += cur.criados || 0
        acc.totalAtualizados += cur.atualizados || 0
        acc.totalErros += cur.erros || 0
        acc.totalExcecoes += cur.excecoes || 0
        return acc
      },
      {
        totalLinhas: 0,
        totalCriados: 0,
        totalAtualizados: 0,
        totalErros: 0,
        totalExcecoes: 0,
      },
    )
  }, [logs])

  // Drill-down: extrair e formatar a lista de detalhes
  const rawDetailsList: ImportLogDetailItem[] = useMemo(() => {
    if (!selectedLog) return []
    if (Array.isArray(selectedLog.detalhes)) {
      return selectedLog.detalhes as ImportLogDetailItem[]
    }
    if (typeof selectedLog.detalhes === 'string') {
      try {
        const parsed = JSON.parse(selectedLog.detalhes)
        if (Array.isArray(parsed)) return parsed as ImportLogDetailItem[]
      } catch {
        /* intentionally ignored */
      }
    }
    return []
  }, [selectedLog])

  const filteredDetails = useMemo(() => {
    return rawDetailsList.filter((item) => {
      if (drillTipoFilter === 'erro') {
        if (item.tipo && item.tipo !== 'erro') return false
      } else if (drillTipoFilter === 'excecao') {
        if (item.tipo === 'erro') return false
      }

      if (drillSearch.trim()) {
        const q = drillSearch.toLowerCase().trim()
        const matchMotivo = (item.motivo || '').toLowerCase().includes(q)
        const matchId = (item.identificador || '').toLowerCase().includes(q)
        const matchLinha = String(item.linha || '').includes(q)
        return matchMotivo || matchId || matchLinha
      }
      return true
    })
  }, [rawDetailsList, drillTipoFilter, drillSearch])

  const paginatedDetails = useMemo(() => {
    const start = (drillPage - 1) * drillPageSize
    return filteredDetails.slice(start, start + drillPageSize)
  }, [filteredDetails, drillPage, drillPageSize])

  const totalDrillPages = Math.ceil(filteredDetails.length / drillPageSize) || 1

  // Abrir Drill-down
  const handleOpenDrillDown = (log: ImportLogRecord) => {
    setSelectedLog(log)
    setDrillSearch('')
    setDrillTipoFilter('todos')
    setDrillPage(1)
    setDrillModalOpen(true)
  }

  // Exportar Tabela Principal CSV
  const handleExportMainCsv = async () => {
    try {
      setExportingCsv(true)
      const allLogs = await getAllImportLogsForExport({
        tipo: tipoFilter,
        dataInicio: dataInicio || undefined,
        dataFim: dataFim || undefined,
      })

      if (allLogs.length === 0) {
        toast({
          title: 'Nenhum registro para exportar',
          description: 'A lista filtrada está vazia.',
        })
        return
      }

      const headers = [
        'Data_Hora',
        'Tipo_Importacao',
        'Arquivo',
        'Operador',
        'Linhas_Lidas',
        'Criados',
        'Atualizados',
        'Ignorados',
        'Erros',
        'Excecoes',
      ]

      const escapeCol = (v: unknown) => {
        const s = String(v ?? '').replace(/"/g, '""')
        return `"${s}"`
      }

      const rows = allLogs.map((item) => [
        escapeCol(
          item.data_importacao
            ? new Date(item.data_importacao).toLocaleString('pt-BR')
            : new Date(item.created).toLocaleString('pt-BR'),
        ),
        escapeCol(getImportTipoLabel(item.tipo)),
        escapeCol(item.arquivo || '-'),
        escapeCol(item.operador || '-'),
        escapeCol(item.linhas_lidas || 0),
        escapeCol(item.criados || 0),
        escapeCol(item.atualizados || 0),
        escapeCol(item.ignorados || 0),
        escapeCol(item.erros || 0),
        escapeCol(item.excecoes || 0),
      ])

      const csvContent =
        '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `historico_importacoes_${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast({
        title: 'Exportação Concluída',
        description: `${allLogs.length} rodadas exportadas com sucesso.`,
      })
    } catch (err) {
      console.error('[ImportHistory] Falha ao exportar CSV:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao exportar',
        description: 'Não foi possível gerar a exportação CSV.',
      })
    } finally {
      setExportingCsv(false)
    }
  }

  // 0.0.442 — Exportar Tabela Principal XLSX (mesmos dados/recortes do CSV)
  const handleExportMainXlsx = async () => {
    try {
      setExportingCsv(true)
      const allLogs = await getAllImportLogsForExport({
        tipo: tipoFilter,
        dataInicio: dataInicio || undefined,
        dataFim: dataFim || undefined,
      })

      if (allLogs.length === 0) {
        toast({
          title: 'Nenhum registro para exportar',
          description: 'A lista filtrada está vazia.',
        })
        return
      }

      exportXlsx(`historico_importacoes_${new Date().toISOString().slice(0, 10)}`, {
        name: 'Histórico',
        columns: [
          'Data_Hora',
          'Tipo_Importacao',
          'Arquivo',
          'Operador',
          'Linhas_Lidas',
          'Criados',
          'Atualizados',
          'Ignorados',
          'Erros',
          'Excecoes',
        ],
        rows: allLogs.map((item) => ({
          Data_Hora: item.data_importacao
            ? new Date(item.data_importacao).toLocaleString('pt-BR')
            : new Date(item.created).toLocaleString('pt-BR'),
          Tipo_Importacao: getImportTipoLabel(item.tipo),
          Arquivo: item.arquivo || '-',
          Operador: item.operador || '-',
          Linhas_Lidas: item.linhas_lidas || 0,
          Criados: item.criados || 0,
          Atualizados: item.atualizados || 0,
          Ignorados: item.ignorados || 0,
          Erros: item.erros || 0,
          Excecoes: item.excecoes || 0,
        })),
      })

      toast({
        title: 'Exportação Concluída',
        description: `${allLogs.length} rodadas exportadas (XLS) com sucesso.`,
      })
    } catch (err) {
      console.error('[ImportHistory] Falha ao exportar XLS:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao exportar',
        description: 'Não foi possível gerar a exportação XLS.',
      })
    } finally {
      setExportingCsv(false)
    }
  }

  // Exportar Detalhes da Rodada CSV (drill-down)
  const handleExportDrillCsv = () => {
    if (!selectedLog || filteredDetails.length === 0) return

    const headers = ['Linha', 'Identificador', 'Tipo', 'Motivo_Detalhado']

    const escapeCol = (v: unknown) => {
      const s = String(v ?? '').replace(/"/g, '""')
      return `"${s}"`
    }

    const rows = filteredDetails.map((item) => [
      escapeCol(item.linha ?? '-'),
      escapeCol(item.identificador || '-'),
      escapeCol(item.tipo === 'erro' ? 'Erro' : item.tipo || 'Exceção'),
      escapeCol(item.motivo || '-'),
    ])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const safeName = (selectedLog.arquivo || selectedLog.tipo).replace(/[^a-zA-Z0-9_-]/g, '_')
    a.download = `detalhes_importacao_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  // 0.0.442 — Exportar Detalhes da Rodada XLSX (mesmos dados/recortes do CSV)
  const handleExportDrillXlsx = () => {
    if (!selectedLog || filteredDetails.length === 0) return
    const safeName = (selectedLog.arquivo || selectedLog.tipo).replace(/[^a-zA-Z0-9_-]/g, '_')
    exportXlsx(`detalhes_importacao_${safeName}_${new Date().toISOString().slice(0, 10)}`, {
      name: 'Detalhes',
      columns: ['Linha', 'Identificador', 'Tipo', 'Motivo_Detalhado'],
      rows: filteredDetails.map((item) => ({
        Linha: item.linha ?? '-',
        Identificador: item.identificador || '-',
        Tipo: item.tipo === 'erro' ? 'Erro' : item.tipo || 'Exceção',
        Motivo_Detalhado: item.motivo || '-',
      })),
    })
  }

  // Render badge do tipo de importação
  const renderTipoBadge = (tipo: ImportLogTipo) => {
    switch (tipo) {
      case 'members':
        return (
          <Badge
            variant="outline"
            className="bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold text-xs flex items-center gap-1.5"
          >
            <Users className="h-3 w-3 text-emerald-600" />
            Associados Ativos
          </Badge>
        )
      case 'excluidos':
        return (
          <Badge
            variant="outline"
            className="bg-rose-50 text-rose-800 border-rose-300 font-semibold text-xs flex items-center gap-1.5"
          >
            <UserX className="h-3 w-3 text-rose-600" />
            Excluídos
          </Badge>
        )
      case 'payments':
        return (
          <Badge
            variant="outline"
            className="bg-sky-50 text-sky-800 border-sky-300 font-semibold text-xs flex items-center gap-1.5"
          >
            <CreditCard className="h-3 w-3 text-sky-600" />
            Mensalidades
          </Badge>
        )
      case 'dependents':
        return (
          <Badge
            variant="outline"
            className="bg-indigo-50 text-indigo-800 border-indigo-300 font-semibold text-xs flex items-center gap-1.5"
          >
            <Users className="h-3 w-3 text-indigo-600" />
            Dependentes
          </Badge>
        )
      default:
        return <Badge variant="outline">{tipo}</Badge>
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#0F3A4D]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0F3A4D]">
              <Database className="h-3.5 w-3.5 text-[#0F3A4D]" />
              Relatórios da Retaguarda
            </span>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-medium text-slate-500">Auditoria de Cargas</span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] mt-1 flex items-center gap-2">
            Histórico de Importações
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Registro cronológico e auditável de todas as cargas de associados ativos, excluídos e
            mensalidades realizadas no sistema.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Botão de Limpeza exclusivo para administradores */}
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenCleanupDialog}
              className="h-9 text-xs font-semibold bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100 hover:text-rose-900 gap-1.5 shadow-xs"
              title="Limpar lançamentos corrompidos com valor R$ 2026,09 da carga de 22/10/2026"
            >
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span>Limpar lançamentos de carga corrompida</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="h-9 text-xs font-medium border-slate-300 hover:bg-slate-50 gap-1.5 shadow-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5 text-slate-600', loading && 'animate-spin')} />
            <span>Atualizar</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportMainCsv}
            disabled={loading || totalItems === 0 || exportingCsv}
            className="h-9 text-xs font-medium bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>{exportingCsv ? 'Gerando CSV...' : 'Exportar Tabela CSV'}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportMainXlsx}
            disabled={loading || totalItems === 0 || exportingCsv}
            className="h-9 text-xs font-medium bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>{exportingCsv ? 'Gerando XLS...' : 'Exportar Tabela XLS'}</span>
          </Button>
        </div>
      </div>

      {/* Mini-Cards com Indicadores Consolidados da Página/Consulta */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Rodadas Registradas
              </span>
              <Layers className="h-4 w-4 text-[#0F3A4D]" />
            </div>
            <CardTitle className="text-2xl font-bold text-[#0F3A4D] mt-1">
              {totalItems.toLocaleString('pt-BR')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <p className="text-[11px] text-slate-500">Total de importações no banco</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Linhas Lidas (Pág.)
              </span>
              <FileText className="h-4 w-4 text-teal-600" />
            </div>
            <CardTitle className="text-2xl font-bold text-teal-800 mt-1">
              {stats.totalLinhas.toLocaleString('pt-BR')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <p className="text-[11px] text-slate-500">Registros lidos dos arquivos</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Criados / Novos
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <CardTitle className="text-2xl font-bold text-emerald-700 mt-1">
              {stats.totalCriados.toLocaleString('pt-BR')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <p className="text-[11px] text-slate-500">Novos registros inseridos</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Atualizados
              </span>
              <RefreshCw className="h-4 w-4 text-sky-600" />
            </div>
            <CardTitle className="text-2xl font-bold text-sky-700 mt-1">
              {stats.totalAtualizados.toLocaleString('pt-BR')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <p className="text-[11px] text-slate-500">Registros pré-existentes atualizados</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs bg-white col-span-2 sm:col-span-1">
          <CardHeader className="p-4 pb-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Erros / Exceções
              </span>
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            </div>
            <CardTitle className="text-2xl font-bold text-amber-700 mt-1">
              {(stats.totalErros + stats.totalExcecoes).toLocaleString('pt-BR')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <p className="text-[11px] text-slate-500">
              {stats.totalErros} erros / {stats.totalExcecoes} exceções
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Painel de Filtros */}
      <Card className="border-slate-200 shadow-xs bg-white">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Filtro por Tipo */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Tipo de Importação</label>
              <Select
                value={tipoFilter}
                onValueChange={(val) => {
                  setTipoFilter(val as ImportLogTipo | 'todos')
                  setCurrentPage(1)
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Selecione o tipo..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="members">Associados Ativos</SelectItem>
                  <SelectItem value="dependents">Dependentes</SelectItem>
                  <SelectItem value="excluidos">Excluídos</SelectItem>
                  <SelectItem value="payments">Mensalidades</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Data Início */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Data De</label>
              <Input
                type="date"
                value={dataInicio}
                onChange={(e) => {
                  setDataInicio(e.target.value)
                  setCurrentPage(1)
                }}
                className="h-9 text-xs"
              />
            </div>

            {/* Data Fim */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Data Até</label>
              <Input
                type="date"
                value={dataFim}
                onChange={(e) => {
                  setDataFim(e.target.value)
                  setCurrentPage(1)
                }}
                className="h-9 text-xs"
              />
            </div>

            {/* Busca textual */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Arquivo / Operador</label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Filtrar por nome ou operador..."
                  value={termoBusca}
                  onChange={(e) => setTermoBusca(e.target.value)}
                  className="h-9 pl-9 text-xs"
                />
              </div>
            </div>
          </div>

          {(tipoFilter !== 'todos' || dataInicio || dataFim || termoBusca) && (
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Filtros ativos aplicados na listagem</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTipoFilter('todos')
                  setDataInicio('')
                  setDataFim('')
                  setTermoBusca('')
                  setCurrentPage(1)
                }}
                className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50"
              >
                Limpar Filtros
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tabela Principal */}
      <Card className="border-slate-200 shadow-xs bg-white overflow-hidden">
        <CardHeader className="p-4 border-b border-slate-100 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-bold text-[#0F3A4D] flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#0F3A4D]" />
              Rodadas de Importação Concluídas
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Ordem cronológica decrescente. Clique em uma rodada para visualizar o detalhamento de
              erros e exceções.
            </CardDescription>
          </div>
          <span className="text-xs text-slate-400">
            Página {currentPage} de {totalPages || 1}
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/75">
                <TableRow>
                  <TableHead className="w-[160px] text-xs font-semibold text-slate-700">
                    Data e Hora
                  </TableHead>
                  <TableHead className="w-[140px] text-xs font-semibold text-slate-700">
                    Tipo
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700">Arquivo</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700">Operador</TableHead>
                  <TableHead className="text-right text-xs font-semibold text-slate-700">
                    Lidas
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-emerald-800">
                    Criados
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-sky-800">
                    Atualizados
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-slate-500">
                    Ignorados
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-rose-800">
                    Erros
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold text-amber-800">
                    Exceções
                  </TableHead>
                  <TableHead className="w-[100px] text-center text-xs font-semibold text-slate-700">
                    Ações
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={11} className="h-32 text-center text-slate-400 text-xs">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RefreshCw className="h-5 w-5 animate-spin text-teal-600" />
                        <span>Carregando histórico de importações...</span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="h-32 text-center text-slate-400 text-xs">
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <Database className="h-6 w-6 text-slate-300" />
                        <span className="font-medium text-slate-600">
                          Nenhuma importação encontrada
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {tipoFilter !== 'todos' || dataInicio || dataFim || termoBusca
                            ? 'Tente ajustar os filtros ativos.'
                            : 'As próximas importações realizadas serão registradas automaticamente aqui.'}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredLogs.map((log) => {
                    const dataFormatada = log.data_importacao
                      ? new Date(log.data_importacao).toLocaleString('pt-BR')
                      : new Date(log.created).toLocaleString('pt-BR')

                    return (
                      <TableRow
                        key={log.id}
                        onClick={() => handleOpenDrillDown(log)}
                        className="cursor-pointer hover:bg-slate-50/80 transition-colors"
                      >
                        <TableCell className="text-xs font-medium text-slate-900 whitespace-nowrap">
                          {dataFormatada}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {renderTipoBadge(log.tipo)}
                        </TableCell>
                        <TableCell
                          className="text-xs font-mono text-slate-700 max-w-[200px] truncate"
                          title={log.arquivo}
                        >
                          {log.arquivo || '-'}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3 w-3 text-slate-400" />
                            {log.operador || 'Sistema'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right text-xs font-medium text-slate-700">
                          {(log.linhas_lidas || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold text-emerald-700">
                          {(log.criados || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold text-sky-700">
                          {(log.atualizados || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-right text-xs text-slate-500">
                          {(log.ignorados || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-right text-xs font-bold text-rose-600">
                          {(log.erros || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-right text-xs font-bold text-amber-600">
                          {(log.excecoes || 0).toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenDrillDown(log)}
                            className="h-7 text-xs text-[#0F3A4D] hover:bg-teal-50 gap-1"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#0F3A4D]" />
                            <span>Detalhes</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Paginação */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between p-4 border-t border-slate-100 bg-white">
              <span className="text-xs text-slate-500">
                Mostrando {logs.length} de {totalItems} rodada(s)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1 || loading}
                  className="h-8 text-xs gap-1"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Anterior
                </Button>
                <span className="text-xs font-medium text-slate-700 px-2">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages || loading}
                  className="h-8 text-xs gap-1"
                >
                  Próxima
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal de Detalhes da Rodada (Drill-down) */}
      <Dialog open={drillModalOpen} onOpenChange={setDrillModalOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-6">
          <DialogHeader className="border-b border-slate-100 pb-3">
            <div className="flex items-center justify-between pr-6">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
                  <Database className="h-5 w-5 text-[#0F3A4D]" />
                  Detalhamento da Importação
                </DialogTitle>
                {selectedLog && renderTipoBadge(selectedLog.tipo)}
              </div>
              {filteredDetails.length > 0 && (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportDrillCsv}
                    className="h-8 text-xs text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Exportar CSV da Lista</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportDrillXlsx}
                    className="h-8 text-xs text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Exportar XLS da Lista</span>
                  </Button>
                </div>
              )}
            </div>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              {selectedLog && (
                <span>
                  Arquivo: <strong>{selectedLog.arquivo}</strong> • Operador:{' '}
                  <strong>{selectedLog.operador}</strong> • Data:{' '}
                  {selectedLog.data_importacao
                    ? new Date(selectedLog.data_importacao).toLocaleString('pt-BR')
                    : new Date(selectedLog.created).toLocaleString('pt-BR')}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {selectedLog && (
            <div className="space-y-4 flex-1 overflow-y-auto pt-2">
              {/* Totais da rodada em mini-cards */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Lidas</span>
                  <p className="text-base font-bold text-slate-800">
                    {(selectedLog.linhas_lidas || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-lg bg-emerald-50 p-2 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase text-emerald-700">Criados</span>
                  <p className="text-base font-bold text-emerald-800">
                    {(selectedLog.criados || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-lg bg-sky-50 p-2 border border-sky-200">
                  <span className="text-[10px] font-bold uppercase text-sky-700">Atualizados</span>
                  <p className="text-base font-bold text-sky-800">
                    {(selectedLog.atualizados || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Ignorados</span>
                  <p className="text-base font-bold text-slate-700">
                    {(selectedLog.ignorados || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-lg bg-rose-50 p-2 border border-rose-200">
                  <span className="text-[10px] font-bold uppercase text-rose-700">Erros</span>
                  <p className="text-base font-bold text-rose-800">
                    {(selectedLog.erros || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-lg bg-amber-50 p-2 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase text-amber-700">Exceções</span>
                  <p className="text-base font-bold text-amber-800">
                    {(selectedLog.excecoes || 0).toLocaleString('pt-BR')}
                  </p>
                </div>
              </div>

              {/* Filtros da lista de detalhes */}
              <div className="flex flex-col sm:flex-row gap-2 items-center justify-between">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <Select
                    value={drillTipoFilter}
                    onValueChange={(val) => {
                      setDrillTipoFilter(val as 'todos' | 'erro' | 'excecao')
                      setDrillPage(1)
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs w-[150px]">
                      <SelectValue placeholder="Filtrar tipo..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos ({rawDetailsList.length})</SelectItem>
                      <SelectItem value="erro">Apenas Erros</SelectItem>
                      <SelectItem value="excecao">Apenas Exceções</SelectItem>
                    </SelectContent>
                  </Select>

                  <div className="relative flex-1 sm:w-64">
                    <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <Input
                      type="text"
                      placeholder="Filtrar por nome, CPF ou motivo..."
                      value={drillSearch}
                      onChange={(e) => {
                        setDrillSearch(e.target.value)
                        setDrillPage(1)
                      }}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                </div>

                <span className="text-xs text-slate-400">
                  {filteredDetails.length} item(ns) encontrado(s)
                </span>
              </div>

              {/* Tabela de erros e exceções */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="w-[80px] text-xs font-semibold text-slate-700">
                        Linha
                      </TableHead>
                      <TableHead className="w-[180px] text-xs font-semibold text-slate-700">
                        Identificador
                      </TableHead>
                      <TableHead className="w-[100px] text-xs font-semibold text-slate-700">
                        Classificação
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">
                        Motivo / Descrição
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredDetails.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="h-28 text-center text-xs text-slate-500">
                          {rawDetailsList.length === 0 ? (
                            <div className="flex flex-col items-center justify-center gap-1">
                              <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                              <span className="font-semibold text-slate-700">
                                Importação 100% limpa!
                              </span>
                              <span className="text-[11px] text-slate-400">
                                Nenhum erro ou exceção foi gerado nesta rodada.
                              </span>
                            </div>
                          ) : (
                            'Nenhum item corresponde ao filtro aplicado.'
                          )}
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedDetails.map((det, idx) => {
                        const isErro = det.tipo === 'erro'
                        return (
                          <TableRow key={idx} className="text-xs hover:bg-slate-50/50">
                            <TableCell className="font-mono text-slate-500">
                              {det.linha ? `L${det.linha}` : '-'}
                            </TableCell>
                            <TableCell className="font-medium text-slate-800">
                              {det.identificador || '-'}
                            </TableCell>
                            <TableCell>
                              {isErro ? (
                                <Badge
                                  variant="outline"
                                  className="bg-rose-50 text-rose-700 border-rose-300 text-[10px]"
                                >
                                  Erro
                                </Badge>
                              ) : det.tipo === 'payment_already_paid' ? (
                                <Badge
                                  variant="outline"
                                  className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px]"
                                >
                                  Já Paga
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="bg-amber-50 text-amber-700 border-amber-300 text-[10px]"
                                >
                                  {det.tipo === 'payment_updated' ||
                                  det.tipo === 'member_updated' ||
                                  det.tipo === 'dependent_updated'
                                    ? 'Atualizado'
                                    : 'Exceção'}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-slate-600 leading-relaxed">
                              {det.motivo}
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Paginação do drill-down */}
              {totalDrillPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
                  <span>
                    Mostrando {(drillPage - 1) * drillPageSize + 1} -{' '}
                    {Math.min(drillPage * drillPageSize, filteredDetails.length)} de{' '}
                    {filteredDetails.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDrillPage((p) => Math.max(1, p - 1))}
                      disabled={drillPage <= 1}
                      className="h-7 text-xs"
                    >
                      Anterior
                    </Button>
                    <span>
                      {drillPage} / {totalDrillPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDrillPage((p) => Math.min(totalDrillPages, p + 1))}
                      disabled={drillPage >= totalDrillPages}
                      className="h-7 text-xs"
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DIÁLOGO DE CONFIRMAÇÃO E EXECUÇÃO DA LIMPEZA DE CARGA CORROMPIDA (EXCLUSIVO ADMIN) */}
      <Dialog
        open={cleanupModalOpen}
        onOpenChange={(open) => {
          if (!isCleaning) {
            setCleanupModalOpen(open)
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-6">
          <DialogHeader className="border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 text-rose-700">
              <Trash2 className="h-5 w-5" />
              <DialogTitle className="text-lg font-bold text-slate-900">
                Limpeza de Carga Corrompida (22/10/2026)
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Remoção dos lançamentos com valor indevido (R$ 2026,09) gravados na competência de
              setembro/2026. A carga legítima de agosto/2026 (22:17–22:21) não é afetada.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 flex-1 overflow-y-auto py-2">
            {/* Estado de Sucesso */}
            {cleanupSuccessSummary ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <div className="flex items-center gap-2.5 text-emerald-900 font-bold text-sm">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <span>{cleanupSuccessSummary}</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Um registro de auditoria foi gravado automaticamente no Histórico de Importações
                  (tipo: Mensalidades, arquivo: &quot;LIMPEZA — carga corrompida 22/10/2026&quot;).
                </p>
                <div className="pt-2">
                  <Button
                    type="button"
                    onClick={() => setCleanupModalOpen(false)}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs h-9 font-semibold"
                  >
                    Fechar e Atualizar
                  </Button>
                </div>
              </div>
            ) : isCleaning ? (
              /* Estado de Execução em Progresso */
              <div className="space-y-4 py-4">
                <div className="rounded-lg bg-slate-50 p-4 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 animate-spin text-rose-600" />
                      <span>{cleanupProgress?.statusText || 'Excluindo registros...'}</span>
                    </span>
                    <span className="font-bold text-rose-700">
                      {cleanupProgress?.percent ?? 0}%
                    </span>
                  </div>

                  {/* Barra de Progresso */}
                  <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-rose-600 transition-all duration-200"
                      style={{ width: `${cleanupProgress?.percent ?? 0}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      Removidos: <strong>{cleanupProgress?.deletedCount ?? 0}</strong> de{' '}
                      <strong>{cleanupProgress?.totalCount ?? 0}</strong>
                    </span>
                    {cleanupProgress && cleanupProgress.failedCount > 0 && (
                      <span className="text-rose-600 font-semibold">
                        Falhas: {cleanupProgress.failedCount}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCancelRunningCleanup}
                    className="text-xs border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    Cancelar Limpeza
                  </Button>
                </div>
              </div>
            ) : loadingPreview ? (
              /* Carregando prévia */
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-500 text-xs">
                <RefreshCw className="h-6 w-6 animate-spin text-rose-600" />
                <span>Consultando lançamentos corrompidos no banco de dados...</span>
              </div>
            ) : previewTotalCount === 0 ? (
              /* Nenhum registro corrompido encontrado */
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 text-center space-y-2">
                <div className="flex justify-center">
                  <div className="rounded-full bg-emerald-100 p-2 text-emerald-600">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                </div>
                <h4 className="text-sm font-bold text-emerald-950">
                  Nenhum lançamento com valor 2026,09 encontrado — nada a limpar
                </h4>
                <p className="text-xs text-emerald-800/90 max-w-md mx-auto">
                  A base de dados não contém pagamentos com valor R$ 2026,09 na competência de
                  setembro/2026 dentro da janela de 22/10/2026. A base já está limpa.
                </p>
                <div className="pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCleanupModalOpen(false)}
                    className="h-8 text-xs font-semibold"
                  >
                    Fechar
                  </Button>
                </div>
              </div>
            ) : (
              /* Prévia dos registros encontrados e diálogo de confirmação */
              <div className="space-y-3">
                {/* Alerta de confirmação */}
                <div className="rounded-lg border-2 border-rose-300 bg-rose-50/80 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-rose-900 font-bold text-xs sm:text-sm">
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                    <span>Atenção: Ação Irreversível de Exclusão</span>
                  </div>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    Isto removerá <strong>{previewTotalCount?.toLocaleString('pt-BR')}</strong>{' '}
                    lançamentos da carga de 22/10/2026 com valor inválido (
                    <strong>R$ 2026,09</strong>). Esta ação não pode ser desfeita.
                  </p>
                </div>

                {/* Filtro de Segurança Exibido com Clareza */}
                <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 font-mono space-y-1">
                  <div className="font-semibold text-slate-700 font-sans text-xs">
                    Filtro estrito de segurança aplicado:
                  </div>
                  <div className="bg-white p-1.5 rounded border border-slate-200 text-slate-800">
                    valor = 2026.09 AND mes_referencia = &apos;2026-09-01&apos; AND created &gt;=
                    &apos;2026-10-22 22:24:00&apos; AND created &lt;= &apos;2026-10-23
                    00:00:00&apos;
                  </div>
                </div>

                {/* Prévia dos Primeiros Registros */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="font-semibold">
                      Prévia dos primeiros {previewSamples.length} registros (de{' '}
                      {previewTotalCount?.toLocaleString('pt-BR')}):
                    </span>
                    <span className="text-[11px] text-slate-400">Ordem cronológica</span>
                  </div>

                  <div className="rounded-lg border border-slate-200 overflow-hidden max-h-56 overflow-y-auto">
                    <Table>
                      <TableHeader className="bg-slate-50 sticky top-0">
                        <TableRow>
                          <TableHead className="text-[11px] py-1.5 font-semibold text-slate-700">
                            Nome
                          </TableHead>
                          <TableHead className="text-[11px] py-1.5 font-semibold text-slate-700">
                            CPF
                          </TableHead>
                          <TableHead className="text-[11px] py-1.5 text-right font-semibold text-rose-700">
                            Valor
                          </TableHead>
                          <TableHead className="text-[11px] py-1.5 font-semibold text-slate-700">
                            Competência
                          </TableHead>
                          <TableHead className="text-[11px] py-1.5 font-semibold text-slate-700">
                            Status
                          </TableHead>
                          <TableHead className="text-[11px] py-1.5 font-semibold text-slate-700">
                            Criação
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {previewSamples.map((p) => (
                          <TableRow key={p.id} className="text-[11px] hover:bg-slate-50/50">
                            <TableCell className="font-medium text-slate-800 py-1.5 max-w-[150px] truncate">
                              {p.nome || '-'}
                            </TableCell>
                            <TableCell className="font-mono text-slate-600 py-1.5 whitespace-nowrap">
                              {p.cpf ? formatCpf(p.cpf) : '-'}
                            </TableCell>
                            <TableCell className="font-mono font-bold text-rose-700 py-1.5 text-right whitespace-nowrap">
                              R$ {Number(p.valor).toFixed(2)}
                            </TableCell>
                            <TableCell className="py-1.5 whitespace-nowrap text-slate-600">
                              {formatCompetenciaExtenso(p.mes_referencia)}
                            </TableCell>
                            <TableCell className="py-1.5 whitespace-nowrap">
                              <Badge
                                variant="outline"
                                className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] px-1.5 py-0"
                              >
                                {p.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-[10px] text-slate-500 py-1.5 whitespace-nowrap">
                              {new Date(p.created).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Rodapé com botões de ação */}
          {!cleanupSuccessSummary &&
            !isCleaning &&
            previewTotalCount !== null &&
            previewTotalCount > 0 && (
              <DialogFooter className="border-t border-slate-100 pt-3 gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCleanupModalOpen(false)}
                  className="h-9 text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmCleanup}
                  className="h-9 text-xs font-semibold gap-1.5 bg-rose-700 hover:bg-rose-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    Confirmar e Excluir {previewTotalCount.toLocaleString('pt-BR')} Lançamento(s)
                  </span>
                </Button>
              </DialogFooter>
            )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

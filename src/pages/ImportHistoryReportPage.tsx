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
import {
  getImportLogs,
  getAllImportLogsForExport,
  getImportTipoLabel,
  ImportLogRecord,
  ImportLogTipo,
  ImportLogDetailItem,
} from '@/services/importLogs'
import { cn } from '@/lib/utils'

export default function ImportHistoryReportPage() {
  const { toast } = useToast()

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
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportDrillCsv}
                  className="h-8 text-xs text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Exportar CSV da Lista</span>
                </Button>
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
    </div>
  )
}

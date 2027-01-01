import React, { useState, useEffect, useMemo } from 'react'
import {
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Search,
  RefreshCw,
  ChevronRight,
  ArrowUpDown,
  Download,
  Calendar,
  User,
  CreditCard,
  FileSpreadsheet,
  AlertCircle,
  HelpCircle,
  Layers,
  ArrowLeft,
  Filter,
} from 'lucide-react'
import {
  formatCompetenciaExtenso,
  formatCompetenciaNumeric,
  formatCompetenciaAbrev,
} from '@/lib/competencia'
import { formatCpf } from '@/lib/cpf'
import { exportXlsx } from '@/lib/exportXlsx'
import { cn } from '@/lib/utils'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  getCargaMensalidadesReport,
  getCompetenciaPaymentsDetail,
  CompetenciaReportItem,
  CompetenciaDetailPayment,
} from '@/services/reports'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { ExecutarBoletosAsaasButton } from '@/components/finance/ExecutarBoletosAsaasButton'

export default function CargaMensalidadesReportPage() {
  const { toast } = useToast()
  const { perfil } = useAuth()
  const isAdmin = perfil === 'admin'

  const [loading, setLoading] = useState(true)
  const [reportItems, setReportItems] = useState<CompetenciaReportItem[]>([])
  const [selectedCompetencia, setSelectedCompetencia] = useState<CompetenciaReportItem | null>(null)

  // Drill-down states
  const [drillModalOpen, setDrillModalOpen] = useState(false)
  const [drillLoading, setDrillLoading] = useState(false)
  const [drillPayments, setDrillPayments] = useState<CompetenciaDetailPayment[]>([])
  const [drillSearch, setDrillSearch] = useState('')
  const [drillStatusFilter, setDrillStatusFilter] = useState<
    'todos' | 'pago' | 'pendente' | 'atrasado'
  >('todos')
  const [drillOrigemFilter, setDrillOrigemFilter] = useState<string>('todas')
  const [drillPage, setDrillPage] = useState(1)
  const drillPageSize = 15

  // Paginação da tabela principal
  const [mainPage, setMainPage] = useState(1)
  const mainPageSize = 10

  const loadData = async () => {
    try {
      setLoading(true)
      const data = await getCargaMensalidadesReport()
      setReportItems(data)
    } catch (err) {
      console.error('[CargaMensalidades] Erro ao carregar relatório:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar relatório',
        description: 'Não foi possível carregar o resumo de cargas de mensalidades.',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Indicadores consolidados para o cabeçalho
  const currentItem = useMemo(() => {
    return reportItems.find((item) => item.isCorrente) || null
  }, [reportItems])

  const prevItem = useMemo(() => {
    return reportItems.find((item) => item.isAnterior) || null
  }, [reportItems])

  const alertItems = useMemo(() => {
    return reportItems.filter((i) => i.alertSemCarga)
  }, [reportItems])

  // Abrir Drill-down de uma competência
  const handleOpenDrillDown = async (item: CompetenciaReportItem) => {
    setSelectedCompetencia(item)
    setDrillModalOpen(true)
    setDrillSearch('')
    setDrillStatusFilter('todos')
    setDrillOrigemFilter('todas')
    setDrillPage(1)

    try {
      setDrillLoading(true)
      const details = await getCompetenciaPaymentsDetail(item.key)
      setDrillPayments(details)
    } catch (err) {
      console.error('[CargaMensalidades] Erro ao carregar detalhes da competência:', err)
      toast({
        variant: 'destructive',
        title: 'Falha no detalhamento',
        description: 'Não foi possível carregar a lista de mensalidades da competência.',
      })
    } finally {
      setDrillLoading(false)
    }
  }

  // Filtragem da lista do Drill-down
  const filteredDrillPayments = useMemo(() => {
    return drillPayments.filter((p) => {
      if (drillStatusFilter !== 'todos' && p.status !== drillStatusFilter) {
        return false
      }
      if (drillOrigemFilter === 'importados' && !p.isImportado) {
        return false
      }
      if (drillOrigemFilter === 'sem_carga' && p.isImportado) {
        return false
      }

      if (drillSearch.trim()) {
        const q = drillSearch.toLowerCase().trim()
        const matchNome = p.nome.toLowerCase().includes(q)
        const matchCpf = p.cpf.replace(/\D/g, '').includes(q.replace(/\D/g, ''))
        const matchOrigem = p.origemLabel.toLowerCase().includes(q)
        const matchForma = p.formaCobrancaLabel.toLowerCase().includes(q)
        const matchObs = (p.observacao || '').toLowerCase().includes(q)
        return matchNome || matchCpf || matchOrigem || matchForma || matchObs
      }

      return true
    })
  }, [drillPayments, drillStatusFilter, drillOrigemFilter, drillSearch])

  // Paginação do drill-down
  const totalDrillPages = Math.ceil(filteredDrillPayments.length / drillPageSize) || 1
  const paginatedDrillPayments = useMemo(() => {
    const start = (drillPage - 1) * drillPageSize
    return filteredDrillPayments.slice(start, start + drillPageSize)
  }, [filteredDrillPayments, drillPage, drillPageSize])

  // Paginação da tabela principal
  const totalMainPages = Math.ceil(reportItems.length / mainPageSize) || 1
  const paginatedReportItems = useMemo(() => {
    const start = (mainPage - 1) * mainPageSize
    return reportItems.slice(start, start + mainPageSize)
  }, [reportItems, mainPage, mainPageSize])

  // Exportar resumo CSV
  const handleExportCsv = () => {
    if (reportItems.length === 0) return

    const headers = [
      'Competência',
      'Mês_Extenso',
      'Status_Carga',
      'Data_Ultima_Carga',
      'Operador',
      'Origens',
      'Total_Lancamentos',
      'Total_Pagos',
      'Total_Pendentes',
      'Valor_Pago',
      'Valor_Pendente',
      'Valor_Total',
    ]

    const escapeCol = (v: unknown) => {
      const s = String(v ?? '').replace(/"/g, '""')
      return `"${s}"`
    }

    const rows = reportItems.map((item) => [
      escapeCol(formatCompetenciaNumeric(item.key)),
      escapeCol(formatCompetenciaExtenso(item.key)),
      escapeCol(item.hasCarga ? 'CARGA EFETUADA' : 'SEM CARGA'),
      escapeCol(
        item.dataUltimaCarga ? new Date(item.dataUltimaCarga).toLocaleDateString('pt-BR') : '-',
      ),
      escapeCol(item.operadorUltimaCarga || '-'),
      escapeCol(item.origensEncontradas.join(', ') || '-'),
      escapeCol(item.totalLancamentos),
      escapeCol(item.totalPagos),
      escapeCol(item.totalPendentes),
      escapeCol(item.valorTotalPago.toFixed(2)),
      escapeCol(item.valorTotalPendente.toFixed(2)),
      escapeCol(item.valorTotalGeral.toFixed(2)),
    ])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `relatorio_carga_mensalidades_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  // Exportar resumo XLSX (mesmos dados/recortes do CSV)
  const handleExportXlsx = () => {
    if (reportItems.length === 0) return
    exportXlsx(`relatorio_carga_mensalidades_${new Date().toISOString().slice(0, 10)}`, {
      name: 'Resumo',
      columns: [
        'Competência',
        'Mês_Extenso',
        'Status_Carga',
        'Data_Ultima_Carga',
        'Operador',
        'Origens',
        'Total_Lancamentos',
        'Total_Pagos',
        'Total_Pendentes',
        'Valor_Pago',
        'Valor_Pendente',
        'Valor_Total',
      ],
      rows: reportItems.map((item) => ({
        Competência: formatCompetenciaNumeric(item.key),
        Mês_Extenso: formatCompetenciaExtenso(item.key),
        Status_Carga: item.hasCarga ? 'CARGA EFETUADA' : 'SEM CARGA',
        Data_Ultima_Carga: item.dataUltimaCarga
          ? new Date(item.dataUltimaCarga).toLocaleDateString('pt-BR')
          : '-',
        Operador: item.operadorUltimaCarga || '-',
        Origens: item.origensEncontradas.join(', ') || '-',
        Total_Lancamentos: item.totalLancamentos,
        Total_Pagos: item.totalPagos,
        Total_Pendentes: item.totalPendentes,
        Valor_Pago: item.valorTotalPago.toFixed(2),
        Valor_Pendente: item.valorTotalPendente.toFixed(2),
        Valor_Total: item.valorTotalGeral.toFixed(2),
      })),
    })
  }

  // Exportar detalhe de competência CSV
  const handleExportDetailCsv = () => {
    if (!selectedCompetencia || filteredDrillPayments.length === 0) return

    const headers = [
      'Competência',
      'Nome_Associado',
      'CPF',
      'Controle',
      'Status',
      'Forma_Cobranca',
      'Origem_CODIGO',
      'Carga_Arquivo',
      'Valor',
      'Data_Pagamento',
      'Operador',
      'Observacao',
    ]

    const escapeCol = (v: unknown) => {
      const s = String(v ?? '').replace(/"/g, '""')
      return `"${s}"`
    }

    const rows = filteredDrillPayments.map((p) => [
      escapeCol(formatCompetenciaNumeric(selectedCompetencia.key)),
      escapeCol(p.nome),
      escapeCol(p.cpf),
      escapeCol(p.controle ?? ''),
      escapeCol(p.status.toUpperCase()),
      escapeCol(p.formaCobrancaLabel),
      escapeCol(p.origemLabel),
      escapeCol(p.isImportado ? 'SIM' : 'NÃO'),
      escapeCol(p.valor.toFixed(2)),
      escapeCol(p.dataPagamento ? new Date(p.dataPagamento).toLocaleDateString('pt-BR') : '-'),
      escapeCol(p.operador || '-'),
      escapeCol(p.observacao || '-'),
    ])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `detalhe_mensalidades_${selectedCompetencia.key}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  // Exportar detalhe de competência XLSX (mesmos dados/recortes do CSV)
  const handleExportDetailXlsx = () => {
    if (!selectedCompetencia || filteredDrillPayments.length === 0) return
    exportXlsx(
      `detalhe_mensalidades_${selectedCompetencia.key}_${new Date().toISOString().slice(0, 10)}`,
      {
        name: 'Detalhe',
        columns: [
          'Competência',
          'Nome_Associado',
          'CPF',
          'Controle',
          'Status',
          'Forma_Cobranca',
          'Origem_CODIGO',
          'Carga_Arquivo',
          'Valor',
          'Data_Pagamento',
          'Operador',
          'Observacao',
        ],
        rows: filteredDrillPayments.map((p) => ({
          Competência: formatCompetenciaNumeric(selectedCompetencia.key),
          Nome_Associado: p.nome,
          CPF: p.cpf,
          Controle: p.controle ?? '',
          Status: p.status.toUpperCase(),
          Forma_Cobranca: p.formaCobrancaLabel,
          Origem_CODIGO: p.origemLabel,
          Carga_Arquivo: p.isImportado ? 'SIM' : 'NÃO',
          Valor: p.valor.toFixed(2),
          Data_Pagamento: p.dataPagamento
            ? new Date(p.dataPagamento).toLocaleDateString('pt-BR')
            : '-',
          Operador: p.operador || '-',
          Observacao: p.observacao || '-',
        })),
      },
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#0F3A4D]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0F3A4D]">
              <BarChart3 className="h-3.5 w-3.5 text-[#0F3A4D]" />
              Relatórios da Diretoria
            </span>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-medium text-slate-500">
              Controle de Cargas & Retaguarda
            </span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] mt-1 flex items-center gap-2">
            Carga de Mensalidades
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Acompanhamento mensal da importação dos arquivos de pagamento bancário, holerite e
            débito por competência.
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
            onClick={handleExportCsv}
            disabled={loading || reportItems.length === 0}
            className="h-9 text-xs font-medium bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>Exportar Resumo CSV</span>
          </Button>

          {isAdmin && <ExecutarBoletosAsaasButton onCompleted={loadData} />}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={loading || reportItems.length === 0}
            className="h-9 text-xs font-medium bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>Exportar Resumo XLS</span>
          </Button>
        </div>
      </div>

      {/* Alerta em Destaque Visual para a Diretoria (se mês corrente ou anterior estiverem sem carga) */}
      {alertItems.length > 0 && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50/90 p-4 sm:p-5 shadow-sm transition-all animate-fade-in">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white shadow-sm">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-amber-950">
                  Atenção da Diretoria: Competência(s) Recente(s) Sem Carga de Pagamentos
                </h3>
                <Badge
                  variant="outline"
                  className="bg-amber-100 text-amber-900 border-amber-400 font-semibold text-[11px]"
                >
                  Alerta Administrativo
                </Badge>
              </div>
              <p className="text-xs sm:text-sm text-amber-900/90 leading-relaxed">
                As competências abaixo ainda não receberam a importação de arquivo mensal de
                pagamentos (holerite, débito ou sede). Os associados constam apenas com a geração
                inicial em aberto:
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                {alertItems.map((alert) => (
                  <button
                    key={alert.key}
                    type="button"
                    onClick={() => handleOpenDrillDown(alert)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100/60 shadow-xs transition-colors"
                  >
                    <Calendar className="h-3.5 w-3.5 text-amber-600" />
                    <span>{formatCompetenciaExtenso(alert.key)}</span>
                    <span className="text-[10px] text-amber-700 font-normal">
                      ({alert.isCorrente ? 'Mês Corrente' : 'Mês Anterior'})
                    </span>
                    <span className="inline-block h-2 w-2 rounded-full bg-amber-500 ml-1" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mini-Cards com Indicadores Consolidados */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Status Mês Corrente */}
        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Competência Corrente
              </span>
              <Calendar className="h-4 w-4 text-teal-700" />
            </div>
            <CardTitle className="text-lg font-bold text-[#0F3A4D] mt-1">
              {currentItem ? formatCompetenciaExtenso(currentItem.key) : '-'}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            {currentItem ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  {currentItem.hasCarga ? (
                    <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 font-semibold gap-1 text-[11px]">
                      <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Carga Efetuada
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-300 font-semibold gap-1 text-[11px]">
                      <AlertCircle className="h-3 w-3 text-amber-600" /> Sem Carga de Arquivo
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {currentItem.hasCarga
                    ? `Última carga: ${currentItem.dataUltimaCarga ? new Date(currentItem.dataUltimaCarga).toLocaleDateString('pt-BR') : 'Sim'}`
                    : 'Geração automática em lote aguardando arquivo'}
                </p>
              </div>
            ) : (
              <span className="text-xs text-slate-400">Nenhum dado</span>
            )}
          </CardContent>
        </Card>

        {/* Card 2: Lançamentos da Corrente */}
        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Lançamentos Correntes
              </span>
              <Layers className="h-4 w-4 text-blue-700" />
            </div>
            <CardTitle className="text-2xl font-bold text-[#0F3A4D] mt-1">
              {currentItem ? currentItem.totalLancamentos.toLocaleString('pt-BR') : '0'}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 text-xs text-slate-500">
            {currentItem ? (
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                <span className="text-emerald-700 font-medium">
                  {currentItem.totalPagos} pagos (
                  {((currentItem.totalPagos / (currentItem.totalLancamentos || 1)) * 100).toFixed(
                    0,
                  )}
                  %)
                </span>
                <span className="text-amber-700 font-medium">
                  {currentItem.totalPendentes} pendentes
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Card 3: Arrecadação Corrente (Pago vs Pendente) */}
        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Arrecadação Corrente
              </span>
              <CreditCard className="h-4 w-4 text-emerald-700" />
            </div>
            <CardTitle className="text-2xl font-bold text-[#2E9E6B] mt-1">
              R${' '}
              {currentItem
                ? currentItem.valorTotalPago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
                : '0,00'}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 text-xs text-slate-500">
            {currentItem ? (
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                <span className="text-slate-500">Pendente no mês:</span>
                <span className="font-semibold text-amber-700">
                  R${' '}
                  {currentItem.valorTotalPendente.toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Card 4: Competência Anterior */}
        <Card className="border-slate-200 shadow-xs bg-white">
          <CardHeader className="p-4 pb-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-600">
                Mês Anterior ({prevItem ? formatCompetenciaAbrev(prevItem.key) : '-'})
              </span>
              <Clock className="h-4 w-4 text-slate-600" />
            </div>
            <CardTitle className="text-lg font-bold text-[#0F3A4D] mt-1">
              {prevItem ? (
                prevItem.hasCarga ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 text-base">
                    <CheckCircle2 className="h-4 w-4" /> Carga Realizada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 text-base">
                    <AlertTriangle className="h-4 w-4" /> Sem Carga
                  </span>
                )
              ) : (
                '-'
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 text-xs text-slate-500">
            {prevItem ? (
              <div className="space-y-0.5 text-[11px]">
                <div className="flex justify-between">
                  <span>Total Baixado:</span>
                  <strong className="text-slate-700">
                    R${' '}
                    {prevItem.valorTotalPago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
                {prevItem.operadorUltimaCarga && (
                  <div className="truncate text-slate-400">
                    Operador: {prevItem.operadorUltimaCarga}
                  </div>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Tabela Principal: Lista das Competências em Ordem Decrescente */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#0F3A4D]" />
            <h3 className="font-bold text-sm text-[#0F3A4D]">
              Histórico de Competências e Status de Carga
            </h3>
            <span className="text-xs text-slate-400 font-normal">
              ({reportItems.length} competências registradas)
            </span>
          </div>

          <div className="text-xs text-slate-500">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1.5" />
            Com Carga &bull;
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400 ml-2 mr-1.5" />
            Sem Carga (Aguardando importação)
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/80 text-slate-700 font-semibold border-b border-slate-200">
                <th className="px-4 py-3">Competência</th>
                <th className="px-3 py-3">Status da Carga</th>
                <th className="px-3 py-3">Data Última Carga</th>
                <th className="px-3 py-3">Operador / Origem</th>
                <th className="px-3 py-3 text-center">Lançamentos</th>
                <th className="px-3 py-3 text-center">Pagos / Pendentes</th>
                <th className="px-3 py-3 text-right">Total Pago</th>
                <th className="px-3 py-3 text-right">Total Pendente</th>
                <th className="px-4 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                    <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#0F3A4D]" />
                    Carregando dados das competências...
                  </td>
                </tr>
              ) : reportItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    Nenhuma competência encontrada no sistema.
                  </td>
                </tr>
              ) : (
                paginatedReportItems.map((item) => {
                  const isAlert = item.alertSemCarga

                  return (
                    <tr
                      key={item.key}
                      onClick={() => handleOpenDrillDown(item)}
                      className={cn(
                        'cursor-pointer transition-colors duration-150 group hover:bg-teal-50/40',
                        isAlert &&
                          'bg-amber-50/50 hover:bg-amber-100/50 border-l-4 border-l-amber-500',
                        item.isCorrente &&
                          !isAlert &&
                          'bg-teal-50/30 border-l-4 border-l-[#2E9E6B]',
                      )}
                      title="Clique para abrir o detalhamento completo dos associados nesta competência"
                    >
                      {/* Competência formatada com helpers seguros de competencia.ts */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div>
                            <span className="font-bold text-sm text-[#0F3A4D] group-hover:text-teal-800 transition-colors">
                              {formatCompetenciaExtenso(item.key)}
                            </span>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                              <span>Ref: {formatCompetenciaNumeric(item.key)}</span>
                              {item.isCorrente && (
                                <Badge className="bg-teal-100 text-teal-800 hover:bg-teal-100 text-[10px] px-1.5 py-0 border-teal-300 font-semibold">
                                  Corrente
                                </Badge>
                              )}
                              {item.isAnterior && (
                                <Badge
                                  variant="outline"
                                  className="text-slate-600 text-[10px] px-1.5 py-0"
                                >
                                  Anterior
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Indicador de Carga */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {item.hasCarga ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold bg-[#E6F7EF] text-[#2E9E6B] border border-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#2E9E6B]" />
                            Carga Realizada
                          </span>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border',
                              isAlert
                                ? 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                                : 'bg-slate-100 text-slate-600 border-slate-200',
                            )}
                          >
                            {isAlert ? (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            Sem Carga
                          </span>
                        )}
                      </td>

                      {/* Data da Última Carga */}
                      <td className="px-3 py-3 whitespace-nowrap text-slate-600 font-mono text-[11px]">
                        {item.dataUltimaCarga ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-800">
                              {new Date(item.dataUltimaCarga).toLocaleDateString('pt-BR')}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {new Date(item.dataUltimaCarga).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Operador / Origem */}
                      <td className="px-3 py-3 max-w-[200px]">
                        <div
                          className="truncate font-medium text-slate-800"
                          title={item.operadorUltimaCarga || 'Não registrado'}
                        >
                          {item.operadorUltimaCarga ? (
                            <span className="flex items-center gap-1 text-slate-700">
                              <User className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="truncate">{item.operadorUltimaCarga}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">Sem operador</span>
                          )}
                        </div>
                        {item.origensEncontradas.length > 0 && (
                          <div
                            className="text-[10px] text-slate-500 truncate"
                            title={item.origensEncontradas.join(', ')}
                          >
                            {item.origensEncontradas.slice(0, 2).join(', ')}
                            {item.origensEncontradas.length > 2 &&
                              ` (+${item.origensEncontradas.length - 2})`}
                          </div>
                        )}
                      </td>

                      {/* Total Lançamentos */}
                      <td className="px-3 py-3 text-center whitespace-nowrap font-mono font-semibold text-slate-800">
                        {item.totalLancamentos}
                      </td>

                      {/* Pagos / Pendentes */}
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                          <span className="text-emerald-700 font-semibold" title="Total Pagos">
                            {item.totalPagos}
                          </span>
                          <span className="text-slate-300">/</span>
                          <span
                            className={cn(
                              'font-semibold',
                              item.totalPendentes > 0 ? 'text-amber-700' : 'text-slate-400',
                            )}
                            title="Total Pendentes"
                          >
                            {item.totalPendentes}
                          </span>
                        </div>
                      </td>

                      {/* Valor Total Pago */}
                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-bold text-emerald-700">
                        R${' '}
                        {item.valorTotalPago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>

                      {/* Valor Total Pendente */}
                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-medium text-amber-700">
                        R${' '}
                        {item.valorTotalPendente.toLocaleString('pt-BR', {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      {/* Botão Drill-down */}
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleOpenDrillDown(item)}
                          className="h-8 text-xs font-semibold text-[#0F3A4D] hover:bg-[#0F3A4D] hover:text-white transition-all gap-1 shadow-xs"
                        >
                          <span>Ver Detalhes</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação da Tabela Principal */}
        {totalMainPages > 1 && (
          <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 bg-slate-50/50">
            <span>
              Página {mainPage} de {totalMainPages} &bull; Total de {reportItems.length}{' '}
              competências
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMainPage((p) => Math.max(1, p - 1))}
                disabled={mainPage === 1}
                className="h-8 px-2.5 text-xs"
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMainPage((p) => Math.min(totalMainPages, p + 1))}
                disabled={mainPage === totalMainPages}
                className="h-8 px-2.5 text-xs"
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL DE DRILL-DOWN: DETALHE DAS MENSALIDADES DA COMPETÊNCIA */}
      <Dialog open={drillModalOpen} onOpenChange={setDrillModalOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
          {/* Header do Drill-down */}
          <DialogHeader className="p-5 border-b border-slate-200 bg-slate-50/80">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className="bg-[#0F3A4D] text-white border-none font-semibold text-xs"
                  >
                    Drill-down de Competência
                  </Badge>
                  {selectedCompetencia?.hasCarga ? (
                    <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold gap-1 text-xs">
                      <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Carga Efetuada
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-900 border border-amber-300 font-semibold gap-1 text-xs">
                      <AlertTriangle className="h-3 w-3 text-amber-600" /> Sem Carga de Arquivo
                    </Badge>
                  )}
                </div>
                <DialogTitle className="text-xl font-bold text-[#0F3A4D] mt-1.5 flex items-center gap-2">
                  <span>
                    {selectedCompetencia ? formatCompetenciaExtenso(selectedCompetencia.key) : ''}
                  </span>
                  <span className="text-sm font-mono font-normal text-slate-500">
                    ({selectedCompetencia ? formatCompetenciaNumeric(selectedCompetencia.key) : ''})
                  </span>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  Lista de todas as mensalidades da competência com origem bancária (CODIGO), data
                  de pagamento e operador.
                </DialogDescription>
              </div>

              {/* Botão Exportar CSV do detalhe */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportDetailCsv}
                disabled={filteredDrillPayments.length === 0}
                className="h-8 text-xs font-semibold bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>Exportar CSV do Mês</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportDetailXlsx}
                disabled={filteredDrillPayments.length === 0}
                className="h-8 text-xs font-semibold bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50 gap-1.5 shadow-xs"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>Exportar XLS do Mês</span>
              </Button>
            </div>

            {/* Resumo Rápido da Competência no Topo do Modal */}
            {selectedCompetencia && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 mt-3 border-t border-slate-200/80 text-xs">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">
                    Total Lançamentos
                  </span>
                  <span className="text-base font-bold text-slate-900 font-mono">
                    {selectedCompetencia.totalLancamentos}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">
                    Total Pago
                  </span>
                  <span className="text-base font-bold text-emerald-700 font-mono">
                    R${' '}
                    {selectedCompetencia.valorTotalPago.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">
                    Total Pendente
                  </span>
                  <span className="text-base font-bold text-amber-700 font-mono">
                    R${' '}
                    {selectedCompetencia.valorTotalPendente.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">
                    Último Operador
                  </span>
                  <span
                    className="text-xs font-semibold text-slate-800 truncate block mt-0.5"
                    title={selectedCompetencia.operadorUltimaCarga || '-'}
                  >
                    {selectedCompetencia.operadorUltimaCarga || 'Não registrado'}
                  </span>
                </div>
              </div>
            )}
          </DialogHeader>

          {/* Filtros e Barra de Pesquisa do Drill-down */}
          <div className="p-4 border-b border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                type="text"
                placeholder="Pesquisar por nome do associado, CPF ou origem..."
                value={drillSearch}
                onChange={(e) => {
                  setDrillSearch(e.target.value)
                  setDrillPage(1)
                }}
                className="pl-9 h-9 text-xs bg-slate-50 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={drillStatusFilter}
                onValueChange={(val: any) => {
                  setDrillStatusFilter(val)
                  setDrillPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-36 text-xs bg-slate-50">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os Status</SelectItem>
                  <SelectItem value="pago">Somente Pagos</SelectItem>
                  <SelectItem value="pendente">Pendentes</SelectItem>
                  <SelectItem value="atrasado">Atrasados</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={drillOrigemFilter}
                onValueChange={(val) => {
                  setDrillOrigemFilter(val)
                  setDrillPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-40 text-xs bg-slate-50">
                  <SelectValue placeholder="Origem Carga" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as Origens</SelectItem>
                  <SelectItem value="importados">Apenas Carga/Arquivo</SelectItem>
                  <SelectItem value="sem_carga">Sem Carga (Lote/Outro)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Tabela de Mensalidades do Drill-down */}
          <div className="flex-1 overflow-y-auto p-0 min-h-[300px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 text-slate-700 font-semibold border-b z-10 shadow-xs">
                <tr>
                  <th className="px-4 py-2.5">Associado</th>
                  <th className="px-3 py-2.5">CPF</th>
                  <th className="px-3 py-2.5">Valor</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Forma Cobrança</th>
                  <th className="px-3 py-2.5">Origem / CODIGO</th>
                  <th className="px-3 py-2.5">Data Pagamento</th>
                  <th className="px-4 py-2.5">Observação / Operador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {drillLoading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                      <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#0F3A4D]" />
                      Carregando mensalidades da competência...
                    </td>
                  </tr>
                ) : filteredDrillPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      Nenhuma mensalidade encontrada para os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  paginatedDrillPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900">{p.nome}</span>
                          {p.isExcluido && (
                            <Badge
                              variant="outline"
                              className="bg-rose-50 text-rose-700 border-rose-300 font-bold text-[10px] px-1.5 py-0 shadow-2xs"
                            >
                              Excluído
                            </Badge>
                          )}
                        </div>
                        {p.controle && !p.isExcluido && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            Controle #{p.controle}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {p.cpf ? formatCpf(p.cpf) : '-'}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold text-slate-800 whitespace-nowrap">
                        R$ {p.valor.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {p.status === 'pago' ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Pago
                          </span>
                        ) : p.status === 'atrasado' ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-red-100 text-red-800">
                            <XCircle className="h-3 w-3 text-red-600" /> Atrasado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-800">
                            <Clock className="h-3 w-3 text-amber-600" /> Pendente
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                        {p.formaCobrancaLabel}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'inline-block px-2 py-0.5 rounded text-[11px] font-medium font-mono',
                              p.isImportado
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200',
                            )}
                          >
                            {p.origemLabel}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {p.dataPagamento
                          ? new Date(p.dataPagamento).toLocaleDateString('pt-BR')
                          : '-'}
                      </td>
                      <td className="px-4 py-2.5 max-w-[240px]">
                        <div
                          className="truncate text-[11px] text-slate-600"
                          title={p.observacao || ''}
                        >
                          {p.observacao || '-'}
                        </div>
                        {p.operador && (
                          <div className="text-[10px] text-slate-400 truncate">
                            Operador: {p.operador}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Footer do Drill-down com Paginação */}
          <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
            <span>
              Mostrando {filteredDrillPayments.length} mensalidades &bull; Página {drillPage} de{' '}
              {totalDrillPages}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDrillPage((p) => Math.max(1, p - 1))}
                disabled={drillPage === 1}
                className="h-8 px-2.5 text-xs bg-white"
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDrillPage((p) => Math.min(totalDrillPages, p + 1))}
                disabled={drillPage === totalDrillPages}
                className="h-8 px-2.5 text-xs bg-white"
              >
                Próxima
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

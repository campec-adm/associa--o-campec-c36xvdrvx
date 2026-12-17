import { useState, useEffect, useCallback, useTransition } from 'react'
import {
  Download,
  Database,
  RefreshCw,
  FileSpreadsheet,
  AlertTriangle,
  Info,
  CheckCircle2,
  HardDriveDownload,
  Filter,
  Shield,
  Layers,
  Sparkles,
} from 'lucide-react'
import {
  EXPORT_COLLECTIONS,
  ExportCollectionConfig,
  getCollectionCount,
  exportCollectionToCsv,
  exportCollectionRows,
  COMPETENCIA_MESES_OPTIONS,
  getCompetenciaAnosOptions,
} from '@/services/dataExport'
import { exportXlsx, SheetInput } from '@/lib/exportXlsx'
import { getActiveCompetencia as getActiveCompetenciaExport } from '@/services/dataExport'
import { exportBackupJson } from '@/services/backupJson'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { Progress } from '@/components/ui/progress'

// Valor-sentinel do item "Todos" nos selects de competência
// (Radix Select não aceita SelectItem com value vazio)
const COMPETENCIA_ALL = '__all__'

// Anos disponíveis (do ano corrente até 2024)
const COMPETENCIA_ANOS_OPTIONS = getCompetenciaAnosOptions()

interface CollectionState {
  count: number | null
  loadingCount: boolean
  exporting: boolean
  progressLoaded: number
  progressTotal: number
  filters: Record<string, string>
}

export function DataExportPage() {
  const { toast } = useToast()
  const { perfil } = useAuth()
  const [, startTransition] = useTransition()

  // Inicializa estado por coleção
  const [collectionsState, setCollectionsState] = useState<Record<string, CollectionState>>(() => {
    const initial: Record<string, CollectionState> = {}
    for (const col of EXPORT_COLLECTIONS) {
      initial[col.id] = {
        count: null,
        loadingCount: true,
        exporting: false,
        progressLoaded: 0,
        progressTotal: 0,
        filters: {},
      }
    }
    return initial
  })

  const [exportAllInProgress, setExportAllInProgress] = useState(false)
  const [exportAllCurrentIndex, setExportAllCurrentIndex] = useState<number | null>(null)
  const [searchFilter, setSearchFilter] = useState('')

  // v0.0.465 — Exportar backup JSON completo (somente admin)
  const [backupInProgress, setBackupInProgress] = useState(false)
  const [backupProgress, setBackupProgress] = useState<{
    collection: string
    loaded: number
    total: number
  } | null>(null)

  const handleExportBackupJson = async () => {
    setBackupInProgress(true)
    setBackupProgress(null)
    try {
      const result = await exportBackupJson((collection, loaded, total) =>
        setBackupProgress({ collection, loaded, total }),
      )
      toast({
        title: 'Backup exportado',
        description: `${result.fileName} — ${result.totalRecords.toLocaleString('pt-BR')} registros.`,
      })
    } catch (err) {
      console.error('[backup JSON] erro:', err)
      toast({
        title: 'Erro ao exportar backup',
        description:
          'Não foi possível gerar o arquivo JSON. Verifique a conexão e tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBackupInProgress(false)
      setBackupProgress(null)
    }
  }

  // Carrega a contagem de uma coleção específica
  const loadCount = useCallback(
    async (col: ExportCollectionConfig, currentFilters: Record<string, string>) => {
      setCollectionsState((prev) => ({
        ...prev,
        [col.id]: {
          ...prev[col.id],
          loadingCount: true,
        },
      }))

      try {
        const count = await getCollectionCount(col, currentFilters)
        setCollectionsState((prev) => ({
          ...prev,
          [col.id]: {
            ...prev[col.id],
            count,
            loadingCount: false,
          },
        }))
      } catch (err) {
        console.error(`Erro ao contar ${col.id}:`, err)
        setCollectionsState((prev) => ({
          ...prev,
          [col.id]: {
            ...prev[col.id],
            count: 0,
            loadingCount: false,
          },
        }))
      }
    },
    [],
  )

  // Carrega todas as contagens ao montar a tela
  const loadAllCounts = useCallback(() => {
    for (const col of EXPORT_COLLECTIONS) {
      const filters = collectionsState[col.id]?.filters || {}
      loadCount(col, filters)
    }
  }, [collectionsState, loadCount])

  useEffect(() => {
    // Carrega contagens iniciais
    for (const col of EXPORT_COLLECTIONS) {
      loadCount(col, {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Atualiza um filtro de uma coleção e reavalia a contagem
  const handleFilterChange = (colId: string, filterId: string, value: string) => {
    const col = EXPORT_COLLECTIONS.find((c) => c.id === colId)
    if (!col) return

    setCollectionsState((prev) => {
      const current = prev[colId] || {
        count: null,
        loadingCount: false,
        exporting: false,
        progressLoaded: 0,
        progressTotal: 0,
        filters: {},
      }
      const newFilters = { ...current.filters, [filterId]: value }
      if (!value) {
        delete newFilters[filterId]
      }
      return {
        ...prev,
        [colId]: {
          ...current,
          filters: newFilters,
        },
      }
    })

    startTransition(() => {
      const currentFilters = {
        ...(collectionsState[colId]?.filters || {}),
        [filterId]: value,
      }
      if (!value) delete currentFilters[filterId]
      loadCount(col, currentFilters)
    })
  }

  // Atualiza a competência (Mês e Ano) de uma coleção e reavalia a contagem
  const handleCompetenciaChange = (colId: string, part: 'mes' | 'ano', rawValue: string) => {
    const col = EXPORT_COLLECTIONS.find((c) => c.id === colId)
    if (!col) return

    const current = collectionsState[colId]?.filters || {}
    const mes = part === 'mes' ? rawValue : current['__competencia_mes'] || ''
    let ano = part === 'ano' ? rawValue : current['__competencia_ano'] || ''
    // Ao escolher o mês sem ano definido, assume o ano corrente
    if (mes && !ano) ano = String(new Date().getFullYear())

    const nextFilters: Record<string, string> = { ...current }
    if (mes) nextFilters['__competencia_mes'] = mes
    else delete nextFilters['__competencia_mes']
    if (ano) nextFilters['__competencia_ano'] = ano
    else delete nextFilters['__competencia_ano']
    if (mes && ano) nextFilters['__competencia'] = `${ano}-${mes}`
    else delete nextFilters['__competencia']

    setCollectionsState((prev) => ({
      ...prev,
      [colId]: {
        ...(prev[colId] || {
          count: null,
          loadingCount: false,
          exporting: false,
          progressLoaded: 0,
          progressTotal: 0,
          filters: {},
        }),
        filters: nextFilters,
      },
    }))

    startTransition(() => {
      loadCount(col, nextFilters)
    })
  }

  // Limpa filtros de uma coleção
  const handleResetFilters = (col: ExportCollectionConfig) => {
    setCollectionsState((prev) => ({
      ...prev,
      [col.id]: {
        ...prev[col.id],
        filters: {},
      },
    }))
    loadCount(col, {})
  }

  // Exportar uma única coleção
  const handleExportSingle = async (col: ExportCollectionConfig) => {
    const state = collectionsState[col.id]
    if (state?.exporting) return

    setCollectionsState((prev) => ({
      ...prev,
      [col.id]: {
        ...prev[col.id],
        exporting: true,
        progressLoaded: 0,
        progressTotal: prev[col.id]?.count || 0,
      },
    }))

    try {
      const { totalExported, fileName } = await exportCollectionToCsv(
        col,
        state?.filters || {},
        (loaded, total) => {
          setCollectionsState((prev) => ({
            ...prev,
            [col.id]: {
              ...prev[col.id],
              progressLoaded: loaded,
              progressTotal: total,
            },
          }))
        },
      )

      toast({
        title: 'Exportação Concluída com Sucesso',
        description: `Arquivo ${fileName} baixado com ${totalExported.toLocaleString('pt-BR')} registros.`,
      })
    } catch (err: unknown) {
      console.error(`Erro ao exportar ${col.id}:`, err)
      const msg = err instanceof Error ? err.message : 'Falha na comunicação com o banco.'
      toast({
        title: 'Erro na Exportação',
        description: `Não foi possível exportar a coleção ${col.title}: ${msg}`,
        variant: 'destructive',
      })
    } finally {
      setCollectionsState((prev) => ({
        ...prev,
        [col.id]: {
          ...prev[col.id],
          exporting: false,
        },
      }))
    }
  }

  // 0.0.442 — Exportar uma única coleção em XLSX (mesmos dados e filtros do CSV)
  const handleExportSingleXlsx = async (col: ExportCollectionConfig) => {
    const state = collectionsState[col.id]
    if (state?.exporting) return

    setCollectionsState((prev) => ({
      ...prev,
      [col.id]: {
        ...prev[col.id],
        exporting: true,
        progressLoaded: 0,
        progressTotal: prev[col.id]?.count || 0,
      },
    }))

    try {
      const { columns, rows, totalExported } = await exportCollectionRows(
        col,
        state?.filters || {},
        (loaded, total) => {
          setCollectionsState((prev) => ({
            ...prev,
            [col.id]: {
              ...prev[col.id],
              progressLoaded: loaded,
              progressTotal: total,
            },
          }))
        },
      )
      const competencia = getActiveCompetenciaExport(state?.filters || {})
      const dateStr = new Date().toISOString().slice(0, 10)
      const fileName = competencia
        ? `backup_${col.collectionName}_${competencia}`
        : `backup_${col.collectionName}_${dateStr}`
      exportXlsx(fileName, { name: col.title.slice(0, 31), columns, rows })
      toast({
        title: 'Exportação XLS Concluída com Sucesso',
        description: `Arquivo ${fileName}.xlsx baixado com ${totalExported.toLocaleString('pt-BR')} registros.`,
      })
    } catch (err: unknown) {
      console.error(`Erro ao exportar ${col.id} (XLS):`, err)
      const msg = err instanceof Error ? err.message : 'Falha na comunicação com o banco.'
      toast({
        title: 'Erro na Exportação XLS',
        description: `Não foi possível exportar a coleção ${col.title}: ${msg}`,
        variant: 'destructive',
      })
    } finally {
      setCollectionsState((prev) => ({
        ...prev,
        [col.id]: {
          ...prev[col.id],
          exporting: false,
        },
      }))
    }
  }

  // 0.0.442 — Exportar TODAS as coleções em um único XLSX (uma aba por coleção)
  const handleExportAllXlsx = async () => {
    if (exportAllInProgress) return

    const confirmed = window.confirm(
      'Deseja exportar todas as coleções do sistema em um único arquivo XLSX (uma aba por coleção), com os filtros ativos de cada coleção?',
    )
    if (!confirmed) return

    setExportAllInProgress(true)
    let totalRecordsCount = 0

    try {
      const sheets: SheetInput[] = []
      for (let i = 0; i < EXPORT_COLLECTIONS.length; i++) {
        const col = EXPORT_COLLECTIONS[i]
        setExportAllCurrentIndex(i)

        const { columns, rows, totalExported } = await exportCollectionRows(
          col,
          collectionsState[col.id]?.filters || {},
        )
        totalRecordsCount += totalExported
        sheets.push({ name: col.title.slice(0, 31), columns, rows })
      }

      exportXlsx(`backup_completo_${new Date().toISOString().slice(0, 10)}`, sheets)
      toast({
        title: 'Backup XLS Concluído!',
        description: `Arquivo único com ${sheets.length} abas (${totalRecordsCount.toLocaleString('pt-BR')} registros no total).`,
      })
    } catch (err: unknown) {
      console.error('Erro no backup XLSX completo:', err)
      toast({
        title: 'Erro no Backup XLS',
        description: err instanceof Error ? err.message : 'Falha ao gerar o arquivo XLSX.',
        variant: 'destructive',
      })
    } finally {
      setExportAllInProgress(false)
      setExportAllCurrentIndex(null)
    }
  }

  // Exportar todas as coleções em sequência
  const handleExportAll = async () => {
    if (exportAllInProgress) return

    const confirmed = window.confirm(
      'Deseja exportar todas as coleções do sistema em sequência? Isso baixará múltiplos arquivos CSV com a totalidade dos dados cadastrados.',
    )
    if (!confirmed) return

    setExportAllInProgress(true)
    let exportedCollectionsCount = 0
    let totalRecordsCount = 0

    try {
      for (let i = 0; i < EXPORT_COLLECTIONS.length; i++) {
        const col = EXPORT_COLLECTIONS[i]
        setExportAllCurrentIndex(i)

        setCollectionsState((prev) => ({
          ...prev,
          [col.id]: {
            ...prev[col.id],
            exporting: true,
            progressLoaded: 0,
            progressTotal: prev[col.id]?.count || 0,
          },
        }))

        try {
          const { totalExported } = await exportCollectionToCsv(
            col,
            collectionsState[col.id]?.filters || {},
            (loaded, total) => {
              setCollectionsState((prev) => ({
                ...prev,
                [col.id]: {
                  ...prev[col.id],
                  progressLoaded: loaded,
                  progressTotal: total,
                },
              }))
            },
          )
          exportedCollectionsCount++
          totalRecordsCount += totalExported

          // Breve intervalo para evitar concorrência de downloads simultâneos no navegador
          await new Promise((r) => setTimeout(r, 600))
        } catch (innerErr) {
          console.error(`Erro exportando ${col.id} no loop geral:`, innerErr)
        } finally {
          setCollectionsState((prev) => ({
            ...prev,
            [col.id]: {
              ...prev[col.id],
              exporting: false,
            },
          }))
        }
      }

      toast({
        title: 'Backup Completo Concluído!',
        description: `Total de ${exportedCollectionsCount} coleções exportadas (${totalRecordsCount.toLocaleString('pt-BR')} registros no total).`,
      })
    } finally {
      setExportAllInProgress(false)
      setExportAllCurrentIndex(null)
    }
  }

  // Filtragem de busca na lista de coleções
  const filteredCollections = EXPORT_COLLECTIONS.filter((col) => {
    if (!searchFilter.trim()) return true
    const term = searchFilter.toLowerCase()
    return (
      col.title.toLowerCase().includes(term) ||
      col.collectionName.toLowerCase().includes(term) ||
      col.description.toLowerCase().includes(term)
    )
  })

  // Totalizador geral de registros disponíveis
  const totalSystemRecords = Object.values(collectionsState).reduce(
    (acc, curr) => acc + (curr.count || 0),
    0,
  )

  return (
    <div className="space-y-6 pb-12">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Exportação de Dados &amp; Backup
            </h1>
            <Badge
              variant="outline"
              className="border-amber-400 bg-amber-50 text-amber-800 font-semibold text-xs"
            >
              <Shield className="mr-1 h-3 w-3" /> Acesso Administrador
            </Badge>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Extraia tabelas completas em planilhas CSV com formatação brasileira (; e UTF-8 BOM),
            ideal para conferências, relatórios ou cópias de segurança antes de manutenções.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadAllCounts}
            className="text-slate-700 hover:bg-slate-100"
            disabled={exportAllInProgress}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Recarregar Contagens
          </Button>

          <Button
            onClick={handleExportAll}
            disabled={exportAllInProgress}
            className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white shadow-sm"
          >
            {exportAllInProgress ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Exportando{' '}
                {exportAllCurrentIndex !== null
                  ? `(${exportAllCurrentIndex + 1}/${EXPORT_COLLECTIONS.length})`
                  : '...'}
              </>
            ) : (
              <>
                <HardDriveDownload className="mr-2 h-4 w-4" />
                Exportar Todas as Coleções
              </>
            )}
          </Button>

          <Button
            onClick={handleExportAllXlsx}
            disabled={exportAllInProgress}
            variant="outline"
            className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 shadow-sm"
          >
            <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" />
            Todas as Coleções (XLS)
          </Button>

          {perfil === 'admin' && (
            <Button
              onClick={handleExportBackupJson}
              disabled={backupInProgress}
              variant="outline"
              className="border-[#0F3A4D]/40 text-[#0F3A4D] hover:bg-slate-100 shadow-sm"
              title="Baixa um arquivo JSON completo das coleções principais (somente leitura)"
            >
              {backupInProgress ? (
                <>
                  <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                  Gerando backup
                  {backupProgress
                    ? ` (${backupProgress.collection}: ${backupProgress.loaded}/${backupProgress.total})`
                    : '...'}
                </>
              ) : (
                <>
                  <HardDriveDownload className="mr-2 h-4 w-4" />
                  Exportar backup
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Card Informativo de Backup & Console Técnico */}
      <Card className="border-l-4 border-l-[#2E9E6B] bg-gradient-to-r from-teal-50/70 via-white to-slate-50 shadow-sm">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-start gap-4">
            <div className="rounded-full bg-[#2E9E6B]/15 p-2.5 text-[#2E9E6B] shrink-0">
              <Database className="h-6 w-6" />
            </div>
            <div className="space-y-1.5 flex-1 text-sm text-slate-700">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <span>Backup Direto pelo Sistema (Operacional CSV)</span>
                <Badge className="bg-[#2E9E6B] hover:bg-[#258257] text-white text-[10px]">
                  Compatível com Excel / Google Sheets
                </Badge>
              </div>
              <p>
                Este módulo foi desenvolvido para permitir que a{' '}
                <strong>diretoria e administradores</strong> façam o download integral dos dados
                cadastrais e financeiros diretamente do navegador, sem depender de painéis técnicos
                externos ou do console do PocketBase.
              </p>
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-xs text-slate-500 border-t border-slate-200/80 mt-2">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" /> Separador ponto e vírgula (
                  <code className="bg-slate-200 px-1 py-0.5 rounded text-[11px] text-slate-800">
                    ;
                  </code>
                  ) e codificação UTF-8 com BOM.
                </span>
                <span className="flex items-center gap-1.5">
                  <Info className="h-4 w-4 text-amber-600" />
                  Backup estrutural completo (arquivos SQLite) também está disponível no console do
                  PocketBase em <strong>Settings &gt; Backups</strong>.
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Barra de Resumo e Busca */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-teal-100/60 p-2 text-[#0F3A4D]">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Total de Coleções
            </div>
            <div className="text-lg font-bold text-slate-900">
              {EXPORT_COLLECTIONS.length} tabelas disponíveis
              <span className="text-xs font-normal text-slate-500 ml-2">
                (~{totalSystemRecords.toLocaleString('pt-BR')} registros computados)
              </span>
            </div>
          </div>
        </div>

        <div className="w-full sm:w-72">
          <Input
            placeholder="Filtrar tabela (nome, coleção)..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            className="h-9 text-xs"
          />
        </div>
      </div>

      {/* Grade de Coleções */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredCollections.map((col) => {
          const state = collectionsState[col.id] || {
            count: null,
            loadingCount: false,
            exporting: false,
            progressLoaded: 0,
            progressTotal: 0,
            filters: {},
          }

          const hasActiveFilters = Object.keys(state.filters).length > 0
          const hasCustomFilters = col.filters && col.filters.length > 0

          return (
            <Card
              key={col.id}
              className={`flex flex-col justify-between transition-all duration-150 border-slate-200 hover:shadow-md ${
                state.exporting ? 'border-teal-500 ring-2 ring-teal-500/20' : ''
              }`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-[#0F3A4D]" />
                      {col.title}
                    </CardTitle>
                    <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 inline-block">
                      {col.collectionName}
                    </code>
                  </div>

                  <div className="text-right shrink-0">
                    {state.loadingCount ? (
                      <span className="inline-flex items-center text-xs text-slate-400 gap-1">
                        <RefreshCw className="h-3 w-3 animate-spin" />
                        contando...
                      </span>
                    ) : (
                      <Badge
                        variant="secondary"
                        className={`text-xs font-semibold ${
                          (state.count || 0) > 0
                            ? 'bg-teal-50 text-teal-800 border-teal-200'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {(state.count ?? 0).toLocaleString('pt-BR')} reg.
                      </Badge>
                    )}
                  </div>
                </div>

                <CardDescription className="text-xs text-slate-500 mt-2 line-clamp-2">
                  {col.description}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4 pt-0">
                {/* Filtros da coleção (competência Mês/Ano disponível em todos os cards) */}
                <div className="rounded-lg bg-slate-50 p-3 border border-slate-150 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                    <span className="flex items-center gap-1 font-semibold">
                      <Filter className="h-3 w-3 text-slate-500" /> Filtros para Download
                    </span>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => handleResetFilters(col)}
                        className="text-[11px] text-teal-700 hover:underline font-medium"
                      >
                        Limpar
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {col.filters?.map((f) => {
                      if (f.type === 'select') {
                        return (
                          <div key={f.id} className="space-y-1">
                            <Select
                              value={state.filters[f.id] || ''}
                              onValueChange={(val) => handleFilterChange(col.id, f.id, val)}
                            >
                              <SelectTrigger className="h-8 text-xs bg-white">
                                <SelectValue placeholder={f.label} />
                              </SelectTrigger>
                              <SelectContent>
                                {f.options?.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )
                      }

                      if (f.type === 'text') {
                        return (
                          <div key={f.id} className="space-y-1">
                            <Input
                              placeholder={f.placeholder || f.label}
                              value={state.filters[f.id] || ''}
                              onChange={(e) => handleFilterChange(col.id, f.id, e.target.value)}
                              className="h-8 text-xs bg-white"
                            />
                          </div>
                        )
                      }
                      return null
                    })}
                  </div>

                  {/* Competência: Mês e Ano — aplicada ao campo de data da coleção */}
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={state.filters['__competencia_mes'] || ''}
                      onValueChange={(val) =>
                        handleCompetenciaChange(col.id, 'mes', val === COMPETENCIA_ALL ? '' : val)
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-white">
                        <SelectValue placeholder="Mês" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={COMPETENCIA_ALL} className="text-xs">
                          Todos os meses
                        </SelectItem>
                        {COMPETENCIA_MESES_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={state.filters['__competencia_ano'] || ''}
                      onValueChange={(val) =>
                        handleCompetenciaChange(col.id, 'ano', val === COMPETENCIA_ALL ? '' : val)
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-white">
                        <SelectValue placeholder="Ano" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={COMPETENCIA_ALL} className="text-xs">
                          Todos os anos
                        </SelectItem>
                        {COMPETENCIA_ANOS_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Feedback de Progresso quando estiver exportando */}
                {state.exporting && (
                  <div className="space-y-1.5 rounded-lg bg-teal-50 p-2.5 border border-teal-200">
                    <div className="flex items-center justify-between text-xs text-teal-900 font-medium">
                      <span className="flex items-center gap-1.5">
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2E9E6B]" />
                        Gerando CSV...
                      </span>
                      <span>
                        {state.progressLoaded} de {state.progressTotal || '?'}
                      </span>
                    </div>
                    {state.progressTotal > 0 && (
                      <Progress
                        value={Math.min(
                          100,
                          Math.round((state.progressLoaded / state.progressTotal) * 100),
                        )}
                        className="h-1.5 bg-teal-100"
                      />
                    )}
                  </div>
                )}

                {/* Colunas mapeadas */}
                <div className="text-[11px] text-slate-400 flex items-center justify-between">
                  <span>{col.columns.length} colunas mapeadas</span>
                  <span className="text-[10px] text-slate-400">Lotes de 500 itens</span>
                </div>

                {/* Botão de Exportar */}
                <div className="flex gap-2">
                  <Button
                    onClick={() => handleExportSingle(col)}
                    disabled={state.exporting || exportAllInProgress || state.loadingCount}
                    variant="outline"
                    className="flex-1 text-xs font-semibold border-slate-300 hover:bg-teal-50 hover:text-teal-900 hover:border-teal-400 transition-colors"
                  >
                    {state.exporting ? (
                      <>
                        <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" />
                        Baixando...
                      </>
                    ) : (
                      <>
                        <Download className="mr-2 h-3.5 w-3.5 text-teal-700" />
                        Exportar CSV {state.count !== null && `(${state.count})`}
                      </>
                    )}
                  </Button>
                  <Button
                    onClick={() => handleExportSingleXlsx(col)}
                    disabled={state.exporting || exportAllInProgress || state.loadingCount}
                    variant="outline"
                    title="Exportar XLS (Excel)"
                    className="text-xs font-semibold border-emerald-300 text-emerald-800 hover:bg-emerald-50 hover:border-emerald-400 transition-colors"
                  >
                    {state.exporting ? (
                      <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                    )}
                    XLS
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Dica técnica de restauração / zeramento */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-900">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-amber-950 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-700" /> Atenção antes de zerar bases ou
              realizar manutenções
            </h4>
            <p>
              Recomenda-se clicar no botão <strong>&quot;Exportar Todas as Coleções&quot;</strong>{' '}
              antes de qualquer intervenção em massa, carga de novos associados ou exclusões
              definitivas. Os arquivos baixados contêm a chave de identificação (
              <code className="bg-amber-100 px-1 py-0.5 rounded text-[11px]">id</code>,{' '}
              <code className="bg-amber-100 px-1 py-0.5 rounded text-[11px]">controle</code> ou{' '}
              <code className="bg-amber-100 px-1 py-0.5 rounded text-[11px]">cpf</code>) de cada
              registro, permitindo reconferência histórica e reimportação via planilha.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default DataExportPage

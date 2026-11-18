import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  UserX,
  Search,
  Filter,
  ArrowUpDown,
  RotateCcw,
  Eye,
  Calendar,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  CalendarDays,
  Users,
  CheckCircle2,
  X,
  HelpCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { FileText } from 'lucide-react'
import {
  getExcluidos,
  getExcluidosSummary,
  revertExclusao,
  ExcluidosSummary,
} from '@/services/excluidos'
import { getAllExclusionReasons } from '@/services/exclusionReasons'
import {
  listarExclusoesDoMes,
  imprimirRelatorioMensalExclusoes,
  competenciaRelatorio,
  MESES_RELATORIO,
} from '@/services/excluidoRelatorioMensal'
import { Excluido, ExclusionReason } from '@/types/association'
import { FilaSolicitacoesExclusaoSection } from '@/components/FilaSolicitacoesExclusaoSection'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/contexts/AuthContext'
import {
  runRetroactiveExcluidoPdfArchive,
  RetroFichaPdfProgress,
} from '@/services/excluidoRetroPdfArchive'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { formatMotivoExclusao } from '@/lib/constants/exclusions'
import { formatCpf } from '@/lib/cpf'
import { parsePbDate } from '@/services/excluidoPdfService'
import { usePermissoes } from '@/hooks/usePermissoes'
import { perfisDefault } from '@/lib/menuPermissions'

export default function ExcluidosPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { toast } = useToast()
  const { user, perfil } = useAuth()

  // Matriz de Permissões: Relatório Mensal restrito a admin/analista (v0.0.331)
  const { menusPermitidos, temRegistro, isDiretoria } = usePermissoes()
  const podeVerRelatorioMensal = useMemo(() => {
    if (!user) return false
    if (perfil === 'admin') return true
    if (perfil !== 'admin' && perfil !== 'analista') return false
    if (menusPermitidos) return menusPermitidos.includes('excluidos')
    if (temRegistro) return false
    return perfisDefault(perfil, isDiretoria).includes('excluidos')
  }, [user, perfil, menusPermitidos, temRegistro, isDiretoria])

  // Lista e Paginação
  const [excluidos, setExcluidos] = useState<Excluido[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [motivoFilter, setMotivoFilter] = useState(searchParams.get('motivo') || 'todos')
  const [dataInicio, setDataInicio] = useState(searchParams.get('inicio') || '')
  const [dataFim, setDataFim] = useState(searchParams.get('fim') || '')
  const [sortField, setSortField] = useState('-data_exclusao')

  // Motivos oficiais cadastrados no sistema
  const [officialReasons, setOfficialReasons] = useState<ExclusionReason[]>([])

  // Relatório Mensal de Exclusões (gestão/DIRETORIA — v0.0.331)
  const agoraRel = new Date()
  const [relAno, setRelAno] = useState<number>(agoraRel.getFullYear())
  const [relMes, setRelMes] = useState<number>(agoraRel.getMonth() + 1)
  const [relExclusoes, setRelExclusoes] = useState<Excluido[]>([])
  const [relLoading, setRelLoading] = useState(false)
  const [relLoadingGeracao, setRelLoadingGeracao] = useState(false)
  const [relCarregado, setRelCarregado] = useState(false)

  const carregarRelatorioMensal = useCallback(
    async (ano: number, mes: number) => {
      setRelLoading(true)
      try {
        const lista = await listarExclusoesDoMes(ano, mes)
        setRelExclusoes(lista)
        setRelCarregado(true)
      } catch (err) {
        console.error('Erro ao carregar exclusões do mês para o relatório:', err)
        toast({
          title: 'Erro ao carregar relatório',
          description: 'Não foi possível buscar as exclusões efetivadas no mês escolhido.',
          variant: 'destructive',
        })
        setRelExclusoes([])
        setRelCarregado(true)
      } finally {
        setRelLoading(false)
      }
    },
    [toast],
  )

  const handleGerarPdfRelatorioMensal = async () => {
    if (relExclusoes.length === 0) return
    setRelLoadingGeracao(true)
    try {
      await imprimirRelatorioMensalExclusoes({
        ano: relAno,
        mes: relMes,
        exclusoes: relExclusoes,
        responsavel: user?.nome_completo || user?.name || user?.email || 'Usuário Autenticado',
      })
      toast({
        title: 'Relatório gerado',
        description: 'O Relatório Mensal de Exclusões foi aberto para impressão/PDF.',
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao gerar o relatório.'
      toast({
        title: 'Erro ao gerar relatório',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setRelLoadingGeracao(false)
    }
  }

  // Resumo Estatístico dos Cards
  const [summary, setSummary] = useState<ExcluidosSummary>({
    total: 0,
    mesAtual: 0,
    anoAtual: 0,
    motivoCounts: [],
  })
  const [loadingSummary, setLoadingSummary] = useState(true)

  // Diálogo de Reversão
  const [excluidoToRevert, setExcluidoToRevert] = useState<Excluido | null>(null)
  const [reverting, setReverting] = useState(false)

  // Rotina retroativa de arquivamento da Ficha de Pedido de Exclusão em PDF (v0.0.326)
  const [retroRunning, setRetroRunning] = useState(false)
  const [retroProgress, setRetroProgress] = useState<RetroFichaPdfProgress | null>(null)
  const [retroResult, setRetroResult] = useState<Awaited<
    ReturnType<typeof runRetroactiveExcluidoPdfArchive>
  > | null>(null)
  const [retroModalOpen, setRetroModalOpen] = useState(false)

  const handleRunRetroFichaPdf = async () => {
    if (
      !window.confirm(
        'Deseja gerar e arquivar a Ficha de Pedido de Exclusão em PDF de TODOS os excluídos que ainda não possuem o documento? Operação segura e idempotente (regenerar substitui, sem duplicar).',
      )
    ) {
      return
    }

    setRetroRunning(true)
    setRetroProgress(null)
    try {
      const res = await runRetroactiveExcluidoPdfArchive((p) => setRetroProgress(p))
      setRetroResult(res)
      setRetroModalOpen(true)
      toast({
        title: res.sucesso ? 'Arquivamento Retroativo Concluído' : 'Rotina interrompida',
        description: res.message,
        variant: res.sucesso ? 'default' : 'destructive',
      })
      fetchExcluidos()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao executar rotina retroativa.'
      toast({
        title: 'Erro na rotina retroativa',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setRetroRunning(false)
    }
  }

  // Carregar motivos oficiais
  useEffect(() => {
    getAllExclusionReasons()
      .then((reasons) => setOfficialReasons(reasons))
      .catch((err) => console.error('Erro ao carregar motivos de exclusão:', err))
  }, [])

  // Carregar resumo estatístico
  const fetchSummary = useCallback(async () => {
    try {
      setLoadingSummary(true)
      const data = await getExcluidosSummary()
      setSummary(data)
    } catch (err) {
      console.warn('Erro ao carregar resumo de excluídos:', err)
    } finally {
      setLoadingSummary(false)
    }
  }, [])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  // Carregar registros da listagem
  const fetchExcluidos = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getExcluidos(
        page,
        perPage,
        search,
        sortField,
        motivoFilter,
        dataInicio,
        dataFim,
      )
      setExcluidos(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error('Erro ao carregar excluídos:', err)
      toast({
        title: 'Erro ao carregar excluídos',
        description: 'Não foi possível buscar a lista de associados excluídos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, sortField, motivoFilter, dataInicio, dataFim, toast])

  useEffect(() => {
    fetchExcluidos()
  }, [fetchExcluidos])

  // Ação de pesquisa
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchExcluidos()
  }

  // Alternar ordenação
  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
    setPage(1)
  }

  // Clicar em um motivo no painel de resumo para filtrar/desfiltrar
  const handleMotivoCardClick = (motivoKey: string) => {
    if (motivoFilter === motivoKey) {
      // Se já estava selecionado, limpa o filtro
      setMotivoFilter('todos')
    } else {
      setMotivoFilter(motivoKey)
    }
    setPage(1)
  }

  // Limpar todos os filtros
  const handleClearFilters = () => {
    setSearch('')
    setMotivoFilter('todos')
    setDataInicio('')
    setDataFim('')
    setPage(1)
  }

  const hasActiveFilters = Boolean(
    search.trim() ||
    (motivoFilter && motivoFilter !== 'todos') ||
    dataInicio.trim() ||
    dataFim.trim(),
  )

  // Confirmar Reversão
  const handleConfirmRevert = async () => {
    if (!excluidoToRevert) return
    setReverting(true)
    try {
      const operadorNome = user?.nome_completo || user?.name || user?.email || 'Usuário Autenticado'
      const res = await revertExclusao({
        excluidoId: excluidoToRevert.id,
        operadorNome,
      })

      toast({
        title: 'Exclusão revertida com sucesso!',
        description: `O associado ${excluidoToRevert.nome} foi readmitido e voltou para o Quadro de Associados ativos.`,
      })

      setExcluidoToRevert(null)
      // Atualizar lista e resumo
      fetchExcluidos()
      fetchSummary()

      // Opcional: oferecer botão para ir até a ficha
      if (res.memberId) {
        // Nada impeditivo
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao reverter exclusão.'
      toast({
        title: 'Erro ao reverter exclusão',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setReverting(false)
    }
  }

  // Helper para formatar data BR
  const formatDateBr = (raw?: string) => {
    if (!raw) return '-'
    const trimmed = String(raw).trim()
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      const parts = trimmed.substring(0, 10).split('-')
      return `${parts[2]}/${parts[1]}/${parts[0]}`
    }
    if (/^\d{8}$/.test(trimmed)) {
      return `${trimmed.substring(6, 8)}/${trimmed.substring(4, 6)}/${trimmed.substring(0, 4)}`
    }
    const d = new Date(trimmed)
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('pt-BR')
    }
    return trimmed
  }

  const currentYear = new Date().getFullYear()
  const monthNames = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ]
  const currentMonthName = monthNames[new Date().getMonth()]

  // Relatório Mensal: anos disponíveis (do atual até 5 anos atrás) — v0.0.331
  const REL_ANOS_DISPONIVEIS = useMemo(() => {
    const anoAtualRel = new Date().getFullYear()
    return Array.from({ length: 6 }, (_, i) => anoAtualRel - i)
  }, [])

  // Cruzar motivos oficiais com os counts de resumo para exibir todos os motivos cadastrados
  const combinedMotivos = useMemo(() => {
    const countMap = new Map<string, number>()
    summary.motivoCounts.forEach((m) => {
      countMap.set(m.motivo.toUpperCase(), m.count)
    })

    // Lista consolidada
    const list: { key: string; label: string; count: number; pct: number }[] = []
    const processedKeys = new Set<string>()

    // Primeiro os motivos oficiais cadastrados em exclusion_reasons
    officialReasons.forEach((r) => {
      const codeOrDesc = `${r.codigo} - ${r.descricao}`.toUpperCase()
      let count = 0

      // Procurar matches no resumo
      summary.motivoCounts.forEach((m) => {
        const up = m.motivo.toUpperCase()
        if (
          up === r.codigo.toUpperCase() ||
          up === r.descricao.toUpperCase() ||
          up === codeOrDesc ||
          up.includes(r.descricao.toUpperCase())
        ) {
          count += m.count
          processedKeys.add(up)
        }
      })

      list.push({
        key: r.codigo,
        label: `${r.codigo} - ${r.descricao}`,
        count,
        pct: summary.total > 0 ? Math.round((count / summary.total) * 100) : 0,
      })
    })

    // Adicionar outros motivos que estejam na base de excluídos mas não no cadastro oficial
    summary.motivoCounts.forEach((m) => {
      const up = m.motivo.toUpperCase()
      if (!processedKeys.has(up)) {
        list.push({
          key: m.motivo,
          label: m.motivo || 'NÃO INFORMADO',
          count: m.count,
          pct: m.pct,
        })
      }
    })

    // Ordenar do maior para o menor em quantidade
    return list.sort((a, b) => b.count - a.count)
  }, [officialReasons, summary])

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <UserX className="h-7 w-7 text-rose-600" />
            Gestão de Exclusões e Desfiliações
          </h2>
          <p className="text-sm text-slate-500">
            Fila de solicitações online do Portal do Associado, registro histórico da base de
            excluídos e auditoria com pendências financeiras e jurídicas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={handleRunRetroFichaPdf}
            disabled={retroRunning}
            variant="outline"
            size="sm"
            title="Gera e arquiva retroativamente a Ficha de Pedido de Exclusão em PDF de todos os excluídos sem documento (idempotente)"
            className="text-xs gap-1.5 h-10 border-rose-300 text-rose-800 hover:bg-rose-50 shadow-sm"
          >
            <FileText className={`h-3.5 w-3.5 ${retroRunning ? 'animate-pulse' : ''}`} />
            {retroRunning ? 'Arquivando fichas...' : 'Arquivar fichas em PDF (retroativo)'}
          </Button>
          <Button
            onClick={() => navigate('/associados')}
            variant="outline"
            className="border-slate-300 text-slate-700 hover:bg-slate-50 gap-2 h-10 shadow-sm text-xs"
          >
            <Users className="h-4 w-4 text-[#2E9E6B]" />
            Ver Associados Ativos
          </Button>
        </div>
      </div>

      {/* Progresso da rotina retroativa (enquanto roda) */}
      {retroRunning && retroProgress && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm text-xs text-slate-600 flex items-center gap-2">
          <FileText className="h-4 w-4 text-rose-600 animate-pulse shrink-0" />
          <span>
            Processando fichas... <strong>{retroProgress.processados}</strong> processada(s),{' '}
            <strong className="text-emerald-700">{retroProgress.ok}</strong> arquivada(s),{' '}
            <strong className="text-rose-700">{retroProgress.falhas}</strong> falha(s)
            {retroProgress.ultimaFicha ? ` — última: ${retroProgress.ultimaFicha}` : ''}
          </span>
        </div>
      )}

      {/* Abas: Base de Excluídos vs Fila de Solicitações do Portal */}
      <Tabs defaultValue="base" className="w-full">
        <TabsList className="bg-slate-100 p-1 rounded-xl mb-4">
          <TabsTrigger value="base" className="text-xs font-semibold gap-1.5">
            <UserX className="h-3.5 w-3.5" />
            <span>Base Histórica de Excluídos ({summary.total})</span>
          </TabsTrigger>
          <TabsTrigger value="fila" className="text-xs font-semibold gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            <span>Fila de Solicitações do Portal</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="fila" className="space-y-4">
          <FilaSolicitacoesExclusaoSection
            onSolicitacaoAtendida={() => {
              fetchExcluidos()
              fetchSummary()
            }}
          />
        </TabsContent>

        <TabsContent value="base" className="space-y-6">
          {/* Cards de Resumo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Total Excluídos */}
            <div className="rounded-xl border border-rose-200 bg-white p-5 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Total de Excluídos
                </span>
                <div className="text-3xl font-extrabold text-rose-700 mt-1">
                  {loadingSummary ? '...' : summary.total}
                </div>
                <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                  Base histórica completa
                </span>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <UserX className="h-6 w-6" />
              </div>
            </div>

            {/* Exclusões no Mês */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Exclusões no Mês ({currentMonthName})
                </span>
                <div className="text-3xl font-extrabold text-[#0F3A4D] mt-1">
                  {loadingSummary ? '...' : summary.mesAtual}
                </div>
                <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                  Mês corrente ({currentMonthName.slice(0, 3)}/{currentYear})
                </span>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-[#0F3A4D]">
                <CalendarDays className="h-6 w-6" />
              </div>
            </div>

            {/* Exclusões no Ano */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Exclusões no Ano ({currentYear})
                </span>
                <div className="text-3xl font-extrabold text-amber-600 mt-1">
                  {loadingSummary ? '...' : summary.anoAtual}
                </div>
                <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                  Acumulado no exercício de {currentYear}
                </span>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <TrendingDown className="h-6 w-6" />
              </div>
            </div>
          </div>

          {/* Relatório Mensal de Exclusões (gestão/DIRETORIA — v0.0.331) */}
          <div
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
            data-permissao={podeVerRelatorioMensal ? 'ok' : 'oculto'}
            style={podeVerRelatorioMensal ? undefined : { display: 'none' }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#0F3A4D]" />
                  Relatório Mensal de Exclusões
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Exclusões efetivadas no mês escolhido (por data de exclusão), para a Diretoria.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-2">
              <div className="sm:w-40">
                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                  Mês
                </label>
                <Select value={String(relMes)} onValueChange={(val) => setRelMes(Number(val))}>
                  <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                    <SelectValue placeholder="Mês" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {MESES_RELATORIO.map((nome, idx) => (
                      <SelectItem key={idx + 1} value={String(idx + 1)}>
                        {nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:w-32">
                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                  Ano
                </label>
                <Select value={String(relAno)} onValueChange={(val) => setRelAno(Number(val))}>
                  <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                    <SelectValue placeholder="Ano" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {REL_ANOS_DISPONIVEIS.map((a) => (
                      <SelectItem key={a} value={String(a)}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  onClick={() => carregarRelatorioMensal(relAno, relMes)}
                  disabled={relLoading}
                  variant="outline"
                  size="sm"
                  className="text-xs gap-1.5 h-10 border-slate-300 text-slate-700 hover:bg-slate-50 shadow-sm"
                >
                  <CalendarDays className={`h-3.5 w-3.5 ${relLoading ? 'animate-pulse' : ''}`} />
                  {relLoading ? 'Carregando...' : 'Consultar'}
                </Button>
                <Button
                  onClick={handleGerarPdfRelatorioMensal}
                  disabled={relLoadingGeracao || relLoading || relExclusoes.length === 0}
                  size="sm"
                  title={
                    relExclusoes.length === 0
                      ? 'Nenhuma exclusão efetivada neste mês'
                      : 'Gera o PDF A4 do Relatório Mensal de Exclusões'
                  }
                  className="text-xs gap-1.5 h-10 bg-[#0F3A4D] hover:bg-[#0F3A4D]/90 text-white shadow-sm"
                >
                  <FileText className={`h-3.5 w-3.5 ${relLoadingGeracao ? 'animate-pulse' : ''}`} />
                  {relLoadingGeracao ? 'Gerando PDF...' : 'Gerar PDF'}
                </Button>
              </div>
            </div>

            {/* Resultado da consulta do mês */}
            {relLoading ? (
              <div className="py-5 text-center text-xs text-slate-400">
                Buscando exclusões do mês...
              </div>
            ) : relCarregado && relExclusoes.length === 0 ? (
              <div className="py-5 text-center text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg">
                Nenhuma exclusão efetivada neste mês.
              </div>
            ) : relExclusoes.length > 0 ? (
              <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                        Controle
                      </th>
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                        Nome
                      </th>
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                        CPF
                      </th>
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                        Motivo
                      </th>
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                        Data
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {relExclusoes.map((exc) => (
                      <tr key={exc.id} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-1.5 border-b border-slate-100 font-mono">
                          {exc.controle ?? '—'}
                        </td>
                        <td className="px-2.5 py-1.5 border-b border-slate-100">{exc.nome}</td>
                        <td className="px-2.5 py-1.5 border-b border-slate-100 font-mono">
                          {exc.cpf ? formatCpf(exc.cpf) : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 border-b border-slate-100">
                          {formatMotivoExclusao(exc.motivo, { fallback: 'não informado' })}
                        </td>
                        <td className="px-2.5 py-1.5 border-b border-slate-100 whitespace-nowrap">
                          {(() => {
                            const d = parsePbDate(exc.data_exclusao)
                            return d ? d.toLocaleDateString('pt-BR') : exc.data_exclusao || '—'
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-5 text-center text-xs text-slate-400">
                Escolha o mês/ano e clique em Consultar.
              </div>
            )}

            {relExclusoes.length > 0 && (
              <p className="text-xs text-slate-500">
                Total de exclusões no mês:{' '}
                <strong className="text-[#0F3A4D]">{relExclusoes.length}</strong> — competência{' '}
                <strong>{competenciaRelatorio(relAno, relMes)}</strong>
              </p>
            )}
          </div>

          {/* Painel "Exclusões por Motivo" (Cards / Barras Proporcionais Clicáveis) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
                  <Filter className="h-4 w-4 text-rose-600" />
                  Exclusões por Motivo (Interativo)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Clique em qualquer motivo para filtrar a listagem abaixo. Clique novamente no
                  mesmo motivo para remover o filtro.
                </p>
              </div>
              {motivoFilter !== 'todos' && (
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className="bg-rose-50 text-rose-800 border-rose-300 gap-1 text-xs py-1"
                  >
                    Filtro ativo: <strong>{motivoFilter}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        setMotivoFilter('todos')
                        setPage(1)
                      }}
                      className="hover:text-rose-950 ml-1"
                      title="Remover filtro de motivo"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                </div>
              )}
            </div>

            {loadingSummary ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Calculando distribuição por motivo...
              </div>
            ) : combinedMotivos.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Nenhum motivo de exclusão registrado.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {combinedMotivos.map((m) => {
                  const isSelected =
                    motivoFilter.toLowerCase() === m.key.toLowerCase() ||
                    motivoFilter.toLowerCase() === m.label.toLowerCase()
                  return (
                    <div
                      key={m.key}
                      onClick={() => handleMotivoCardClick(m.key)}
                      className={`rounded-lg border p-3 cursor-pointer transition-all duration-150 ${
                        isSelected
                          ? 'border-rose-500 bg-rose-50/80 shadow-xs ring-1 ring-rose-400'
                          : 'border-slate-200 hover:border-rose-300 hover:bg-slate-50/70 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isSelected ? 'text-rose-950 font-bold' : 'text-slate-700'
                          }`}
                          title={m.label}
                        >
                          {m.label}
                        </span>
                        <span
                          className={`text-xs font-bold shrink-0 ${
                            isSelected ? 'text-rose-700' : 'text-slate-800'
                          }`}
                        >
                          {m.count}{' '}
                          <span className="text-[10px] text-slate-400 font-normal">({m.pct}%)</span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isSelected ? 'bg-rose-600' : 'bg-[#0F3A4D]'
                          }`}
                          style={{ width: `${Math.max(m.pct, 2)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Barra de Filtros e Busca */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              {/* Busca por Nome, CPF ou Operador */}
              <div className="sm:col-span-4">
                <form onSubmit={handleSearchSubmit} className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    placeholder="Buscar por nome, CPF ou operador..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
                  />
                </form>
              </div>

              {/* Filtro por Motivo (Dropdown) */}
              <div className="sm:col-span-3">
                <Select
                  value={motivoFilter}
                  onValueChange={(val) => {
                    setMotivoFilter(val)
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                    <SelectValue placeholder="Filtrar por Motivo" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="todos">Todos os Motivos</SelectItem>
                    {officialReasons.map((r) => (
                      <SelectItem key={r.id} value={r.codigo}>
                        {r.codigo} - {r.descricao}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Período: Data Início */}
              <div className="sm:col-span-2">
                <Input
                  type="date"
                  placeholder="Data De"
                  value={dataInicio}
                  onChange={(e) => {
                    setDataInicio(e.target.value)
                    setPage(1)
                  }}
                  className="h-10 text-xs bg-slate-50/70"
                  title="Exclusões a partir de"
                />
              </div>

              {/* Filtro Período: Data Fim */}
              <div className="sm:col-span-2">
                <Input
                  type="date"
                  placeholder="Data Até"
                  value={dataFim}
                  onChange={(e) => {
                    setDataFim(e.target.value)
                    setPage(1)
                  }}
                  className="h-10 text-xs bg-slate-50/70"
                  title="Exclusões até"
                />
              </div>

              {/* Quantidade por página */}
              <div className="sm:col-span-1">
                <Select
                  value={String(perPage)}
                  onValueChange={(val) => {
                    setPerPage(Number(val))
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {hasActiveFilters && (
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                <span className="text-slate-500">
                  Filtros ativos aplicados. Resultados: <strong>{totalItems}</strong>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  className="h-7 text-xs text-rose-700 hover:text-rose-900 hover:bg-rose-50 gap-1"
                >
                  <X className="h-3.5 w-3.5" /> Limpar Filtros
                </Button>
              </div>
            )}
          </div>

          {/* Tabela de Excluídos */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            {/* Mobile View: Cards */}
            <div className="block md:hidden divide-y divide-slate-100">
              {loading ? (
                <div className="p-8 text-center text-slate-500">
                  Carregando associados excluídos...
                </div>
              ) : excluidos.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  Nenhum associado excluído encontrado para os filtros informados.
                </div>
              ) : (
                excluidos.map((exc) => {
                  const motivoClean = formatMotivoExclusao(exc.motivo, { capitalize: true })
                  const dataFmt = formatDateBr(exc.data_exclusao)
                  return (
                    <div
                      key={exc.id}
                      onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                      className="p-4 space-y-2 hover:bg-rose-50/30 active:bg-rose-50/50 cursor-pointer transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="font-bold text-[#1A2B3C] text-sm">{exc.nome}</h4>
                            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              ● Excluído
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            CPF: {exc.cpf ? formatCpf(exc.cpf) : 'Não informado'} | Controle:{' '}
                            {exc.controle || '-'}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1">
                        <div>
                          <strong>Motivo:</strong> {motivoClean}
                        </div>
                        {exc.verificacoes_resumo && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 p-1.5 rounded border border-amber-200">
                            <strong>Verificações na exclusão:</strong> {exc.verificacoes_resumo}
                          </div>
                        )}
                        <div className="flex items-center gap-3">
                          <span>
                            <strong>Data:</strong> {dataFmt}
                          </span>
                          <span>
                            <strong>Operador:</strong> {exc.operador || 'Sistema'}
                          </span>
                        </div>
                        {exc.telefone && (
                          <div>
                            <strong>Tel:</strong> {exc.telefone}
                          </div>
                        )}
                      </div>

                      <div
                        className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                          className="h-8 text-xs gap-1 border-slate-300 text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" /> Ficha
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setExcluidoToRevert(exc)}
                          className="h-8 text-xs gap-1 bg-[#2E9E6B] text-white hover:bg-[#258257]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reverter Exclusão
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Desktop View: Full Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b border-slate-200">
                    <th
                      onClick={() => toggleSort('nome')}
                      className="px-4 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">
                        Nome Completo <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th className="px-3 py-3 whitespace-nowrap">CPF</th>
                    <th className="px-3 py-3 whitespace-nowrap">Categoria</th>
                    <th className="px-3 py-3 whitespace-nowrap">Telefone</th>
                    <th
                      onClick={() => toggleSort('motivo')}
                      className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">
                        Motivo da Exclusão <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th
                      onClick={() => toggleSort('data_exclusao')}
                      className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">
                        Data da Exclusão <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th className="px-3 py-3 whitespace-nowrap">Operador</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Carregando associados excluídos...
                      </td>
                    </tr>
                  ) : excluidos.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Nenhum associado excluído encontrado para os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    excluidos.map((exc) => {
                      const motivoClean = formatMotivoExclusao(exc.motivo, { capitalize: true })
                      const dataFmt = formatDateBr(exc.data_exclusao)
                      return (
                        <tr
                          key={exc.id}
                          onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                          className="cursor-pointer hover:bg-rose-50/40 transition-colors duration-150 group"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#1A2B3C]">{exc.nome}</div>
                            {exc.email && (
                              <div className="text-[11px] text-slate-400">{exc.email}</div>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                            {exc.cpf ? formatCpf(exc.cpf) : '-'}
                          </td>
                          <td className="px-3 py-3 text-slate-700 font-medium whitespace-nowrap">
                            {exc.categoria ? (
                              <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800 border border-slate-200">
                                {getCategoriaLabel(exc.categoria, true)}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                            {exc.telefone || '-'}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-800 border border-rose-200 max-w-[260px] truncate"
                              title={motivoClean}
                            >
                              {motivoClean}
                            </span>
                            {exc.verificacoes_resumo && (
                              <div
                                className="text-[10px] text-amber-800 mt-0.5 max-w-[260px] truncate font-medium"
                                title={exc.verificacoes_resumo}
                              >
                                ⚠️ {exc.verificacoes_resumo}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-700 whitespace-nowrap">
                            {dataFmt}
                          </td>
                          <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                            {exc.operador || 'Sistema'}
                          </td>
                          <td
                            className="px-3 py-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Ver Ficha do Excluído"
                                onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                                className="h-8 text-xs gap-1 text-slate-600 hover:bg-slate-100"
                              >
                                <Eye className="h-3.5 w-3.5" /> Ficha
                              </Button>
                              <Button
                                size="sm"
                                title="Reverter exclusão e reativar associado"
                                onClick={() => setExcluidoToRevert(exc)}
                                className="h-8 text-xs gap-1.5 bg-[#2E9E6B] text-white hover:bg-[#258257] shadow-xs font-semibold"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reverter Exclusão
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Barra de Paginação */}
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
              <div>
                Mostrando <strong>{excluidos.length}</strong> de <strong>{totalItems}</strong>{' '}
                excluídos (Página {page} de {totalPages || 1})
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 text-xs gap-1"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-8 text-xs gap-1"
                >
                  Próximo <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>

          {/* Diálogo de Confirmação de Reversão de Exclusão */}
          <AlertDialog
            open={!!excluidoToRevert}
            onOpenChange={(open) => {
              if (!open) setExcluidoToRevert(null)
            }}
          >
            <AlertDialogContent className="max-w-md">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
                  <RotateCcw className="h-5 w-5 text-[#2E9E6B]" />
                  Confirmar Reversão de Exclusão
                </AlertDialogTitle>
                <AlertDialogDescription className="text-slate-600 text-xs">
                  Você está prestes a <strong>reverter a exclusão</strong> do associado e
                  reintegrá-lo ao quadro ativo da SACCAMPEC.
                </AlertDialogDescription>
              </AlertDialogHeader>

              {excluidoToRevert && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                  <div className="font-semibold text-slate-800 text-sm">
                    {excluidoToRevert.nome}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-600">
                    <div>
                      <span className="text-slate-400 block text-[11px]">CPF:</span>
                      <span className="font-mono font-medium">
                        {excluidoToRevert.cpf ? formatCpf(excluidoToRevert.cpf) : 'Não informado'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Controle:</span>
                      <span className="font-mono font-medium">
                        {excluidoToRevert.controle || '-'}
                      </span>
                    </div>
                    <div className="col-span-2 border-t border-slate-200 pt-1.5">
                      <span className="text-rose-700 block text-[11px] font-semibold">
                        Motivo da Exclusão Original:
                      </span>
                      <span className="font-medium text-slate-800">
                        {formatMotivoExclusao(excluidoToRevert.motivo, { capitalize: true })}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Data da Exclusão:</span>
                      <span className="font-medium text-slate-800">
                        {formatDateBr(excluidoToRevert.data_exclusao)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Operador Original:</span>
                      <span className="font-medium text-slate-800">
                        {excluidoToRevert.operador || 'Sistema'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="text-xs text-slate-500 bg-amber-50 border border-amber-200 p-2.5 rounded-lg flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  O associado voltará para a lista de <strong>Associados Ativos</strong> e
                  desaparecerá da base de excluídos. O histórico financeiro e de mensalidades
                  permanece preservado.
                </span>
              </div>

              <AlertDialogFooter>
                <AlertDialogCancel disabled={reverting}>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault()
                    handleConfirmRevert()
                  }}
                  disabled={reverting}
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257]"
                >
                  {reverting ? 'Processando Reversão...' : 'Confirmar Reversão'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Modal de Resultado do Arquivamento Retroativo de Fichas em PDF */}
          <Dialog open={retroModalOpen} onOpenChange={(open) => !open && setRetroModalOpen(false)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Resultado do Arquivamento Retroativo
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500">
                  Ficha de Pedido de Exclusão em PDF gerada e arquivada na própria ficha do excluído
                  (campo ficha_pdf), sem duplicar registros.
                </DialogDescription>
              </DialogHeader>

              {retroResult && (
                <div className="space-y-4 py-2 text-xs">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-center">
                      <span className="text-[11px] text-slate-500 block">Processadas</span>
                      <span className="text-lg font-bold text-slate-800">
                        {retroResult.processados}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-center">
                      <span className="text-[11px] text-emerald-700 block">Arquivadas</span>
                      <span className="text-lg font-bold text-emerald-800">{retroResult.ok}</span>
                    </div>
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-center">
                      <span className="text-[11px] text-rose-700 block">Falhas</span>
                      <span className="text-lg font-bold text-rose-800">{retroResult.falhas}</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-slate-700">
                    {retroResult.message}
                  </div>
                </div>
              )}

              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRetroModalOpen(false)}
                  className="text-xs"
                >
                  Fechar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>
      </Tabs>
    </div>
  )
}

import React, { useState, useEffect } from 'react'
import {
  Wallet,
  Building2,
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Scale,
  Calendar,
  Filter,
  RefreshCw,
  Coins,
  Cpu,
  ArrowUpRight,
  ArrowDownLeft,
  FileSpreadsheet,
  HelpCircle,
  Receipt,
  Tags,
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
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import {
  calcularSaldosFinanceirosPorPeriodo,
  getFinanceTransactions,
  getExtratoRevisoes,
  getFinanceCategories,
  getFinanceSubcategories,
  SaldosPorPeriodo,
} from '@/services/financeService'
import {
  FinanceTransaction,
  AccountTipo,
  ExtratoRevisaoItem,
  FinanceCategory,
  FinanceSubcategory,
} from '@/types/association'
import { TransferenciaModal } from '@/components/finance/TransferenciaModal'
import { ExtratoImportModal } from '@/components/finance/ExtratoImportModal'
import { ExtratoRevisaoTab } from '@/components/finance/ExtratoRevisaoTab'
import { DuplicadosCanceladosTab } from '@/components/finance/DuplicadosCanceladosTab'
import { AvisoBoletosDuplicadosButton } from '@/components/finance/AvisoBoletosDuplicadosButton'
import { BalanceteImportModal } from '@/components/finance/BalanceteImportModal'
import { ReceitaManualModal } from '@/components/finance/ReceitaManualModal'
import { SemBoletoAtivoTab } from '@/components/finance/SemBoletoAtivoTab'
import { PlusCircle } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { Link, useSearchParams } from 'react-router-dom'

export function FinanceiroPage() {
  const { toast } = useToast()

  const [saldosData, setSaldosData] = useState<SaldosPorPeriodo | null>(null)
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([])
  const [revisoes, setRevisoes] = useState<ExtratoRevisaoItem[]>([])
  const [categories, setCategories] = useState<FinanceCategory[]>([])
  const [subcategories, setSubcategories] = useState<FinanceSubcategory[]>([])
  const [loading, setLoading] = useState<boolean>(true)

  // 0.0.420 — Aba ativa: 'extrato' | 'revisao' | 'duplicados'. Aceita ?tab= na URL
  // (ex.: retorno de /financeiro/categorias no meio de uma classificação).
  const [searchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState<string>(
    tabParam === 'revisao' || tabParam === 'duplicados' || tabParam === 'sem-boleto'
      ? tabParam
      : 'extrato',
  )

  // Filtros de extrato
  const [contaFiltro, setContaFiltro] = useState<string>('todas')
  const [dataInicio, setDataInicio] = useState<string>('')
  const [dataFim, setDataFim] = useState<string>('')
  const [tipoFiltro, setTipoFiltro] = useState<string>('todos')
  const [origemFiltro, setOrigemFiltro] = useState<string>('todas')

  // Modais
  const [receitaModalOpen, setReceitaModalOpen] = useState<boolean>(false)
  const [transferenciaOpen, setTransferenciaOpen] = useState<boolean>(false)
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false)
  const [balanceteModalOpen, setBalanceteModalOpen] = useState<boolean>(false)

  // Filtro de competência (mês/ano) dos cards de saldo — padrão: mês/ano atual.
  const now0 = new Date()
  const [filtroMes, setFiltroMes] = useState<number>(now0.getMonth() + 1)
  const [filtroAno, setFiltroAno] = useState<number>(now0.getFullYear())

  const [carregandoListas, setCarregandoListas] = useState<boolean>(false)

  // 0.0.416 — classificação (receita/despesa) em andamento na aba de revisão.
  // Se existir, o link "Plano de Contas (Categorias)" leva o contexto (?classificar=
  // &acao=) para que o retorno reabra o modal de classificação com os dados.
  const [classificacaoAtiva, setClassificacaoAtiva] = useState<{
    itemId: string
    acao: 'receita' | 'despesa'
  } | null>(null)

  const loadListasCategorias = async () => {
    try {
      setCarregandoListas(true)
      const [cats, subs] = await Promise.all([getFinanceCategories(), getFinanceSubcategories()])
      setCategories(cats)
      setSubcategories(subs)
    } catch (_) {
      toast({
        title: 'Erro ao atualizar categorias',
        description: 'Falha ao recarregar o plano de contas.',
        variant: 'destructive',
      })
    } finally {
      setCarregandoListas(false)
    }
  }

  const loadData = async () => {
    try {
      setLoading(true)
      const [saldos, txs, revs, cats, subs] = await Promise.all([
        calcularSaldosFinanceirosPorPeriodo(filtroMes, filtroAno),
        getFinanceTransactions({
          contaId: contaFiltro !== 'todas' ? contaFiltro : undefined,
          dataInicio: dataInicio || undefined,
          dataFim: dataFim || undefined,
          tipo: tipoFiltro !== 'todos' ? (tipoFiltro as 'entrada' | 'saida') : undefined,
          origem:
            origemFiltro !== 'todas'
              ? (origemFiltro as 'mensalidade' | 'transferencia' | 'manual' | 'extrato' | 'despesa')
              : undefined,
        }),
        getExtratoRevisoes('pendente'),
        getFinanceCategories(),
        getFinanceSubcategories(),
      ])
      setSaldosData(saldos)
      setTransactions(txs)
      setRevisoes(revs)
      setCategories(cats)
      setSubcategories(subs)
    } catch (_) {
      toast({
        title: 'Erro ao carregar dados financeiros',
        description: 'Falha ao buscar os saldos, transações ou pendências.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contaFiltro, dataInicio, dataFim, tipoFiltro, origemFiltro, filtroMes, filtroAno])

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(val)
  }

  const getTipoIcon = (tipo: AccountTipo) => {
    switch (tipo) {
      case 'corrente':
        return <Building2 className="h-4 w-4 text-blue-600" />
      case 'virtual':
        return <Cpu className="h-4 w-4 text-purple-600" />
      case 'caixa':
        return <Coins className="h-4 w-4 text-emerald-600" />
      case 'investimento':
        return <Coins className="h-4 w-4 text-amber-600" />
      default:
        return <Wallet className="h-4 w-4 text-slate-500" />
    }
  }

  const activeAccounts = saldosData?.contas.map((c) => c.account) || []

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F3A4D] flex items-center gap-2">
            <Scale className="h-7 w-7 text-[#2E9E6B]" />
            Visão Geral Financeira & Saldos
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Posição de saldos por conta, extrato de movimentações e importação de extrato bancário.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="text-xs h-9 gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <Button
            variant="outline"
            onClick={() => setBalanceteModalOpen(true)}
            className="border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold gap-1.5 h-9 shadow-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Balancete do sistema antigo
          </Button>

          <Button
            onClick={() => setImportModalOpen(true)}
            className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs font-semibold gap-1.5 h-9"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Importar Extrato (OFX/CSV)
          </Button>

          <Button
            onClick={() => setReceitaModalOpen(true)}
            className="bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-semibold gap-1.5 h-9 shadow-xs"
          >
            <PlusCircle className="h-4 w-4" />
            Nova Receita Manual
          </Button>

          <Button
            onClick={() => setTransferenciaOpen(true)}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] text-xs font-semibold gap-1.5 h-9"
          >
            <ArrowLeftRight className="h-4 w-4 text-[#2E9E6B]" />
            Transferência entre Contas
          </Button>
        </div>
      </div>

      {/* Atalhos Rápidos para Despesas e Plano de Contas */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Link to="/financeiro/despesas">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <Receipt className="h-3.5 w-3.5 text-rose-600" />
            Gestão de Despesas
          </Button>
        </Link>
        {/* 0.0.416 — leva a aba ativa no state e, quando há classificação em
            andamento, também o item/ação (?classificar=&acao=) para que o
            Voltar da página de categorias reabra o modal com os dados. */}
        <Link
          to={
            classificacaoAtiva
              ? `/financeiro/categorias?classificar=${encodeURIComponent(classificacaoAtiva.itemId)}&acao=${classificacaoAtiva.acao}`
              : '/financeiro/categorias'
          }
          state={{ tab: activeTab }}
        >
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <Tags className="h-3.5 w-3.5 text-blue-600" />
            Plano de Contas (Categorias)
          </Button>
        </Link>
        <Link to="/financeiro/contas">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <Wallet className="h-3.5 w-3.5 text-emerald-600" />
            Contas Bancárias
          </Button>
        </Link>
        <Link to="/financeiro/bancos">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <Building2 className="h-3.5 w-3.5 text-indigo-600" />
            Cadastro de Bancos
          </Button>
        </Link>
      </div>

      {/* Filtro de Mês/Ano — governa APENAS os cards de saldo/entradas/saídas.
          Não afeta o Extrato de Movimentações nem a importação de extrato. */}
      <div className="flex flex-wrap items-end gap-3 border border-slate-200 rounded-xl bg-slate-50/60 p-3">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Mês
          </label>
          <Select value={String(filtroMes)} onValueChange={(v) => setFiltroMes(parseInt(v, 10))}>
            <SelectTrigger className="w-[140px] h-9 text-xs">
              <SelectValue placeholder="Mês" />
            </SelectTrigger>
            <SelectContent>
              {[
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
              ].map((nome, i) => (
                <SelectItem key={i + 1} value={String(i + 1)}>
                  {nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Ano
          </label>
          <Select value={String(filtroAno)} onValueChange={(v) => setFiltroAno(parseInt(v, 10))}>
            <SelectTrigger className="w-[100px] h-9 text-xs">
              <SelectValue placeholder="Ano" />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 5 + i).map((a) => (
                <SelectItem key={a} value={String(a)}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {saldosData && (
          <p className="text-xs text-slate-600 ml-1 pb-2">
            {saldosData.futuro ? (
              <span className="font-semibold text-amber-600">
                ⚠ Período futuro — valores de projeção (sem movimentações gravadas ainda).
              </span>
            ) : (
              <span>
                Período selecionado: <strong>{saldosData.periodoRotulo}</strong> — saldo de
                fechamento das contas até o último dia do mês.
              </span>
            )}
          </p>
        )}
      </div>

      {/* Cards de Resumo Consolidado */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Saldo Consolidado */}
        <Card className="border-t-4 border-t-[#0F3A4D] shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Saldo Consolidado Geral
                </p>
                <p
                  className={`text-2xl font-bold font-mono mt-1 ${
                    (saldosData?.saldoConsolidado || 0) >= 0 ? 'text-[#0F3A4D]' : 'text-rose-600'
                  }`}
                >
                  {formatCurrency(saldosData?.saldoConsolidado || 0)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-[#0F3A4D]">
                <Scale className="h-5 w-5" />
              </div>
            </div>
            <p className="text-[10px] text-slate-400 mt-2">
              {saldosData
                ? `${saldosData.futuro ? 'Projeção' : 'Fechamento'} das contas ativas — ${saldosData.periodoRotulo}.`
                : 'Soma do saldo inicial e movimentações de todas as contas ativas.'}
            </p>
          </CardContent>
        </Card>

        {/* Total Entradas */}
        <Card className="border-t-4 border-t-[#2E9E6B] shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Entradas —{' '}
                  {saldosData?.competencia
                    ? saldosData.competencia.split('-').reverse().join('/')
                    : 'mês atual'}
                </p>
                <p className="text-2xl font-bold font-mono text-[#2E9E6B] mt-1">
                  {formatCurrency(saldosData?.totalEntradasGeral || 0)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-full bg-emerald-50 flex items-center justify-center text-[#2E9E6B]">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <p className="text-[10px] text-slate-400 mt-2">
              Movimentações de ENTRADA dentro do mês selecionado.
            </p>
          </CardContent>
        </Card>

        {/* Total Saídas */}
        <Card className="border-t-4 border-t-rose-500 shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Saídas —{' '}
                  {saldosData?.competencia
                    ? saldosData.competencia.split('-').reverse().join('/')
                    : 'mês atual'}
                </p>
                <p className="text-2xl font-bold font-mono text-rose-600 mt-1">
                  {formatCurrency(saldosData?.totalSaidasGeral || 0)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-full bg-rose-50 flex items-center justify-center text-rose-600">
                <TrendingDown className="h-5 w-5" />
              </div>
            </div>
            <p className="text-[10px] text-slate-400 mt-2">
              Movimentações de SAÍDA dentro do mês selecionado.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Grid de Saldos por Conta */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-[#2E9E6B]" />
            Saldos Atuais por Conta — {saldosData?.periodoRotulo || 'posição atual'}
          </h2>
          <Link
            to="/financeiro/contas"
            className="text-xs font-semibold text-teal-700 hover:text-teal-900 underline"
          >
            Gerenciar Contas &rarr;
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {saldosData?.contas.map((c) => (
            <div
              key={c.account.id}
              onClick={() => setContaFiltro(contaFiltro === c.account.id ? 'todas' : c.account.id)}
              className={`rounded-xl border p-3.5 bg-white shadow-xs cursor-pointer transition-all hover:shadow-md ${
                contaFiltro === c.account.id
                  ? 'border-[#0F3A4D] ring-2 ring-[#0F3A4D]/20 bg-slate-50/50'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-bold text-[#0F3A4D] flex items-center gap-1.5 truncate">
                  {getTipoIcon(c.account.tipo)}
                  <span className="truncate">{c.account.apelido}</span>
                </span>
                <span className="text-[10px] font-semibold text-slate-400 uppercase">
                  {c.account.tipo}
                </span>
              </div>

              <div className="my-1.5">
                <p className="text-[10px] text-slate-500">
                  {saldosData?.futuro ? 'Saldo Projetado' : 'Saldo (fechamento)'}
                </p>
                <p
                  className={`text-lg font-bold font-mono ${
                    c.saldoAtual >= 0 ? 'text-[#0F3A4D]' : 'text-rose-600'
                  }`}
                >
                  {formatCurrency(c.saldoAtual)}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-2 mt-2 grid grid-cols-2 text-[10px] text-slate-500">
                <div>
                  Inicial:{' '}
                  <span className="font-mono text-slate-700">{formatCurrency(c.saldoInicial)}</span>
                </div>
                <div className="text-right">
                  Movs: <span className="font-bold text-slate-700">{c.quantidadeTransacoes}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs: Extrato Geral vs Pendentes de Revisão */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4 pt-2">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <TabsList className="bg-slate-100 p-1">
            <TabsTrigger value="extrato" className="text-xs px-3 py-1.5">
              Extrato Geral de Movimentações
            </TabsTrigger>
            <TabsTrigger value="revisao" className="text-xs px-3 py-1.5 gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
              Extrato Pendente de Revisão
              {revisoes.length > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-1 px-1.5 py-0 text-[10px] bg-amber-100 text-amber-800"
                >
                  {revisoes.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="duplicados" className="text-xs px-3 py-1.5">
              Duplicados Cancelados (Asaas)
            </TabsTrigger>
            <TabsTrigger value="sem-boleto" className="text-xs px-3 py-1.5">
              Sem boleto ativo (dez/2026)
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="extrato" className="space-y-4 m-0">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-1.5">
              <Filter className="h-4 w-4 text-[#2E9E6B]" />
              Extrato de Movimentações
            </h2>
            <span className="text-xs text-slate-500">
              {transactions.length} movimentação(ões) encontrada(s)
            </span>
          </div>

          {/* Filtros do Extrato */}
          <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {/* Conta */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600">Conta</label>
              <Select value={contaFiltro} onValueChange={setContaFiltro}>
                <SelectTrigger className="h-8 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as contas</SelectItem>
                  {saldosData?.contas.map((c) => (
                    <SelectItem key={c.account.id} value={c.account.id}>
                      {c.account.apelido} ({c.account.tipo})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Tipo Entrada / Saída */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600">Tipo</label>
              <Select value={tipoFiltro} onValueChange={setTipoFiltro}>
                <SelectTrigger className="h-8 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="entrada">Entradas (+)</SelectItem>
                  <SelectItem value="saida">Saídas (-)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Origem */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600">Origem</label>
              <Select value={origemFiltro} onValueChange={setOrigemFiltro}>
                <SelectTrigger className="h-8 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as origens</SelectItem>
                  <SelectItem value="mensalidade">Mensalidade</SelectItem>
                  <SelectItem value="extrato">Extrato Bancário</SelectItem>
                  <SelectItem value="despesa">Despesa</SelectItem>
                  <SelectItem value="transferencia">Transferência Interna</SelectItem>
                  <SelectItem value="manual">Manual</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Período De */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Data Inicial
              </label>
              <Input
                type="date"
                value={dataInicio}
                onChange={(e) => setDataInicio(e.target.value)}
                className="h-8 text-xs bg-white"
              />
            </div>

            {/* Período Até */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Data Final
              </label>
              <Input
                type="date"
                value={dataFim}
                onChange={(e) => setDataFim(e.target.value)}
                className="h-8 text-xs bg-white"
              />
            </div>
          </div>

          {/* Tabela do Extrato */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3 w-28">Data</th>
                    <th className="px-4 py-3">Conta</th>
                    <th className="px-4 py-3">Descrição / Histórico</th>
                    <th className="px-4 py-3">Categoria</th>
                    <th className="px-4 py-3 w-32 text-center">Origem</th>
                    <th className="px-4 py-3 w-32 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400 italic">
                        Carregando extrato financeiro...
                      </td>
                    </tr>
                  ) : transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400 italic">
                        Nenhuma movimentação registrada no período selecionado.
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3 font-mono text-slate-600 text-[11px]">
                          {tx.data ? new Date(tx.data).toLocaleDateString('pt-BR') : '-'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {tx.expand?.conta?.apelido || 'Conta'}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <div className="flex items-center gap-1.5">
                            {tx.tipo === 'entrada' ? (
                              <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                            )}
                            <span>{tx.descricao}</span>
                            {tx.fornecedor && (
                              <span className="text-[11px] text-slate-400 italic">
                                ({tx.fornecedor})
                              </span>
                            )}
                            {tx.transferencia_vinculada_id && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-mono bg-slate-100 text-slate-600 border border-slate-200">
                                vinculado
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 text-[11px]">
                          {tx.expand?.categoria_rel?.nome ? (
                            <span>
                              {tx.expand.categoria_rel.nome}
                              {tx.expand?.subcategoria_rel?.nome &&
                                ` / ${tx.expand.subcategoria_rel.nome}`}
                            </span>
                          ) : tx.categoria ? (
                            <span>{tx.categoria}</span>
                          ) : (
                            <span className="text-slate-400 italic">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              tx.origem === 'mensalidade'
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : tx.origem === 'transferencia'
                                  ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                  : tx.origem === 'extrato'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : tx.origem === 'despesa'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {tx.origem === 'mensalidade'
                              ? 'Mensalidade'
                              : tx.origem === 'transferencia'
                                ? 'Transferência'
                                : tx.origem === 'extrato'
                                  ? 'Extrato Bancário'
                                  : tx.origem === 'despesa'
                                    ? 'Despesa'
                                    : 'Manual'}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-bold ${
                            tx.tipo === 'entrada' ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {tx.tipo === 'entrada' ? '+' : '-'}
                          {formatCurrency(Number(tx.valor || 0))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="revisao" className="m-0">
          <ExtratoRevisaoTab
            revisoes={revisoes}
            accounts={activeAccounts}
            categories={categories}
            subcategories={subcategories}
            onResolved={loadData}
            onRefreshListas={loadListasCategorias}
            onClassificacaoAtiva={setClassificacaoAtiva}
          />
        </TabsContent>

        <TabsContent value="duplicados" className="m-0">
          <div className="flex justify-end mb-3">
            <AvisoBoletosDuplicadosButton />
          </div>
          <DuplicadosCanceladosTab />
        </TabsContent>

        <TabsContent value="sem-boleto" className="m-0">
          <SemBoletoAtivoTab />
        </TabsContent>
      </Tabs>

      {/* Modal de Receita Manual */}
      <ReceitaManualModal
        open={receitaModalOpen}
        onOpenChange={setReceitaModalOpen}
        accounts={activeAccounts}
        categories={categories}
        subcategories={subcategories}
        onSuccess={loadData}
      />

      {/* Modal de Transferência */}
      <TransferenciaModal
        open={transferenciaOpen}
        onOpenChange={setTransferenciaOpen}
        accounts={activeAccounts}
        onSuccess={loadData}
      />

      {/* Modal de Importação de Extrato */}
      <ExtratoImportModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        accounts={activeAccounts}
        onSuccess={loadData}
      />

      {/* Modal de Importação do Balancete do Sistema Antigo */}
      <BalanceteImportModal
        open={balanceteModalOpen}
        onOpenChange={setBalanceteModalOpen}
        accounts={activeAccounts}
        onSuccess={() => {
          loadData()
          setBalanceteModalOpen(false)
        }}
        onAccountCreated={() => {
          loadData()
        }}
      />
    </div>
  )
}
export default FinanceiroPage

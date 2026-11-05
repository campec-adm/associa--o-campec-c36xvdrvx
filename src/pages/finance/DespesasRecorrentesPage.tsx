import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Repeat,
  Plus,
  Play,
  TrendingUp,
  Calendar,
  CheckCircle2,
  Clock,
  Landmark,
  Pencil,
  Trash2,
  Loader2,
  RefreshCw,
  Search,
  Filter,
} from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from '@/hooks/use-toast'
import type {
  Account,
  FinanceCategory,
  FinanceSubcategory,
  FinanceRecurringExpense,
  FinanceTransaction,
} from '@/types/association'
import {
  getAccounts,
  getFinanceCategories,
  getFinanceSubcategories,
} from '@/services/financeService'
import {
  getRecurringExpenses,
  getRecurringTransactions,
  gerarLancamentosRecorrentes,
  deleteRecurringExpense,
  calcularProjecoesRecorrentes,
  ProjecaoConsolidadaMes,
} from '@/services/recurringExpensesService'
import { RecurringExpenseModal } from '@/components/finance/RecurringExpenseModal'
import { BaixarRecorrenteModal } from '@/components/finance/BaixarRecorrenteModal'
import { RecorrentesProjecaoTab } from '@/components/finance/RecorrentesProjecaoTab'

export const DespesasRecorrentesPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'lista' | 'historico' | 'projecao'>('lista')
  const [loading, setLoading] = useState(true)
  const [gerando, setGerando] = useState(false)

  // Dados
  const [recorrentes, setRecorrentes] = useState<FinanceRecurringExpense[]>([])
  const [transacoes, setTransacoes] = useState<FinanceTransaction[]>([])
  const [contas, setContas] = useState<Account[]>([])
  const [categorias, setCategorias] = useState<FinanceCategory[]>([])
  const [subcategorias, setSubcategorias] = useState<FinanceSubcategory[]>([])

  // Filtros
  const [filtroTexto, setFiltroTexto] = useState('')
  const [filtroConta, setFiltroConta] = useState('todas')
  const [filtroTipoValor, setFiltroTipoValor] = useState('todos')
  const [horizonteMeses, setHorizonteMeses] = useState<number>(6)

  // Modais
  const [modalFormOpen, setModalFormOpen] = useState(false)
  const [expenseToEdit, setExpenseToEdit] = useState<FinanceRecurringExpense | null>(null)
  const [modalBaixaOpen, setModalBaixaOpen] = useState(false)
  const [txParaBaixa, setTxParaBaixa] = useState<FinanceTransaction | null>(null)

  const carregarDados = useCallback(async () => {
    setLoading(true)
    try {
      const [recsRes, txsRes, contasRes, catsRes, subsRes] = await Promise.all([
        getRecurringExpenses(),
        getRecurringTransactions(),
        getAccounts(),
        getFinanceCategories(),
        getFinanceSubcategories(),
      ])

      setRecorrentes(recsRes)
      setTransacoes(txsRes)
      setContas(contasRes)
      setCategorias(catsRes)
      setSubcategorias(subsRes)
    } catch (err: unknown) {
      console.error('Erro ao carregar despesas recorrentes:', err)
      toast({
        title: 'Erro ao carregar dados',
        description: 'Não foi possível carregar as despesas recorrentes.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregarDados()
  }, [carregarDados])

  // Competência atual no formato YYYY-MM
  const mesAtual = useMemo(() => {
    const d = new Date()
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    return `${d.getFullYear()}-${mm}`
  }, [])

  // Mapa de transações do mês atual por recorrenteId
  const lancamentosMesAtualMap = useMemo(() => {
    const map: Record<string, FinanceTransaction> = {}
    transacoes.forEach((tx) => {
      if (tx.recorrente && tx.competencia === mesAtual) {
        map[tx.recorrente] = tx
      }
    })
    return map
  }, [transacoes, mesAtual])

  // Executar geração manual da competência (idempotente)
  const handleGerarMesAtual = async () => {
    setGerando(true)
    try {
      const res = await gerarLancamentosRecorrentes(mesAtual)
      if (res.success) {
        const { criados, ignorados } = res.resultado
        toast({
          title: 'Lançamentos gerados',
          description: `Competência ${mesAtual}: ${criados} novo(s) lançamento(s) criado(s), ${ignorados} já existiam na competência.`,
        })
        await carregarDados()
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na geração dos lançamentos'
      toast({
        title: 'Erro na geração',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setGerando(false)
    }
  }

  // Excluir recorrente
  const handleExcluir = async (rec: FinanceRecurringExpense) => {
    if (
      !window.confirm(
        `Tem certeza que deseja excluir a despesa recorrente "${rec.descricao}"? O histórico de lançamentos já gerados não será apagado.`,
      )
    ) {
      return
    }

    try {
      await deleteRecurringExpense(rec.id)
      toast({
        title: 'Despesa excluída',
        description: `A despesa "${rec.descricao}" foi removida.`,
      })
      await carregarDados()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir'
      toast({
        title: 'Erro ao excluir',
        description: msg,
        variant: 'destructive',
      })
    }
  }

  // Filtragem da lista
  const recorrentesFiltradas = useMemo(() => {
    return recorrentes.filter((r) => {
      if (filtroConta !== 'todas' && r.conta !== filtroConta) return false
      if (filtroTipoValor !== 'todos' && r.tipo_valor !== filtroTipoValor) return false
      if (filtroTexto) {
        const term = filtroTexto.toLowerCase()
        const desc = (r.descricao || '').toLowerCase()
        const fav = (r.favorecido || '').toLowerCase()
        const contaNome = (r.expand?.conta?.apelido || r.expand?.conta?.banco || '').toLowerCase()
        return desc.includes(term) || fav.includes(term) || contaNome.includes(term)
      }
      return true
    })
  }, [recorrentes, filtroConta, filtroTipoValor, filtroTexto])

  // Projeção calculada
  const projecoes = useMemo(() => {
    return calcularProjecoesRecorrentes(recorrentes, contas, transacoes, horizonteMeses)
  }, [recorrentes, contas, transacoes, horizonteMeses])

  const formatMoeda = (val: number) => {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Repeat className="w-6 h-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Despesas Recorrentes
            </h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Programação de despesas fixas e variáveis com débito mensal previsto, baixa automática
            via extrato e projeção futura.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={handleGerarMesAtual}
            disabled={gerando || loading}
            className="gap-2"
          >
            {gerando ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            ) : (
              <Play className="w-4 h-4 text-emerald-600 fill-emerald-600" />
            )}
            Gerar Competência Atual ({mesAtual})
          </Button>

          <Button
            onClick={() => {
              setExpenseToEdit(null)
              setModalFormOpen(true)
            }}
            className="gap-2"
          >
            <Plus className="w-4 h-4" />
            Nova Despesa Recorrente
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'lista' | 'historico' | 'projecao')}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-3">
          <TabsList className="grid grid-cols-3 w-full sm:w-auto">
            <TabsTrigger value="lista" className="gap-2">
              <Repeat className="w-4 h-4" />
              Recorrentes ({recorrentes.length})
            </TabsTrigger>
            <TabsTrigger value="projecao" className="gap-2">
              <TrendingUp className="w-4 h-4" />
              Projeção Futura
            </TabsTrigger>
            <TabsTrigger value="historico" className="gap-2">
              <Clock className="w-4 h-4" />
              Histórico ({transacoes.length})
            </TabsTrigger>
          </TabsList>

          <Button
            variant="ghost"
            size="sm"
            onClick={carregarDados}
            disabled={loading}
            className="gap-1.5 text-xs text-muted-foreground"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>

        {/* TAB 1: LISTA DE RECORRENTES */}
        <TabsContent value="lista" className="space-y-4 pt-4">
          {/* Barra de Filtros */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar por descrição, favorecido ou conta..."
                value={filtroTexto}
                onChange={(e) => setFiltroTexto(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex items-center gap-2">
              <Select value={filtroConta} onValueChange={setFiltroConta}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Conta" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as contas</SelectItem>
                  {contas.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.apelido || c.banco}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filtroTipoValor} onValueChange={setFiltroTipoValor}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Tipo de Valor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="fixo">Apenas Fixo</SelectItem>
                  <SelectItem value="variavel">Apenas Variável</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center p-12 text-muted-foreground gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              Carregando despesas recorrentes...
            </div>
          ) : recorrentesFiltradas.length === 0 ? (
            <Card className="text-center p-8 text-muted-foreground">
              <p>Nenhuma despesa recorrente encontrada com os filtros aplicados.</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recorrentesFiltradas.map((rec) => {
                const lancMes = lancamentosMesAtualMap[rec.id]
                const contaNome =
                  rec.expand?.conta?.apelido || rec.expand?.conta?.banco || 'Conta Bancária'

                return (
                  <Card
                    key={rec.id}
                    className={`flex flex-col justify-between border shadow-xs transition-colors ${
                      !rec.ativa ? 'opacity-60 bg-muted/20' : ''
                    }`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <CardTitle className="text-base font-semibold leading-snug text-foreground">
                            {rec.descricao}
                          </CardTitle>
                          {rec.favorecido && (
                            <CardDescription className="text-xs">
                              Favorecido:{' '}
                              <strong className="text-foreground">{rec.favorecido}</strong>
                            </CardDescription>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <Badge
                            variant={rec.ativa ? 'default' : 'secondary'}
                            className="text-[10px]"
                          >
                            {rec.ativa ? 'Ativa' : 'Inativa'}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              rec.tipo_valor === 'fixo'
                                ? 'border-blue-200 text-blue-700 bg-blue-50/50 dark:border-blue-900 dark:text-blue-300'
                                : 'border-amber-200 text-amber-700 bg-amber-50/50 dark:border-amber-900 dark:text-amber-300'
                            }`}
                          >
                            {rec.tipo_valor === 'fixo' ? 'Valor Fixo' : 'Valor Variável'}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3 text-xs pt-0 flex-1">
                      <div className="space-y-1 py-2 border-y bg-muted/10 -mx-6 px-6">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground flex items-center gap-1">
                            <Landmark className="w-3.5 h-3.5" /> Conta:
                          </span>
                          <span className="font-semibold text-foreground">{contaNome}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" /> Vencimento:
                          </span>
                          <span className="font-medium">Todo dia {rec.dia_vencimento}</span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-baseline">
                          <span className="text-muted-foreground">
                            {rec.tipo_valor === 'fixo' ? 'Valor Fixo:' : 'Último Valor Efetivado:'}
                          </span>
                          <span className="text-sm font-bold text-foreground">
                            {rec.tipo_valor === 'fixo'
                              ? formatMoeda(rec.valor_base)
                              : rec.ultimo_valor_efetivado > 0
                                ? formatMoeda(rec.ultimo_valor_efetivado)
                                : rec.valor_base > 0
                                  ? `${formatMoeda(rec.valor_base)} (inicial)`
                                  : 'Sem histórico'}
                          </span>
                        </div>

                        {rec.tipo_valor === 'variavel' &&
                          rec.valor_base > 0 &&
                          rec.ultimo_valor_efetivado > 0 && (
                            <div className="flex justify-between text-[11px] text-muted-foreground">
                              <span>Base inicial cadastrada:</span>
                              <span>{formatMoeda(rec.valor_base)}</span>
                            </div>
                          )}
                      </div>

                      {/* Status do mês atual */}
                      <div className="p-2.5 rounded-lg border bg-muted/20 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-muted-foreground text-[11px]">
                            Mês Atual ({mesAtual}):
                          </span>
                          {lancMes ? (
                            lancMes.status_pagamento === 'pago' ? (
                              <Badge className="bg-emerald-600 text-white text-[10px] gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Pago
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-amber-400 text-amber-700 bg-amber-50 text-[10px] gap-1"
                              >
                                <Clock className="w-3 h-3" /> Previsto
                              </Badge>
                            )
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground text-[10px]">
                              Ainda não gerado
                            </Badge>
                          )}
                        </div>

                        {lancMes && lancMes.status_pagamento === 'pendente' && (
                          <div className="pt-1 flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300 gap-1.5"
                              onClick={() => {
                                setTxParaBaixa(lancMes)
                                setModalBaixaOpen(true)
                              }}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              Marcar como Paga
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardContent>

                    <div className="p-3 border-t bg-muted/5 flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs gap-1"
                        onClick={() => {
                          setExpenseToEdit(rec)
                          setModalFormOpen(true)
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                        onClick={() => handleExcluir(rec)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </Button>
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: PROJEÇÃO FUTURA */}
        <TabsContent value="projecao" className="pt-4">
          <RecorrentesProjecaoTab
            projecoes={projecoes}
            mesesQtd={horizonteMeses}
            onMesesQtdChange={setHorizonteMeses}
          />
        </TabsContent>

        {/* TAB 3: HISTÓRICO DE LANÇAMENTOS */}
        <TabsContent value="historico" className="space-y-4 pt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                Lançamentos Gerados de Despesas Recorrentes
              </CardTitle>
              <CardDescription className="text-xs">
                Lista de todos os lançamentos criados automaticamente ou manualmente em
                finance_transactions vinculados a uma despesa recorrente.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {transacoes.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground text-sm">
                  Nenhum lançamento recorrente registrado no momento.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b bg-muted/40 text-muted-foreground">
                        <th className="py-2.5 px-4 font-medium">Competência</th>
                        <th className="py-2.5 px-4 font-medium">Vencimento</th>
                        <th className="py-2.5 px-4 font-medium">Descrição</th>
                        <th className="py-2.5 px-4 font-medium">Conta</th>
                        <th className="py-2.5 px-4 font-medium text-right">Valor</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {transacoes.map((tx) => (
                        <tr key={tx.id} className="hover:bg-muted/10">
                          <td className="py-2.5 px-4 font-semibold text-foreground">
                            {tx.competencia || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-muted-foreground">
                            {tx.data
                              ? tx.data.substring(0, 10).split('-').reverse().join('/')
                              : '—'}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-foreground">
                            {tx.descricao}
                            {tx.fornecedor && (
                              <span className="block text-[11px] text-muted-foreground font-normal">
                                Favorecido: {tx.fornecedor}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-muted-foreground">
                            {tx.expand?.conta?.apelido || tx.expand?.conta?.banco || 'Conta'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold text-foreground">
                            {formatMoeda(tx.valor)}
                          </td>
                          <td className="py-2.5 px-4">
                            {tx.status_pagamento === 'pago' ? (
                              <Badge className="bg-emerald-600 text-white text-[10px] gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Pago
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-amber-400 text-amber-700 bg-amber-50 text-[10px] gap-1"
                              >
                                <Clock className="w-3 h-3" /> Pendente
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {tx.status_pagamento === 'pendente' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300 gap-1"
                                onClick={() => {
                                  setTxParaBaixa(tx)
                                  setModalBaixaOpen(true)
                                }}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Baixar
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modais */}
      <RecurringExpenseModal
        open={modalFormOpen}
        onOpenChange={setModalFormOpen}
        expenseToEdit={expenseToEdit}
        accounts={contas}
        categories={categorias}
        subcategories={subcategorias}
        onSuccess={carregarDados}
      />

      <BaixarRecorrenteModal
        open={modalBaixaOpen}
        onOpenChange={setModalBaixaOpen}
        transaction={txParaBaixa}
        onSuccess={carregarDados}
      />
    </div>
  )
}
export default DespesasRecorrentesPage

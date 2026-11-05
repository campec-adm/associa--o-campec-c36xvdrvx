import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  Receipt,
  Plus,
  ArrowLeft,
  Clock,
  CheckCircle2,
  Calendar,
  Building2,
  Tag,
  AlertCircle,
  Loader2,
  Filter,
  Check,
  PlusCircle,
} from 'lucide-react'
import { ReceitaManualModal } from '@/components/finance/ReceitaManualModal'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/hooks/use-toast'
import {
  Account,
  FinanceTransaction,
  FinanceCategory,
  FinanceSubcategory,
  ExtratoRevisaoItem,
} from '@/types/association'
import {
  getAccounts,
  getFinanceTransactions,
  getFinanceCategories,
  getFinanceSubcategories,
  createManualExpense,
  getExtratoRevisaoPendentes,
  resolverExtratoRevisao,
} from '@/services/financeService'

export function DespesasPage() {
  const [activeTab, setActiveTab] = useState<'pendentes' | 'todas'>('pendentes')
  const [loading, setLoading] = useState(true)

  // Dados
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<FinanceCategory[]>([])
  const [subcategories, setSubcategories] = useState<FinanceSubcategory[]>([])
  const [pendentes, setPendentes] = useState<ExtratoRevisaoItem[]>([])
  const [despesasConfirmadas, setDespesasConfirmadas] = useState<FinanceTransaction[]>([])

  // Filtros
  const [selectedConta, setSelectedConta] = useState<string>('todas')

  // Modal Nova Receita Manual
  const [receitaModalOpen, setReceitaModalOpen] = useState(false)

  // Modal Nova Despesa Manual
  const [manualModalOpen, setManualModalOpen] = useState(false)
  const [manualConta, setManualConta] = useState('')
  const [manualData, setManualData] = useState(new Date().toISOString().substring(0, 10))
  const [manualValor, setManualValor] = useState('')
  const [manualDescricao, setManualDescricao] = useState('')
  const [manualFornecedor, setManualFornecedor] = useState('')
  const [manualCatId, setManualCatId] = useState('')
  const [manualSubId, setManualSubId] = useState('')
  const [manualObs, setManualObs] = useState('')
  const [savingManual, setSavingManual] = useState(false)

  // Modal Classificar Despesa Pendente
  const [classificarModalOpen, setClassificarModalOpen] = useState(false)
  const [itemParaClassificar, setItemParaClassificar] = useState<ExtratoRevisaoItem | null>(null)
  const [classCatId, setClassCatId] = useState('')
  const [classSubId, setClassSubId] = useState('')
  const [classFornecedor, setClassFornecedor] = useState('')
  const [classDescricao, setClassDescricao] = useState('')
  const [classObs, setClassObs] = useState('')
  const [salvandoClassificacao, setSalvandoClassificacao] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const [accs, cats, subs, pends, desps] = await Promise.all([
        getAccounts({ somenteAtivas: true }),
        getFinanceCategories(),
        getFinanceSubcategories(),
        getExtratoRevisaoPendentes({ motivo: 'despesa_pendente' }),
        getFinanceTransactions({ tipo: 'saida' }),
      ])
      setAccounts(accs)
      setCategories(cats)
      setSubcategories(subs)
      setPendentes(pends)
      setDespesasConfirmadas(desps)

      if (accs.length > 0 && !manualConta) {
        setManualConta(accs[0].id)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar despesas'
      toast({
        title: 'Erro ao carregar despesas',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  const formatDate = (iso: string) => {
    if (!iso) return '-'
    const part = iso.substring(0, 10).split('-')
    if (part.length === 3) return `${part[2]}/${part[1]}/${part[0]}`
    return iso
  }

  const handleOpenManual = () => {
    setManualData(new Date().toISOString().substring(0, 10))
    setManualValor('')
    setManualDescricao('')
    setManualFornecedor('')
    // Buscar categoria padrão de despesa
    const defaultCat = categories.find((c) => c.tipo === 'despesa')
    setManualCatId(defaultCat ? defaultCat.id : '')
    setManualSubId('')
    setManualObs('')
    setManualModalOpen(true)
  }

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault()
    const num = parseFloat(manualValor.replace(/\./g, '').replace(',', '.'))
    if (!manualConta || isNaN(num) || num <= 0 || !manualDescricao.trim()) {
      toast({
        title: 'Campos obrigatórios',
        description: 'Preencha conta, valor e descrição da despesa.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSavingManual(true)
      await createManualExpense({
        conta: manualConta,
        data: manualData,
        valor: num,
        descricao: manualDescricao.trim(),
        fornecedor: manualFornecedor.trim(),
        categoria_rel: manualCatId || undefined,
        subcategoria_rel: manualSubId || undefined,
        observacao: manualObs.trim(),
      })
      toast({
        title: 'Despesa registrada com sucesso!',
        description: `${formatCurrency(num)} debitado da conta.`,
      })
      setManualModalOpen(false)
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar despesa'
      toast({
        title: 'Erro ao registrar despesa',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSavingManual(false)
    }
  }

  const handleOpenClassificar = (item: ExtratoRevisaoItem) => {
    setItemParaClassificar(item)
    setClassDescricao(item.descricao)
    setClassFornecedor('')
    const defaultCat = categories.find((c) => c.tipo === 'despesa')
    setClassCatId(defaultCat ? defaultCat.id : '')
    setClassSubId('')
    setClassObs('')
    setClassificarModalOpen(true)
  }

  const handleSalvarClassificacao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemParaClassificar) return

    try {
      setSalvandoClassificacao(true)
      const res = await resolverExtratoRevisao({
        revisao_id: itemParaClassificar.id,
        acao: 'classificar_despesa',
        categoria_id: classCatId || undefined,
        subcategoria_id: classSubId || undefined,
        fornecedor: classFornecedor.trim() || undefined,
        descricao: classDescricao.trim() || undefined,
        observacao: classObs.trim() || undefined,
      })

      if (!res.success) {
        throw new Error(res.error || 'Falha ao classificar despesa')
      }

      toast({
        title: 'Despesa confirmada com sucesso!',
        description: 'O lançamento de saída foi registrado na conta bancária.',
      })
      setClassificarModalOpen(false)
      setItemParaClassificar(null)
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao classificar'
      toast({
        title: 'Erro ao classificar despesa',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSalvandoClassificacao(false)
    }
  }

  const filteredPendentes = pendentes.filter((p) => {
    if (selectedConta !== 'todas' && p.conta !== selectedConta) return false
    return true
  })

  const filteredConfirmadas = despesasConfirmadas.filter((d) => {
    if (selectedConta !== 'todas' && d.conta !== selectedConta) return false
    return true
  })

  const despesaCategories = categories.filter((c) => c.tipo === 'despesa')
  const manualSubcategories = subcategories.filter((s) => s.categoria === manualCatId)
  const classSubcategories = subcategories.filter((s) => s.categoria === classCatId)

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Link to="/financeiro">
              <Button variant="ghost" size="sm" className="h-8 gap-1 text-slate-600">
                <ArrowLeft className="h-4 w-4" />
                Voltar
              </Button>
            </Link>
            <h1 className="text-2xl font-bold text-slate-800">Controle de Despesas</h1>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Classifique saídas importadas de extratos e lance despesas manuais do caixa
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/financeiro/categorias">
            <Button variant="outline" className="border-slate-300 text-slate-700 gap-1.5">
              <Tag className="h-4 w-4" />
              Plano de Contas
            </Button>
          </Link>
          <Button
            onClick={() => setReceitaModalOpen(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-xs"
          >
            <PlusCircle className="h-4 w-4" />
            Nova Receita Manual
          </Button>
          <Button
            onClick={handleOpenManual}
            className="bg-rose-700 hover:bg-rose-800 text-white gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Lançar Despesa Manual
          </Button>
        </div>
      </div>

      {/* Barra de Filtro de Conta */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <Filter className="h-4 w-4 text-slate-400" />
            <span>Filtrar por Conta:</span>
            <Select value={selectedConta} onValueChange={setSelectedConta}>
              <SelectTrigger className="w-[220px] h-9">
                <SelectValue placeholder="Todas as contas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as Contas</SelectItem>
                {accounts.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id}>
                    {acc.apelido} ({acc.tipo})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
              Pendentes de Classificação: <strong>{filteredPendentes.length}</strong>
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" />
              Confirmadas: <strong>{filteredConfirmadas.length}</strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'pendentes' | 'todas')}>
        <TabsList className="bg-slate-100 p-1">
          <TabsTrigger value="pendentes" className="gap-2 relative">
            <Clock className="h-4 w-4 text-amber-600" />
            Pendentes de Classificação
            {filteredPendentes.length > 0 && (
              <Badge className="bg-amber-500 text-white text-[10px] px-1.5 py-0 h-4">
                {filteredPendentes.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="todas" className="gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Despesas Confirmadas (Saídas)
          </TabsTrigger>
        </TabsList>

        {/* Tab: Pendentes de Classificação */}
        <TabsContent value="pendentes" className="mt-4">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="py-4 px-6 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-800">
                Saídas Importadas Aguardando Classificação
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Atribua fornecedor, categoria e subcategoria para oficializar como lançamento de
                saída na conta.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-0">
              {loading ? (
                <div className="flex items-center justify-center p-12">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-400 mr-2" />
                  <span className="text-sm text-slate-500">Carregando fila...</span>
                </div>
              ) : filteredPendentes.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">
                  Nenhuma despesa pendente de classificação no momento.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="w-[100px]">Data</TableHead>
                      <TableHead>Conta</TableHead>
                      <TableHead>Descrição do Extrato</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                      <TableHead className="text-right w-[140px]">Ação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPendentes.map((item) => (
                      <TableRow key={item.id} className="hover:bg-amber-50/40">
                        <TableCell className="text-xs font-medium text-slate-700">
                          {formatDate(item.data)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            {item.expand?.conta?.apelido || 'Conta'}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-slate-800 font-medium">
                          {item.descricao}
                        </TableCell>
                        <TableCell className="text-xs text-right font-bold text-rose-600">
                          - {formatCurrency(item.valor)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            className="h-8 text-xs bg-teal-700 hover:bg-teal-800 text-white gap-1"
                            onClick={() => handleOpenClassificar(item)}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Classificar
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab: Confirmadas */}
        <TabsContent value="todas" className="mt-4">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="py-4 px-6 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-800">
                Histórico de Despesas Confirmadas
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Todas as saídas ativas com reflexo direto nos saldos bancários.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-0">
              {loading ? (
                <div className="flex items-center justify-center p-12">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-400 mr-2" />
                  <span className="text-sm text-slate-500">Carregando despesas...</span>
                </div>
              ) : filteredConfirmadas.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">
                  Nenhuma despesa confirmada encontrada.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="w-[100px]">Data</TableHead>
                      <TableHead>Conta</TableHead>
                      <TableHead>Descrição / Fornecedor</TableHead>
                      <TableHead>Categoria / Subcategoria</TableHead>
                      <TableHead>Origem</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredConfirmadas.map((tx) => (
                      <TableRow key={tx.id}>
                        <TableCell className="text-xs text-slate-700">
                          {formatDate(tx.data)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-700 font-medium">
                          {tx.expand?.conta?.apelido || 'Conta'}
                        </TableCell>
                        <TableCell className="text-xs text-slate-800">
                          <p className="font-semibold">{tx.descricao}</p>
                          {tx.fornecedor && (
                            <p className="text-[11px] text-slate-500">Fornec.: {tx.fornecedor}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          <Badge
                            variant="outline"
                            className="text-[11px] font-normal border-slate-300"
                          >
                            {tx.categoria || 'Não classificada'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500 capitalize">
                          {tx.origem}
                        </TableCell>
                        <TableCell className="text-xs text-right font-bold text-rose-600">
                          - {formatCurrency(Number(tx.valor || 0))}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal Receita Manual */}
      <ReceitaManualModal
        open={receitaModalOpen}
        onOpenChange={setReceitaModalOpen}
        accounts={accounts}
        categories={categories}
        subcategories={subcategories}
        onSuccess={loadData}
      />

      {/* Modal Despesa Manual */}
      <Dialog open={manualModalOpen} onOpenChange={setManualModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={handleSaveManual}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-rose-700">
                <Receipt className="h-5 w-5" />
                Lançar Despesa Manual
              </DialogTitle>
              <DialogDescription>
                Informe o valor e a conta onde a despesa foi paga (ex: Caixa ou Conta Corrente).
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="mConta">Conta Pagadora *</Label>
                  <Select value={manualConta} onValueChange={setManualConta}>
                    <SelectTrigger id="mConta">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.apelido} ({acc.tipo})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="mData">Data do Pagamento *</Label>
                  <Input
                    id="mData"
                    type="date"
                    value={manualData}
                    onChange={(e) => setManualData(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="mValor">Valor (R$) *</Label>
                  <Input
                    id="mValor"
                    type="text"
                    placeholder="0,00"
                    value={manualValor}
                    onChange={(e) => setManualValor(e.target.value)}
                    required
                  />
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="mForn">Fornecedor / Favorecido</Label>
                  <Input
                    id="mForn"
                    placeholder="Ex: Celesc, Casan, Papelaria..."
                    value={manualFornecedor}
                    onChange={(e) => setManualFornecedor(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="mDesc">Descrição / Histórico *</Label>
                <Input
                  id="mDesc"
                  placeholder="Ex: Pagamento da conta de luz sede"
                  value={manualDescricao}
                  onChange={(e) => setManualDescricao(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="mCat">Categoria *</Label>
                  <Select value={manualCatId} onValueChange={setManualCatId}>
                    <SelectTrigger id="mCat">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {despesaCategories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="mSub">Subcategoria</Label>
                  <Select
                    value={manualSubId}
                    onValueChange={setManualSubId}
                    disabled={!manualCatId || manualSubcategories.length === 0}
                  >
                    <SelectTrigger id="mSub">
                      <SelectValue placeholder="Opcional" />
                    </SelectTrigger>
                    <SelectContent>
                      {manualSubcategories.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="mObs">Observação</Label>
                <Textarea
                  id="mObs"
                  rows={2}
                  placeholder="Detalhes adicionais ou número da nota fiscal"
                  value={manualObs}
                  onChange={(e) => setManualObs(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setManualModalOpen(false)}
                disabled={savingManual}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-rose-700 hover:bg-rose-800 text-white"
                disabled={savingManual}
              >
                {savingManual ? 'Salvando...' : 'Confirmar Saída'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Classificar Despesa Pendente */}
      <Dialog open={classificarModalOpen} onOpenChange={setClassificarModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={handleSalvarClassificacao}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-teal-800">
                <Check className="h-5 w-5" />
                Classificar Despesa Importada
              </DialogTitle>
              <DialogDescription>
                Confirme os dados para efetivar a saída na conta{' '}
                <strong>{itemParaClassificar?.expand?.conta?.apelido}</strong> no valor de{' '}
                <strong className="text-rose-600">
                  {itemParaClassificar ? formatCurrency(itemParaClassificar.valor) : ''}
                </strong>
                .
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="cDesc">Descrição do Lançamento *</Label>
                <Input
                  id="cDesc"
                  value={classDescricao}
                  onChange={(e) => setClassDescricao(e.target.value)}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="cForn">Fornecedor / Beneficiário</Label>
                <Input
                  id="cForn"
                  placeholder="Ex: Companhia de Energia, Supermercado..."
                  value={classFornecedor}
                  onChange={(e) => setClassFornecedor(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="cCat">Categoria *</Label>
                  <Select value={classCatId} onValueChange={setClassCatId}>
                    <SelectTrigger id="cCat">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {despesaCategories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="cSub">Subcategoria</Label>
                  <Select
                    value={classSubId}
                    onValueChange={setClassSubId}
                    disabled={!classCatId || classSubcategories.length === 0}
                  >
                    <SelectTrigger id="cSub">
                      <SelectValue placeholder="Opcional" />
                    </SelectTrigger>
                    <SelectContent>
                      {classSubcategories.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="cObs">Observações</Label>
                <Textarea
                  id="cObs"
                  rows={2}
                  placeholder="Informações adicionais"
                  value={classObs}
                  onChange={(e) => setClassObs(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setClassificarModalOpen(false)}
                disabled={salvandoClassificacao}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-teal-700 hover:bg-teal-800 text-white"
                disabled={salvandoClassificacao}
              >
                {salvandoClassificacao ? 'Salvando...' : 'Efetivar Saída'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
export default DespesasPage

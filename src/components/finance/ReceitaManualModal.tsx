import React, { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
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
import { PlusCircle, Loader2 } from 'lucide-react'
import { Account, FinanceCategory, FinanceSubcategory } from '@/types/association'
import {
  getAccounts,
  getFinanceCategories,
  getFinanceSubcategories,
  createManualRevenue,
} from '@/services/financeService'
import { useToast } from '@/hooks/use-toast'

export interface ReceitaManualModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts?: Account[]
  categories?: FinanceCategory[]
  subcategories?: FinanceSubcategory[]
  onSuccess?: () => void
}

export function ReceitaManualModal({
  open,
  onOpenChange,
  accounts: propAccounts,
  categories: propCategories,
  subcategories: propSubcategories,
  onSuccess,
}: ReceitaManualModalProps) {
  const { toast } = useToast()

  const [accounts, setAccounts] = useState<Account[]>(propAccounts || [])
  const [categories, setCategories] = useState<FinanceCategory[]>(propCategories || [])
  const [subcategories, setSubcategories] = useState<FinanceSubcategory[]>(propSubcategories || [])
  const [loadingInitial, setLoadingInitial] = useState(false)

  // Form states
  const [contaId, setContaId] = useState<string>('')
  const [data, setData] = useState<string>(new Date().toISOString().substring(0, 10))
  const [valor, setValor] = useState<string>('')
  const [descricao, setDescricao] = useState<string>('')
  const [recebedor, setRecebedor] = useState<string>('')
  const [categoriaId, setCategoriaId] = useState<string>('')
  const [subcategoriaId, setSubcategoriaId] = useState<string>('')
  const [observacao, setObservacao] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  // Atualizar quando props mudarem
  useEffect(() => {
    if (propAccounts && propAccounts.length > 0) setAccounts(propAccounts)
  }, [propAccounts])

  useEffect(() => {
    if (propCategories && propCategories.length > 0) setCategories(propCategories)
  }, [propCategories])

  useEffect(() => {
    if (propSubcategories && propSubcategories.length > 0) setSubcategories(propSubcategories)
  }, [propSubcategories])

  // Carregar dados se não passados via props
  useEffect(() => {
    if (!open) return

    const loadMissingData = async () => {
      try {
        setLoadingInitial(true)
        const promises: Promise<unknown>[] = []

        if (!propAccounts || propAccounts.length === 0) {
          promises.push(getAccounts({ somenteAtivas: true }).then((res) => setAccounts(res)))
        }
        if (!propCategories || propCategories.length === 0) {
          promises.push(getFinanceCategories().then((res) => setCategories(res)))
        }
        if (!propSubcategories || propSubcategories.length === 0) {
          promises.push(getFinanceSubcategories().then((res) => setSubcategories(res)))
        }

        if (promises.length > 0) {
          await Promise.all(promises)
        }
      } catch (err) {
        console.error('Erro ao carregar dados auxiliares de receita:', err)
      } finally {
        setLoadingInitial(false)
      }
    }

    loadMissingData()
  }, [open, propAccounts, propCategories, propSubcategories])

  // Resetar / Inicializar formulário ao abrir
  useEffect(() => {
    if (open) {
      const active = accounts.filter((a) => a.ativa)
      if (active.length > 0 && !contaId) {
        setContaId(active[0].id)
      }
      setData(new Date().toISOString().substring(0, 10))
      setValor('')
      setDescricao('')
      setRecebedor('')

      // Categoria padrão de receita
      const receitaCat = categories.find((c) => c.tipo === 'receita')
      setCategoriaId(receitaCat ? receitaCat.id : '')
      setSubcategoriaId('')
      setObservacao('')
    }
  }, [open, accounts, categories])

  const activeAccounts = accounts.filter((a) => a.ativa)
  const receitaCategories = categories.filter((c) => c.tipo === 'receita')
  const filteredSubcategories = subcategories.filter((s) => s.categoria === categoriaId)

  const parseMoeda = (valStr: string) => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const parsed = parseFloat(cleaned)
    return isNaN(parsed) ? 0 : parsed
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!contaId) {
      toast({
        title: 'Conta obrigatória',
        description: 'Selecione a conta de crédito para a receita.',
        variant: 'destructive',
      })
      return
    }

    const valorNum = parseMoeda(valor)
    if (valorNum <= 0) {
      toast({
        title: 'Valor inválido',
        description: 'Informe um valor maior que zero para a receita.',
        variant: 'destructive',
      })
      return
    }

    if (!descricao.trim()) {
      toast({
        title: 'Descrição obrigatória',
        description: 'Preencha a descrição ou histórico da receita.',
        variant: 'destructive',
      })
      return
    }

    try {
      setIsSubmitting(true)
      await createManualRevenue({
        conta: contaId,
        valor: valorNum,
        data,
        descricao: descricao.trim(),
        recebedor: recebedor.trim() || undefined,
        categoria_rel: categoriaId || undefined,
        subcategoria_rel: subcategoriaId || undefined,
        observacao: observacao.trim() || undefined,
      })

      toast({
        title: 'Receita lançada com sucesso!',
        description: `Crédito de R$ ${valorNum.toFixed(2)} registrado na conta.`,
      })
      onOpenChange(false)
      onSuccess?.()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao lançar receita manual',
        description: err instanceof Error ? err.message : 'Falha ao salvar a transação de receita.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-[#0F3A4D] flex items-center gap-2">
            <PlusCircle className="h-6 w-6 text-[#2E9E6B]" />
            Nova Receita Manual
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Lançamento de crédito direto na conta selecionada (ex: doações, rendimentos, eventos ou
            entradas no Caixa físico).
          </DialogDescription>
        </DialogHeader>

        {loadingInitial ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#2E9E6B]" />
            Carregando plano de contas e contas ativas...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 py-2 text-xs">
            {/* Conta e Data */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="recConta" className="text-xs font-semibold text-slate-700">
                  Conta de Crédito (Entrada) *
                </Label>
                <Select value={contaId} onValueChange={setContaId}>
                  <SelectTrigger id="recConta" className="h-9 bg-white text-xs">
                    <SelectValue placeholder="Selecione a conta..." />
                  </SelectTrigger>
                  <SelectContent>
                    {activeAccounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.apelido} ({acc.tipo.toUpperCase()})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="recData" className="text-xs font-semibold text-slate-700">
                  Data do Lançamento *
                </Label>
                <Input
                  id="recData"
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className="h-9 bg-white text-xs"
                  required
                />
              </div>
            </div>

            {/* Valor e Recebedor */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="recValor" className="text-xs font-semibold text-slate-700">
                  Valor (R$) *
                </Label>
                <Input
                  id="recValor"
                  type="text"
                  placeholder="0,00"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  className="h-9 bg-white font-mono text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="recRecebedor" className="text-xs font-semibold text-slate-700">
                  Recebedor / Pagador / Origem
                </Label>
                <Input
                  id="recRecebedor"
                  type="text"
                  placeholder="Ex: Associado, Doador, Patrocinador..."
                  value={recebedor}
                  onChange={(e) => setRecebedor(e.target.value)}
                  className="h-9 bg-white text-xs"
                />
              </div>
            </div>

            {/* Descrição */}
            <div className="space-y-1">
              <Label htmlFor="recDesc" className="text-xs font-semibold text-slate-700">
                Descrição / Histórico *
              </Label>
              <Input
                id="recDesc"
                type="text"
                placeholder="Ex: Doação avulsa para reforma da sede"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                className="h-9 bg-white text-xs"
                required
              />
            </div>

            {/* Categoria e Subcategoria (Grupo Receitas) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="recCat" className="text-xs font-semibold text-slate-700">
                  Categoria (Receitas) *
                </Label>
                <Select
                  value={categoriaId}
                  onValueChange={(val) => {
                    setCategoriaId(val)
                    setSubcategoriaId('')
                  }}
                >
                  <SelectTrigger id="recCat" className="h-9 bg-white text-xs">
                    <SelectValue placeholder="Selecione a categoria..." />
                  </SelectTrigger>
                  <SelectContent>
                    {receitaCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="recSub" className="text-xs font-semibold text-slate-700">
                  Subcategoria
                </Label>
                <Select
                  value={subcategoriaId}
                  onValueChange={setSubcategoriaId}
                  disabled={!categoriaId || filteredSubcategories.length === 0}
                >
                  <SelectTrigger id="recSub" className="h-9 bg-white text-xs">
                    <SelectValue placeholder="Opcional..." />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredSubcategories.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Observação */}
            <div className="space-y-1">
              <Label htmlFor="recObs" className="text-xs font-semibold text-slate-700">
                Observação
              </Label>
              <Textarea
                id="recObs"
                rows={2}
                placeholder="Detalhes complementares do recebimento"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                className="bg-white text-xs"
              />
            </div>

            <DialogFooter className="border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || !contaId}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1.5"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <PlusCircle className="h-4 w-4" />
                    Confirmar Receita
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

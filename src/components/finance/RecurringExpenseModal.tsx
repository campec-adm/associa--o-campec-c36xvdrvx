import React, { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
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
import { Switch } from '@/components/ui/switch'
import { Loader2 } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import type {
  Account,
  FinanceCategory,
  FinanceSubcategory,
  FinanceRecurringExpense,
} from '@/types/association'
import {
  createRecurringExpense,
  updateRecurringExpense,
  CreateRecurringExpenseInput,
} from '@/services/recurringExpensesService'

export interface RecurringExpenseModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  expenseToEdit?: FinanceRecurringExpense | null
  accounts: Account[]
  categories: FinanceCategory[]
  subcategories: FinanceSubcategory[]
  onSuccess: () => void
}

export const RecurringExpenseModal: React.FC<RecurringExpenseModalProps> = ({
  open,
  onOpenChange,
  expenseToEdit,
  accounts,
  categories,
  subcategories,
  onSuccess,
}) => {
  const [loading, setLoading] = useState(false)
  const [descricao, setDescricao] = useState('')
  const [favorecido, setFavorecido] = useState('')
  const [tipoValor, setTipoValor] = useState<'fixo' | 'variavel'>('fixo')
  const [valorBase, setValorBase] = useState('0,00')
  const [contaId, setContaId] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [subcategoriaId, setSubcategoriaId] = useState('')
  const [diaVencimento, setDiaVencimento] = useState('10')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [ativa, setAtiva] = useState(true)
  const [observacao, setObservacao] = useState('')

  useEffect(() => {
    if (expenseToEdit) {
      setDescricao(expenseToEdit.descricao || '')
      setFavorecido(expenseToEdit.favorecido || '')
      setTipoValor(expenseToEdit.tipo_valor || 'fixo')
      setValorBase(
        (expenseToEdit.valor_base || 0).toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      )
      setContaId(expenseToEdit.conta || '')
      setCategoriaId(expenseToEdit.categoria_rel || '')
      setSubcategoriaId(expenseToEdit.subcategoria_rel || '')
      setDiaVencimento(String(expenseToEdit.dia_vencimento || 10))
      setDataInicio(
        expenseToEdit.data_inicio
          ? expenseToEdit.data_inicio.substring(0, 10)
          : new Date().toISOString().substring(0, 10),
      )
      setDataFim(expenseToEdit.data_fim ? expenseToEdit.data_fim.substring(0, 10) : '')
      setAtiva(expenseToEdit.ativa !== false)
      setObservacao(expenseToEdit.observacao || '')
    } else {
      setDescricao('')
      setFavorecido('')
      setTipoValor('fixo')
      setValorBase('0,00')
      setContaId(accounts[0]?.id || '')
      setCategoriaId('')
      setSubcategoriaId('')
      setDiaVencimento('10')
      setDataInicio(new Date().toISOString().substring(0, 10))
      setDataFim('')
      setAtiva(true)
      setObservacao('')
    }
  }, [expenseToEdit, open, accounts])

  const despesaCategorias = categories.filter((c) => c.tipo === 'despesa')
  const subcategoriasFiltradas = subcategories.filter(
    (s) => !categoriaId || s.categoria === categoriaId,
  )

  const parseValor = (valStr: string): number => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const n = parseFloat(cleaned)
    return isNaN(n) ? 0 : n
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!descricao.trim()) {
      toast({
        title: 'Descrição obrigatória',
        description: 'Informe uma descrição para a despesa recorrente.',
        variant: 'destructive',
      })
      return
    }

    if (!contaId) {
      toast({
        title: 'Conta obrigatória',
        description: 'Selecione a conta bancária de onde a despesa será debitada.',
        variant: 'destructive',
      })
      return
    }

    const dia = parseInt(diaVencimento, 10)
    if (isNaN(dia) || dia < 1 || dia > 31) {
      toast({
        title: 'Dia inválido',
        description: 'O dia do vencimento deve estar entre 1 e 31.',
        variant: 'destructive',
      })
      return
    }

    const valorNum = parseValor(valorBase)
    if (tipoValor === 'fixo' && valorNum <= 0) {
      toast({
        title: 'Valor fixo obrigatório',
        description: 'Para despesas de valor fixo, informe um valor base maior que zero.',
        variant: 'destructive',
      })
      return
    }

    setLoading(true)
    try {
      const payload: CreateRecurringExpenseInput = {
        descricao: descricao.trim(),
        favorecido: favorecido.trim() || undefined,
        tipo_valor: tipoValor,
        valor_base: valorNum,
        conta: contaId,
        categoria_rel: categoriaId || undefined,
        subcategoria_rel: subcategoriaId || undefined,
        dia_vencimento: dia,
        periodicidade: 'mensal',
        data_inicio: dataInicio || new Date().toISOString().substring(0, 10),
        data_fim: dataFim || undefined,
        ativa,
        observacao: observacao.trim() || undefined,
      }

      if (expenseToEdit) {
        await updateRecurringExpense(expenseToEdit.id, payload)
        toast({
          title: 'Despesa atualizada',
          description: `A despesa "${descricao}" foi atualizada com sucesso.`,
        })
      } else {
        await createRecurringExpense(payload)
        toast({
          title: 'Despesa cadastrada',
          description: `A despesa recorrente "${descricao}" foi criada com sucesso.`,
        })
      }

      onSuccess()
      onOpenChange(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar despesa'
      toast({
        title: 'Erro ao salvar',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {expenseToEdit ? 'Editar Despesa Recorrente' : 'Nova Despesa Recorrente'}
          </DialogTitle>
          <DialogDescription>
            Configure as regras de débito mensal automático. Despesas de valor variável serão
            projetadas com base no último valor efetivado.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="rec-descricao">
                Descrição da Despesa <span className="text-red-500">*</span>
              </Label>
              <Input
                id="rec-descricao"
                placeholder="Ex: Aluguel da Sede, Energia Elétrica, Folha de Pagamento"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-favorecido">Favorecido / Fornecedor</Label>
              <Input
                id="rec-favorecido"
                placeholder="Ex: Celesc, Sabesp, Fellipe..."
                value={favorecido}
                onChange={(e) => setFavorecido(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-conta">
                Conta de Saída <span className="text-red-500">*</span>
              </Label>
              <Select value={contaId} onValueChange={setContaId}>
                <SelectTrigger id="rec-conta">
                  <SelectValue placeholder="Selecione a conta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.apelido || acc.banco}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-tipo-valor">
                Tipo do Valor <span className="text-red-500">*</span>
              </Label>
              <Select
                value={tipoValor}
                onValueChange={(v) => setTipoValor(v as 'fixo' | 'variavel')}
              >
                <SelectTrigger id="rec-tipo-valor">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fixo">Fixo (mesmo valor todo mês)</SelectItem>
                  <SelectItem value="variavel">
                    Variável (projeta pelo último valor efetivado)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-valor-base">
                {tipoValor === 'fixo' ? 'Valor Mensal Fixo (R$)' : 'Valor Estimado / Inicial (R$)'}
              </Label>
              <Input
                id="rec-valor-base"
                placeholder="0,00"
                value={valorBase}
                onChange={(e) => setValorBase(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {tipoValor === 'fixo'
                  ? 'Valor que será gerado automaticamente a cada competência.'
                  : 'Opcional. Se preenchido, serve de estimativa inicial até o primeiro pagamento real.'}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-dia-vencimento">
                Dia do Vencimento <span className="text-red-500">*</span>
              </Label>
              <Input
                id="rec-dia-vencimento"
                type="number"
                min={1}
                max={31}
                value={diaVencimento}
                onChange={(e) => setDiaVencimento(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Dia do mês em que o lançamento previsto deve vencer.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-categoria">Categoria (Plano de Contas)</Label>
              <Select
                value={categoriaId || 'none'}
                onValueChange={(v) => {
                  setCategoriaId(v === 'none' ? '' : v)
                  setSubcategoriaId('')
                }}
              >
                <SelectTrigger id="rec-categoria">
                  <SelectValue placeholder="Selecione a categoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhuma categoria</SelectItem>
                  {despesaCategorias.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-subcategoria">Subcategoria</Label>
              <Select
                value={subcategoriaId || 'none'}
                onValueChange={(v) => setSubcategoriaId(v === 'none' ? '' : v)}
                disabled={!categoriaId}
              >
                <SelectTrigger id="rec-subcategoria">
                  <SelectValue placeholder="Selecione a subcategoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhuma subcategoria</SelectItem>
                  {subcategoriasFiltradas.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-data-inicio">Data de Início</Label>
              <Input
                id="rec-data-inicio"
                type="date"
                value={dataInicio}
                onChange={(e) => setDataInicio(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rec-data-fim">Data de Fim (Opcional)</Label>
              <Input
                id="rec-data-fim"
                type="date"
                value={dataFim}
                onChange={(e) => setDataFim(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Deixe em branco para recorrência contínua/indeterminada.
              </p>
            </div>

            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/30">
                <div className="space-y-0.5">
                  <Label htmlFor="rec-ativa" className="text-base font-medium">
                    Despesa Ativa
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Quando desativada, a rotina noturna não gerará lançamentos desta despesa.
                  </p>
                </div>
                <Switch id="rec-ativa" checked={ativa} onCheckedChange={setAtiva} />
              </div>
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="rec-observacao">Observações Internas</Label>
              <Textarea
                id="rec-observacao"
                rows={2}
                placeholder="Ex: Débito automático cadastrado no Santander; contrato nº 12345..."
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={loading} className="gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {expenseToEdit ? 'Salvar Alterações' : 'Cadastrar Recorrente'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

import React, { useState } from 'react'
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
import { Loader2, CheckCircle2 } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import type { FinanceTransaction } from '@/types/association'
import { baixarLancamentoRecorrente } from '@/services/recurringExpensesService'

export interface BaixarRecorrenteModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  transaction: FinanceTransaction | null
  onSuccess: () => void
}

export const BaixarRecorrenteModal: React.FC<BaixarRecorrenteModalProps> = ({
  open,
  onOpenChange,
  transaction,
  onSuccess,
}) => {
  const [loading, setLoading] = useState(false)
  const [dataPagamento, setDataPagamento] = useState(new Date().toISOString().substring(0, 10))
  const [valorEfetivo, setValorEfetivo] = useState(
    transaction?.valor
      ? transaction.valor.toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : '0,00',
  )

  React.useEffect(() => {
    if (transaction) {
      setDataPagamento(new Date().toISOString().substring(0, 10))
      setValorEfetivo(
        transaction.valor.toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      )
    }
  }, [transaction, open])

  if (!transaction) return null

  const parseValor = (valStr: string): number => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const n = parseFloat(cleaned)
    return isNaN(n) ? 0 : n
  }

  const handleConfirmarBaixa = async (e: React.FormEvent) => {
    e.preventDefault()
    const valorNum = parseValor(valorEfetivo)
    if (valorNum <= 0) {
      toast({
        title: 'Valor inválido',
        description: 'Informe o valor efetivamente pago.',
        variant: 'destructive',
      })
      return
    }

    setLoading(true)
    try {
      await baixarLancamentoRecorrente({
        transactionId: transaction.id,
        dataPagamento,
        valor: valorNum,
      })

      toast({
        title: 'Despesa baixada com sucesso',
        description: `O lançamento "${transaction.descricao}" foi marcado como pago. O último valor da recorrente foi atualizado.`,
      })

      onSuccess()
      onOpenChange(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao baixar despesa'
      toast({
        title: 'Erro ao dar baixa',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            Marcar Despesa como Paga
          </DialogTitle>
          <DialogDescription>
            Confirme a data e o valor efetivamente debitado para dar baixa neste lançamento
            recorrente.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirmarBaixa} className="space-y-4 py-2">
          <div className="p-3 rounded-lg border bg-muted/20 text-sm space-y-1">
            <p className="font-medium text-foreground">{transaction.descricao}</p>
            <p className="text-xs text-muted-foreground">
              Conta:{' '}
              <span className="font-semibold text-foreground">
                {transaction.expand?.conta?.apelido ||
                  transaction.expand?.conta?.banco ||
                  'Conta Bancária'}
              </span>
            </p>
            {transaction.competencia && (
              <p className="text-xs text-muted-foreground">
                Competência: <span className="font-semibold">{transaction.competencia}</span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="baixa-data">Data Efetiva do Pagamento</Label>
            <Input
              id="baixa-data"
              type="date"
              value={dataPagamento}
              onChange={(e) => setDataPagamento(e.target.value)}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="baixa-valor">Valor Efetivamente Pago (R$)</Label>
            <Input
              id="baixa-valor"
              value={valorEfetivo}
              onChange={(e) => setValorEfetivo(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              Se for despesa de valor variável, este valor será salvo como a nova projeção para os
              próximos meses.
            </p>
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
            <Button
              type="submit"
              disabled={loading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              Confirmar Baixa
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

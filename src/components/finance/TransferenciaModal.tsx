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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Account } from '@/types/association'
import { executarTransferenciaEntreContas } from '@/services/financeService'
import { useToast } from '@/hooks/use-toast'
import { ArrowLeftRight, CheckCircle2 } from 'lucide-react'

interface TransferenciaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: Account[]
  onSuccess: () => void
}

export function TransferenciaModal({
  open,
  onOpenChange,
  accounts,
  onSuccess,
}: TransferenciaModalProps) {
  const { toast } = useToast()

  const activeAccounts = accounts.filter((a) => a.ativa)

  const [origemId, setOrigemId] = useState<string>('')
  const [destinoId, setDestinoId] = useState<string>('')
  const [valor, setValor] = useState<string>('')
  const [data, setData] = useState<string>(new Date().toISOString().substring(0, 10))
  const [observacao, setObservacao] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  useEffect(() => {
    if (open) {
      if (activeAccounts.length >= 2) {
        setOrigemId(activeAccounts[0].id)
        setDestinoId(activeAccounts[1].id)
      } else if (activeAccounts.length === 1) {
        setOrigemId(activeAccounts[0].id)
        setDestinoId('')
      }
      setValor('')
      setData(new Date().toISOString().substring(0, 10))
      setObservacao('')
    }
  }, [open])

  const parseMoeda = (valStr: string) => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const parsed = parseFloat(cleaned)
    return isNaN(parsed) ? 0 : parsed
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!origemId || !destinoId) {
      toast({
        title: 'Contas obrigatórias',
        description: 'Selecione a conta de origem e a conta de destino.',
        variant: 'destructive',
      })
      return
    }

    if (origemId === destinoId) {
      toast({
        title: 'Contas iguais',
        description: 'A conta de origem e destino devem ser diferentes.',
        variant: 'destructive',
      })
      return
    }

    const valorNum = parseMoeda(valor)
    if (valorNum <= 0) {
      toast({
        title: 'Valor inválido',
        description: 'Informe um valor maior que zero para a transferência.',
        variant: 'destructive',
      })
      return
    }

    try {
      setIsSubmitting(true)
      await executarTransferenciaEntreContas({
        contaOrigemId: origemId,
        contaDestinoId: destinoId,
        valor: valorNum,
        data,
        observacao,
      })

      toast({
        title: 'Transferência Realizada',
        description: `Transferência de R$ ${valorNum.toFixed(2)} executada e vinculada entre as contas com sucesso!`,
      })
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro na transferência',
        description:
          err instanceof Error ? err.message : 'Falha ao processar a transferência interna.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-[#0F3A4D] flex items-center gap-2">
            <ArrowLeftRight className="h-6 w-6 text-[#2E9E6B]" />
            Transferência entre Contas
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Movimento interno entre contas da associação. Gera saída na origem e entrada no destino
            vinculadas como uma única movimentação interna.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2 text-xs">
          {/* Conta de Origem */}
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Conta de Origem (Saída) *
            </Label>
            <Select value={origemId} onValueChange={setOrigemId}>
              <SelectTrigger className="h-9 bg-white text-xs">
                <SelectValue placeholder="Selecione a conta de origem..." />
              </SelectTrigger>
              <SelectContent>
                {activeAccounts.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id} disabled={acc.id === destinoId}>
                    {acc.apelido} ({acc.tipo.toUpperCase()})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Conta de Destino */}
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Conta de Destino (Entrada) *
            </Label>
            <Select value={destinoId} onValueChange={setDestinoId}>
              <SelectTrigger className="h-9 bg-white text-xs">
                <SelectValue placeholder="Selecione a conta de destino..." />
              </SelectTrigger>
              <SelectContent>
                {activeAccounts.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id} disabled={acc.id === origemId}>
                    {acc.apelido} ({acc.tipo.toUpperCase()})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Valor e Data */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Valor (R$) *</Label>
              <Input
                type="text"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                placeholder="0,00"
                className="h-9 bg-white font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Data do Movimento *</Label>
              <Input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="h-9 bg-white text-xs"
              />
            </div>
          </div>

          {/* Observação */}
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Observação / Motivo (opcional)
            </Label>
            <Input
              type="text"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Ex.: Sangria de caixa para depósito bancário"
              className="h-9 bg-white text-xs"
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
              disabled={isSubmitting || !origemId || !destinoId}
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-1.5"
            >
              {isSubmitting ? (
                'Transferindo...'
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" />
                  Confirmar Transferência
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

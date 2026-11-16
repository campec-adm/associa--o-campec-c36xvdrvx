import React, { useState, useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { Payment } from '@/types/association'
import { estornarPagamento, isPagamentoAsaas } from '@/services/estornoPagamento'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  payment: Payment | null
  onSuccess: () => void
}

export function EstornarPagamentoModal({ open, onOpenChange, payment, onSuccess }: Props) {
  const { toast } = useToast()
  const [motivo, setMotivo] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) setMotivo('')
  }, [open])

  if (!payment) return null

  const bloqueadoAsaas = isPagamentoAsaas(payment)
  const temRecibo = !!(payment as Payment & { numero_recibo?: string }).numero_recibo

  const handleConfirm = async () => {
    if (bloqueadoAsaas) return
    if (!motivo.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Informe o motivo do estorno para continuar.',
        variant: 'destructive',
      })
      return
    }
    setSaving(true)
    try {
      await estornarPagamento(payment, motivo)
      toast({
        title: 'Pagamento estornado',
        description: 'O pagamento foi marcado como estornado.',
      })
      onOpenChange(false)
      onSuccess()
    } catch (err) {
      toast({
        title: 'Erro ao estornar',
        description: 'Não foi possível estornar o pagamento.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-red-600 p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#0F3A4D]">Estornar Pagamento</DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            O pagamento de {payment.expand?.member?.nome || 'associado'} (competência{' '}
            {payment.mes_referencia}, R$ {payment.valor.toFixed(2)}) voltará a ficar sem quitação.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          {bloqueadoAsaas && (
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Cancelamento deve ser feito no Asaas + sincronização. Este pagamento veio do Asaas e
                não pode ser estornado manualmente.
              </span>
            </div>
          )}
          {temRecibo && (
            <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Este pagamento possui recibo nº{' '}
                {(payment as Payment & { numero_recibo?: string }).numero_recibo}. O recibo ficará
                invalidado; o número não será apagado nem reutilizado.
              </span>
            </div>
          )}
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Motivo do estorno <span className="text-red-600">*</span>
            </label>
            <Textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: lançado por engano"
              disabled={bloqueadoAsaas}
              className="bg-white"
            />
          </div>
        </div>

        <DialogFooter className="border-t border-slate-100 pt-3">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={saving || bloqueadoAsaas || !motivo.trim()}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            {saving ? 'Estornando...' : 'Confirmar Estorno'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

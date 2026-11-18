import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AlertTriangle, Undo2 } from 'lucide-react'
import type { Payment } from '@/types/association'
import {
  desfazerEstornoPagamento,
  temSnapshotRestauravel,
  type EstornoSnapshot,
} from '@/services/estornoPagamento'

interface DesfazerEstornoModalProps {
  payment: Payment | null
  usuarioNome: string
  open: boolean
  onClose: () => void
  onSucesso: () => void
}

function parseValorBrl(txt: string): number {
  return Number(txt.replace(/\./g, '').replace(',', '.'))
}

export function DesfazerEstornoModal({
  payment,
  usuarioNome,
  open,
  onClose,
  onSucesso,
}: DesfazerEstornoModalProps) {
  const [motivo, setMotivo] = useState('')
  const [dataManual, setDataManual] = useState('')
  const [valorManual, setValorManual] = useState('')
  const [processando, setProcessando] = useState(false)
  const [erro, setErro] = useState('')

  const temSnapshot = payment ? temSnapshotRestauravel(payment) : false
  const temAsaas = !!payment?.asaas_payment_id
  const snap = (payment?.estorno_snapshot || null) as EstornoSnapshot | null

  useEffect(() => {
    if (open) {
      setMotivo('')
      setDataManual('')
      setValorManual('')
      setErro('')
      setProcessando(false)
    }
  }, [open])

  if (!payment) return null

  const handleConfirmar = async () => {
    setErro('')
    if (!motivo.trim()) {
      setErro('Informe o motivo do desfazimento.')
      return
    }
    if (!temSnapshot) {
      if (!dataManual) {
        setErro('Sem snapshot do estorno: informe a data de pagamento a restaurar.')
        return
      }
      if (!valorManual || parseValorBrl(valorManual) <= 0) {
        setErro('Sem snapshot do estorno: informe o valor total pago a restaurar.')
        return
      }
    }
    setProcessando(true)
    try {
      await desfazerEstornoPagamento(
        payment,
        motivo,
        usuarioNome,
        temSnapshot
          ? undefined
          : { data_pagamento: dataManual, valor_total_pago: parseValorBrl(valorManual) },
      )
      onSucesso()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao desfazer o estorno.')
    } finally {
      setProcessando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Undo2 className="h-5 w-5" /> Desfazer estorno
          </DialogTitle>
          <DialogDescription>
            Cancela o estorno feito por erro do operador. A ação restaura o status, a data de
            pagamento e o valor total pago registrados antes do estorno e fica auditada (usuário,
            data e motivo).
          </DialogDescription>
        </DialogHeader>

        {payment && (
          <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <div className="font-medium">{payment.nome || 'Sem nome'}</div>
            <div className="text-muted-foreground">
              Competência: {payment.mes_referencia ? payment.mes_referencia.slice(0, 7) : '—'} ·
              Valor: R$ {(payment.valor ?? 0).toFixed(2)}
            </div>
            {temSnapshot && snap && (
              <div className="text-muted-foreground">
                Snapshot do estorno: data {snap.data_pagamento || '—'} · valor R${' '}
                {(snap.valor_total_pago ?? 0).toFixed(2)}
              </div>
            )}
          </div>
        )}

        {temAsaas && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Cobrança no Asaas</AlertTitle>
            <AlertDescription>
              Este pagamento tem cobrança vinculada no Asaas ({payment.asaas_payment_id}). Após
              desfazer, confira a situação da cobrança lá — o Asaas NÃO é alterado.
            </AlertDescription>
          </Alert>
        )}

        {temSnapshot ? (
          <div className="rounded-md border bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            Snapshot do estorno encontrado: a data e o valor originais serão restaurados
            automaticamente.
          </div>
        ) : (
          <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-800">
              <AlertTriangle className="h-4 w-4" />
              Sem snapshot: informe data e valor manualmente
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="desf-data">Data de pagamento</Label>
                <Input
                  id="desf-data"
                  type="date"
                  value={dataManual}
                  onChange={(e) => setDataManual(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="desf-valor">Valor total pago (R$)</Label>
                <Input
                  id="desf-valor"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={valorManual}
                  onChange={(e) => setValorManual(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="desf-motivo">Motivo do desfazimento *</Label>
          <Textarea
            id="desf-motivo"
            placeholder="Ex.: Estorno lançado por engano — baixa era correta"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </div>

        {erro && <p className="text-sm text-destructive">{erro}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={processando}>
            Cancelar
          </Button>
          <Button onClick={handleConfirmar} disabled={processando}>
            {processando ? 'Desfazendo…' : 'Confirmar desfazimento'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

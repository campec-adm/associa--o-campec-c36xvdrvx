import { useState } from 'react'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Loader2 } from 'lucide-react'
import { createAccount } from '@/services/financeService'
import { Account, AccountTipo } from '@/types/association'
import { toast } from '@/hooks/use-toast'

export interface QuickCreateAccountModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialName?: string
  onAccountCreated: (account: Account) => void
}

export function QuickCreateAccountModal({
  open,
  onOpenChange,
  initialName = '',
  onAccountCreated,
}: QuickCreateAccountModalProps) {
  const [apelido, setApelido] = useState(initialName)
  const [tipo, setTipo] = useState<AccountTipo>('investimento')
  const [saldoInicial, setSaldoInicial] = useState('0')
  const [saving, setSaving] = useState(false)

  const handleCreate = async () => {
    if (!apelido.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Informe o nome da conta bancária.',
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      const nova = await createAccount({
        apelido: apelido.trim(),
        tipo,
        saldo_inicial: parseFloat(saldoInicial.replace(',', '.')) || 0,
        ativa: true,
      })
      toast({
        title: 'Conta criada com sucesso',
        description: `A conta "${nova.apelido}" foi cadastrada como ${tipo}.`,
      })
      onAccountCreated(nova)
      onOpenChange(false)
    } catch (err: any) {
      toast({
        title: 'Erro ao criar conta',
        description: err?.message || 'Falha ao cadastrar nova conta.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle>Nova Conta Financeira</DialogTitle>
          <DialogDescription>
            Cadastre rapidamente uma conta para associar aos lançamentos do balancete.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="acc-name">Nome / Apelido da Conta</Label>
            <Input
              id="acc-name"
              value={apelido}
              onChange={(e) => setApelido(e.target.value)}
              placeholder="Ex.: Aplicação RF LP ou CDB Santander"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="acc-type">Tipo de Conta</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as AccountTipo)}>
              <SelectTrigger id="acc-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="corrente">Conta Corrente</SelectItem>
                <SelectItem value="investimento">Investimento / Aplicação Financeira</SelectItem>
                <SelectItem value="caixa">Caixa Físico / Caixinha</SelectItem>
                <SelectItem value="virtual">Virtual / Gateway</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {tipo === 'investimento' && (
                <Badge
                  variant="outline"
                  className="mt-1 text-xs font-normal border-amber-300 text-amber-700 bg-amber-50"
                >
                  Ideal para Rende Fácil, CDB, Aplicação RF e Poupança
                </Badge>
              )}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="acc-saldo">Saldo Inicial de Referência (R$)</Label>
            <Input
              id="acc-saldo"
              value={saldoInicial}
              onChange={(e) => setSaldoInicial(e.target.value)}
              placeholder="0,00"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleCreate} disabled={saving} className="gap-2">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Salvar e Mapear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

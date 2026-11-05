import { useState, useEffect } from 'react'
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
import { Loader2, Plus, Building2, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react'
import { createAccount, getBanks, createBank } from '@/services/financeService'
import { Account, AccountTipo, Bank } from '@/types/association'
import { toast } from '@/hooks/use-toast'

export interface QuickCreateAccountModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialName?: string
  onAccountCreated: (account: Account) => void
  onBankCreated?: (bank: Bank) => void
}

export function QuickCreateAccountModal({
  open,
  onOpenChange,
  initialName = '',
  onAccountCreated,
  onBankCreated,
}: QuickCreateAccountModalProps) {
  const [apelido, setApelido] = useState(initialName)
  const [tipo, setTipo] = useState<AccountTipo>('investimento')
  const [saldoInicial, setSaldoInicial] = useState('0')
  const [bancoId, setBancoId] = useState<string>('none')
  const [banks, setBanks] = useState<Bank[]>([])
  const [loadingBanks, setLoadingBanks] = useState(false)
  const [saving, setSaving] = useState(false)

  // Sub-fluxo para criação inline de novo banco
  const [showNewBankForm, setShowNewBankForm] = useState(false)
  const [newBankNome, setNewBankNome] = useState('')
  const [newBankCodigo, setNewBankCodigo] = useState('')
  const [savingBank, setSavingBank] = useState(false)

  // Sincronizar estado inicial ao abrir modal
  useEffect(() => {
    if (open) {
      setApelido(initialName)
      // Inferir tipo inicial a partir do nome
      const lower = initialName.toLowerCase()
      if (lower.includes('caixa') || lower.includes('caixinha') || lower.includes('dinheiro')) {
        setTipo('caixa')
        setBancoId('none')
      } else if (
        lower.includes('cdb') ||
        lower.includes('rende fácil') ||
        lower.includes('rende facil') ||
        lower.includes('aplicação') ||
        lower.includes('aplicacao') ||
        lower.includes('investimento') ||
        lower.includes('poupança') ||
        lower.includes('poupanca') ||
        lower.includes('rf')
      ) {
        setTipo('investimento')
      } else if (lower.includes('asaas') || lower.includes('gateway')) {
        setTipo('virtual')
      } else {
        setTipo('corrente')
      }

      setSaldoInicial('0')
      setShowNewBankForm(false)
      setNewBankNome('')
      setNewBankCodigo('')
      loadBanks()
    }
  }, [open, initialName])

  const loadBanks = async (selectBankIdAfter?: string) => {
    try {
      setLoadingBanks(true)
      const list = await getBanks()
      setBanks(list)

      if (selectBankIdAfter) {
        setBancoId(selectBankIdAfter)
      } else if (initialName) {
        // Tentar inferir banco correspondente pelo nome da conta caso ainda não haja um selecionado
        const lower = initialName.toLowerCase()
        const matched = list.find((b) => {
          const bNome = b.nome.toLowerCase()
          return (
            lower.includes(bNome) ||
            (lower.includes('bb') && (bNome.includes('brasil') || b.codigo === '001')) ||
            (lower.includes('brasil') && bNome.includes('brasil')) ||
            (lower.includes('santander') && bNome.includes('santander')) ||
            (lower.includes('asaas') && bNome.includes('asaas')) ||
            (lower.includes('caixa') && !lower.includes('caixa sede') && bNome.includes('caixa'))
          )
        })
        if (matched) {
          setBancoId(matched.id)
        }
      }
    } catch (err) {
      console.error('Erro ao carregar bancos:', err)
    } finally {
      setLoadingBanks(false)
    }
  }

  // Verifica se o banco é obrigatório para o tipo selecionado
  // Banco é obrigatório para conta-corrente e investimento/aplicação; dispensado para caixa.
  const isBancoRequired = tipo === 'corrente' || tipo === 'investimento'

  // Criar banco inline
  const handleCreateNewBank = async () => {
    const cleanNome = newBankNome.trim()
    const cleanCodigo = newBankCodigo.trim()

    if (!cleanNome || !cleanCodigo) {
      toast({
        title: 'Dados do banco incompletos',
        description: 'Informe o nome e o código de compensação do banco (ex: Santander / 033).',
        variant: 'destructive',
      })
      return
    }

    setSavingBank(true)
    try {
      const created = await createBank({
        nome: cleanNome,
        codigo: cleanCodigo,
      })
      toast({
        title: 'Banco cadastrado com sucesso',
        description: `Banco ${created.codigo} - ${created.nome} cadastrado e selecionado.`,
      })

      // Atualizar lista local, selecionar o banco recém-criado e fechar form inline
      await loadBanks(created.id)
      setBancoId(created.id)
      setShowNewBankForm(false)
      setNewBankNome('')
      setNewBankCodigo('')

      if (onBankCreated) {
        onBankCreated(created)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao cadastrar banco.'
      toast({
        title: 'Erro ao cadastrar banco',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSavingBank(false)
    }
  }

  const handleCreateAccount = async () => {
    if (!apelido.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Informe o nome ou apelido da conta bancária.',
        variant: 'destructive',
      })
      return
    }

    if (isBancoRequired && (!bancoId || bancoId === 'none')) {
      toast({
        title: 'Banco obrigatório',
        description: `Para contas do tipo "${
          tipo === 'investimento' ? 'Investimento / Aplicação' : 'Conta Corrente'
        }", selecione um banco vinculado ou cadastre um novo banco.`,
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      const nova = await createAccount({
        apelido: apelido.trim(),
        banco: bancoId !== 'none' ? bancoId : null,
        tipo,
        saldo_inicial: parseFloat(saldoInicial.replace(/\./g, '').replace(',', '.')) || 0,
        ativa: true,
      })

      // Buscar com expansão do banco para consistência na UI imediata
      const bancoObj = banks.find((b) => b.id === bancoId)
      const novaComExpand: Account = {
        ...nova,
        banco: bancoId !== 'none' ? bancoId : null,
        expand: bancoObj ? { banco: bancoObj } : undefined,
      }

      toast({
        title: 'Conta criada com sucesso',
        description: `A conta "${nova.apelido}" foi cadastrada e associada ao banco ${
          bancoObj ? `${bancoObj.codigo} - ${bancoObj.nome}` : 'interno/físico'
        }.`,
      })
      onAccountCreated(novaComExpand)
      onOpenChange(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao cadastrar nova conta.'
      toast({
        title: 'Erro ao criar conta',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle>Nova Conta Financeira</DialogTitle>
              <DialogDescription>
                Cadastre a conta e vincule-a ao banco correspondente para associar aos lançamentos
                do balancete.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Nome / Apelido */}
          <div className="space-y-1.5">
            <Label htmlFor="acc-name" className="text-xs font-semibold">
              Nome / Apelido da Conta <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="acc-name"
              value={apelido}
              onChange={(e) => setApelido(e.target.value)}
              placeholder="Ex.: Aplicação RF LP ou CDB Santander"
              className="text-xs h-9 bg-white"
            />
          </div>

          {/* Tipo de Conta */}
          <div className="space-y-1.5">
            <Label htmlFor="acc-type" className="text-xs font-semibold">
              Tipo de Conta <span className="text-rose-500">*</span>
            </Label>
            <Select
              value={tipo}
              onValueChange={(v) => {
                const novoTipo = v as AccountTipo
                setTipo(novoTipo)
                if (novoTipo === 'caixa' && bancoId !== 'none') {
                  // Opcional manter ou limpar
                }
              }}
            >
              <SelectTrigger id="acc-type" className="text-xs h-9 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="corrente">Conta Corrente</SelectItem>
                <SelectItem value="investimento">Investimento / Aplicação Financeira</SelectItem>
                <SelectItem value="caixa">Caixa Físico / Caixinha</SelectItem>
                <SelectItem value="virtual">Virtual / Gateway</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {tipo === 'investimento' && (
                <Badge
                  variant="outline"
                  className="mt-1 text-[11px] font-normal border-amber-300 text-amber-800 bg-amber-50"
                >
                  Ideal para Rende Fácil, CDB, Aplicação RF, Poupança e Fundos
                </Badge>
              )}
              {tipo === 'caixa' && (
                <span className="text-emerald-700 font-medium">
                  Caixa Físico dispensa vínculo com banco comercial.
                </span>
              )}
            </p>
          </div>

          {/* Banco Vinculado */}
          <div className="space-y-1.5 p-3 rounded-lg border bg-slate-50/60 dark:bg-slate-900/30">
            <div className="flex items-center justify-between">
              <Label htmlFor="acc-bank" className="text-xs font-semibold flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                Banco Vinculado{' '}
                {isBancoRequired ? (
                  <span className="text-rose-500 font-bold">*</span>
                ) : (
                  <span className="text-muted-foreground font-normal">(opcional para caixa)</span>
                )}
              </Label>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-primary hover:text-primary gap-1 px-2"
                onClick={() => setShowNewBankForm((prev) => !prev)}
              >
                {showNewBankForm ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    Fechar formulário de banco
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    Novo Banco
                  </>
                )}
              </Button>
            </div>

            <Select value={bancoId} onValueChange={setBancoId} disabled={loadingBanks}>
              <SelectTrigger id="acc-bank" className="text-xs h-9 bg-white">
                <SelectValue placeholder="Selecione o banco cadastrado..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">
                  {tipo === 'caixa'
                    ? 'Nenhum banco (Caixa físico / Moeda em espécie)'
                    : '-- Selecione o banco obrigatório --'}
                </SelectItem>
                {banks.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.codigo} - {b.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Formulário Inline para Criar Novo Banco */}
            {showNewBankForm && (
              <div className="mt-3 p-3 bg-white dark:bg-slate-950 border border-emerald-300 rounded-lg space-y-3 shadow-xs animate-in fade-in-50">
                <div className="flex items-center justify-between border-b pb-1.5">
                  <span className="text-xs font-bold text-emerald-800 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Cadastrar Novo Banco
                  </span>
                  <span className="text-[10px] text-muted-foreground">Coleção banks</span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1 space-y-1">
                    <Label htmlFor="new-bank-code" className="text-[11px]">
                      Código *
                    </Label>
                    <Input
                      id="new-bank-code"
                      value={newBankCodigo}
                      onChange={(e) => setNewBankCodigo(e.target.value)}
                      placeholder="Ex: 033"
                      maxLength={10}
                      className="text-xs h-8"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <Label htmlFor="new-bank-name" className="text-[11px]">
                      Nome do Banco *
                    </Label>
                    <Input
                      id="new-bank-name"
                      value={newBankNome}
                      onChange={(e) => setNewBankNome(e.target.value)}
                      placeholder="Ex: Santander ou Itaú"
                      className="text-xs h-8"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setShowNewBankForm(false)}
                    disabled={savingBank}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                    onClick={handleCreateNewBank}
                    disabled={savingBank}
                  >
                    {savingBank ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" />
                    )}
                    Salvar Banco e Vincular
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Saldo Inicial de Referência */}
          <div className="space-y-1.5">
            <Label htmlFor="acc-saldo" className="text-xs font-semibold">
              Saldo Inicial de Referência (R$)
            </Label>
            <Input
              id="acc-saldo"
              value={saldoInicial}
              onChange={(e) => setSaldoInicial(e.target.value)}
              placeholder="0,00"
              className="text-xs h-9 bg-white font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              Saldo anterior ao início dos lançamentos do balancete.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving || savingBank}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleCreateAccount}
            disabled={saving || savingBank}
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Salvar e Associar Conta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

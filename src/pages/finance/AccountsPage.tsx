import React, { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import { Checkbox } from '@/components/ui/checkbox'
import { Bank, Account, AccountTipo } from '@/types/association'
import {
  getAccounts,
  getBanks,
  createAccount,
  updateAccount,
  deleteAccount,
} from '@/services/financeService'
import { useToast } from '@/hooks/use-toast'
import {
  Wallet,
  Plus,
  Pencil,
  Trash2,
  Search,
  CheckCircle2,
  Building2,
  Coins,
  Cpu,
} from 'lucide-react'

export function AccountsPage() {
  const { toast } = useToast()

  const [accounts, setAccounts] = useState<Account[]>([])
  const [banks, setBanks] = useState<Bank[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [filtroTipo, setFiltroTipo] = useState<string>('todos')

  // Modal de criação / edição
  const [modalOpen, setModalOpen] = useState<boolean>(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  const [apelido, setApelido] = useState<string>('')
  const [bancoId, setBancoId] = useState<string>('none')
  const [tipo, setTipo] = useState<AccountTipo>('corrente')
  const [saldoInicial, setSaldoInicial] = useState<string>('0,00')
  const [dataReferencia, setDataReferencia] = useState<string>(
    new Date().toISOString().substring(0, 10),
  )
  const [ativa, setAtiva] = useState<boolean>(true)
  const [saving, setSaving] = useState<boolean>(false)

  // Confirmação de exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<boolean>(false)
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null)
  const [deleting, setDeleting] = useState<boolean>(false)

  const fetchData = async () => {
    try {
      setLoading(true)
      const [accs, bks] = await Promise.all([getAccounts(), getBanks()])
      setAccounts(accs)
      setBanks(bks)
    } catch (err) {
      toast({
        title: 'Erro ao carregar dados',
        description: 'Falha ao buscar contas e bancos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  const handleOpenCreate = () => {
    setEditingAccount(null)
    setApelido('')
    setBancoId('none')
    setTipo('corrente')
    setSaldoInicial('0,00')
    setDataReferencia(new Date().toISOString().substring(0, 10))
    setAtiva(true)
    setModalOpen(true)
  }

  const handleOpenEdit = (acc: Account) => {
    setEditingAccount(acc)
    setApelido(acc.apelido)
    setBancoId(acc.banco || 'none')
    setTipo(acc.tipo)
    setSaldoInicial(
      Number(acc.saldo_inicial || 0)
        .toFixed(2)
        .replace('.', ','),
    )
    setDataReferencia(
      acc.data_referencia
        ? acc.data_referencia.substring(0, 10)
        : new Date().toISOString().substring(0, 10),
    )
    setAtiva(acc.ativa !== false)
    setModalOpen(true)
  }

  const parseMoeda = (valStr: string) => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const parsed = parseFloat(cleaned)
    return isNaN(parsed) ? 0 : parsed
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!apelido.trim()) {
      toast({
        title: 'Apelido obrigatório',
        description: 'Informe um apelido / identificador para a conta.',
        variant: 'destructive',
      })
      return
    }

    const saldoNum = parseMoeda(saldoInicial)

    try {
      setSaving(true)
      const payload = {
        apelido: apelido.trim(),
        banco: bancoId !== 'none' ? bancoId : null,
        tipo,
        saldo_inicial: saldoNum,
        data_referencia: dataReferencia,
        ativa,
      }

      if (editingAccount) {
        await updateAccount(editingAccount.id, payload)
        toast({
          title: 'Conta Atualizada',
          description: `A conta "${apelido}" foi atualizada com sucesso.`,
        })
      } else {
        await createAccount(payload)
        toast({
          title: 'Conta Cadastrada',
          description: `A conta "${apelido}" foi cadastrada com sucesso.`,
        })
      }
      setModalOpen(false)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha ao gravar a conta.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmDelete = (acc: Account) => {
    setAccountToDelete(acc)
    setDeleteConfirmOpen(true)
  }

  const handleDelete = async () => {
    if (!accountToDelete) return
    try {
      setDeleting(true)
      await deleteAccount(accountToDelete.id)
      toast({
        title: 'Conta Excluída',
        description: `A conta "${accountToDelete.apelido}" foi removida com sucesso.`,
      })
      setDeleteConfirmOpen(false)
      setAccountToDelete(null)
      fetchData()
    } catch (err: unknown) {
      toast({
        title: 'Não foi possível excluir',
        description: err instanceof Error ? err.message : 'Falha ao remover conta.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const getTipoBadge = (t: AccountTipo) => {
    switch (t) {
      case 'corrente':
        return (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            <Building2 className="h-3 w-3 text-blue-600" /> Corrente
          </span>
        )
      case 'virtual':
        return (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200">
            <Cpu className="h-3 w-3 text-purple-600" /> Virtual / Gateway
          </span>
        )
      case 'caixa':
        return (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Coins className="h-3 w-3 text-emerald-600" /> Caixa Físico
          </span>
        )
      case 'investimento':
        return (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <Coins className="h-3 w-3 text-amber-600" /> Investimento / Aplicação
          </span>
        )
    }
  }

  const filteredAccounts = accounts.filter((a) => {
    const q = searchTerm.toLowerCase().trim()
    const matchesSearch =
      !q ||
      a.apelido.toLowerCase().includes(q) ||
      (a.expand?.banco?.nome || '').toLowerCase().includes(q)
    const matchesTipo = filtroTipo === 'todos' || a.tipo === filtroTipo
    return matchesSearch && matchesTipo
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F3A4D] flex items-center gap-2">
            <Wallet className="h-7 w-7 text-[#2E9E6B]" />
            Cadastro de Contas Financeiras
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Contas-correntes, virtuais e caixas físicos com definição de saldo inicial e data de
            referência da associação.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs font-semibold gap-1.5"
        >
          <Plus className="h-4 w-4" /> Nova Conta
        </Button>
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="text"
            placeholder="Buscar por apelido ou banco..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-9 text-xs bg-white"
          />
        </div>

        <div className="w-full sm:w-44">
          <Select value={filtroTipo} onValueChange={setFiltroTipo}>
            <SelectTrigger className="h-9 bg-white text-xs">
              <SelectValue placeholder="Tipo de conta" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os tipos</SelectItem>
              <SelectItem value="corrente">Conta-Corrente</SelectItem>
              <SelectItem value="investimento">Investimento / Aplicação</SelectItem>
              <SelectItem value="virtual">Virtual / Gateway</SelectItem>
              <SelectItem value="caixa">Caixa Físico</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Tabela de Contas */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Apelido da Conta</th>
                <th className="px-4 py-3">Banco Vinculado</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3 text-right">Saldo Inicial</th>
                <th className="px-4 py-3 text-center">Data Referência</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 w-28 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                    Carregando contas financeiras...
                  </td>
                </tr>
              ) : filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                    Nenhuma conta cadastrada ou encontrada.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => (
                  <tr
                    key={acc.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      !acc.ativa ? 'opacity-60 bg-slate-50/40' : ''
                    }`}
                  >
                    <td className="px-4 py-3 font-bold text-[#0F3A4D]">{acc.apelido}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {acc.expand?.banco ? (
                        <span className="font-medium">
                          {acc.expand.banco.codigo} - {acc.expand.banco.nome}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Sem banco (interno/físico)</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{getTipoBadge(acc.tipo)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-800">
                      R$ {Number(acc.saldo_inicial || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-center text-slate-500 font-mono text-[11px]">
                      {acc.data_referencia
                        ? new Date(acc.data_referencia).toLocaleDateString('pt-BR')
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {acc.ativa ? (
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Ativa
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                          Inativa
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenEdit(acc)}
                          className="h-7 w-7 p-0 text-slate-600 hover:text-teal-800 hover:bg-slate-100"
                          title="Editar conta"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleConfirmDelete(acc)}
                          className="h-7 w-7 p-0 text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                          title="Excluir conta"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Criar / Editar Conta */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Wallet className="h-5 w-5 text-[#2E9E6B]" />
              {editingAccount ? 'Editar Conta' : 'Nova Conta Financeira'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Apelido da Conta *</Label>
              <Input
                type="text"
                placeholder="Ex.: BB 1, Santander, Asaas, Caixa Sede..."
                value={apelido}
                onChange={(e) => setApelido(e.target.value)}
                className="h-9 bg-white text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Tipo de Conta *</Label>
                <Select value={tipo} onValueChange={(val) => setTipo(val as AccountTipo)}>
                  <SelectTrigger className="h-9 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="corrente">Conta-Corrente</SelectItem>
                    <SelectItem value="investimento">
                      Investimento / Aplicação (ex: Rende Fácil, CDB)
                    </SelectItem>
                    <SelectItem value="virtual">Virtual / Gateway (ex: Asaas)</SelectItem>
                    <SelectItem value="caixa">Caixa Físico</SelectItem>{' '}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Banco Vinculado</Label>
                <Select value={bancoId} onValueChange={setBancoId}>
                  <SelectTrigger className="h-9 bg-white text-xs">
                    <SelectValue placeholder="Selecione o banco..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhum banco (Caixa físico / Interno)</SelectItem>
                    {banks.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.codigo} - {b.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Saldo Inicial (R$)</Label>
                <Input
                  type="text"
                  placeholder="0,00"
                  value={saldoInicial}
                  onChange={(e) => setSaldoInicial(e.target.value)}
                  className="h-9 bg-white font-mono text-xs"
                />
                <p className="text-[10px] text-slate-400">
                  Posição real no dia que o sistema começa a contar.
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Data de Referência</Label>
                <Input
                  type="date"
                  value={dataReferencia}
                  onChange={(e) => setDataReferencia(e.target.value)}
                  className="h-9 bg-white text-xs"
                />
              </div>
            </div>

            <div className="flex items-center space-x-2 pt-2">
              <Checkbox
                id="conta-ativa"
                checked={ativa}
                onCheckedChange={(checked) => setAtiva(Boolean(checked))}
              />
              <Label
                htmlFor="conta-ativa"
                className="text-xs font-medium text-slate-700 cursor-pointer"
              >
                Conta Ativa (contas inativas saem das seleções mas mantêm histórico)
              </Label>
            </div>

            <DialogFooter className="border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                disabled={saving}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1.5"
              >
                {saving ? (
                  'Gravando...'
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    {editingAccount ? 'Salvar Alterações' : 'Cadastrar Conta'}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmação de Exclusão */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="max-w-[420px] rounded-xl border-t-4 border-t-rose-600 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-rose-950 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-rose-600" />
              Excluir Conta Financeira
            </DialogTitle>
          </DialogHeader>

          <p className="text-xs text-slate-600 py-2">
            Tem certeza que deseja remover a conta <strong>{accountToDelete?.apelido}</strong>? Se
            houver movimentações nela, a exclusão será bloqueada e ela deverá ser inativada.
          </p>

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

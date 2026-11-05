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
import { Bank } from '@/types/association'
import { getBanks, createBank, updateBank, deleteBank } from '@/services/financeService'
import { useToast } from '@/hooks/use-toast'
import { Building2, Plus, Pencil, Trash2, Search, CheckCircle2 } from 'lucide-react'

export function BanksPage() {
  const { toast } = useToast()

  const [banks, setBanks] = useState<Bank[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [searchTerm, setSearchTerm] = useState<string>('')

  // Modal de criação / edição
  const [modalOpen, setModalOpen] = useState<boolean>(false)
  const [editingBank, setEditingBank] = useState<Bank | null>(null)
  const [nome, setNome] = useState<string>('')
  const [codigo, setCodigo] = useState<string>('')
  const [saving, setSaving] = useState<boolean>(false)

  // Confirmação de exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<boolean>(false)
  const [bankToDelete, setBankToDelete] = useState<Bank | null>(null)
  const [deleting, setDeleting] = useState<boolean>(false)

  const fetchBanks = async () => {
    try {
      setLoading(true)
      const data = await getBanks()
      setBanks(data)
    } catch (err) {
      toast({
        title: 'Erro ao carregar bancos',
        description: 'Falha ao buscar os registros de bancos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchBanks()
  }, [])

  const handleOpenCreate = () => {
    setEditingBank(null)
    setNome('')
    setCodigo('')
    setModalOpen(true)
  }

  const handleOpenEdit = (b: Bank) => {
    setEditingBank(b)
    setNome(b.nome)
    setCodigo(b.codigo)
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nome.trim() || !codigo.trim()) {
      toast({
        title: 'Campos obrigatórios',
        description: 'Preencha o nome e o código do banco.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSaving(true)
      if (editingBank) {
        await updateBank(editingBank.id, { nome, codigo })
        toast({
          title: 'Banco Atualizado',
          description: `O banco "${nome}" foi atualizado com sucesso.`,
        })
      } else {
        await createBank({ nome, codigo })
        toast({
          title: 'Banco Cadastrado',
          description: `O banco "${nome}" (${codigo}) foi incluído com sucesso.`,
        })
      }
      setModalOpen(false)
      fetchBanks()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha ao gravar o banco.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmDelete = (b: Bank) => {
    setBankToDelete(b)
    setDeleteConfirmOpen(true)
  }

  const handleDelete = async () => {
    if (!bankToDelete) return
    try {
      setDeleting(true)
      await deleteBank(bankToDelete.id)
      toast({
        title: 'Banco Excluído',
        description: `O banco "${bankToDelete.nome}" foi removido com sucesso.`,
      })
      setDeleteConfirmOpen(false)
      setBankToDelete(null)
      fetchBanks()
    } catch (err: unknown) {
      toast({
        title: 'Não foi possível excluir',
        description: err instanceof Error ? err.message : 'Falha ao remover banco.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const filteredBanks = banks.filter((b) => {
    const q = searchTerm.toLowerCase().trim()
    if (!q) return true
    return b.nome.toLowerCase().includes(q) || b.codigo.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F3A4D] flex items-center gap-2">
            <Building2 className="h-7 w-7 text-[#2E9E6B]" />
            Cadastro de Bancos
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Cadastro aberto de instituições financeiras utilizadas pela associação.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs font-semibold gap-1.5"
        >
          <Plus className="h-4 w-4" /> Novo Banco
        </Button>
      </div>

      {/* Barra de Filtros / Pesquisa */}
      <div className="flex items-center gap-2 max-w-sm">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="text"
            placeholder="Buscar por nome ou código..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-9 text-xs bg-white"
          />
        </div>
      </div>

      {/* Tabela de Bancos */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="px-4 py-3 w-28">Código</th>
                <th className="px-4 py-3">Nome da Instituição</th>
                <th className="px-4 py-3 w-32 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-slate-400 italic">
                    Carregando instituições bancárias...
                  </td>
                </tr>
              ) : filteredBanks.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-slate-400 italic">
                    Nenhum banco encontrado.
                  </td>
                </tr>
              ) : (
                filteredBanks.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-[#0F3A4D]">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800">
                        {b.codigo}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{b.nome}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenEdit(b)}
                          className="h-7 w-7 p-0 text-slate-600 hover:text-teal-800 hover:bg-slate-100"
                          title="Editar banco"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleConfirmDelete(b)}
                          className="h-7 w-7 p-0 text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                          title="Excluir banco"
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

      {/* Modal Criar / Editar Banco */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[420px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#2E9E6B]" />
              {editingBank ? 'Editar Banco' : 'Novo Banco'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Código Compensação *</Label>
              <Input
                type="text"
                placeholder="Ex.: 001, 033, 104, 237, 077..."
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                className="h-9 bg-white font-mono text-xs"
                required
              />
              <p className="text-[10px] text-slate-400">
                Código oficial de 3 dígitos da FEBRABAN ou identificador do banco.
              </p>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Nome do Banco *</Label>
              <Input
                type="text"
                placeholder="Ex.: Banco do Brasil, Santander, Caixa..."
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="h-9 bg-white text-xs"
                required
              />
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
                    {editingBank ? 'Salvar Alterações' : 'Cadastrar Banco'}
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
              Excluir Banco
            </DialogTitle>
          </DialogHeader>

          <p className="text-xs text-slate-600 py-2">
            Tem certeza que deseja remover o banco{' '}
            <strong>
              {bankToDelete?.nome} ({bankToDelete?.codigo})
            </strong>
            ? Esta operação não pode ser desfeita.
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

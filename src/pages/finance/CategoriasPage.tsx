import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  FolderTree,
  Plus,
  ArrowLeft,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  Tag,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { FinanceCategory, FinanceSubcategory, FinanceCategoryTipo } from '@/types/association'
import {
  getFinanceCategories,
  createFinanceCategory,
  updateFinanceCategory,
  deleteFinanceCategory,
  getFinanceSubcategories,
  createFinanceSubcategory,
  updateFinanceSubcategory,
  deleteFinanceSubcategory,
} from '@/services/financeService'

export function CategoriasPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [categories, setCategories] = useState<FinanceCategory[]>([])
  const [subcategories, setSubcategories] = useState<FinanceSubcategory[]>([])
  const [loading, setLoading] = useState(true)

  // Modais de Categoria
  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<FinanceCategory | null>(null)
  const [catNome, setCatNome] = useState('')
  const [catTipo, setCatTipo] = useState<FinanceCategoryTipo>('despesa')
  const [catDescricao, setCatDescricao] = useState('')
  const [savingCategory, setSavingCategory] = useState(false)

  // Modais de Subcategoria
  const [subModalOpen, setSubModalOpen] = useState(false)
  const [editingSubcategory, setEditingSubcategory] = useState<FinanceSubcategory | null>(null)
  const [subCategoriaId, setSubCategoriaId] = useState('')
  const [subNome, setSubNome] = useState('')
  const [subDescricao, setSubDescricao] = useState('')
  const [savingSub, setSavingSub] = useState(false)

  // Exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [itemToDelete, setItemToDelete] = useState<{
    type: 'categoria' | 'subcategoria'
    id: string
    nome: string
  } | null>(null)
  const [deleting, setDeleting] = useState(false)

  // 0.0.416 — Voltar retorna à tela de onde o usuário veio (ex.: classificação
  // de despesa em andamento na aba "Extrato Pendente de Revisão"), preservando
  // o contexto via ?tab= (e reabrindo o modal com ?classificar=&acao= quando
  // veio do fluxo de classificação); se aberta diretamente, cai no financeiro.
  const handleVoltar = () => {
    const st = (location.state ?? null) as { tab?: string } | null
    const params = new URLSearchParams(location.search)
    const classificar = params.get('classificar')
    const acao = params.get('acao')
    if (classificar && acao) {
      navigate(
        `/financeiro?tab=revisao&classificar=${encodeURIComponent(classificar)}&acao=${encodeURIComponent(acao)}`,
      )
    } else if (st?.tab && st.tab !== 'extrato') {
      navigate(`/financeiro?tab=${encodeURIComponent(st.tab)}`)
    } else if (location.key !== 'default' && window.history.length > 1) {
      navigate(-1)
    } else {
      navigate('/financeiro')
    }
  }

  const loadData = async () => {
    try {
      setLoading(true)
      const [cats, subs] = await Promise.all([getFinanceCategories(), getFinanceSubcategories()])
      setCategories(cats)
      setSubcategories(subs)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar plano de contas'
      toast({
        title: 'Erro ao carregar categorias',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleOpenNewCategory = () => {
    setEditingCategory(null)
    setCatNome('')
    setCatTipo('despesa')
    setCatDescricao('')
    setCategoryModalOpen(true)
  }

  const handleOpenEditCategory = (cat: FinanceCategory) => {
    setEditingCategory(cat)
    setCatNome(cat.nome)
    setCatTipo(cat.tipo)
    setCatDescricao(cat.descricao || '')
    setCategoryModalOpen(true)
  }

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!catNome.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Informe o nome da categoria.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSavingCategory(true)
      if (editingCategory) {
        await updateFinanceCategory(editingCategory.id, {
          nome: catNome.trim(),
          tipo: catTipo,
          descricao: catDescricao.trim(),
        })
        toast({ title: 'Categoria atualizada com sucesso!' })
      } else {
        await createFinanceCategory({
          nome: catNome.trim(),
          tipo: catTipo,
          descricao: catDescricao.trim(),
          ativa: true,
        })
        toast({ title: 'Categoria criada com sucesso!' })
      }
      setCategoryModalOpen(false)
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar categoria'
      toast({
        title: 'Erro ao salvar categoria',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSavingCategory(false)
    }
  }

  const handleOpenNewSub = (defaultCatId?: string) => {
    setEditingSubcategory(null)
    setSubCategoriaId(defaultCatId || categories[0]?.id || '')
    setSubNome('')
    setSubDescricao('')
    setSubModalOpen(true)
  }

  const handleOpenEditSub = (sub: FinanceSubcategory) => {
    setEditingSubcategory(sub)
    setSubCategoriaId(sub.categoria)
    setSubNome(sub.nome)
    setSubDescricao(sub.descricao || '')
    setSubModalOpen(true)
  }

  const handleSaveSubcategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subNome.trim() || !subCategoriaId) {
      toast({
        title: 'Campos obrigatórios',
        description: 'Informe a categoria e o nome da subcategoria.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSavingSub(true)
      if (editingSubcategory) {
        await updateFinanceSubcategory(editingSubcategory.id, {
          categoria: subCategoriaId,
          nome: subNome.trim(),
          descricao: subDescricao.trim(),
        })
        toast({ title: 'Subcategoria atualizada com sucesso!' })
      } else {
        await createFinanceSubcategory({
          categoria: subCategoriaId,
          nome: subNome.trim(),
          descricao: subDescricao.trim(),
          ativa: true,
        })
        toast({ title: 'Subcategoria criada com sucesso!' })
      }
      setSubModalOpen(false)
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar subcategoria'
      toast({
        title: 'Erro ao salvar subcategoria',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSavingSub(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return
    try {
      setDeleting(true)
      if (itemToDelete.type === 'categoria') {
        await deleteFinanceCategory(itemToDelete.id)
        toast({ title: 'Categoria excluída com sucesso!' })
      } else {
        await deleteFinanceSubcategory(itemToDelete.id)
        toast({ title: 'Subcategoria excluída com sucesso!' })
      }
      setDeleteConfirmOpen(false)
      setItemToDelete(null)
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir'
      toast({
        title: 'Erro ao excluir',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1 text-slate-600"
              onClick={handleVoltar}
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </Button>
            <h1 className="text-2xl font-bold text-slate-800">Plano de Contas & Categorias</h1>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Gerencie as categorias e subcategorias para classificação de receitas e despesas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={handleOpenNewCategory}
            className="bg-[#0F3A4D] hover:bg-[#154d66] text-white gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Nova Categoria
          </Button>
          <Button
            onClick={() => handleOpenNewSub()}
            variant="outline"
            className="border-slate-300 text-slate-700 gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Nova Subcategoria
          </Button>
        </div>
      </div>

      {/* Árvore de Categorias e Subcategorias */}
      <div className="grid grid-cols-1 gap-6">
        {loading ? (
          <div className="flex items-center justify-center p-12 bg-white rounded-lg border border-slate-200">
            <Loader2 className="h-8 w-8 animate-spin text-teal-600 mr-2" />
            <span className="text-slate-600">Carregando plano de contas...</span>
          </div>
        ) : categories.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-slate-500">
              Nenhuma categoria cadastrada. Clique no botão acima para adicionar.
            </CardContent>
          </Card>
        ) : (
          categories.map((cat) => {
            const catSubs = subcategories.filter((s) => s.categoria === cat.id)
            const badgeColor =
              cat.tipo === 'receita'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : cat.tipo === 'despesa'
                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                  : 'bg-blue-100 text-blue-800 border-blue-300'

            return (
              <Card key={cat.id} className="overflow-hidden border-slate-200 shadow-sm">
                <CardHeader className="bg-slate-50/80 px-5 py-3.5 border-b border-slate-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <FolderTree className="h-5 w-5 text-slate-700" />
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-base font-semibold text-slate-800">
                            {cat.nome}
                          </CardTitle>
                          <Badge
                            variant="outline"
                            className={`text-xs uppercase font-semibold ${badgeColor}`}
                          >
                            {cat.tipo}
                          </Badge>
                          {cat.ativa ? (
                            <span className="flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                              <CheckCircle2 className="h-3 w-3" /> Ativa
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-[11px] text-slate-400 font-medium">
                              <XCircle className="h-3 w-3" /> Inativa
                            </span>
                          )}
                        </div>
                        {cat.descricao && (
                          <CardDescription className="text-xs text-slate-500 mt-0.5">
                            {cat.descricao}
                          </CardDescription>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 self-end sm:self-auto">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs text-teal-700 border-teal-200 hover:bg-teal-50 gap-1"
                        onClick={() => handleOpenNewSub(cat.id)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar Subcategoria
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-slate-600 hover:text-slate-900"
                        onClick={() => handleOpenEditCategory(cat)}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                        onClick={() => {
                          setItemToDelete({
                            type: 'categoria',
                            id: cat.id,
                            nome: cat.nome,
                          })
                          setDeleteConfirmOpen(true)
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-4 sm:p-5">
                  {catSubs.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Nenhuma subcategoria vinculada.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                      {catSubs.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between p-2.5 rounded-md border border-slate-200 bg-white hover:border-slate-300 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            <Tag className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <p
                                className="text-xs font-medium text-slate-800 truncate"
                                title={sub.nome}
                              >
                                {sub.nome}
                              </p>
                              {sub.descricao && (
                                <p
                                  className="text-[10px] text-slate-400 truncate"
                                  title={sub.descricao}
                                >
                                  {sub.descricao}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-slate-500 hover:text-slate-800"
                              onClick={() => handleOpenEditSub(sub)}
                            >
                              <Edit2 className="h-3 w-3" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                              onClick={() => {
                                setItemToDelete({
                                  type: 'subcategoria',
                                  id: sub.id,
                                  nome: sub.nome,
                                })
                                setDeleteConfirmOpen(true)
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })
        )}
      </div>

      {/* Modal Categoria */}
      <Dialog open={categoryModalOpen} onOpenChange={setCategoryModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <form onSubmit={handleSaveCategory}>
            <DialogHeader>
              <DialogTitle>{editingCategory ? 'Editar Categoria' : 'Nova Categoria'}</DialogTitle>
              <DialogDescription>
                Categorias agrupam receitas, despesas e transferências financeiras.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="catNome">Nome da Categoria *</Label>
                <Input
                  id="catNome"
                  value={catNome}
                  onChange={(e) => setCatNome(e.target.value)}
                  placeholder="Ex: Despesas Administrativas"
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="catTipo">Tipo de Movimento *</Label>
                <Select
                  value={catTipo}
                  onValueChange={(val: FinanceCategoryTipo) => setCatTipo(val)}
                >
                  <SelectTrigger id="catTipo">
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="receita">Receita</SelectItem>
                    <SelectItem value="despesa">Despesa</SelectItem>
                    <SelectItem value="transferencia">Transferência Interna</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="catDescricao">Descrição / Finalidade</Label>
                <Textarea
                  id="catDescricao"
                  value={catDescricao}
                  onChange={(e) => setCatDescricao(e.target.value)}
                  placeholder="Observação opcional sobre esta categoria"
                  rows={2}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCategoryModalOpen(false)}
                disabled={savingCategory}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#0F3A4D] hover:bg-[#154d66] text-white"
                disabled={savingCategory}
              >
                {savingCategory ? 'Salvando...' : 'Salvar Categoria'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Subcategoria */}
      <Dialog open={subModalOpen} onOpenChange={setSubModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <form onSubmit={handleSaveSubcategory}>
            <DialogHeader>
              <DialogTitle>
                {editingSubcategory ? 'Editar Subcategoria' : 'Nova Subcategoria'}
              </DialogTitle>
              <DialogDescription>
                Subcategorias detalham a classificação dentro da categoria mãe.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="subCat">Categoria Principal *</Label>
                <Select value={subCategoriaId} onValueChange={setSubCategoriaId}>
                  <SelectTrigger id="subCat">
                    <SelectValue placeholder="Selecione a categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome} ({c.tipo})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="subNome">Nome da Subcategoria *</Label>
                <Input
                  id="subNome"
                  value={subNome}
                  onChange={(e) => setSubNome(e.target.value)}
                  placeholder="Ex: Energia Elétrica"
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="subDesc">Descrição / Observações</Label>
                <Textarea
                  id="subDesc"
                  value={subDescricao}
                  onChange={(e) => setSubDescricao(e.target.value)}
                  placeholder="Informações adicionais"
                  rows={2}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSubModalOpen(false)}
                disabled={savingSub}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#0F3A4D] hover:bg-[#154d66] text-white"
                disabled={savingSub}
              >
                {savingSub ? 'Salvando...' : 'Salvar Subcategoria'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Exclusão */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <AlertCircle className="h-5 w-5" />
              Confirmar Exclusão
            </DialogTitle>
            <DialogDescription>
              Deseja realmente excluir a {itemToDelete?.type}{' '}
              <strong className="text-slate-800">{itemToDelete?.nome}</strong>?
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting ? 'Excluindo...' : 'Excluir Definitivamente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
export default CategoriasPage

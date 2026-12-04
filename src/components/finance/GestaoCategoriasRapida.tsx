import { useMemo, useState } from 'react'
import { Loader2, Pencil, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import {
  createFinanceCategory,
  createFinanceSubcategory,
  updateFinanceCategory,
  updateFinanceSubcategory,
} from '@/services/financeService'
import { FinanceCategory, FinanceCategoryTipo, FinanceSubcategory } from '@/types/association'

/**
 * Gestão rápida de categorias e subcategorias, embutida no fluxo de
 * classificação de extrato (aba Pendentes de Revisão do /financeiro).
 * Permite criar categoria, criar subcategoria (com categoria-mãe) e
 * renomear as existentes — sem exclusão e sem sair do fluxo.
 */
export interface GestaoCategoriasRapidaProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: FinanceCategory[]
  subcategories: FinanceSubcategory[]
  /** Salva e devolve as listas atualizadas (o pai recarrega as coleções). */
  onListasAtualizadas: () => Promise<unknown> | void
  /**
   * 0.0.416 — opcional: recebe o item recém-criado (categoria ou subcategoria)
   * para que o fluxo que abriu o gerenciador possa pré-selecioná-lo nos selects.
   */
  onItemCriado?: (item: { tipo: 'categoria' | 'subcategoria'; id: string }) => void
}

type Modo = 'novaCategoria' | 'novaSubcategoria' | 'renomearCategoria' | 'renomearSubcategoria'

export function GestaoCategoriasRapida({
  open,
  onOpenChange,
  categories,
  subcategories,
  onListasAtualizadas,
  onItemCriado,
}: GestaoCategoriasRapidaProps) {
  const { toast } = useToast()

  const [modo, setModo] = useState<Modo>('novaCategoria')

  // Formulário de categoria
  const [catNome, setCatNome] = useState('')
  const [catTipo, setCatTipo] = useState<FinanceCategoryTipo>('despesa')
  const [catDescricao, setCatDescricao] = useState('')
  const [catIdParaRenomear, setCatIdParaRenomear] = useState('')

  // Formulário de subcategoria
  const [subNome, setSubNome] = useState('')
  const [subCategoriaMae, setSubCategoriaMae] = useState('')
  const [subDescricao, setSubDescricao] = useState('')
  const [subIdParaRenomear, setSubIdParaRenomear] = useState('')

  const [salvando, setSalvando] = useState(false)

  const catSelecionadaParaRenomear = useMemo(
    () => categories.find((c) => c.id === catIdParaRenomear) || null,
    [categories, catIdParaRenomear],
  )

  const subSelecionadaParaRenomear = useMemo(
    () => subcategories.find((s) => s.id === subIdParaRenomear) || null,
    [subcategories, subIdParaRenomear],
  )

  const subsDaCategoriaMae = useMemo(
    () => subcategories.filter((s) => s.categoria === subCategoriaMae),
    [subcategories, subCategoriaMae],
  )

  const categoriasDoTipo = useMemo(
    () => categories.filter((c) => c.tipo === catTipo),
    [categories, catTipo],
  )

  const resetForm = () => {
    setCatNome('')
    setCatDescricao('')
    setSubNome('')
    setSubDescricao('')
  }

  const handleOpenChange = (o: boolean) => {
    if (!o) {
      resetForm()
      setCatIdParaRenomear('')
      setSubIdParaRenomear('')
      setModo('novaCategoria')
    }
    onOpenChange(o)
  }

  const handleMudarModo = (m: string) => {
    setModo(m as Modo)
    resetForm()
    setCatIdParaRenomear('')
    setSubIdParaRenomear('')
  }

  const handleSalvar = async () => {
    try {
      setSalvando(true)

      if (modo === 'novaCategoria') {
        const nome = catNome.trim()
        if (!nome) {
          toast({
            title: 'Nome obrigatório',
            description: 'Informe o nome da nova categoria.',
            variant: 'destructive',
          })
          return
        }
        const novaCat = await createFinanceCategory({
          nome,
          tipo: catTipo,
          descricao: catDescricao.trim(),
          ativa: true,
        })
        onItemCriado?.({ tipo: 'categoria', id: novaCat.id })
        toast({ title: 'Categoria criada com sucesso!' })
      } else if (modo === 'renomearCategoria') {
        const cat = catSelecionadaParaRenomear
        if (!cat) {
          toast({
            title: 'Selecione uma categoria',
            description: 'Escolha a categoria que deseja renomear.',
            variant: 'destructive',
          })
          return
        }
        const nome = catNome.trim()
        if (!nome) {
          toast({
            title: 'Nome obrigatório',
            description: 'Informe o novo nome da categoria.',
            variant: 'destructive',
          })
          return
        }
        await updateFinanceCategory(cat.id, {
          nome,
          tipo: cat.tipo,
          descricao: catDescricao.trim() || cat.descricao || '',
        })
        toast({ title: 'Categoria renomeada com sucesso!' })
      } else if (modo === 'novaSubcategoria') {
        const nome = subNome.trim()
        if (!subCategoriaMae || !nome) {
          toast({
            title: 'Campos obrigatórios',
            description: 'Informe a categoria-mãe e o nome da subcategoria.',
            variant: 'destructive',
          })
          return
        }
        const novaSub = await createFinanceSubcategory({
          categoria: subCategoriaMae,
          nome,
          descricao: subDescricao.trim(),
          ativa: true,
        })
        onItemCriado?.({ tipo: 'subcategoria', id: novaSub.id })
        toast({ title: 'Subcategoria criada com sucesso!' })
      } else {
        // renomearSubcategoria
        const sub = subSelecionadaParaRenomear
        if (!sub) {
          toast({
            title: 'Selecione uma subcategoria',
            description: 'Escolha a subcategoria que deseja renomear.',
            variant: 'destructive',
          })
          return
        }
        const nome = subNome.trim()
        if (!nome) {
          toast({
            title: 'Nome obrigatório',
            description: 'Informe o novo nome da subcategoria.',
            variant: 'destructive',
          })
          return
        }
        await updateFinanceSubcategory(sub.id, {
          categoria: sub.categoria,
          nome,
          descricao: subDescricao.trim() || sub.descricao || '',
        })
        toast({ title: 'Subcategoria renomeada com sucesso!' })
      }

      await onListasAtualizadas()
      resetForm()
      setCatIdParaRenomear('')
      setSubIdParaRenomear('')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar'
      toast({
        title: 'Erro ao salvar',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Gerenciar Categorias e Subcategorias</DialogTitle>
          <DialogDescription>
            Crie ou renomeie categorias e subcategorias sem sair da classificação do extrato.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={modo} onValueChange={handleMudarModo} className="w-full">
          <TabsList className="grid w-full grid-cols-2 h-auto flex-wrap">
            <TabsTrigger value="novaCategoria" className="text-xs px-2 py-1.5">
              Nova categoria
            </TabsTrigger>
            <TabsTrigger value="novaSubcategoria" className="text-xs px-2 py-1.5">
              Nova subcategoria
            </TabsTrigger>
            <TabsTrigger value="renomearCategoria" className="text-xs px-2 py-1.5">
              Renomear categoria
            </TabsTrigger>
            <TabsTrigger value="renomearSubcategoria" className="text-xs px-2 py-1.5">
              Renomear subcategoria
            </TabsTrigger>
          </TabsList>

          {/* Nova categoria */}
          <TabsContent value="novaCategoria" className="mt-3">
            <form
              id={`form-${modo}`}
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                handleSalvar()
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-cat-nome" className="text-xs">
                  Nome da Categoria *
                </Label>
                <Input
                  id="gcr-cat-nome"
                  name="nomeCategoria"
                  value={catNome}
                  onChange={(e) => setCatNome(e.target.value)}
                  placeholder="Ex: Despesas Bancárias"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-cat-tipo" className="text-xs">
                  Tipo de Movimento *
                </Label>
                <Select value={catTipo} onValueChange={(v) => setCatTipo(v as FinanceCategoryTipo)}>
                  <SelectTrigger id="gcr-cat-tipo" className="h-9 text-xs">
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="receita">Receita</SelectItem>
                    <SelectItem value="despesa">Despesa</SelectItem>
                    <SelectItem value="transferencia">Transferência Interna</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-cat-desc" className="text-xs">
                  Descrição / Finalidade
                </Label>
                <Textarea
                  id="gcr-cat-desc"
                  value={catDescricao}
                  onChange={(e) => setCatDescricao(e.target.value)}
                  placeholder="Observação opcional"
                  rows={2}
                  className="text-xs"
                />
              </div>
            </form>
          </TabsContent>

          {/* Nova subcategoria */}
          <TabsContent value="novaSubcategoria" className="mt-3">
            <form
              id={`form-${modo}`}
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                handleSalvar()
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-sub-mae" className="text-xs">
                  Categoria-mãe *
                </Label>
                <Select value={subCategoriaMae} onValueChange={setSubCategoriaMae}>
                  <SelectTrigger id="gcr-sub-mae" className="h-9 text-xs">
                    <SelectValue placeholder="Selecione a categoria-mãe" />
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
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-sub-nome" className="text-xs">
                  Nome da Subcategoria *
                </Label>
                <Input
                  id="gcr-sub-nome"
                  name="nomeSubcategoria"
                  value={subNome}
                  onChange={(e) => setSubNome(e.target.value)}
                  placeholder="Ex: Tarifas Bancárias"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-sub-desc" className="text-xs">
                  Descrição / Observações
                </Label>
                <Textarea
                  id="gcr-sub-desc"
                  value={subDescricao}
                  onChange={(e) => setSubDescricao(e.target.value)}
                  placeholder="Informações adicionais"
                  rows={2}
                  className="text-xs"
                />
              </div>
              {subCategoriaMae && (
                <p className="text-[11px] text-slate-500">
                  {subsDaCategoriaMae.length} subcategoria(s) já existente(s) nesta categoria.
                </p>
              )}
            </form>
          </TabsContent>

          {/* Renomear categoria */}
          <TabsContent value="renomearCategoria" className="mt-3">
            <form
              id={`form-${modo}`}
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                handleSalvar()
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-cat" className="text-xs">
                  Categoria *
                </Label>
                <Select
                  value={catIdParaRenomear}
                  onValueChange={(v) => {
                    setCatIdParaRenomear(v)
                    const c = categories.find((x) => x.id === v)
                    setCatNome(c ? c.nome : '')
                    setCatDescricao(c ? c.descricao || '' : '')
                  }}
                >
                  <SelectTrigger id="gcr-ren-cat" className="h-9 text-xs">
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
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-cat-nome" className="text-xs">
                  Novo nome *
                </Label>
                <Input
                  id="gcr-ren-cat-nome"
                  name="novoNomeCategoria"
                  value={catNome}
                  onChange={(e) => setCatNome(e.target.value)}
                  placeholder="Novo nome da categoria"
                  className="h-9 text-xs"
                  required
                  disabled={!catIdParaRenomear}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-cat-desc" className="text-xs">
                  Descrição / Finalidade
                </Label>
                <Textarea
                  id="gcr-ren-cat-desc"
                  value={catDescricao}
                  onChange={(e) => setCatDescricao(e.target.value)}
                  rows={2}
                  className="text-xs"
                  disabled={!catIdParaRenomear}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Renomear é seguro para o histórico do balancete — os lançamentos continuam
                vinculados à mesma categoria.
              </p>
            </form>
          </TabsContent>

          {/* Renomear subcategoria */}
          <TabsContent value="renomearSubcategoria" className="mt-3">
            <form
              id={`form-${modo}`}
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                handleSalvar()
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-sub" className="text-xs">
                  Subcategoria *
                </Label>
                <Select
                  value={subIdParaRenomear}
                  onValueChange={(v) => {
                    setSubIdParaRenomear(v)
                    const s = subcategories.find((x) => x.id === v)
                    setSubNome(s ? s.nome : '')
                    setSubDescricao(s ? s.descricao || '' : '')
                    setSubCategoriaMae(s ? s.categoria : '')
                  }}
                >
                  <SelectTrigger id="gcr-ren-sub" className="h-9 text-xs">
                    <SelectValue placeholder="Selecione a subcategoria" />
                  </SelectTrigger>
                  <SelectContent>
                    {subcategories.map((s) => {
                      const mae = categories.find((c) => c.id === s.categoria)
                      return (
                        <SelectItem key={s.id} value={s.id}>
                          {s.nome} — {mae ? mae.nome : 'Sem categoria'}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-sub-nome" className="text-xs">
                  Novo nome *
                </Label>
                <Input
                  id="gcr-ren-sub-nome"
                  name="novoNomeSubcategoria"
                  value={subNome}
                  onChange={(e) => setSubNome(e.target.value)}
                  placeholder="Novo nome da subcategoria"
                  className="h-9 text-xs"
                  required
                  disabled={!subIdParaRenomear}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="gcr-ren-sub-desc" className="text-xs">
                  Descrição / Observações
                </Label>
                <Textarea
                  id="gcr-ren-sub-desc"
                  value={subDescricao}
                  onChange={(e) => setSubDescricao(e.target.value)}
                  rows={2}
                  className="text-xs"
                  disabled={!subIdParaRenomear}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Renomear é seguro para o histórico do balancete — os lançamentos continuam
                vinculados à mesma subcategoria.
              </p>
            </form>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={salvando}
          >
            Fechar
          </Button>
          <Button
            type="submit"
            form={`form-${modo}`}
            className="bg-[#0F3A4D] hover:bg-[#154d66] text-white gap-1.5"
            disabled={salvando}
          >
            {salvando ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Salvando...
              </>
            ) : modo === 'novaCategoria' || modo === 'novaSubcategoria' ? (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Criar
              </>
            ) : (
              <>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Renomear
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default GestaoCategoriasRapida

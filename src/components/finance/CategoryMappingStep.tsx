import { useMemo } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { FinanceCategory, FinanceSubcategory } from '@/types/association'

export interface CategoryMappingItem {
  categoriaOriginal: string
  subcategoriaOriginal: string
  categoriaRelId?: string
  subcategoriaRelId?: string
  isMensalidade?: boolean
}

export interface CategoryMappingStepProps {
  mappings: CategoryMappingItem[]
  categories: FinanceCategory[]
  subcategories: FinanceSubcategory[]
  onUpdateCategoryMapping: (
    catOriginal: string,
    subOriginal: string,
    categoriaRelId: string,
    subcategoriaRelId: string,
  ) => void
}

export function CategoryMappingStep({
  mappings,
  categories,
  subcategories,
  onUpdateCategoryMapping,
}: CategoryMappingStepProps) {
  // Mapa de subcategorias agrupadas por categoriaId
  const subsByCat = useMemo(() => {
    const map = new Map<string, FinanceSubcategory[]>()
    for (const sub of subcategories) {
      if (!map.has(sub.categoria)) {
        map.set(sub.categoria, [])
      }
      map.get(sub.categoria)!.push(sub)
    }
    return map
  }, [subcategories])

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Mapeamento do Plano de Contas ({mappings.length} categorias/subcategorias identificadas)
        </h3>
        <p className="text-xs text-muted-foreground">
          Associe as categorias e subcategorias do sistema antigo ao plano de contas oficial da
          associação. Acentos foram normalizados automaticamente.
        </p>
      </div>

      <div className="border rounded-md overflow-hidden max-h-[360px] overflow-y-auto">
        <Table>
          <TableHeader className="bg-muted/50 sticky top-0 z-10">
            <TableRow>
              <TableHead className="w-[30%]">Categoria Antiga</TableHead>
              <TableHead className="w-[30%]">Subcategoria Antiga</TableHead>
              <TableHead className="w-[20%]">Categoria no Sistema</TableHead>
              <TableHead className="w-[20%]">Subcategoria</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mappings.map((m) => {
              const currentSubs = m.categoriaRelId ? subsByCat.get(m.categoriaRelId) || [] : []

              return (
                <TableRow key={`${m.categoriaOriginal}___${m.subcategoriaOriginal}`}>
                  <TableCell className="font-medium text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {m.categoriaOriginal || '(Sem Categoria)'}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <span>{m.subcategoriaOriginal || '-'}</span>
                      {m.isMensalidade && (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300"
                        >
                          Mensalidade Sócio
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={m.categoriaRelId || 'none'}
                      onValueChange={(val) => {
                        const newCat = val === 'none' ? '' : val
                        onUpdateCategoryMapping(
                          m.categoriaOriginal,
                          m.subcategoriaOriginal,
                          newCat,
                          '', // reset sub
                        )
                      }}
                    >
                      <SelectTrigger className="w-full h-8 text-xs">
                        <SelectValue placeholder="Categoria..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Selecione --</SelectItem>
                        {categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            <span className="text-xs font-medium">{c.nome}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={m.subcategoriaRelId || 'none'}
                      disabled={!m.categoriaRelId}
                      onValueChange={(val) => {
                        const newSub = val === 'none' ? '' : val
                        onUpdateCategoryMapping(
                          m.categoriaOriginal,
                          m.subcategoriaOriginal,
                          m.categoriaRelId || '',
                          newSub,
                        )
                      }}
                    >
                      <SelectTrigger className="w-full h-8 text-xs">
                        <SelectValue placeholder="Subcategoria..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Opcional --</SelectItem>
                        {currentSubs.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            <span className="text-xs">{s.nome}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

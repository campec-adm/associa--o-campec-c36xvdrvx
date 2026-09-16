export interface CategoryDefinition {
  numero: number
  label: string
}

export const CATEGORIAS_OFICIAIS: CategoryDefinition[] = [
  { numero: 1, label: 'PM-ATIVA' },
  { numero: 2, label: 'INDEFINIDA' },
  { numero: 3, label: 'SPPREV' },
  { numero: 4, label: 'INDEFINIDA' },
  { numero: 5, label: 'FUNC PÚBLICO' },
  { numero: 6, label: 'CIVIL' },
  { numero: 7, label: 'INDEFINIDA' },
  { numero: 8, label: 'PRODESP' },
  { numero: 9, label: 'PRODESP DESC' },
  { numero: 10, label: 'FUNC CAMPEC' },
  { numero: 11, label: 'PM-INATIVO' },
  { numero: 12, label: 'ASSOC DEPEND' },
]

export const CATEGORIAS_MAP: Record<number, string> = {
  1: 'PM-ATIVA',
  2: 'INDEFINIDA',
  3: 'SPPREV',
  4: 'INDEFINIDA',
  5: 'FUNC PÚBLICO',
  6: 'CIVIL',
  7: 'INDEFINIDA',
  8: 'PRODESP',
  9: 'PRODESP DESC',
  10: 'FUNC CAMPEC',
  11: 'PM-INATIVO',
  12: 'ASSOC DEPEND',
}

/**
 * Retorna o rótulo oficial da categoria.
 * Exemplo: 6 -> "CIVIL" ou "6 - CIVIL" quando includeNumber for true.
 * Se o valor não corresponder a nenhuma categoria conhecida, retorna "Categoria X" ou o valor cru.
 */
export function getCategoriaLabel(categoria?: number | null, includeNumber = false): string {
  if (categoria === undefined || categoria === null || isNaN(categoria)) {
    return 'Não informada'
  }

  const num = Number(categoria)
  const label = CATEGORIAS_MAP[num]

  if (label) {
    return includeNumber ? `${num} - ${label}` : label
  }

  return `Categoria ${num}`
}

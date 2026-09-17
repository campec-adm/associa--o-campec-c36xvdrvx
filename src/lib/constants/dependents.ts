export type SituacaoDependenteCodigo = 'D' | 'B' | 'C'
export type GrauParentescoCodigo = 'F' | 'P' | 'M' | 'O' | 'T' | 'E'

export interface SituacaoDefinition {
  codigo: SituacaoDependenteCodigo
  label: string
  descricao: string
  badgeClass: string
}

export interface GrauParentescoDefinition {
  codigo: GrauParentescoCodigo
  label: string
}

export const SITUACOES_DEPENDENTE: SituacaoDefinition[] = [
  {
    codigo: 'D',
    label: 'Dependente',
    descricao: 'Apenas Dependente',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  {
    codigo: 'B',
    label: 'Beneficiário',
    descricao: 'Apenas Beneficiário',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  {
    codigo: 'C',
    label: 'Dependente e Beneficiário',
    descricao: 'Dependente e Beneficiário',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
]

export const GRAUS_PARENTESCO: GrauParentescoDefinition[] = [
  { codigo: 'F', label: 'Filho(a)' },
  { codigo: 'P', label: 'Pai' },
  { codigo: 'M', label: 'Mãe' },
  { codigo: 'E', label: 'Esposo(a) / Cônjuge' },
  { codigo: 'T', label: 'Titular' },
  { codigo: 'O', label: 'Outros' },
]

export const SITUACOES_MAP: Record<string, string> = {
  D: 'Dependente',
  B: 'Beneficiário',
  C: 'Dependente e Beneficiário',
}

export const GRAUS_PARENTESCO_MAP: Record<string, string> = {
  F: 'Filho(a)',
  P: 'Pai',
  M: 'Mãe',
  E: 'Esposo(a) / Cônjuge',
  T: 'Titular',
  O: 'Outros',
}

/**
 * Traduz o código de situação (D, B, C) para um rótulo legível em toda a UI.
 * Retorna o código original ou 'Não informada' com graciosidade para valores desconhecidos.
 */
export function getSituacaoLabel(codigo?: string | null): string {
  if (!codigo || !codigo.trim()) {
    return 'Não informada'
  }
  const clean = codigo.trim().toUpperCase()
  return SITUACOES_MAP[clean] || clean
}

/**
 * Retorna a classe de badge para estilização visual coerente da situação.
 */
export function getSituacaoBadgeClass(codigo?: string | null): string {
  if (!codigo) return 'bg-slate-100 text-slate-700 border-slate-200'
  const clean = codigo.trim().toUpperCase()
  const found = SITUACOES_DEPENDENTE.find((s) => s.codigo === clean)
  return found ? found.badgeClass : 'bg-slate-100 text-slate-700 border-slate-200'
}

/**
 * Traduz o código do grau de parentesco (F, P, M, O, T, E) para um rótulo legível.
 * Retorna o código original ou 'Outros' com graciosidade para valores desconhecidos.
 */
export function getGrauParentescoLabel(codigo?: string | null): string {
  if (!codigo || !codigo.trim()) {
    return 'Não informado'
  }
  const clean = codigo.trim().toUpperCase()
  return GRAUS_PARENTESCO_MAP[clean] || (clean.length === 1 ? 'Outros' : clean)
}

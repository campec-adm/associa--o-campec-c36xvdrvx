export interface FormaDescontoDefinition {
  codigo: number
  label: string
  key: 'holerite' | 'debito' | 'boleto'
  descricao?: string
}

/**
 * Mapeamento oficial dos códigos numéricos do campo formadesconto:
 * 1 -> Holerite (Desconto em Folha)
 * 2 -> Débito em Conta (Débito Automático)
 * 3 -> Boleto (Boleto Bancário)
 */
export const FORMAS_DESCONTO: FormaDescontoDefinition[] = [
  { codigo: 1, label: 'Holerite', key: 'holerite', descricao: 'Desconto em folha / holerite' },
  {
    codigo: 2,
    label: 'Débito em Conta',
    key: 'debito',
    descricao: 'Débito automático em conta corrente',
  },
  { codigo: 3, label: 'Boleto', key: 'boleto', descricao: 'Boleto bancário emitido' },
]

export const FORMAS_DESCONTO_MAP: Record<number, string> = {
  1: 'Holerite',
  2: 'Débito em Conta',
  3: 'Boleto',
}

/**
 * Retorna o rótulo amigável correspondente ao código numérico de formadesconto.
 * Se inválido ou indefinido, retorna "Não definido".
 */
export function getFormaDescontoLabel(formadesconto?: number | null, includeCode = false): string {
  if (
    formadesconto === undefined ||
    formadesconto === null ||
    isNaN(formadesconto) ||
    Number(formadesconto) === 0
  ) {
    return 'Não definido'
  }

  const num = Number(formadesconto)
  const label = FORMAS_DESCONTO_MAP[num]
  if (label) {
    return includeCode ? `${label} (Cód. ${num})` : label
  }

  return 'Não definido'
}

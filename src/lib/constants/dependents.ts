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

/**
 * Calcula a idade em anos a partir de uma data no formato YYYY-MM-DD ou ISO.
 * Retorna null se a data for inválida ou vazia.
 */
export function calculateAge(dateString?: string | null): number | null {
  if (!dateString) return null
  const clean = dateString.split('T')[0].split(' ')[0]
  const parts = clean.split('-').map(Number)
  if (parts.length !== 3 || parts.some(isNaN)) return null
  const [year, month, day] = parts
  const today = new Date()
  let age = today.getFullYear() - year
  const currentMonth = today.getMonth() + 1
  const currentDay = today.getDate()
  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age--
  }
  return age >= 0 ? age : null
}

/**
 * Formata a data de nascimento para exibição amigável no padrão pt-BR (DD/MM/YYYY).
 */
export function formatBirthDate(dateString?: string | null): string {
  if (!dateString) return ''
  const clean = dateString.split('T')[0].split(' ')[0]
  const parts = clean.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return clean
}

export type StatutoryEvaluationStatus =
  | 'conforme' // Cônjuge ou Filho < 18
  | 'filho_maior' // Filho >= 18 anos
  | 'grau_invalido' // Grau que não é cônjuge nem filho
  | 'sem_data' // Filho sem data de nascimento informada (registro legado)

export interface StatutoryComplianceResult {
  isValid: boolean
  status: StatutoryEvaluationStatus
  age: number | null
  badgeLabel: string
  badgeClass: string
  message: string
}

/**
 * Avalia se o dependente atende à regra estatutária:
 * "Dependente é cônjuge/companheiro(a), filho(a) menor de 18 anos".
 *
 * Se for apenas Beneficiário (situação B), não se aplica restrição estatutária de dependência.
 * Quando a situação for 'D' (Dependente) ou 'C' (Dependente e Beneficiário):
 * - Cônjuge / Esposo(a) ('E'): Conforme, sem limite de idade.
 * - Filho(a) ('F'): Conforme se idade < 18. Se idade >= 18: 'filho_maior'. Se sem data de nascimento: 'sem_data'.
 * - Outros graus ('P', 'M', 'O', 'T'): 'grau_invalido'.
 */
export function evaluateStatutoryCompliance(
  grauParentesco?: string | null,
  dataNascimento?: string | null,
  situacao?: string | null,
): StatutoryComplianceResult {
  const grau = (grauParentesco || '').trim().toUpperCase()
  const age = calculateAge(dataNascimento)
  const isOnlyBeneficiary = (situacao || '').trim().toUpperCase() === 'B'

  // Se for apenas beneficiário (B), não exige regra estatutária restrita de dependente
  if (isOnlyBeneficiary) {
    return {
      isValid: true,
      status: 'conforme',
      age,
      badgeLabel: 'Beneficiário',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      message: 'Cadastro como beneficiário de benefícios assistenciais.',
    }
  }

  // Cônjuge / Companheiro(a) ('E')
  if (grau === 'E') {
    return {
      isValid: true,
      status: 'conforme',
      age,
      badgeLabel: 'Estatutário (Cônjuge)',
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
      message: 'Cônjuge/companheiro(a) conforme o estatuto social.',
    }
  }

  // Filho(a) ('F')
  if (grau === 'F') {
    if (!dataNascimento || age === null) {
      return {
        isValid: false,
        status: 'sem_data',
        age: null,
        badgeLabel: 'Data Pendente',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-semibold',
        message:
          'Data de nascimento não informada. Regularize via formulário de adesão/atualização.',
      }
    }
    if (age < 18) {
      return {
        isValid: true,
        status: 'conforme',
        age,
        badgeLabel: `Estatutário (${age} ${age === 1 ? 'ano' : 'anos'})`,
        badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
        message: `Filho(a) menor de 18 anos (${age} anos). Atende à regra estatutária.`,
      }
    }
    return {
      isValid: false,
      status: 'filho_maior',
      age,
      badgeLabel: `Filho(a) ≥18 anos (${age} anos)`,
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-semibold',
      message: `Filho(a) atingiu a maioridade estatutária (${age} anos). Dependência estatutária é apenas para menores de 18 anos.`,
    }
  }

  // Qualquer outro grau (P, M, O, T) cadastrado como Dependente (D ou C)
  return {
    isValid: false,
    status: 'grau_invalido',
    age,
    badgeLabel: 'Grau fora da regra',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300 font-semibold',
    message:
      'Estatuto define dependente exclusivamente como cônjuge/companheiro(a) ou filho(a) menor de 18 anos.',
  }
}

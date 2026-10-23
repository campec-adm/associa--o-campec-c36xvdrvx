/**
 * Utilitários de CPF e formatação de dados cadastrais
 */

/**
 * Normaliza um CPF removendo pontuação e caracteres não numéricos
 */
export function normalizeCpf(cpf?: string | null): string {
  if (!cpf) return ''
  return String(cpf).replace(/\D/g, '')
}

/**
 * Validação rigorosa de CPF brasileiro com cálculo de dígitos verificadores
 * Rejeita vazios, CPFs incompletos e sequências de dígitos repetidos (ex: 111.111.111-11)
 */
export function isValidCpf(cpf?: string | null): boolean {
  const clean = normalizeCpf(cpf)
  if (!clean || clean.length !== 11) return false

  // Rejeita sequências repetidas como 00000000000, 11111111111, etc.
  if (/^(\d)\1{10}$/.test(clean)) return false

  // Cálculo do 1º dígito verificador
  let soma = 0
  for (let i = 0; i < 9; i++) {
    soma += parseInt(clean.charAt(i), 10) * (10 - i)
  }
  let resto = 11 - (soma % 11)
  const digito1 = resto >= 10 ? 0 : resto
  if (digito1 !== parseInt(clean.charAt(9), 10)) return false

  // Cálculo do 2º dígito verificador
  soma = 0
  for (let i = 0; i < 10; i++) {
    soma += parseInt(clean.charAt(i), 10) * (11 - i)
  }
  resto = 11 - (soma % 11)
  const digito2 = resto >= 10 ? 0 : resto
  if (digito2 !== parseInt(clean.charAt(10), 10)) return false

  return true
}

/**
 * Formata CPF para o padrão 000.000.000-00 (ou parcial enquanto digita)
 */
export function formatCpf(cpf?: string | null): string {
  const clean = normalizeCpf(cpf)
  if (!clean) return ''
  if (clean.length <= 3) return clean
  if (clean.length <= 6) return `${clean.slice(0, 3)}.${clean.slice(3)}`
  if (clean.length <= 9) return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6)}`
  return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`
}

/**
 * Normaliza nomes em caixa alta e sem espaços extras
 */
export function normalizeName(name?: string | null): string {
  if (!name) return ''
  return name.trim().toUpperCase().replace(/\s+/g, ' ')
}

/**
 * Normaliza nome para comparações insensíveis a acentos, maiúsculas/minúsculas e espaços extras.
 * Ex: "  José  d'Ávila  " -> "JOSE D'AVILA"
 */
export function normalizeNameComparable(name?: string | null): string {
  if (!name) return ''
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Normaliza código de controle numérico (ex: "048550" -> 48550)
 * Mantido para uso interno (banco de dados, deduplicação, importação)
 */
export function normalizeControle(controle?: string | number | null): number | undefined {
  if (controle === undefined || controle === null || controle === '') return undefined
  const cleaned = String(controle).trim().replace(/^0+/, '')
  const num = parseInt(cleaned, 10)
  return isNaN(num) ? undefined : num
}

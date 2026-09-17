/**
 * Utilitários para normalização e validação de CPF e identificadores
 */

/**
 * Normaliza CPF removendo pontuação, traços e espaços, retornando apenas dígitos.
 * Exemplo: "247.616.778-99" -> "24761677899"
 */
export function normalizeCpf(cpf?: string | null): string {
  if (!cpf) return ''
  return String(cpf).replace(/\D/g, '').trim()
}

/**
 * Formata CPF para o padrão brasileiro "000.000.000-00" quando possui 11 dígitos,
 * ou retorna os dígitos limpos.
 */
export function formatCpf(cpf?: string | null): string {
  if (!cpf) return ''
  const digits = normalizeCpf(cpf)
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
  }
  return digits || String(cpf).trim()
}

/**
 * Normaliza nomes para comparação confiável:
 * Converte para minúsculas, remove acentos/diacríticos e colapsa espaços múltiplos.
 * Ex: "  José  d'Ávila  " -> "jose d'avila"
 */
export function normalizeName(name?: string | null): string {
  if (!name) return ''
  return String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Normaliza código de controle numérico (ex: "048550" -> 48550)
 */
export function normalizeControle(controle?: string | number | null): number | undefined {
  if (controle === undefined || controle === null || controle === '') return undefined
  const cleaned = String(controle).replace(/\D/g, '')
  if (!cleaned) return undefined
  const num = parseInt(cleaned, 10)
  return isNaN(num) || num === 0 ? undefined : num
}

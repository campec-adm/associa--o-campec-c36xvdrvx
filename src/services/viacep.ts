/**
 * Serviço de consulta à API pública ViaCEP
 */

export interface ViaCepResponse {
  cep: string
  logradouro: string
  complemento: string
  bairro: string
  localidade: string
  uf: string
  ibge?: string
  gia?: string
  ddd?: string
  siafi?: string
  erro?: boolean | string
}

export function normalizeCep(value?: string | null): string {
  if (!value) return ''
  return String(value).replace(/\D/g, '').slice(0, 8)
}

export function formatCep(value?: string | null): string {
  const digits = normalizeCep(value)
  if (!digits) return ''
  if (digits.length <= 5) return digits
  return `${digits.slice(0, 5)}-${digits.slice(5, 8)}`
}

export async function fetchAddressByCep(cep: string): Promise<ViaCepResponse | null> {
  const clean = normalizeCep(cep)
  if (clean.length !== 8) {
    return null
  }

  try {
    const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`)
    if (!res.ok) {
      return null
    }
    const data = await res.json()
    if (data.erro === true || data.erro === 'true') {
      return null
    }
    return data as ViaCepResponse
  } catch (error) {
    console.warn('Erro ao consultar ViaCEP:', error)
    return null
  }
}

import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'

/**
 * Normaliza texto para comparação: sem acentos (NFD), minúsculo e com espaços simples.
 * "Antônio" e "Antonio" viram "antonio".
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Quantos caracteres iniciais da 1ª palavra entram no filtro do servidor. */
const PREFIX_LEN = 3

const ACCENT_VARIANTS: Record<string, string> = {
  a: 'aáàâãä',
  e: 'eéèêë',
  i: 'iíìîï',
  o: 'oóòôõö',
  u: 'uúùûü',
  c: 'cç',
}

const MAX_VARIANTS = 250

/**
 * Variantes acentuadas de um prefixo (ex.: "joa" → "joa", "joã", "joÃO"…).
 * Cada vogal acentuável recebe as formas minúsculas E maiúsculas (o LIKE do
 * PocketBase/SQLite só ignora maiúsculas/minúsculas em letras ASCII — "ã" ≠ "Ã").
 * O caractere base entra uma única vez: cobre os dois casos via LIKE ASCII.
 */
function prefixVariants(chars: string[]): string[] {
  let acc: string[] = ['']
  chars.forEach((ch) => {
    const base = ACCENT_VARIANTS[ch]
    const opts = base ? [ch, ...base, ...base.toUpperCase()] : [ch]
    const next: string[] = []
    for (const a of acc) for (const o of new Set(opts)) next.push(a + o)
    acc = next
  })
  return acc
}

/**
 * Filtro do servidor por prefixo: o PocketBase não remove acentos, então o prefixo
 * (3 primeiros caracteres da 1ª palavra) é expandido nas variantes acentuadas das
 * vogais, em minúsculas e maiúsculas. Quando o número de combinações passa do limite,
 * o prefixo é encurtado (3 → 2 → 1 caracteres) até caber. A comparação final, sem
 * acento e sem limite de prefixo, é feita no cliente por nameMatches.
 */
export function nameServerFilter(term: string, field = 'nome'): string {
  const norm = normalizeText(term).split(' ')[0] || ''
  const raw = term.trim().split(/\s+/)[0] || ''
  const chars = [...norm]
  let len = Math.min(PREFIX_LEN, chars.length)
  let variants: string[] = []
  while (len > 0) {
    variants = prefixVariants(chars.slice(0, len))
    if (variants.length <= MAX_VARIANTS) break
    len--
  }
  const all = [...new Set([...variants, raw.slice(0, len || 1)])].filter(Boolean)
  if (all.length === 0) return `id != ''`
  return `(${all.map((p) => `${field} ~ '${p.replace(/'/g, "\\'")}'`).join(' || ')})`
}

/** Verdadeiro quando o nome contém o termo, ignorando acentos e maiúsculas. */
export function nameMatches(nome: string | undefined, term: string): boolean {
  return normalizeText(nome || '').includes(normalizeText(term))
}

export interface NameSuggestion {
  nome: string
  cpf: string
  socio: '1' | '2'
  origem: 'Sócio' | 'Histórico'
}

const SUGGEST_FETCH_LIMIT = 40
const SUGGEST_MAX = 8

/** Sugestões de nomes (sócios e histórico de acesso) para termos com 3+ letras. */
export async function searchNameSuggestions(term: string): Promise<NameSuggestion[]> {
  const clean = term.trim()
  if (normalizeText(clean).replace(/[^a-z]/g, '').length < 3) return []
  const filter = nameServerFilter(clean)
  const [memRes, logRes] = await Promise.allSettled([
    pb.collection('members').getList(1, SUGGEST_FETCH_LIMIT, {
      filter,
      sort: 'nome',
      requestKey: null,
    }),
    pb.collection('access_logs').getList(1, SUGGEST_FETCH_LIMIT, {
      filter,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    }),
  ])

  const out: NameSuggestion[] = []
  const seen = new Set<string>()
  const add = (
    nome: string | undefined,
    cpf: string | undefined,
    socio: '1' | '2',
    origem: NameSuggestion['origem'],
  ) => {
    if (!nome || !nameMatches(nome, clean)) return
    const key = `${normalizeText(nome)}|${normalizeCpf(cpf || '') || ''}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ nome, cpf: cpf ? formatCpf(cpf) : '', socio, origem })
  }

  if (memRes.status === 'fulfilled') {
    for (const m of memRes.value.items as unknown as Array<{ nome?: string; cpf?: string }>) {
      add(m.nome, m.cpf, '1', 'Sócio')
    }
  }
  if (logRes.status === 'fulfilled') {
    for (const l of logRes.value.items as unknown as Array<{
      nome?: string
      cpf?: string
      socio?: string | number
    }>) {
      add(l.nome, l.cpf, l.socio === '2' || l.socio === 2 ? '2' : '1', 'Histórico')
    }
  }

  out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  return out.slice(0, SUGGEST_MAX)
}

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

/** Quantos caracteres iniciais de cada palavra entram no filtro do servidor. */
const PREFIX_LEN = 3

/** Quantas palavras do termo entram no filtro do servidor (AND entre elas). */
const MAX_WORDS = 3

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
 * Variantes de UMA palavra para o filtro do servidor: o prefixo (até 3 primeiros
 * caracteres) é expandido nas variantes acentuadas das vogais, em minúsculas e
 * maiúsculas. Quando o número de combinações passa do limite, o prefixo é
 * encurtado (3 → 2 → 1 caracteres) até caber. Retorna null quando a palavra é vazia.
 */
function wordServerGroup(normWord: string, rawWord: string, field: string): string | null {
  const chars = [...normWord]
  if (chars.length === 0) return null
  let len = Math.min(PREFIX_LEN, chars.length)
  let variants: string[] = []
  while (len > 0) {
    variants = prefixVariants(chars.slice(0, len))
    if (variants.length <= MAX_VARIANTS) break
    len--
  }
  const all = [...new Set([...variants, rawWord.slice(0, len || 1)])].filter(Boolean)
  if (all.length === 0) return null
  return `(${all.map((p) => `${field} ~ '${p.replace(/'/g, "\\'")}'`).join(' || ')})`
}

/**
 * Filtro do servidor por nome com MULTI-PALAVRA: cada palavra do termo (até 3,
 * para conter o custo) gera seu próprio grupo de variantes acentuadas (lower/upper)
 * com encurtamento de prefixo, e os grupos são combinados com AND — "marco aurelio"
 * vira (nome ~ 'marc…' && nome ~ 'aure…'), achando MARCO AURELIO mesmo quando
 * dezenas de MARCO ANTONIO preenchem a página. A comparação final, sem acento e
 * sem limite de prefixo, é feita no cliente por nameMatches.
 */
export function nameServerFilter(term: string, field = 'nome'): string {
  const normWords = normalizeText(term).split(' ').filter(Boolean).slice(0, MAX_WORDS)
  const rawWords = term.trim().split(/\s+/).slice(0, MAX_WORDS)
  const groups = normWords
    .map((w, i) => wordServerGroup(w, rawWords[i] || w, field))
    .filter((g): g is string => !!g)
  if (groups.length === 0) return `id != ''`
  if (groups.length === 1) return groups[0]
  return `(${groups.join(' && ')})`
}

/**
 * Verdadeiro quando TODAS as palavras do termo estão no nome, ignorando acentos
 * e maiúsculas ("marco aurelio" casa com "MARCO AURELIO COSTA DE SOUZA").
 * Termo vazio casa com qualquer nome (mantém o comportamento anterior).
 */
export function nameMatches(nome: string | undefined, term: string): boolean {
  const normName = normalizeText(nome || '')
  return normalizeText(term)
    .split(' ')
    .filter(Boolean)
    .every((w) => normName.includes(w))
}

export interface NameSuggestion {
  nome: string
  cpf: string
  socio: '1' | '2'
  origem: 'Sócio' | 'Histórico'
}

const SUGGEST_FETCH_LIMIT = 500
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

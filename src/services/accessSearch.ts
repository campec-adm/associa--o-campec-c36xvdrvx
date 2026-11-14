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

const MAX_VARIANTS = 80

/**
 * Variantes acentuadas de um prefixo (ex.: "ant" → "ant", "ánt", "ânt"…). Vogais recebem
 * as formas minúsculas e maiúsculas; a 1ª letra da palavra também é checada em maiúscula
 * (o LIKE do PocketBase não diferencia maiúsculas de minúsculas em letras acentuadas).
 * Se o número de combinações passar do limite, só a 1ª letra é expandida.
 */
function prefixVariants(prefix: string): string[] {
  const chars = [...prefix]
  const optsFor = (ch: string, first: boolean) => {
    const base = ACCENT_VARIANTS[ch]
    if (!base) return [ch]
    return first ? [...new Set([...base, ...base.toUpperCase()])] : [...base]
  }
  const build = (expandRest: boolean) => {
    let acc: string[] = ['']
    chars.forEach((ch, i) => {
      const opts = i === 0 || expandRest ? optsFor(ch, i === 0) : [ch]
      const next: string[] = []
      for (const a of acc) for (const o of opts) next.push(a + o)
      acc = next
    })
    return acc
  }
  const full = build(true)
  return full.length <= MAX_VARIANTS ? full : build(false)
}

/**
 * Filtro do servidor por prefixo: o PocketBase não remove acentos, então o prefixo
 * (3 primeiros caracteres da 1ª palavra) é expandido nas variantes acentuadas das
 * vogais. A comparação final, sem acento, é feita no cliente por nameMatches.
 */
export function nameServerFilter(term: string, field = 'nome'): string {
  const norm = normalizeText(term).split(' ')[0] || ''
  const prefix = norm.slice(0, PREFIX_LEN)
  const variants = prefix ? prefixVariants(prefix) : []
  const raw = term.trim().split(/\s+/)[0] || ''
  const all = [...new Set([...variants, raw.slice(0, PREFIX_LEN)])].filter(Boolean)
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

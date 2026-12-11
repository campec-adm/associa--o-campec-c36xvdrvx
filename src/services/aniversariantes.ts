import pb from '@/lib/pocketbase/client'
import { Member } from '@/types/association'
import { mesNascimento, partesDataNascimento } from '@/lib/dataNascimento'

/**
 * Aniversariantes — fonte de dados do calendário (/aniversariantes).
 *
 * Estratégia: buscar TODOS os membros com dtanasc (uma única chamada getFullList
 * com fields mínimos) e filtrar/agrupar no cliente, extraindo dia/mês DIRETO da
 * string ISO de dtanasc (src/lib/dataNascimento.ts — nunca new Date(), regra
 * 0.0.438 do bug de fuso). Mesma fonte dos cards da Home: coleção members.
 *
 * Critérios dos cards da Home (hook dashboard_stats.js):
 * - Geral: dtanasc com o mês corrente, sem filtro de vínculo/exclusão.
 * - Diretoria e Funcionários: vinculo IN ('diretoria','funcionario') E
 *   sem data_exclusao.
 *
 * No calendário, um aniversariante "ativo" = sem data_exclusao preenchida
 * (quem já saiu não comemora). O filtro "Todos" mostra todos os ativos;
 * "Diretoria e Funcionários" aplica o mesmo critério do card 2 da Home.
 */

export type AniversariantesFiltro = 'todos' | 'diretoria_funcionarios'

export interface AniversarianteDoDia {
  id: string
  nome: string
  telefone: string
  controle?: number
  /** Dia do mês (1..31), extraído da string ISO de dtanasc */
  dia: number
  /** Ano de nascimento, para calcular a idade que fará */
  ano: number
  /** String ISO original de dtanasc (fonte de dia/mês — nunca new Date) */
  dtanasc: string
  vinculo?: string
}

const FIELDS = 'id,nome,telefone,controle,dtanasc,vinculo,data_exclusao'

function mapearAtivos(items: Member[]): AniversarianteDoDia[] {
  const out: AniversarianteDoDia[] = []
  for (const m of items) {
    if (!m.dtanasc) continue
    if (m.data_exclusao) continue // excluído não comemora aniversário no calendário
    const partes = partesDataNascimento(m.dtanasc)
    if (!partes) continue
    out.push({
      id: m.id,
      nome: m.nome || '',
      telefone: m.telefone || '',
      controle: m.controle,
      dtanasc: m.dtanasc,
      vinculo: m.vinculo,
      dia: Number(partes.dia),
      ano: Number(partes.ano),
    })
  }
  return out
}

export interface AniversariantesDoMes {
  /** Aniversariantes ativos agrupados por dia (1..31) — filtro "Todos" */
  todos: Record<number, AniversarianteDoDia[]>
  /** Aniversariantes ativos de Diretoria e Funcionários, por dia (1..31) */
  diretoria: Record<number, AniversarianteDoDia[]>
}

/** Cache curto em memória (60s) para não rebuscar ao navegar entre meses */
let cache: { data: AniversariantesDoMes; ts: number } | null = null
const CACHE_TTL_MS = 60 * 1000

function agruparPorDia(lista: AniversarianteDoDia[]): Record<number, AniversarianteDoDia[]> {
  const porDia: Record<number, AniversarianteDoDia[]> = {}
  for (const a of lista) {
    ;(porDia[a.dia] ||= []).push(a)
  }
  // Ordena cada dia por nome
  Object.values(porDia).forEach((arr) => arr.sort((x, y) => x.nome.localeCompare(y.nome)))
  return porDia
}

/**
 * Carrega todos os membros com dtanasc e devolve os aniversariantes ativos
 * agrupados por dia, nas duas visões (Todos / Diretoria e Funcionários).
 * O mês é aplicado na página, via mesNascimento — a busca traz o ano todo,
 * o que permite navegar entre meses sem nova requisição.
 */
export async function carregarAniversariantes(): Promise<AniversariantesDoMes> {
  if (cache && Date.now() - cache.ts < CACHE_TTL_MS) return cache.data

  const items = await pb.collection('members').getFullList<Member>({
    fields: FIELDS,
    filter: 'dtanasc != ""',
    sort: 'nome',
  })

  const ativos = mapearAtivos(items)
  const diretoria = ativos.filter((a) => a.vinculo === 'diretoria' || a.vinculo === 'funcionario')
  const data: AniversariantesDoMes = {
    todos: agruparPorDia(ativos),
    diretoria: agruparPorDia(diretoria),
  }
  cache = { data, ts: Date.now() }
  return data
}

/** Idade que a pessoa fará/fez no ano exibido (sem Date — string ISO é a fonte). */
export function idadeQueFara(anoNascimento: number, anoExibido: number): number {
  return anoExibido - anoNascimento
}

/**
 * Filtra o mapa por dia (1..31) para um mês específico (1..12), via
 * mesNascimento da string ISO — nunca new Date (regra 0.0.438).
 */
export function aniversariantesDoMes(
  porDia: Record<number, AniversarianteDoDia[]>,
  mes: number,
): Record<number, AniversarianteDoDia[]> {
  const out: Record<number, AniversarianteDoDia[]> = {}
  for (const lista of Object.values(porDia)) {
    for (const a of lista) {
      if (mesNascimento(a.dtanasc) === mes) {
        ;(out[a.dia] ||= []).push(a)
      }
    }
  }
  return out
}

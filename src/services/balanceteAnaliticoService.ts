import {
  Account,
  FinanceCategory,
  FinanceSubcategory,
  FinanceTransaction,
} from '@/types/association'
import pb from '@/lib/pocketbase/client'

/**
 * Camada de cálculo do Balancete Analítico.
 *
 * Regra de sinal idêntica ao resto do módulo (calcularSaldosFinanceiros):
 * - tipo 'entrada' soma; tipo 'saida' subtrai; valor é sempre positivo.
 *
 * Regras de data (evita bug UTC vs Brasil): as datas do banco são extraídas
 * como string "YYYY-MM-DD" e comparadas lexicograficamente — sem new Date().
 */

export type Competencia = { year: number; month: number } // month 1..12

/** "YYYY-MM-DD..." -> comparação segura por string (sem fuso horário) */
function dayKey(raw?: string | null): string {
  return (raw || '').slice(0, 10)
}

/** Mês anterior à competência informada (cuida virada de ano). */
export function previousCompetencia(c: Competencia): Competencia {
  return c.month === 1 ? { year: c.year - 1, month: 12 } : { year: c.year, month: c.month - 1 }
}

/** Lista de competências disponíveis para o seletor: do mês corrente até 24 meses atrás. */
export function listCompetencias(referenceDate = new Date()): Competencia[] {
  const list: Competencia[] = []
  let y = referenceDate.getFullYear()
  let m = referenceDate.getMonth() + 1
  for (let i = 0; i < 24; i++) {
    list.push({ year: y, month: m })
    const prev = previousCompetencia({ year: y, month: m })
    y = prev.year
    m = prev.month
  }
  return list
}

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

/** "01/2026" (curto) e "Janeiro de 2026" (extenso) — extração direta, sem fuso. */
export function formatCompetenciaCurta(c: Competencia): string {
  return `${String(c.month).padStart(2, '0')}/${c.year}`
}

export function formatCompetenciaExtenso(c: Competencia): string {
  return `${MONTHS_PT[c.month - 1]} de ${c.year}`
}

function inCompetencia(day: string, c: Competencia): boolean {
  const ym = `${c.year}-${String(c.month).padStart(2, '0')}`
  return day.startsWith(ym)
}

function beforeCompetencia(day: string, c: Competencia): boolean {
  const ym = `${c.year}-${String(c.month).padStart(2, '0')}`
  // dia < primeiro dia da competência
  return day < ym
}

export interface GrupoCategoria {
  key: string
  categoriaId: string
  categoriaNome: string
  subcategoriaId: string
  subcategoriaNome: string
  total: number
  quantidade: number
}

export interface ContaBalanceteAnalitico {
  account: Account
  saldoAbertura: number
  totalEntradas: number
  totalSaidas: number
  saldoFechamento: number
  quantidadeMovimentos: number
  gruposSaidas: GrupoCategoria[]
  gruposEntradas: GrupoCategoria[]
}

export interface BalanceteAnaliticoData {
  competencia: Competencia
  contas: ContaBalanceteAnalitico[]
  consolidado: {
    abertura: number
    entradas: number
    saidas: number
    fechamento: number
    aberturaInvestimentos: number
    fechamentoInvestimentos: number
    aberturaOperacional: number
    fechamentoOperacional: number
  }
}

/**
 * Busca todas as transações necessárias: movimentos anteriores ao início da
 * competência (para abertura) + movimentos da competência.
 */
async function fetchTransactionsAteCompetencia(c: Competencia): Promise<FinanceTransaction[]> {
  const result: FinanceTransaction[] = []
  let page = 1
  const perPage = 500
  // primeiro dia do mês seguinte à competência (exclusivo)
  const nextYear = c.month === 12 ? c.year + 1 : c.year
  const nextMonth = c.month === 12 ? 1 : c.month + 1
  const limitIso = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01 00:00:00`

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const batch = await pb
      .collection('finance_transactions')
      .getList<FinanceTransaction>(page, perPage, {
        filter: `data < "${limitIso}"`,
        sort: 'data,id',
      })
    result.push(...batch.items)
    if (page >= batch.totalPages || batch.items.length === 0) break
    page++
  }
  return result
}

function agruparPorCategoriaSub(
  txs: FinanceTransaction[],
  cats: Map<string, FinanceCategory>,
  subs: Map<string, FinanceSubcategory>,
): GrupoCategoria[] {
  const map = new Map<string, GrupoCategoria>()
  for (const tx of txs) {
    const catId = tx.categoria_rel || ''
    const subId = tx.subcategoria_rel || ''
    const key = `${catId}::${subId}`
    let g = map.get(key)
    if (!g) {
      const cat = catId ? cats.get(catId) : undefined
      const sub = subId ? subs.get(subId) : undefined
      g = {
        key,
        categoriaId: catId,
        categoriaNome: cat?.nome || tx.categoria || 'Sem categoria',
        subcategoriaId: subId,
        subcategoriaNome: sub?.nome || '',
        total: 0,
        quantidade: 0,
      }
      map.set(key, g)
    }
    g.total += Number(tx.valor || 0)
    g.quantidade += 1
  }
  return Array.from(map.values()).sort(
    (a, b) => b.total - a.total || a.categoriaNome.localeCompare(b.categoriaNome),
  )
}

export async function calcularBalanceteAnalitico(
  competencia: Competencia,
): Promise<BalanceteAnaliticoData> {
  const [accounts, catsList, subsList, txs] = await Promise.all([
    pb.collection('accounts').getFullList<Account>({ sort: 'apelido' }),
    pb.collection('finance_categories').getFullList<FinanceCategory>({}),
    pb.collection('finance_subcategories').getFullList<FinanceSubcategory>({}),
    fetchTransactionsAteCompetencia(competencia),
  ])

  const cats = new Map<string, FinanceCategory>(catsList.map((c) => [c.id, c]))
  const subs = new Map<string, FinanceSubcategory>(subsList.map((s) => [s.id, s]))

  const contas: ContaBalanceteAnalitico[] = []

  for (const acc of accounts) {
    let abertura = Number(acc.saldo_inicial || 0)
    let totalEntradas = 0
    let totalSaidas = 0
    const doMes: FinanceTransaction[] = []

    for (const tx of txs) {
      if (tx.conta !== acc.id) continue
      const day = dayKey(tx.data)
      if (inCompetencia(day, competencia)) {
        doMes.push(tx)
        if (tx.tipo === 'entrada') totalEntradas += Number(tx.valor || 0)
        else if (tx.tipo === 'saida') totalSaidas += Number(tx.valor || 0)
      } else if (beforeCompetencia(day, competencia)) {
        // movimento anterior à competência: compõe a abertura
        if (tx.tipo === 'entrada') abertura += Number(tx.valor || 0)
        else if (tx.tipo === 'saida') abertura -= Number(tx.valor || 0)
      }
    }

    contas.push({
      account: acc,
      saldoAbertura: abertura,
      totalEntradas,
      totalSaidas,
      saldoFechamento: abertura + totalEntradas - totalSaidas,
      quantidadeMovimentos: doMes.length,
      gruposSaidas: agruparPorCategoriaSub(
        doMes.filter((t) => t.tipo === 'saida'),
        cats,
        subs,
      ),
      gruposEntradas: agruparPorCategoriaSub(
        doMes.filter((t) => t.tipo === 'entrada'),
        cats,
        subs,
      ),
    })
  }

  // Consolidado (inclui todas as contas, inclusive as 4 de investimento)
  const sum = (fn: (x: ContaBalanceteAnalitico) => number) =>
    contas.reduce((acc, x) => acc + fn(x), 0)

  const isInvest = (x: ContaBalanceteAnalitico) => x.account.tipo === 'investimento'

  return {
    competencia,
    contas,
    consolidado: {
      abertura: sum((x) => x.saldoAbertura),
      entradas: sum((x) => x.totalEntradas),
      saidas: sum((x) => x.totalSaidas),
      fechamento: sum((x) => x.saldoFechamento),
      aberturaInvestimentos: sum((x) => (isInvest(x) ? x.saldoAbertura : 0)),
      fechamentoInvestimentos: sum((x) => (isInvest(x) ? x.saldoFechamento : 0)),
      aberturaOperacional: sum((x) => (!isInvest(x) ? x.saldoAbertura : 0)),
      fechamentoOperacional: sum((x) => (!isInvest(x) ? x.saldoFechamento : 0)),
    },
  }
}

/** Soma geral de um grupo de categorias (para totais e conferência). */
export function totalGrupos(grupos: GrupoCategoria[]): number {
  return grupos.reduce((acc, g) => acc + g.total, 0)
}

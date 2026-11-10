import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2, Printer, TrendingUp, TrendingDown, BarChart3, Wallet } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { Account } from '@/types/association'
import { printDedicatedHtml } from '@/lib/printHelper'
import {
  BalanceteAnaliticoData,
  Competencia,
  ContaBalanceteAnalitico,
  GrupoCategoria,
  calcularBalanceteAnalitico,
  formatCompetenciaCurta,
  formatCompetenciaExtenso,
  listCompetencias,
  totalGrupos,
} from '@/services/balanceteAnaliticoService'

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

const brlPlain = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })

export function BalanceteAnaliticoPage() {
  const { toast } = useToast()
  const competencias = useMemo(() => listCompetencias(), [])
  const [competencia, setCompetencia] = useState<Competencia>(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() + 1 }
  })
  const [contaFiltro, setContaFiltro] = useState<string>('todas')
  const [data, setData] = useState<BalanceteAnaliticoData | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(
    async (c: Competencia) => {
      setLoading(true)
      try {
        setData(await calcularBalanceteAnalitico(c))
      } catch (err) {
        console.error('Erro ao calcular balancete analítico:', err)
        toast({
          title: 'Erro ao calcular',
          description: 'Não foi possível montar o balancete. Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    load(competencia)
  }, [competencia, load])

  const contas = useMemo(() => {
    if (!data) return []
    return contaFiltro === 'todas'
      ? data.contas
      : data.contas.filter((c) => c.account.id === contaFiltro)
  }, [data, contaFiltro])

  const resumo = useMemo(() => {
    if (!data) return null
    const sum = (fn: (x: ContaBalanceteAnalitico) => number) =>
      contas.reduce((acc, x) => acc + fn(x), 0)
    return {
      abertura: sum((x) => x.saldoAbertura),
      entradas: sum((x) => x.totalEntradas),
      saidas: sum((x) => x.totalSaidas),
      fechamento: sum((x) => x.saldoFechamento),
    }
  }, [data, contas])

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="h-6 w-6 text-slate-700" />
                Balancete Analítico
              </h1>
              <p className="text-sm text-slate-500">
                Módulo Financeiro — posição e composição de entradas/saídas por conta e categoria.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => data && printDedicatedHtml(buildPrintHtml(data, contas))}
              disabled={!data || loading}
            >
              <Printer className="h-4 w-4 mr-2" />
              Imprimir (A4)
            </Button>
          </div>
        </header>

        {/* Filtros */}
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">Competência</label>
                <Select
                  value={`${competencia.year}-${competencia.month}`}
                  onValueChange={(v) => {
                    const [y, m] = v.split('-').map(Number)
                    setCompetencia({ year: y, month: m })
                  }}
                >
                  <SelectTrigger className="w-[220px]">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {competencias.map((c) => (
                      <SelectItem key={`${c.year}-${c.month}`} value={`${c.year}-${c.month}`}>
                        {formatCompetenciaExtenso(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">Conta</label>
                <Select value={contaFiltro} onValueChange={setContaFiltro}>
                  <SelectTrigger className="w-[280px]">
                    <SelectValue placeholder="Todas as contas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas as contas</SelectItem>
                    {(data?.contas || []).map((c) => (
                      <SelectItem key={c.account.id} value={c.account.id}>
                        {c.account.apelido}
                        {c.account.tipo === 'investimento' ? ' (Investimento)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {loading && (
                <div className="flex items-center gap-2 text-sm text-slate-500 pb-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Calculando…
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Consolidado */}
        {resumo && !loading && (
          <>
            <div className="grid gap-4 md:grid-cols-4">
              <SummaryCard label="Saldo de Abertura" value={resumo.abertura} neutral />
              <SummaryCard label="Entradas do mês" value={resumo.entradas} positive />
              <SummaryCard label="Saídas do mês" value={resumo.saidas} negative />
              <SummaryCard label="Saldo de Fechamento" value={resumo.fechamento} neutral strong />
            </div>
            {contaFiltro === 'todas' && data && (
              <Card>
                <CardContent className="pt-6">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                    Posição consolidada da associação — todas as contas, incluindo aplicações
                  </div>
                  <div className="grid gap-3 grid-cols-2 md:grid-cols-4 text-sm">
                    <MiniStat
                      label="Abertura consolidada (todas as contas)"
                      value={brl(data.consolidado.abertura)}
                    />
                    <MiniStat
                      label="Fechamento consolidado (todas as contas)"
                      value={brl(data.consolidado.fechamento)}
                      tone="strong"
                    />
                    <MiniStat
                      label="Aplicações financeiras — abertura"
                      value={brl(data.consolidado.aberturaInvestimentos)}
                    />
                    <MiniStat
                      label="Aplicações financeiras — fechamento"
                      value={brl(data.consolidado.fechamentoInvestimentos)}
                    />
                    <MiniStat
                      label="Contas operacionais — abertura"
                      value={brl(data.consolidado.aberturaOperacional)}
                    />
                    <MiniStat
                      label="Contas operacionais — fechamento"
                      value={brl(data.consolidado.fechamentoOperacional)}
                    />
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}

        {/* Contas (analítico) */}
        {loading && (
          <div className="flex items-center justify-center py-12 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin mr-2" /> Carregando balancete…
          </div>
        )}

        {!loading && contas.length === 0 && (
          <Card>
            <CardContent className="py-10 text-center text-slate-500">
              Nenhuma conta encontrada para a competência selecionada.
            </CardContent>
          </Card>
        )}

        {!loading &&
          contas.map((c) => (
            <Card key={c.account.id}>
              <CardContent className="pt-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-lg text-slate-900 flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-slate-500" />
                      {c.account.apelido}
                    </h3>
                    <div className="text-xs text-slate-500">
                      {c.account.expand?.banco?.nome || c.account.expand?.banco?.codigo || ''}
                      {c.account.data_referencia
                        ? ` • referência ${formatDiaMesAno(c.account.data_referencia)}`
                        : ''}
                    </div>
                  </div>
                  <Badge variant="outline" className="capitalize">
                    {c.account.tipo}
                  </Badge>
                </div>

                <div className="grid gap-3 grid-cols-2 md:grid-cols-4 text-sm">
                  <MiniStat label="Abertura" value={brl(c.saldoAbertura)} />
                  <MiniStat
                    label="Entradas"
                    value={brl(c.totalEntradas)}
                    tone="positive"
                    icon={<TrendingUp className="h-3.5 w-3.5" />}
                  />
                  <MiniStat
                    label="Saídas"
                    value={brl(c.totalSaidas)}
                    tone="negative"
                    icon={<TrendingDown className="h-3.5 w-3.5" />}
                  />
                  <MiniStat label="Fechamento" value={brl(c.saldoFechamento)} tone="strong" />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <GrupoTable
                    titulo={`Saídas por categoria — total ${brl(c.totalSaidas)}`}
                    grupos={c.gruposSaidas}
                    tone="negative"
                  />
                  <GrupoTable
                    titulo={`Entradas por categoria — total ${brl(c.totalEntradas)}`}
                    grupos={c.gruposEntradas}
                    tone="positive"
                  />
                </div>
              </CardContent>
            </Card>
          ))}
      </div>
    </div>
  )
}

// ==========================================
// Componentes de apoio
// ==========================================

function SummaryCard(props: {
  label: string
  value: number
  positive?: boolean
  negative?: boolean
  neutral?: boolean
  strong?: boolean
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="text-xs uppercase tracking-wide text-slate-500">{props.label}</div>
        <div
          className={`text-xl font-bold mt-1 ${
            props.strong
              ? 'text-slate-900'
              : props.positive
                ? 'text-green-700'
                : props.negative
                  ? 'text-red-700'
                  : 'text-slate-800'
          }`}
        >
          {brl(props.value)}
        </div>
      </CardContent>
    </Card>
  )
}

function MiniStat(props: {
  label: string
  value: string
  tone?: 'positive' | 'negative' | 'strong'
  icon?: React.ReactNode
}) {
  return (
    <div className="rounded-md border bg-slate-50 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{props.label}</div>
      <div
        className={`font-semibold ${
          props.tone === 'positive'
            ? 'text-green-700'
            : props.tone === 'negative'
              ? 'text-red-700'
              : props.tone === 'strong'
                ? 'text-slate-900'
                : 'text-slate-800'
        }`}
      >
        {props.value}
      </div>
    </div>
  )
}

function GrupoTable(props: {
  titulo: string
  grupos: GrupoCategoria[]
  tone: 'positive' | 'negative'
}) {
  const soma = totalGrupos(props.grupos)
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-700 mb-2">{props.titulo}</h4>
      {props.grupos.length === 0 ? (
        <div className="text-sm text-slate-400 italic">Sem movimentos.</div>
      ) : (
        <table className="w-full text-sm border rounded-md overflow-hidden">
          <thead>
            <tr className="bg-slate-100 text-left text-xs text-slate-600">
              <th className="px-3 py-2">Categoria / Subcategoria</th>
              <th className="px-3 py-2 text-right">Qtd.</th>
              <th className="px-3 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {props.grupos.map((g) => (
              <tr key={g.key} className="border-t">
                <td className="px-3 py-2 text-slate-700">
                  {g.categoriaNome}
                  {g.subcategoriaNome ? (
                    <span className="text-slate-400"> › {g.subcategoriaNome}</span>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-right text-slate-500">{g.quantidade}</td>
                <td
                  className={`px-3 py-2 text-right font-medium ${props.tone === 'positive' ? 'text-green-700' : 'text-red-700'}`}
                >
                  {brlPlain(g.total)}
                </td>
              </tr>
            ))}
            <tr className="border-t bg-slate-50 font-semibold">
              <td className="px-3 py-2 text-slate-700">Total</td>
              <td className="px-3 py-2 text-right text-slate-500">
                {props.grupos.reduce((a, g) => a + g.quantidade, 0)}
              </td>
              <td
                className={`px-3 py-2 text-right ${props.tone === 'positive' ? 'text-green-700' : 'text-red-700'}`}
              >
                {brlPlain(soma)}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  )
}

// ==========================================
// Impressão A4 (printHelper — janela/iframe isolado)
// ==========================================

function formatDiaMesAno(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

function buildPrintHtml(data: BalanceteAnaliticoData, contas: ContaBalanceteAnalitico[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const grupoRows = (grupos: GrupoCategoria[], tone: 'positive' | 'negative') =>
    grupos
      .map(
        (g) => `<tr>
          <td>${esc(g.categoriaNome)}${g.subcategoriaNome ? ` › ${esc(g.subcategoriaNome)}` : ''}</td>
          <td class="num">${g.quantidade}</td>
          <td class="num ${tone}">${brlPlain(g.total)}</td>
        </tr>`,
      )
      .join('') +
    `<tr class="total">
      <td>Total</td>
      <td class="num">${grupos.reduce((a, g) => a + g.quantidade, 0)}</td>
      <td class="num ${tone}">${brlPlain(totalGrupos(grupos))}</td>
    </tr>`

  const contasHtml = contas
    .map(
      (c) => `
    <section class="conta">
      <h2>${esc(c.account.apelido)} <span class="tipo">${esc(c.account.tipo)}</span></h2>
      <table class="resumo">
        <tr>
          <td><span class="lbl">Saldo de abertura</span><br/><b>${brl(c.saldoAbertura)}</b></td>
          <td><span class="lbl">Entradas</span><br/><b class="positive">${brl(c.totalEntradas)}</b></td>
          <td><span class="lbl">Saídas</span><br/><b class="negative">${brl(c.totalSaidas)}</b></td>
          <td><span class="lbl">Saldo de fechamento</span><br/><b>${brl(c.saldoFechamento)}</b></td>
        </tr>
      </table>
      <div class="grupos">
        <div>
          <h3>Saídas por categoria — total ${brl(c.totalSaidas)}</h3>
          ${
            c.gruposSaidas.length
              ? `<table><thead><tr><th>Categoria / Subcategoria</th><th class="num">Qtd.</th><th class="num">Total</th></tr></thead><tbody>${grupoRows(c.gruposSaidas, 'negative')}</tbody></table>`
              : '<p class="vazio">Sem movimentos.</p>'
          }
        </div>
        <div>
          <h3>Entradas por categoria — total ${brl(c.totalEntradas)}</h3>
          ${
            c.gruposEntradas.length
              ? `<table><thead><tr><th>Categoria / Subcategoria</th><th class="num">Qtd.</th><th class="num">Total</th></tr></thead><tbody>${grupoRows(c.gruposEntradas, 'positive')}</tbody></table>`
              : '<p class="vazio">Sem movimentos.</p>'
          }
        </div>
      </div>
    </section>`,
    )
    .join('<hr class="quebra"/>')

  const soma = (fn: (x: ContaBalanceteAnalitico) => number) => contas.reduce((a, x) => a + fn(x), 0)

  const invest = contas.filter((c) => c.account.tipo === 'investimento')
  const oper = contas.filter((c) => c.account.tipo !== 'investimento')
  const sumInv = (fn: (x: ContaBalanceteAnalitico) => number) =>
    invest.reduce((a, x) => a + fn(x), 0)
  const sumOper = (fn: (x: ContaBalanceteAnalitico) => number) =>
    oper.reduce((a, x) => a + fn(x), 0)

  return `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Balancete Analítico — ${formatCompetenciaExtenso(data.competencia)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #111827; }
  h1 { font-size: 16px; margin: 0; }
  .sub { color: #6b7280; font-size: 11px; margin-bottom: 2mm; }
  h2 { font-size: 13px; margin: 0 0 2mm; }
  h3 { font-size: 11px; margin: 2mm 0 1mm; }
  .conta { margin-bottom: 4mm; }
  .tipo { font-weight: normal; font-size: 9px; color: #6b7280; text-transform: capitalize; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #d1d5db; padding: 3px 5px; text-align: left; }
  th { background: #f3f4f6; font-size: 9.5px; }
  .num { text-align: right; white-space: nowrap; }
  .positive { color: #15803d; }
  .negative { color: #b91c1c; }
  tr.total td { background: #f9fafb; font-weight: bold; }
  .resumo td { text-align: center; }
  .lbl { font-size: 8.5px; text-transform: uppercase; color: #6b7280; }
  .grupos { display: flex; gap: 4mm; }
  .grupos > div { flex: 1; min-width: 0; }
  .vazio { color: #9ca3af; font-style: italic; }
  hr.quebra { border: none; border-top: 1px dashed #9ca3af; margin: 3mm 0; }
  .consolidado-boxes { width: 100%; margin-bottom: 3mm; }
  .consolidado-boxes td { text-align: center; }
</style>
</head>
<body>
  <h1>Balancete Analítico — CAMPEC</h1>
  <div class="sub">Competência: ${formatCompetenciaExtenso(data.competencia)} (${formatCompetenciaCurta(data.competencia)}) — impresso em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>

  <table class="consolidado-boxes">
    <tr>
      <td><span class="lbl">Abertura (filtro)</span><br/><b>${brl(soma((x) => x.saldoAbertura))}</b></td>
      <td><span class="lbl">Entradas (filtro)</span><br/><b class="positive">${brl(soma((x) => x.totalEntradas))}</b></td>
      <td><span class="lbl">Saídas (filtro)</span><br/><b class="negative">${brl(soma((x) => x.totalSaidas))}</b></td>
      <td><span class="lbl">Fechamento (filtro)</span><br/><b>${brl(soma((x) => x.saldoFechamento))}</b></td>
    </tr>
    <tr>
      <td><span class="lbl">Fechamento operacional</span><br/><b>${brl(sumOper((x) => x.saldoFechamento))}</b></td>
      <td><span class="lbl">Fechamento investimentos</span><br/><b>${brl(sumInv((x) => x.saldoFechamento))}</b></td>
      <td><span class="lbl">Abertura operacional</span><br/><b>${brl(sumOper((x) => x.saldoAbertura))}</b></td>
      <td><span class="lbl">Abertura investimentos</span><br/><b>${brl(sumInv((x) => x.saldoAbertura))}</b></td>
    </tr>
  </table>
  ${contasHtml}
</body>
</html>`
}

export default BalanceteAnaliticoPage

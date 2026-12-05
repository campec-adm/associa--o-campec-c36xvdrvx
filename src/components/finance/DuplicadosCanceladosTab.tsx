/**
 * 0.0.419 — Aba "Duplicados Cancelados (Asaas)" da Visão Geral Financeira.
 * Lista os boletos cancelados pela deduplicação Asaas da competência 2026-12
 * (trilha em system_notifications, chave_idempotencia 'asaas_dedup_2026-12'),
 * com totalizadores, status da dedup, impressão A4 (printHelper) e CSV.
 */
import { useCallback, useEffect, useState } from 'react'
import { Ban, Printer, RefreshCw, FileSpreadsheet, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { printDedicatedHtml } from '@/lib/printHelper'
import {
  getDuplicadosCanceladosRelatorio,
  DuplicadosRelatorio,
  DuplicadoCanceladoItem,
} from '@/services/duplicadosCancelados'

const fmtBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

const fmtData = (s: string) => {
  if (!s) return '-'
  const d = new Date(s.length <= 10 ? s + 'T00:00:00' : s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString('pt-BR')
}

const esc = (s: string) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

function buildPrintHtml(itens: DuplicadoCanceladoItem[], rel: DuplicadosRelatorio): string {
  const rows = itens
    .map(
      (it) => `<tr>
        <td>${esc(it.nome || '(sem nome)')}</td>
        <td class="mono">${esc(it.cpf_cnpj || '-')}</td>
        <td class="num">${fmtBRL(it.valor)}</td>
        <td class="center">${fmtData(it.vencimento)}</td>
        <td class="center">${esc(it.status_asaas || '-')}</td>
        <td class="center">${fmtData(it.data_criacao)}</td>
        <td class="mono">${esc(it.cobranca_id)}</td>
      </tr>`,
    )
    .join('')

  return `
  <div class="print-container">
    <div class="inst-header">
      <div class="inst-header-left">
        <div class="inst-titles">
          <h1>Relatório de Duplicados Cancelados (Asaas)</h1>
          <p>Deduplicação de boletos — competência ${esc(rel.trilha.competencia)}</p>
          <h2>Dedup ${rel.trilha.concluido ? 'CONCLUÍDA' : 'EM ANDAMENTO'}</h2>
        </div>
      </div>
      <div class="inst-meta">
        <strong>Impresso em</strong><br/>
        ${new Date().toLocaleDateString('pt-BR')} às
        ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </div>
    </div>

    <div class="print-card">
      <div class="print-card-header"><p class="print-card-title">Totalizadores</p></div>
      <div class="data-grid-4">
        <div class="data-item"><span class="data-label">Cobranças canceladas</span>
          <span class="data-value mono">${rel.totalizadores.total}</span></div>
        <div class="data-item"><span class="data-label">Soma dos valores</span>
          <span class="data-value mono">${fmtBRL(rel.totalizadores.soma_valores)}</span></div>
        <div class="data-item"><span class="data-label">Com detalhe</span>
          <span class="data-value mono">${rel.totalizadores.com_detalhe}</span></div>
        <div class="data-item"><span class="data-label">Sem detalhe</span>
          <span class="data-value mono">${rel.totalizadores.sem_detalhe}</span></div>
      </div>
    </div>

    ${rel.aviso_parcial ? `<p class="doc-footer-note" style="color:#b45309;font-weight:600;">⚠ ${esc(rel.aviso_parcial)}</p>` : ''}

    <table class="report-table">
      <thead>
        <tr>
          <th>Associado</th><th>CPF/CNPJ</th><th class="text-right">Valor</th>
          <th class="text-center">Vencimento</th><th class="text-center">Status Asaas</th>
          <th class="text-center">Criação</th><th>Cobrança</th>
        </tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="7" class="text-center">Nenhuma cobrança cancelada.</td></tr>'}
      </tbody>
    </table>

    <p class="doc-footer-note">
      Fonte: trilha de deduplicação Asaas (system_notifications) + API Asaas com cache local.
      ${rel.trilha.erros_total > 0 ? `Erros registrados na dedup: ${rel.trilha.erros_total}.` : ''}
    </p>
  </div>`
}

export function DuplicadosCanceladosTab() {
  const { toast } = useToast()
  const [rel, setRel] = useState<DuplicadosRelatorio | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const dados = await getDuplicadosCanceladosRelatorio()
      setRel(dados)
      if (dados.aviso_parcial) {
        toast({
          title: 'Dados parciais',
          description: dados.aviso_parcial,
          variant: 'destructive',
        })
      }
    } catch (err) {
      console.error('Erro ao carregar duplicados cancelados:', err)
      toast({
        title: 'Erro ao carregar relatório',
        description: 'Falha ao buscar a trilha da deduplicação Asaas.',
        variant: 'destructive',
      })
      setRel(null)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const exportarCsv = () => {
    if (!rel) return
    const sep = ';'
    const linha = (campos: (string | number)[]) =>
      campos
        .map((c) => {
          const s = String(c ?? '')
          return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(sep)
    const linhas: (string | number)[][] = [
      [
        'Associado',
        'CPF/CNPJ',
        'Valor (BRL)',
        'Vencimento',
        'Status Asaas',
        'Criação',
        'ID Cobrança',
        'Origem do dado',
      ],
      ...rel.itens.map((it) => [
        it.nome || '(sem nome)',
        it.cpf_cnpj,
        it.valor.toFixed(2).replace('.', ','),
        it.vencimento || '',
        it.status_asaas || '',
        it.data_criacao || '',
        it.cobranca_id,
        it.origem === 'cache' ? 'cache' : it.origem === 'asaas' ? 'Asaas' : 'sem detalhe',
      ]),
      [],
      ['Total de cobranças canceladas', rel.totalizadores.total],
      ['Soma dos valores (BRL)', rel.totalizadores.soma_valores.toFixed(2).replace('.', ',')],
      ['Com detalhe', rel.totalizadores.com_detalhe],
      ['Sem detalhe', rel.totalizadores.sem_detalhe],
      ['Dedup', rel.trilha.concluido ? 'Concluída' : 'Em andamento'],
      ['Competência', rel.trilha.competencia],
    ]
    const csv = '\uFEFF' + linhas.map(linha).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `duplicados-cancelados-asaas-${rel.trilha.competencia}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const itens = rel?.itens || []

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-1.5">
          <Ban className="h-4 w-4 text-rose-600" />
          Duplicados Cancelados (Asaas) — Competência {rel?.trilha.competencia || '2026-12'}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading}
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              rel &&
              printDedicatedHtml(buildPrintHtml(itens, rel), {
                title: 'Relatório de Duplicados Cancelados (Asaas)',
              })
            }
            disabled={!rel || loading}
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir (A4)
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportarCsv}
            disabled={!rel || loading}
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Exportar CSV
          </Button>
        </div>
      </div>

      {rel && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge
            className={
              rel.trilha.concluido
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                : 'bg-amber-100 text-amber-800 border border-amber-200'
            }
          >
            {rel.trilha.concluido ? '✓ Dedup concluída' : '⏳ Dedup em andamento'}
          </Badge>
          {rel.trilha.registros_trilha > 1 && (
            <span className="text-[10px] text-slate-400">
              ({rel.trilha.registros_trilha} registros do sino mesclados)
            </span>
          )}
          {rel.aviso_parcial && (
            <span className="text-[10px] font-semibold text-amber-700">⚠ {rel.aviso_parcial}</span>
          )}
        </div>
      )}

      {/* Totalizadores */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Cobranças canceladas
          </p>
          <p className="text-xl font-bold font-mono text-[#0F3A4D] mt-0.5">
            {rel?.totalizadores.total ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Soma dos valores
          </p>
          <p className="text-xl font-bold font-mono text-rose-600 mt-0.5">
            {rel ? fmtBRL(rel.totalizadores.soma_valores) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Com detalhe
          </p>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-0.5">
            {rel?.totalizadores.com_detalhe ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Sem detalhe
          </p>
          <p className="text-xl font-bold font-mono text-amber-600 mt-0.5">
            {rel?.totalizadores.sem_detalhe ?? '—'}
          </p>
        </div>
      </div>

      {/* Tabela */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Associado</th>
                <th className="px-4 py-3 w-32">CPF/CNPJ</th>
                <th className="px-4 py-3 w-28 text-right">Valor</th>
                <th className="px-4 py-3 w-28 text-center">Vencimento</th>
                <th className="px-4 py-3 w-28 text-center">Status Asaas</th>
                <th className="px-4 py-3 w-28 text-center">Criação</th>
                <th className="px-4 py-3 w-52">ID Cobrança</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && itens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                    <Loader2 className="h-4 w-4 inline animate-spin mr-1.5" />
                    Carregando detalhes das cobranças canceladas...
                  </td>
                </tr>
              ) : itens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                    Nenhuma cobrança cancelada registrada na trilha da deduplicação.
                  </td>
                </tr>
              ) : (
                itens.map((it) => (
                  <tr key={it.cobranca_id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {it.nome || <span className="text-slate-400 italic">(sem nome)</span>}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 text-[11px]">
                      {it.cpf_cnpj || '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-rose-600">
                      {it.origem !== 'pendente' ? fmtBRL(it.valor) : '-'}
                    </td>
                    <td className="px-4 py-3 text-center text-slate-600 text-[11px]">
                      {fmtData(it.vencimento)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {it.status_asaas ? (
                        <Badge
                          variant="outline"
                          className={
                            it.status_asaas === 'CANCELED' || it.status_asaas === 'CANCELADA'
                              ? 'bg-rose-50 text-rose-700 border-rose-200 text-[10px]'
                              : 'bg-slate-100 text-slate-700 border-slate-200 text-[10px]'
                          }
                        >
                          {it.status_asaas}
                        </Badge>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">sem detalhe</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-slate-600 text-[11px]">
                      {fmtData(it.data_criacao)}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500 text-[10px]">
                      {it.cobranca_id}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {itens.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800">
                <tr>
                  <td className="px-4 py-3" colSpan={2}>
                    Total — {rel?.totalizadores.total} cobrança(s)
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-600">
                    {rel ? fmtBRL(rel.totalizadores.soma_valores) : ''}
                  </td>
                  <td className="px-4 py-3" colSpan={4} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  )
}

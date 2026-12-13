import { useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Printer, RefreshCw, FileWarning, Users, FileSpreadsheet } from 'lucide-react'
import { exportXlsx } from '@/lib/exportXlsx'
import {
  listarSemBoletoAtivo,
  regenerarBoletoIndividual,
  regenerarBoletosTodos,
  RegenerarResponse,
  SemBoletoAtivoItem,
} from '@/services/semBoletoAtivo'
import { printDedicatedHtml } from '@/lib/printHelper'

const MES_LABEL = 'dezembro/2026'
const MES_PARAM = '2026-12'

function formatCpf(cpf: string): string {
  const d = (cpf || '').replace(/\D/g, '')
  if (d.length !== 11) return cpf || '—'
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

function formatValor(v: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
}

/**
 * 0.0.440 — Aba "Sem boleto ativo (dez/2026)" em /financeiro.
 * Lista associados com mensalidade pendente via boleto sem cobrança ativa
 * no Asaas (classificação do backend, mesma conferência da reconciliação).
 * Permite regenerar individual/todos e imprimir PDF A4 via printHelper genérico.
 */
export function SemBoletoAtivoTab() {
  const { toast } = useToast()
  const [itens, setItens] = useState<SemBoletoAtivoItem[]>([])
  const [loading, setLoading] = useState<boolean>(false)
  const [carregado, setCarregado] = useState<boolean>(false)
  const [regenerandoCpf, setRegenerandoCpf] = useState<string>('')
  const [regenerandoTodos, setRegenerandoTodos] = useState<boolean>(false)

  const carregar = async () => {
    try {
      setLoading(true)
      const res = await listarSemBoletoAtivo(MES_PARAM)
      setItens(res.itens || [])
      setCarregado(true)
    } catch (err) {
      console.error('Erro ao carregar relatório sem boleto ativo:', err)
      toast({
        title: 'Erro ao carregar relatório',
        description: 'Não foi possível listar os associados sem boleto ativo.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  const aplicarResultado = (res: RegenerarResponse, rotulo: string) => {
    toast({
      title: `${rotulo}: ${res.criados} criado(s), ${res.vinculados} vinculado(s)`,
      description:
        [
          res.ignorados > 0 ? `${res.ignorados} ignorado(s)` : null,
          res.erros > 0 ? `${res.erros} erro(s)` : null,
        ]
          .filter(Boolean)
          .join(' • ') || 'Nenhuma cobrança paga foi tocada.',
      variant: res.erros > 0 ? 'destructive' : 'default',
    })
  }

  const regenerarUm = async (item: SemBoletoAtivoItem) => {
    try {
      setRegenerandoCpf(item.cpf)
      const res = await regenerarBoletoIndividual(item.cpf, item.payment_id)
      aplicarResultado(res, item.nome)
      await carregar()
    } catch (err) {
      console.error('Erro ao regenerar boleto:', err)
      toast({
        title: 'Erro ao regenerar boleto',
        description: 'Falha na comunicação com o Asaas. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setRegenerandoCpf('')
    }
  }

  const regenerarTudo = async () => {
    try {
      setRegenerandoTodos(true)
      const res = await regenerarBoletosTodos(MES_PARAM)
      aplicarResultado(res, 'Regeneração em lote')
      await carregar()
    } catch (err) {
      console.error('Erro ao regenerar todos os boletos:', err)
      toast({
        title: 'Erro ao regenerar boletos',
        description: 'Falha na comunicação com o Asaas. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setRegenerandoTodos(false)
    }
  }

  // 0.0.442 — Exportação XLSX (mesmos dados do PDF/tabela)
  const exportarXlsx = () => {
    exportXlsx(`sem_boleto_ativo_${MES_PARAM}`, {
      name: 'Sem boleto ativo',
      columns: ['Nome', 'CPF', 'Controle', 'Valor', 'E-mail', 'Motivo'],
      rows: itens.map((it) => ({
        Nome: it.nome || '',
        CPF: formatCpf(it.cpf),
        Controle: it.controle || '',
        Valor: Number(it.valor || 0),
        'E-mail': it.email || '',
        Motivo: it.motivo === 'asaas_cancelada' ? 'Cobrança cancelada' : 'Sem ID de cobrança',
      })),
    })
  }

  const imprimirPdf = () => {
    const emitidoEm = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    const linhas = itens
      .map(
        (it, i) => `
        <tr>
          <td class="text-center">${i + 1}</td>
          <td class="font-semibold">${it.nome || '—'}</td>
          <td class="font-mono whitespace-nowrap">${formatCpf(it.cpf)}</td>
          <td class="text-center font-mono">${it.controle || '—'}</td>
          <td class="text-right font-mono">${formatValor(Number(it.valor || 0))}</td>
          <td>${it.email || '<span style="color:#94a3b8">sem e-mail</span>'}</td>
        </tr>`,
      )
      .join('')

    const html = `
      <div class="print-container">
        <div class="inst-header">
          <div class="inst-header-left">
            <img class="inst-logo" src="/logo-saccam.png" alt="Logo SACCAM" width="110" height="48" />
            <div class="inst-titles">
              <h1>SACCAM — Sociedade Athletica dos Commérciários de Campinas</h1>
              <p>Relatório de Mensalidades — Cobrança Asaas</p>
              <h2>Sem boleto ativo (${MES_LABEL})</h2>
            </div>
          </div>
          <div class="inst-meta">
            <strong>Data de emissão:</strong> ${emitidoEm}<br />
            Total: <strong>${itens.length}</strong> associado(s)
          </div>
        </div>

        ${
          itens.length === 0
            ? '<p style="text-align:center;color:#64748b;margin-top:16px">Nenhum associado sem boleto ativo nesta competência.</p>'
            : `<table class="report-table">
                <thead>
                  <tr>
                    <th class="text-center">#</th>
                    <th>Nome</th>
                    <th>CPF</th>
                    <th class="text-center">Controle</th>
                    <th class="text-right">Valor</th>
                    <th>E-mail</th>
                  </tr>
                </thead>
                <tbody>${linhas}</tbody>
              </table>`
        }

        <p class="doc-footer-note">
          Documento gerado automaticamente pelo SACCAMPEC — competência ${MES_LABEL}. Sem cobrança ativa no Asaas (asaas_payment_id ausente ou cancelada).
        </p>
      </div>`

    printDedicatedHtml(html, {
      title: `Sem boleto ativo — ${MES_LABEL}`,
      orientation: 'portrait',
      pageMargins: '8mm 10mm',
    })
  }

  return (
    <Card className="border-slate-200 shadow-xs">
      <CardContent className="p-4 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0F3A4D] uppercase tracking-wider flex items-center gap-1.5">
              <FileWarning className="h-4 w-4 text-amber-600" />
              Sem boleto ativo ({MES_LABEL})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mensalidades pendentes via boleto sem cobrança ativa no Asaas (ID ausente ou cobrança
              cancelada) — mesma conferência da reconciliação.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={carregar}
              disabled={loading}
              className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={imprimirPdf}
              disabled={itens.length === 0}
              className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5 text-[#0F3A4D]" />
              Imprimir PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportarXlsx}
              disabled={itens.length === 0}
              className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-800 hover:bg-emerald-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              XLS
            </Button>
            <Button
              size="sm"
              onClick={regenerarTudo}
              disabled={itens.length === 0 || regenerandoTodos}
              className="h-8 text-xs gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${regenerandoTodos ? 'animate-spin' : ''}`} />
              {regenerandoTodos ? 'Regenerando...' : 'Regenerar todos'}
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="px-3 py-2.5">Nome</th>
                  <th className="px-3 py-2.5 w-32">CPF</th>
                  <th className="px-3 py-2.5 w-24 text-center">Controle</th>
                  <th className="px-3 py-2.5 w-28 text-right">Valor</th>
                  <th className="px-3 py-2.5">E-mail</th>
                  <th className="px-3 py-2.5 w-36 text-center">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!carregado && !loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400 italic">
                      Clique em <strong>Atualizar</strong> para carregar o relatório.
                    </td>
                  </tr>
                ) : loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400 italic">
                      Carregando relatório...
                    </td>
                  </tr>
                ) : itens.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400 italic">
                      Nenhum associado sem boleto ativo nesta competência. 🎉
                    </td>
                  </tr>
                ) : (
                  itens.map((it) => (
                    <tr key={it.payment_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        <div className="flex items-center gap-2">
                          <span>{it.nome || '—'}</span>
                          {it.motivo === 'asaas_cancelada' && (
                            <Badge
                              variant="destructive"
                              className="px-1.5 py-0 text-[10px] bg-rose-50 text-rose-700 border-rose-200"
                            >
                              cancelada
                            </Badge>
                          )}
                          {it.motivo === 'sem_asaas_payment_id' && (
                            <Badge
                              variant="outline"
                              className="px-1.5 py-0 text-[10px] bg-amber-50 text-amber-800 border-amber-200"
                            >
                              sem ID
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {formatCpf(it.cpf)}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate-600">
                        {it.controle || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">
                        {formatValor(Number(it.valor || 0))}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 truncate max-w-[220px]">
                        {it.email || <span className="italic text-slate-400">sem e-mail</span>}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => regenerarUm(it)}
                          disabled={regenerandoCpf === it.cpf || regenerandoTodos}
                          className="h-7 px-2.5 text-[11px] gap-1 border-amber-300 text-amber-700 hover:bg-amber-50"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${regenerandoCpf === it.cpf ? 'animate-spin' : ''}`}
                          />
                          {regenerandoCpf === it.cpf ? '...' : 'Regenerar boleto'}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {itens.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200">
                    <td colSpan={3} className="px-3 py-2 text-[11px] font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {itens.length} associado(s) sem boleto ativo
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-[#0F3A4D] text-[11px]">
                      {formatValor(itens.reduce((acc, it) => acc + Number(it.valor || 0), 0))}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          Regenerar cria nova cobrança no Asaas ou <strong>vincula</strong> uma cobrança pendente
          existente para o mesmo CPF+vencimento (nunca duplica, nunca toca em cobranças pagas).
        </p>
      </CardContent>
    </Card>
  )
}

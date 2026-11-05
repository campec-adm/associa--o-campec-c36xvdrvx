import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import {
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  ArrowRightLeft,
  Building2,
  FileSpreadsheet,
} from 'lucide-react'
import { BalanceteContaSummary, BalanceteTransferPair } from '@/services/balanceteParser'

export interface BalancetePreviewSummaryStepProps {
  contas: BalanceteContaSummary[]
  transferPairs: BalanceteTransferPair[]
  avisosCadeia: string[]
  totalTransacoes: number
  mapping: Record<string, string>
}

export function BalancetePreviewSummaryStep({
  contas,
  transferPairs,
  avisosCadeia,
  totalTransacoes,
  mapping,
}: BalancetePreviewSummaryStepProps) {
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  // Estatísticas gerais
  const totalGeralEntradas = contas.reduce((acc, c) => acc + c.totalEntradas, 0)
  const totalGeralSaidas = contas.reduce((acc, c) => acc + c.totalSaidas, 0)

  return (
    <div className="space-y-4">
      {/* Alertas de Divergência na Cadeia de Saldos */}
      {avisosCadeia.length > 0 ? (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <span>
              Atenção: Foram detectadas {avisosCadeia.length} divergências na cadeia de saldos
            </span>
          </div>
          <ul className="mt-2 space-y-1 text-xs list-disc list-inside text-amber-800 dark:text-amber-300">
            {avisosCadeia.map((aviso, idx) => (
              <li key={idx}>{aviso}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg text-emerald-800 dark:text-emerald-200 flex items-center gap-2 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>
            <strong>Cadeia de saldos validada com sucesso!</strong> Os saldos de fechamento conferem
            com a abertura dos meses seguintes e com as linhas SALDO do arquivo.
          </span>
        </div>
      )}

      {/* Cards de Métricas Consolidadas */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-3 bg-slate-50 dark:bg-slate-900/40">
          <CardContent className="p-0">
            <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
              <Building2 className="w-3.5 h-3.5" />
              <span>Contas no Arquivo</span>
            </div>
            <div className="text-xl font-bold">{contas.length}</div>
            <span className="text-[11px] text-muted-foreground">{totalTransacoes} lançamentos</span>
          </CardContent>
        </Card>

        <Card className="p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200">
          <CardContent className="p-0">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs mb-1">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Total de Entradas</span>
            </div>
            <div className="text-lg font-bold text-emerald-600">
              {formatCurrency(totalGeralEntradas)}
            </div>
            <span className="text-[11px] text-muted-foreground">Depósitos e receitas</span>
          </CardContent>
        </Card>

        <Card className="p-3 bg-rose-50/50 dark:bg-rose-950/20 border-rose-200">
          <CardContent className="p-0">
            <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 text-xs mb-1">
              <TrendingDown className="w-3.5 h-3.5" />
              <span>Total de Saídas</span>
            </div>
            <div className="text-lg font-bold text-rose-600">
              {formatCurrency(totalGeralSaidas)}
            </div>
            <span className="text-[11px] text-muted-foreground">Pagamentos e despesas</span>
          </CardContent>
        </Card>

        <Card className="p-3 bg-sky-50/50 dark:bg-sky-950/20 border-sky-200">
          <CardContent className="p-0">
            <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400 text-xs mb-1">
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>Transferências Espelhadas</span>
            </div>
            <div className="text-lg font-bold text-sky-600">{transferPairs.length} pares</div>
            <span className="text-[11px] text-muted-foreground">Vinculadas atomicamente</span>
          </CardContent>
        </Card>
      </div>

      {/* Accordion com o Resumo por Conta e por Mês */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-primary" />
          Resumo por Conta e por Mês (Abertura → Fechamento)
        </h3>

        <Accordion type="multiple" className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
          {contas.map((c) => {
            const hasError = c.divergenciasCadeia.length > 0
            const isMapped = !!mapping[c.contaOriginal]

            return (
              <AccordionItem
                key={c.contaOriginal}
                value={c.contaOriginal}
                className="border rounded-md px-3 bg-card"
              >
                <AccordionTrigger className="hover:no-underline py-2.5">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-2">
                      {hasError ? (
                        <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                      )}
                      <div>
                        <div className="font-semibold text-sm flex items-center gap-2">
                          <span>{c.contaOriginal}</span>
                          {!isMapped && (
                            <Badge variant="destructive" className="text-[10px] py-0 px-1">
                              Conta não mapeada
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {c.meses.length} mês(es) &bull; {c.totalLinhas} lançamentos
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-right">
                      <div>
                        <span className="text-[10px] text-muted-foreground block">Saldo Final</span>
                        <span className="text-xs font-mono font-semibold">
                          {formatCurrency(c.saldoFinalCalculado)}
                        </span>
                      </div>
                    </div>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="pt-2 pb-3 border-t">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow className="text-xs">
                        <TableHead>Mês</TableHead>
                        <TableHead className="text-right">Saldo Abertura</TableHead>
                        <TableHead className="text-right">Entradas</TableHead>
                        <TableHead className="text-right">Saídas</TableHead>
                        <TableHead className="text-right">Saldo Calculado</TableHead>
                        <TableHead className="text-right">Linha SALDO</TableHead>
                        <TableHead className="text-center">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {c.meses.map((m) => {
                        const diferenca =
                          m.saldoFechamentoInformado !== undefined
                            ? Math.abs(m.saldoFechamentoInformado - m.saldoCalculado)
                            : 0
                        const ok = diferenca < 0.05

                        return (
                          <TableRow key={m.mesProd} className="text-xs">
                            <TableCell className="font-medium">{m.mesProd}</TableCell>
                            <TableCell className="text-right font-mono">
                              {m.saldoAberturaInformado !== undefined
                                ? formatCurrency(m.saldoAberturaInformado)
                                : '-'}
                            </TableCell>
                            <TableCell className="text-right font-mono text-emerald-600">
                              +{formatCurrency(m.totalEntradas)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-rose-600">
                              -{formatCurrency(m.totalSaidas)}
                            </TableCell>
                            <TableCell className="text-right font-mono font-bold">
                              {formatCurrency(m.saldoCalculado)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-muted-foreground">
                              {m.saldoFechamentoInformado !== undefined
                                ? formatCurrency(m.saldoFechamentoInformado)
                                : '-'}
                            </TableCell>
                            <TableCell className="text-center">
                              {ok ? (
                                <Badge className="bg-emerald-600 text-[10px] py-0 px-1.5">
                                  Bateu
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-amber-600 border-amber-400 text-[10px] py-0 px-1.5"
                                >
                                  Dif {formatCurrency(diferenca)}
                                </Badge>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </AccordionContent>
              </AccordionItem>
            )
          })}
        </Accordion>
      </div>
    </div>
  )
}

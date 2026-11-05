import React from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { TrendingUp, Landmark, Calendar, AlertCircle, HelpCircle, CheckCircle2 } from 'lucide-react'
import type { ProjecaoConsolidadaMes } from '@/services/recurringExpensesService'

export interface RecorrentesProjecaoTabProps {
  projecoes: ProjecaoConsolidadaMes[]
  mesesQtd: number
  onMesesQtdChange: (qtd: number) => void
}

export const RecorrentesProjecaoTab: React.FC<RecorrentesProjecaoTabProps> = ({
  projecoes,
  mesesQtd,
  onMesesQtdChange,
}) => {
  const formatMoeda = (val: number) => {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  }

  const totalAcumuladoGeral = projecoes.reduce((acc, p) => acc + p.totalGeral, 0)
  const totalAcumuladoFixo = projecoes.reduce((acc, p) => acc + p.totalFixo, 0)
  const totalAcumuladoVariavel = projecoes.reduce((acc, p) => acc + p.totalVariavelProjetado, 0)

  return (
    <div className="space-y-6">
      {/* Cabeçalho explicativo e seletor de horizonte */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg border bg-muted/20">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-primary" />
            <h3 className="font-semibold text-base text-foreground">
              Projeção Financeira de Despesas Recorrentes
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Para despesas de valor <strong>variável</strong>, a projeção utiliza o{' '}
            <strong>último valor efetivado</strong> pago. Despesas sem nenhum histórico não entram
            na projeção até o primeiro pagamento.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Horizonte:</span>
          <div className="inline-flex rounded-md shadow-sm border p-0.5 bg-background">
            <button
              type="button"
              onClick={() => onMesesQtdChange(3)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                mesesQtd === 3
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              3 Meses
            </button>
            <button
              type="button"
              onClick={() => onMesesQtdChange(6)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                mesesQtd === 6
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              6 Meses
            </button>
          </div>
        </div>
      </div>

      {/* Cards de Resumo Consolidado do Período */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Total Fixo Projetado ({mesesQtd} meses)
            </CardDescription>
            <CardTitle className="text-xl font-bold text-foreground">
              {formatMoeda(totalAcumuladoFixo)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Média mensal: {formatMoeda(totalAcumuladoFixo / (mesesQtd || 1))}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Total Variável Projetado ({mesesQtd} meses)
            </CardDescription>
            <CardTitle className="text-xl font-bold text-amber-600 dark:text-amber-400">
              {formatMoeda(totalAcumuladoVariavel)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Baseado no último valor pago de cada despesa
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs bg-primary/5 border-primary/20">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-medium text-primary">
              Compromisso Total Previsto ({mesesQtd} meses)
            </CardDescription>
            <CardTitle className="text-2xl font-black text-primary">
              {formatMoeda(totalAcumuladoGeral)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Fixo + Variável projetado em todas as contas
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Detalhamento mês a mês */}
      <div className="space-y-4">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Calendar className="w-4 h-4 text-muted-foreground" />
          Projeção Competência a Competência
        </h4>

        <div className="grid grid-cols-1 gap-4">
          {projecoes.map((p) => (
            <Card key={p.competencia} className="overflow-hidden border shadow-xs">
              <div className="p-4 bg-muted/40 border-b flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-bold text-sm px-2.5 py-1">
                    {p.label}
                  </Badge>
                  <span className="text-xs text-muted-foreground">Ref: {p.competencia}</span>
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <span className="text-muted-foreground">Fixo: </span>
                    <strong className="text-foreground">{formatMoeda(p.totalFixo)}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Variável: </span>
                    <strong className="text-amber-600 dark:text-amber-400">
                      {formatMoeda(p.totalVariavelProjetado)}
                    </strong>
                  </div>
                  <div className="pl-3 border-l">
                    <span className="text-muted-foreground">Total do Mês: </span>
                    <strong className="text-sm font-bold text-primary">
                      {formatMoeda(p.totalGeral)}
                    </strong>
                  </div>
                </div>
              </div>

              <CardContent className="p-4 space-y-4">
                {/* Rateio por conta */}
                <div className="flex flex-wrap items-center gap-2 pt-1 pb-2 border-b text-xs">
                  <span className="text-muted-foreground font-medium flex items-center gap-1">
                    <Landmark className="w-3.5 h-3.5" /> Saída por Conta:
                  </span>
                  {Object.entries(p.porConta).length > 0 ? (
                    Object.entries(p.porConta).map(([cId, item]) => (
                      <Badge key={cId} variant="secondary" className="text-[11px] font-normal">
                        {item.contaNome}:{' '}
                        <strong className="ml-1 font-semibold">{formatMoeda(item.total)}</strong>
                      </Badge>
                    ))
                  ) : (
                    <span className="text-muted-foreground italic">
                      Nenhuma saída com valor projetado neste mês.
                    </span>
                  )}
                </div>

                {/* Tabela de itens do mês */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Dia</th>
                        <th className="py-2 pr-3 font-medium">Despesa</th>
                        <th className="py-2 pr-3 font-medium">Conta</th>
                        <th className="py-2 pr-3 font-medium">Tipo</th>
                        <th className="py-2 pr-3 font-medium text-right">Valor Projetado</th>
                        <th className="py-2 pl-3 font-medium">Origem do Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {p.itens.map((it) => (
                        <tr key={it.recorrenteId} className="hover:bg-muted/10">
                          <td className="py-2.5 pr-3 font-mono font-medium text-muted-foreground">
                            Dia {it.diaVencimento}
                          </td>
                          <td className="py-2.5 pr-3 font-medium text-foreground">
                            {it.descricao}
                            {it.favorecido && (
                              <span className="block text-[11px] text-muted-foreground font-normal">
                                Fav: {it.favorecido}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-muted-foreground">{it.contaNome}</td>
                          <td className="py-2.5 pr-3">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                it.tipoValor === 'fixo'
                                  ? 'border-blue-200 text-blue-700 bg-blue-50/50 dark:border-blue-900 dark:text-blue-300'
                                  : 'border-amber-200 text-amber-700 bg-amber-50/50 dark:border-amber-900 dark:text-amber-300'
                              }`}
                            >
                              {it.tipoValor === 'fixo' ? 'Fixo' : 'Variável'}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-semibold">
                            {it.temProjecaoValida ? (
                              formatMoeda(it.valorProjetado)
                            ) : (
                              <span className="text-muted-foreground italic font-normal">
                                Sem projeção
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pl-3">
                            {it.origemProjecao === 'fixo' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" /> Fixo contratual
                              </span>
                            )}
                            {it.origemProjecao === 'ultimo_valor' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                                <TrendingUp className="w-3 h-3" /> Último valor efetivado
                              </span>
                            )}
                            {it.origemProjecao === 'sem_historico' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                <HelpCircle className="w-3 h-3" /> Sem pagto anterior
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}

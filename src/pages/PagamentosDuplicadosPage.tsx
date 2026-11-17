import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Copy,
  CheckCircle2,
  Clock,
  Search,
  X,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import type { Payment } from '@/types/association'
import { formatCompetenciaExtenso } from '@/lib/competencia'
import { cn } from '@/lib/utils'
import {
  listarPagamentosDuplicados,
  manterComoValido,
  confirmarDuplicado,
} from '@/services/pagamentosDuplicados'

const PAGE_SIZE = 50

export default function PagamentosDuplicadosPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()

  const [items, setItems] = useState<Payment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)

  // Modal de ação (Manter como válido / Confirmar duplicado)
  const [acao, setAcao] = useState<'validar' | 'confirmar' | null>(null)
  const [alvo, setAlvo] = useState<Payment | null>(null)
  const [justificativa, setJustificativa] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  const fetchItems = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const resultList = await listarPagamentosDuplicados(page, PAGE_SIZE)
      setItems(resultList.items as unknown as Payment[])
      setTotalItems(resultList.totalItems)
      setTotalPages(Math.max(1, Math.ceil(resultList.totalItems / PAGE_SIZE)))
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : 'Falha ao carregar os pagamentos duplicados.')
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    fetchItems()
  }, [fetchItems])

  const valorLiquido = (p: Payment) => (p.valor || 0) - (p.desconto || 0)
  const filtroOk = (p: Payment) => {
    if (!debouncedSearch.trim()) return true
    const t = debouncedSearch.trim().toLowerCase()
    const nome = (p.expand?.member?.nome || p.nome || '').toLowerCase()
    const cpf = (p.cpf || '').toLowerCase()
    const controle = String(p.expand?.member?.controle ?? '')
    return nome.includes(t) || cpf.includes(t) || controle.includes(t)
  }

  const visiveis = items.filter(filtroOk)
  // Mesma regra dos totais recebidos do dashboard: valor_total_pago > 0 ?
  // valor_total_pago : valor
  const totalValor = visiveis.reduce(
    (acc, p) =>
      acc + ((p.valor_total_pago && p.valor_total_pago > 0 ? p.valor_total_pago : p.valor) || 0),
    0,
  )
  const conferidos = visiveis.filter((p) => p.duplicado_conferido_por).length

  const openAcao = (p: Payment, tipo: 'validar' | 'confirmar') => {
    setAlvo(p)
    setAcao(tipo)
    setJustificativa(tipo === 'confirmar' ? p.observacao || '' : '')
  }

  const closeAcao = () => {
    setAcao(null)
    setAlvo(null)
    setJustificativa('')
  }

  const handleConfirmar = async () => {
    if (!alvo || !acao) return
    const operador = user?.nome_completo || user?.name || user?.email || ''
    try {
      setIsSaving(true)
      if (acao === 'validar') {
        // Remove a marca de duplicado e a observação: o registro volta a contar
        // nos totais recebidos (dashboards/mensalidades filtram duplicado != true).
        await manterComoValido(alvo, operador)
        toast({
          title: 'Pagamento mantido como válido',
          description: `${alvo.expand?.member?.nome || alvo.nome || 'Associado'} — ${formatCompetenciaExtenso(alvo.mes_referencia)} volta a contar nos totais recebidos.`,
        })
      } else {
        const texto = justificativa.trim()
        if (!texto) {
          toast({
            title: 'Informe a justificativa',
            description: 'A justificativa é obrigatória para manter o registro como duplicado.',
            variant: 'destructive',
          })
          return
        }
        // Mantém a marca e atualiza a justificativa na observação.
        await confirmarDuplicado(alvo, texto, operador)
        toast({
          title: 'Duplicidade confirmada',
          description: `${alvo.expand?.member?.nome || alvo.nome || 'Associado'} — ${formatCompetenciaExtenso(alvo.mes_referencia)} continua fora dos totais recebidos.`,
        })
      }
      closeAcao()
      fetchItems()
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha ao atualizar o pagamento.',
        variant: 'destructive',
      })
    } finally {
      setIsSaving(false)
    }
  }

  const getFormaLabel = (f?: string) => {
    const mapa: Record<string, string> = {
      holerite: 'Holerite',
      boleto: 'Boleto',
      debito: 'Débito em Conta',
      cartao: 'Cartão (Stripe)',
      dinheiro: 'Dinheiro',
    }
    return mapa[(f || '').toLowerCase()] || f || '-'
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Copy className="h-7 w-7 text-[#2E9E6B]" />
            Conferência de Mensalidades Duplicadas
          </h2>
          <p className="text-sm text-slate-500">
            Registros pagos marcados como duplicados (não contam nos totais recebidos). Revise caso
            a caso: manter como válido ou confirmar a duplicidade.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={fetchItems}
          disabled={loading}
          className="h-10 text-xs font-semibold bg-white text-slate-700 border-slate-300 hover:bg-slate-50 shadow-xs gap-2"
        >
          <RefreshCw className={`h-4 w-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
      </div>

      {/* Aviso sobre impacto nos totais */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 flex items-start gap-3 shadow-xs">
        <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <strong className="font-bold text-amber-900">Atenção:</strong>
          <span className="ml-1 text-amber-800">
            registros listados aqui <strong>não contam</strong> nos totais recebidos do dashboard e
            das mensalidades (filtro <code>duplicado != true</code>). Ao usar "Manter como válido",
            o valor volta a ser somado e a competência deixa de aparecer como pendente.
          </span>
        </div>
      </div>

      {/* Barra de busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <Input
            placeholder="Buscar por nome, CPF ou controle..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-8 h-10 text-xs sm:text-sm bg-slate-50/70"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200/60 transition-colors"
              title="Limpar busca"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tabela */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row items-center justify-between border-b border-slate-200 px-4 py-3 gap-2">
          <div className="text-xs text-slate-500">
            {loading
              ? 'Carregando registros duplicados...'
              : `${totalItems} caso(s) pendente(s) de conferência · ${conferidos} já revisado(s) nesta página`}
          </div>
          <div className="text-xs font-semibold text-[#0F3A4D]">
            Total envolvido: R$ {totalValor.toFixed(2)}
          </div>
        </div>
        <div className="overflow-auto max-h-[62vh]">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                {[
                  'Associado',
                  'Competência',
                  'Valor',
                  'Origem',
                  'ID Asaas',
                  'Data Pagto',
                  'Justificativa do duplicado',
                  'Conferência',
                  'Ações',
                ].map((h) => (
                  <th
                    key={h}
                    className="sticky top-0 z-10 bg-slate-50 px-3 py-2.5 text-left font-semibold text-slate-600 border-b border-slate-200"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Carregando...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-red-600">
                    {error}
                  </td>
                </tr>
              ) : visiveis.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Nenhum registro duplicado pendente de conferência.
                  </td>
                </tr>
              ) : (
                visiveis.map((p) => {
                  const nome = p.expand?.member?.nome || p.nome || '—'
                  const controle = p.expand?.member?.controle
                  return (
                    <tr key={p.id} className="hover:bg-teal-50/40 transition-colors duration-150">
                      <td className="px-3 py-3 border-b border-slate-100">
                        {p.expand?.member?.id ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/associados/${p.expand?.member?.id}`)}
                            className="font-semibold text-[#0F3A4D] hover:underline text-left"
                          >
                            {nome}
                            {controle ? (
                              <span className="ml-1.5 text-[10px] text-slate-400 font-normal">
                                #{controle}
                              </span>
                            ) : null}
                          </button>
                        ) : (
                          <div>
                            <div className="font-semibold text-[#1A2B3C]">{nome}</div>
                            {p.cpf && (
                              <div className="text-[11px] text-slate-400 font-mono">
                                CPF: {p.cpf}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 font-medium text-slate-700">
                        {p.mes_referencia ? formatCompetenciaExtenso(p.mes_referencia) : '-'}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 font-mono font-bold text-[#0F3A4D]">
                        R$ {valorLiquido(p).toFixed(2)}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 text-slate-600">
                        {getFormaLabel(p.forma_cobranca)}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 font-mono text-[11px] text-slate-500">
                        {p.asaas_payment_id || '-'}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 text-slate-500 whitespace-nowrap">
                        {p.data_pagamento
                          ? new Date(p.data_pagamento).toLocaleDateString('pt-BR')
                          : '-'}
                      </td>
                      <td
                        className="px-3 py-3 border-b border-slate-100 text-slate-600 max-w-[320px]"
                        title={p.observacao || ''}
                      >
                        <span className="line-clamp-2 leading-snug">{p.observacao || '—'}</span>
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 text-slate-500 whitespace-nowrap">
                        {p.duplicado_conferido_por ? (
                          <div className="text-[11px] leading-tight">
                            <div className="font-medium text-slate-600">
                              {p.duplicado_conferido_por}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {p.duplicado_conferido_em
                                ? new Date(p.duplicado_conferido_em).toLocaleString('pt-BR', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })
                                : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-600 font-medium">Pendente</span>
                        )}
                      </td>
                      <td className="px-3 py-3 border-b border-slate-100 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAcao(p, 'validar')}
                            className="h-7 text-[11px] text-emerald-700 hover:bg-emerald-50 border-emerald-200"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                            Manter como válido
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAcao(p, 'confirmar')}
                            className="h-7 text-[11px] text-slate-600 hover:bg-slate-50 border-slate-300"
                          >
                            Confirmar duplicado
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Página <strong>{page}</strong> de <strong>{totalPages || 1}</strong> · {totalItems}{' '}
            registro(s)
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 text-xs gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 text-xs gap-1"
            >
              Próximo <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Modal de confirmação da ação */}
      <Dialog open={!!acao} onOpenChange={(open) => !open && closeAcao()}>
        <DialogContent
          className={cn(
            'max-w-[520px] rounded-xl border-t-4 p-6 shadow-2xl',
            acao === 'validar' ? 'border-t-emerald-600' : 'border-t-amber-600',
          )}
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              {acao === 'validar' ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Manter como válido
                </>
              ) : (
                <>
                  <Clock className="h-5 w-5 text-amber-600" />
                  Confirmar duplicado
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {alvo
                ? `${alvo.expand?.member?.nome || alvo.nome || 'Associado'} — ${formatCompetenciaExtenso(alvo.mes_referencia)} · R$ ${valorLiquido(alvo).toFixed(2)}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            {acao === 'validar' ? (
              <div className="rounded-lg bg-emerald-50/80 border border-emerald-200 p-3.5 space-y-1 text-slate-700">
                <p className="font-semibold text-emerald-900">
                  O registro voltará a contar nos totais recebidos e a competência deixará de
                  aparecer como pendente/bloqueada. A marca de duplicado e a observação serão
                  removidas.
                </p>
                <p className="text-[11px] text-slate-600">
                  Confirme apenas se tiver certeza de que o pagamento é legítimo e não está contado
                  em outra competência.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-slate-700">Justificativa da duplicidade</Label>
                <Textarea
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  placeholder="Ex.: mesmo pagamento já baixado na competência 2026-09 via importação."
                  className="min-h-[80px] text-xs bg-slate-50/70"
                />
              </div>
            )}
            <div className="text-[11px] text-slate-500">
              Ação registrada para{' '}
              <strong className="text-slate-700">
                {user?.nome_completo || user?.name || user?.email || '—'}
              </strong>{' '}
              em {new Date().toLocaleString('pt-BR')}.
            </div>
          </div>

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button variant="outline" onClick={closeAcao} disabled={isSaving}>
              Cancelar
            </Button>
            <Button
              onClick={handleConfirmar}
              disabled={isSaving || (acao === 'confirmar' && !justificativa.trim())}
              className={cn(
                'text-white gap-2',
                acao === 'validar'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-amber-600 hover:bg-amber-700',
              )}
            >
              {isSaving ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Salvando...
                </>
              ) : acao === 'validar' ? (
                'Confirmar: manter como válido'
              ) : (
                'Confirmar duplicidade'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

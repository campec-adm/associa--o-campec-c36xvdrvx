import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  CreditCard,
  AlertTriangle,
  Cake,
  TrendingUp,
  ArrowRight,
  PieChart as PieIcon,
  Calendar,
  Sparkles,
  Wallet,
  ShieldCheck,
  UserX,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import pb from '@/lib/pocketbase/client'
import { Member, Payment } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { getCategoriaLabel } from '@/lib/constants/categories'
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts'

interface MeiosPagamentoStats {
  totalElegiveis: number
  isentosCount: number
  isentosPct: number
  holerite: { count: number; pct: number }
  debito: { count: number; pct: number }
  boleto: { count: number; pct: number }
  naoDefinido: { count: number; pct: number }
}

export default function IndexPage() {
  const navigate = useNavigate()
  const { user } = useAuth()

  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({
    totalAssociados: 0,
    emDia: 0,
    meiosPagamento: {
      totalElegiveis: 0,
      isentosCount: 0,
      isentosPct: 0,
      holerite: { count: 0, pct: 0 },
      debito: { count: 0, pct: 0 },
      boleto: { count: 0, pct: 0 },
      naoDefinido: { count: 0, pct: 0 },
    } as MeiosPagamentoStats,
    categoriaCounts: {} as Record<string, number>,
    aniversariantes: [] as Member[],
    atrasados: [] as Payment[],
    exclusoes: {
      mesAtual: 0,
      anoAtual: 0,
      totalGeral: 0,
      historico12Meses: [] as Array<{
        mesAno: string
        label: string
        total: number
      }>,
    },
  })

  useEffect(() => {
    async function loadDashboardData() {
      try {
        setLoading(true)

        // 1. Busca todos os associados para métricas, aniversariantes e meios de pagamento
        const members = await pb.collection('members').getFullList<Member>({
          sort: 'nome',
        })

        const totalAssociados = members.length
        const isentos = members.filter(
          (m) => m.vinculo === 'funcionario' || m.vinculo === 'diretoria',
        ).length

        // Base para Meios de Pagamento: associados ATIVOS que NÃO são isentos (cobráveis)
        const cobrancaAtivos = members.filter((m) => {
          const isAtivo = !m.data_exclusao
          const isIsento = m.vinculo === 'funcionario' || m.vinculo === 'diretoria'
          return isAtivo && !isIsento
        })

        let holeriteCount = 0
        let debitoCount = 0
        let boletoCount = 0
        let naoDefinidoCount = 0

        cobrancaAtivos.forEach((m) => {
          const forma = Number(m.formadesconto)
          if (forma === 1) {
            holeriteCount++
          } else if (forma === 2) {
            debitoCount++
          } else if (forma === 3) {
            boletoCount++
          } else {
            naoDefinidoCount++
          }
        })

        const totalElegiveis = cobrancaAtivos.length
        const baseCalculo = totalElegiveis > 0 ? totalElegiveis : 1
        const totalBaseAssociados = totalAssociados > 0 ? totalAssociados : 1

        const meiosPagamento: MeiosPagamentoStats = {
          totalElegiveis,
          isentosCount: isentos,
          isentosPct: Math.round((isentos / totalBaseAssociados) * 100),
          holerite: {
            count: holeriteCount,
            pct: Math.round((holeriteCount / baseCalculo) * 100),
          },
          debito: {
            count: debitoCount,
            pct: Math.round((debitoCount / baseCalculo) * 100),
          },
          boleto: {
            count: boletoCount,
            pct: Math.round((boletoCount / baseCalculo) * 100),
          },
          naoDefinido: {
            count: naoDefinidoCount,
            pct: Math.round((naoDefinidoCount / baseCalculo) * 100),
          },
        }

        // Distribuição por categoria
        const catMap: Record<string, number> = {}
        members.forEach((m) => {
          const catKey = m.categoria ? getCategoriaLabel(m.categoria, true) : 'Sem Categoria'
          catMap[catKey] = (catMap[catKey] || 0) + 1
        })

        // Aniversariantes do mês atual
        const currentMonth = new Date().getMonth() + 1 // 1..12
        const aniversariantes = members.filter((m) => {
          if (!m.dtanasc) return false
          const birthMonth = new Date(m.dtanasc).getUTCMonth() + 1
          return birthMonth === currentMonth
        })

        // 2. Busca pagamentos para alertas de atraso e mensalidades em dia
        const payments = await pb.collection('payments').getFullList<Payment>({
          sort: '-mes_referencia',
          expand: 'member',
        })

        const emDiaCount = payments.filter((p) => p.status === 'pago').length
        const atrasados = payments.filter((p) => p.status === 'atrasado').slice(0, 5)

        // 3. Métricas de Exclusão de Associados
        const now = new Date()
        const currentYear = now.getFullYear()
        const currentMonthIdx = now.getMonth() // 0..11

        // Construir buckets dos últimos 12 meses (do mais antigo para o mês atual)
        const mesesShort = [
          'Jan',
          'Fev',
          'Mar',
          'Abr',
          'Mai',
          'Jun',
          'Jul',
          'Ago',
          'Set',
          'Out',
          'Nov',
          'Dez',
        ]
        const last12Months: Array<{
          key: string
          label: string
          total: number
          year: number
          month: number
        }> = []

        for (let i = 11; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
          const y = d.getFullYear()
          const m = d.getMonth() // 0..11
          const key = `${y}-${String(m + 1).padStart(2, '0')}`
          const label = `${mesesShort[m]}/${String(y).slice(2)}`
          last12Months.push({ key, label, total: 0, year: y, month: m })
        }

        const bucketMap = new Map<string, number>()
        last12Months.forEach((item) => bucketMap.set(item.key, 0))

        let exclusoesMesAtual = 0
        let exclusoesAnoAtual = 0
        let exclusoesTotalGeral = 0

        // Analisa os membros com data_exclusao preenchida (ou motivo de exclusão registrado)
        members.forEach((m) => {
          if (m.data_exclusao) {
            exclusoesTotalGeral++
            // Suporta formatos ISO ("2002-12-20", "2002-12-20 00:00:00.000Z") e fallback de 8 dígitos compactos se houver
            let d: Date | null = null
            const raw = String(m.data_exclusao).trim()
            if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
              d = new Date(
                raw.includes('T') || raw.includes(' ')
                  ? raw.replace(' ', 'T')
                  : `${raw}T00:00:00.000Z`,
              )
            } else if (/^\d{8}$/.test(raw)) {
              const y = raw.substring(0, 4)
              const mo = raw.substring(4, 6)
              const dy = raw.substring(6, 8)
              d = new Date(`${y}-${mo}-${dy}T00:00:00.000Z`)
            } else {
              const parsed = new Date(raw)
              if (!isNaN(parsed.getTime())) d = parsed
            }

            if (d && !isNaN(d.getTime())) {
              const y = d.getUTCFullYear()
              const mIdx = d.getUTCMonth() // 0..11
              if (y === currentYear) {
                exclusoesAnoAtual++
                if (mIdx === currentMonthIdx) {
                  exclusoesMesAtual++
                }
              }

              const key = `${y}-${String(mIdx + 1).padStart(2, '0')}`
              if (bucketMap.has(key)) {
                bucketMap.set(key, (bucketMap.get(key) || 0) + 1)
              }
            }
          } else if (m.motivo_exclusao) {
            // Se tiver motivo_exclusao mas não tiver data_exclusao, ainda conta no total geral de excluídos
            exclusoesTotalGeral++
          }
        })

        const historico12Meses = last12Months.map((item) => ({
          mesAno: item.key,
          label: item.label,
          total: bucketMap.get(item.key) || 0,
        }))

        setStats({
          totalAssociados,
          emDia: emDiaCount,
          meiosPagamento,
          categoriaCounts: catMap,
          aniversariantes,
          atrasados,
          exclusoes: {
            mesAtual: exclusoesMesAtual,
            anoAtual: exclusoesAnoAtual,
            totalGeral: exclusoesTotalGeral,
            historico12Meses,
          },
        })
      } catch (err) {
        console.error('Falha ao carregar métricas do dashboard', err)
      } finally {
        setLoading(false)
      }
    }

    loadDashboardData()
  }, [])

  const monthNames = [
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
  const currentMonthName = monthNames[new Date().getMonth()]

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0F3A4D] to-[#15536e] p-6 text-white shadow-md">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-teal-200 mb-2">
              <Sparkles className="h-3.5 w-3.5 text-[#2E9E6B]" />
              Painel de Controle Institucional
            </div>
            <h2 className="text-xl sm:text-2xl font-bold">
              Olá, {user?.nome_completo || user?.name || 'Administrador'}!
            </h2>
            <p className="text-xs sm:text-sm text-teal-100/80 mt-1">
              Bem-vindo ao sistema de Gestão da Associação SACCAMPEC. Acompanhe os indicadores em
              tempo real.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={() => navigate('/associados')}
              className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs h-9 font-semibold gap-1.5 shadow-sm"
            >
              Ver Associados <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Cards de Resumo no Topo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Associados */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Total de Associados
            </span>
            <div className="text-2xl font-bold text-[#1A2B3C] mt-1">{stats.totalAssociados}</div>
            <span className="text-[11px] text-teal-700 font-medium mt-1 block">
              Base cadastrada no sistema
            </span>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-[#0F3A4D]">
            <Users className="h-6 w-6 text-[#0F3A4D]" />
          </div>
        </div>

        {/* Card Métrico de Exclusões */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Exclusões
              </span>
              <div className="flex items-baseline gap-3 mt-1">
                <div>
                  <div className="text-2xl font-bold text-rose-700">{stats.exclusoes.mesAtual}</div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold">
                    No Mês ({currentMonthName.slice(0, 3)})
                  </span>
                </div>
                <div className="h-8 w-px bg-slate-200" />
                <div>
                  <div className="text-2xl font-bold text-slate-800">
                    {stats.exclusoes.anoAtual}
                  </div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold">
                    No Ano ({new Date().getFullYear()})
                  </span>
                </div>
              </div>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-700 shrink-0">
              <UserX className="h-6 w-6 text-rose-600" />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
            <span className="text-[11px] text-slate-400">
              Total histórico: {stats.exclusoes.totalGeral}
            </span>
            <button
              type="button"
              onClick={() => navigate('/associados?situacao=excluidos')}
              className="text-xs text-rose-700 hover:text-rose-900 font-semibold inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              Ver excluídos &rarr;
            </button>
          </div>
        </div>

        {/* Meios de Pagamento */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Meios de Pagamento
              </span>
              <div className="text-[11px] text-slate-400 font-medium mt-0.5">
                {stats.meiosPagamento.totalElegiveis} em cobrança{' '}
                {stats.meiosPagamento.isentosCount > 0 && (
                  <span>• {stats.meiosPagamento.isentosCount} isentos</span>
                )}
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0F3A4D]">
              <Wallet className="h-5 w-5 text-[#0F3A4D]" />
            </div>
          </div>

          <div className="space-y-2 pt-1 border-t border-slate-100">
            {/* Linha 1: Holerite */}
            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs">
                <span className="font-medium text-slate-700 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#0F3A4D]" />
                  Holerite
                </span>
                <span className="font-semibold text-slate-800 text-[11px]">
                  {stats.meiosPagamento.holerite.count}{' '}
                  <span className="text-slate-400 font-normal">
                    ({stats.meiosPagamento.holerite.pct}%)
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0F3A4D] transition-all duration-500"
                  style={{ width: `${stats.meiosPagamento.holerite.pct}%` }}
                />
              </div>
            </div>

            {/* Linha 2: Débito em Conta */}
            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs">
                <span className="font-medium text-slate-700 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#2E9E6B]" />
                  Débito em Conta
                </span>
                <span className="font-semibold text-slate-800 text-[11px]">
                  {stats.meiosPagamento.debito.count}{' '}
                  <span className="text-slate-400 font-normal">
                    ({stats.meiosPagamento.debito.pct}%)
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#2E9E6B] transition-all duration-500"
                  style={{ width: `${stats.meiosPagamento.debito.pct}%` }}
                />
              </div>
            </div>

            {/* Linha 3: Boleto */}
            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs">
                <span className="font-medium text-slate-700 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#E07B39]" />
                  Boleto
                </span>
                <span className="font-semibold text-slate-800 text-[11px]">
                  {stats.meiosPagamento.boleto.count}{' '}
                  <span className="text-slate-400 font-normal">
                    ({stats.meiosPagamento.boleto.pct}%)
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#E07B39] transition-all duration-500"
                  style={{ width: `${stats.meiosPagamento.boleto.pct}%` }}
                />
              </div>
            </div>

            {/* Linha 4: Isentos (Funcionários e Diretoria) */}
            {stats.meiosPagamento.isentosCount > 0 && (
              <div className="space-y-1 pt-1 border-t border-slate-100">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-slate-700 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    Isentos
                    <span className="text-[10px] text-slate-400 font-normal">
                      (Func./Diretoria)
                    </span>
                  </span>
                  <span className="font-semibold text-slate-800 text-[11px]">
                    {stats.meiosPagamento.isentosCount}{' '}
                    <span className="text-slate-400 font-normal">
                      ({stats.meiosPagamento.isentosPct}%)
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                    style={{ width: `${stats.meiosPagamento.isentosPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Linha 5: Não definido (exibida apenas quando houver registros a regularizar) */}
            {stats.meiosPagamento.naoDefinido.count > 0 && (
              <div className="space-y-1 pt-1 border-t border-dashed border-amber-200">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-amber-700 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Não definido
                  </span>
                  <span className="font-bold text-amber-700 text-[11px]">
                    {stats.meiosPagamento.naoDefinido.count}{' '}
                    <span className="text-amber-600 font-normal">
                      ({stats.meiosPagamento.naoDefinido.pct}%)
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-amber-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all duration-500"
                    style={{ width: `${stats.meiosPagamento.naoDefinido.pct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mensalidades em Dia */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Mensalidades Pagas
            </span>
            <div className="text-2xl font-bold text-[#2E9E6B] mt-1">{stats.emDia}</div>
            <span className="text-[11px] text-slate-500 font-medium mt-1 block">
              Pagamentos confirmados
            </span>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-[#2E9E6B]">
            <CreditCard className="h-6 w-6 text-[#2E9E6B]" />
          </div>
        </div>
      </div>

      {/* Middle Grid: Distribuição por Categoria & Alertas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Distribuição por Categoria (Gráfico de Pizza & Lista) */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
              <PieIcon className="h-4 w-4 text-[#2E9E6B]" />
              Distribuição por Categoria
            </h3>
            <span className="text-[11px] text-slate-400">Total: {stats.totalAssociados}</span>
          </div>

          <div className="space-y-4">
            {Object.keys(stats.categoriaCounts).length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">Nenhum dado registrado.</p>
            ) : (
              <>
                {/* Gráfico de Pizza Oficial */}
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={Object.entries(stats.categoriaCounts).map(([name, value]) => ({
                          name,
                          value,
                        }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={75}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {Object.entries(stats.categoriaCounts).map((_, index) => {
                          const colors = [
                            '#0F3A4D',
                            '#2E9E6B',
                            '#E07B39',
                            '#3B82F6',
                            '#10B981',
                            '#8B5CF6',
                            '#EC4899',
                            '#14B8A6',
                            '#F59E0B',
                            '#6366F1',
                            '#84CC16',
                            '#06B6D4',
                          ]
                          return (
                            <Cell
                              key={`cell-${index}`}
                              fill={colors[index % colors.length]}
                              stroke="#ffffff"
                              strokeWidth={2}
                            />
                          )
                        })}
                      </Pie>
                      <Tooltip
                        formatter={(val: unknown) => [
                          `${Number(val) || 0} associados (${Math.round(
                            ((Number(val) || 0) / (stats.totalAssociados || 1)) * 100,
                          )}%)`,
                          'Associados',
                        ]}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderRadius: '8px',
                          border: '1px solid #E2E8F0',
                          fontSize: '11px',
                          boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                {/* Lista descritiva com percentuais */}
                <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                  {Object.entries(stats.categoriaCounts).map(([cat, count], idx) => {
                    const total = stats.totalAssociados || 1
                    const pct = Math.round((count / total) * 100)
                    const colors = [
                      '#0F3A4D',
                      '#2E9E6B',
                      '#E07B39',
                      '#3B82F6',
                      '#10B981',
                      '#8B5CF6',
                      '#EC4899',
                      '#14B8A6',
                      '#F59E0B',
                      '#6366F1',
                      '#84CC16',
                      '#06B6D4',
                    ]
                    const color = colors[idx % colors.length]
                    return (
                      <div key={cat} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium text-slate-700">
                          <span
                            className="flex items-center gap-1.5 truncate max-w-[170px]"
                            title={cat}
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate">{cat}</span>
                          </span>
                          <span className="text-slate-500 flex-shrink-0">
                            <strong>{count}</strong> ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Aniversariantes do Mês */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
              <Cake className="h-4 w-4 text-[#E07B39]" />
              Aniversariantes de {currentMonthName} ({stats.aniversariantes.length})
            </h3>
          </div>

          <div className="space-y-3 max-h-72 overflow-y-auto">
            {stats.aniversariantes.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Nenhum aniversariante registrado neste mês.
              </p>
            ) : (
              stats.aniversariantes.map((m) => {
                const birthDate = m.dtanasc ? new Date(m.dtanasc) : null
                const day = birthDate ? String(birthDate.getUTCDate()).padStart(2, '0') : '--'
                return (
                  <div
                    key={m.id}
                    onClick={() => navigate(`/associados/${m.id}`)}
                    className="flex items-center justify-between rounded-lg p-2.5 hover:bg-slate-50 transition-colors cursor-pointer border border-slate-100"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-50 text-[#E07B39] font-bold text-xs">
                        {day}
                      </div>
                      <div>
                        <div className="font-semibold text-xs text-[#1A2B3C] line-clamp-1">
                          {m.nome}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {m.telefone || 'Sem telefone'}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-teal-800 font-medium">Ver perfil &rarr;</span>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Alertas de Mensalidades em Atraso */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-[#C0392B] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#C0392B]" />
              Mensalidades em Atraso
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/mensalidades')}
              className="text-xs text-slate-600 h-7"
            >
              Ver todas
            </Button>
          </div>

          <div className="space-y-3">
            {stats.atrasados.length === 0 ? (
              <div className="py-6 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-[#2E9E6B] mb-2">
                  ✓
                </div>
                <p className="text-xs font-semibold text-slate-700">Tudo em dia!</p>
                <p className="text-[11px] text-slate-400">
                  Nenhuma mensalidade em atraso no momento.
                </p>
              </div>
            ) : (
              stats.atrasados.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-red-100 bg-red-50/40 p-3 text-xs space-y-1"
                >
                  <div className="flex justify-between font-bold text-slate-800">
                    <span>{p.expand?.member?.nome || 'Associado'}</span>
                    <span className="text-[#C0392B]">R$ {p.valor.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>
                      Ref:{' '}
                      {p.mes_referencia
                        ? new Date(p.mes_referencia).toLocaleDateString('pt-BR', {
                            month: 'short',
                            year: 'numeric',
                          })
                        : '-'}
                    </span>
                    <span className="capitalize">{p.forma_cobranca}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Gráfico de Evolução das Exclusões por Mês (Últimos 12 meses) */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-rose-600" />
              Evolução das Exclusões de Associados (Últimos 12 meses)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Volume mensal de associados desvinculados do quadro associativo com data de exclusão
              registrada.
            </p>
          </div>
          <div className="flex items-center gap-3 self-start sm:self-auto">
            <Badge variant="outline" className="text-xs bg-rose-50 text-rose-800 border-rose-200">
              Total no Ano: {stats.exclusoes.anoAtual}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/associados?situacao=excluidos')}
              className="text-xs text-rose-700 hover:text-rose-900 border-rose-200 hover:bg-rose-50 h-8 gap-1"
            >
              <UserX className="h-3.5 w-3.5" />
              Ver lista de excluídos &rarr;
            </Button>
          </div>
        </div>

        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={stats.exclusoes.historico12Meses}
              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <Tooltip
                formatter={(val: unknown) => [`${Number(val) || 0} exclusão(ões)`, 'Exclusões']}
                labelFormatter={(label) => `Período: ${label}`}
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  fontSize: '11px',
                  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                }}
              />
              <Bar
                dataKey="total"
                name="Exclusões"
                fill="#E11D48"
                radius={[4, 4, 0, 0]}
                maxBarSize={38}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}

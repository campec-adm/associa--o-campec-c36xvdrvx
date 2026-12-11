import React, { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Cake,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Phone,
  Tag,
  User,
  AlertTriangle,
  CakeSlice,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  carregarAniversariantes,
  idadeQueFara,
  aniversariantesDoMes,
} from '@/services/aniversariantes'
import type { AniversariantesFiltro, AniversarianteDoDia } from '@/services/aniversariantes'
import { partesDataNascimento } from '@/lib/dataNascimento'
import { cn } from '@/lib/utils'

const MESES = [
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

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

type CelulaCalendario =
  | { tipo: 'vazio' }
  | { tipo: 'dia'; dia: number; aniversariantes: AniversarianteDoDia[] }

export default function AniversariantesPage() {
  const hoje = useMemo(() => {
    const d = new Date()
    return { ano: d.getFullYear(), mes: d.getMonth() + 1, dia: d.getDate() }
  }, [])

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [dados, setDados] = useState<Awaited<ReturnType<typeof carregarAniversariantes>> | null>(
    null,
  )
  const [filtro, setFiltro] = useState<AniversariantesFiltro>('todos')
  const [ano, setAno] = useState(hoje.ano)
  const [mes, setMes] = useState(hoje.mes) // 1..12

  useEffect(() => {
    document.title = 'Aniversariantes | Gestão de Associação'
  }, [])

  useEffect(() => {
    let active = true
    setCarregando(true)
    setErro(null)
    carregarAniversariantes()
      .then((res) => {
        if (active) setDados(res)
      })
      .catch((err) => {
        console.error('[Aniversariantes] Falha ao carregar:', err)
        if (active) setErro('Não foi possível carregar os aniversariantes. Tente novamente.')
      })
      .finally(() => {
        if (active) setCarregando(false)
      })
    return () => {
      active = false
    }
  }, [])

  const porDia = useMemo(() => {
    if (!dados) return {} as Record<number, AniversarianteDoDia[]>
    const fonte = filtro === 'todos' ? dados.todos : dados.diretoria
    return aniversariantesDoMes(fonte, mes)
  }, [dados, filtro, mes])

  /** Total de aniversariantes do mês exibido (soma dos dias com gente) */
  const totalMes = useMemo(() => {
    let n = 0
    for (const lista of Object.values(porDia)) n += lista.length
    return n
  }, [porDia])

  /** Células da grade: 7 colunas (dom–sáb), semanas do mês exibido */
  const celulas = useMemo<CelulaCalendario[]>(() => {
    const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay() // 0=dom
    const diasNoMes = new Date(ano, mes, 0).getDate()
    const out: CelulaCalendario[] = []
    for (let i = 0; i < primeiroDiaSemana; i++) out.push({ tipo: 'vazio' })
    for (let d = 1; d <= diasNoMes; d++) {
      out.push({ tipo: 'dia', dia: d, aniversariantes: porDia[d] || [] })
    }
    while (out.length % 7 !== 0) out.push({ tipo: 'vazio' })
    return out
  }, [ano, mes, porDia])

  const mesEhAtual = ano === hoje.ano && mes === hoje.mes

  const voltarHoje = () => {
    setAno(hoje.ano)
    setMes(hoje.mes)
  }

  const navegar = (delta: number) => {
    let m = mes + delta
    let a = ano
    if (m < 1) {
      m = 12
      a--
    } else if (m > 12) {
      m = 1
      a++
    }
    setMes(m)
    setAno(a)
  }

  const ehHoje = (dia: number) => mesEhAtual && dia === hoje.dia

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Cake className="h-7 w-7 text-[#2E9E6B]" />
            Aniversariantes
          </h2>
          <p className="text-sm text-slate-500">
            Calendário mensal dos aniversariantes ativos da associação.
          </p>
        </div>

        {/* Filtro Todos / Diretoria e Funcionários — mesmos critérios dos cards da Home */}
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 shadow-sm self-start">
          {(
            [
              { key: 'todos', label: 'Todos' },
              { key: 'diretoria_funcionarios', label: 'Diretoria e Funcionários' },
            ] as { key: AniversariantesFiltro; label: string }[]
          ).map((op) => (
            <button
              key={op.key}
              type="button"
              onClick={() => setFiltro(op.key)}
              aria-pressed={filtro === op.key}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filtro === op.key
                  ? 'bg-[#0F3A4D] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {op.label}
            </button>
          ))}
        </div>
      </div>

      {/* Totalizador do mês */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-orange-50 text-[#E07B39]">
          <Cake className="h-5 w-5" />
        </div>
        <p className="text-sm text-slate-600">
          <span className="font-bold text-[#0F3A4D]">{carregando ? '—' : totalMes}</span>{' '}
          aniversariante{totalMes === 1 ? '' : 's'} em{' '}
          <span className="font-semibold">
            {MESES[mes - 1]}/{ano}
          </span>
          {filtro === 'diretoria_funcionarios' && ' (Diretoria e Funcionários)'}
        </p>
      </div>

      {erro && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{erro}</p>
        </div>
      )}

      {/* Navegação de mês */}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navegar(-1)}
          aria-label="Mês anterior"
          className="h-9 gap-1 border-slate-300 text-slate-700 hover:bg-slate-50"
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Anterior</span>
        </Button>
        <h3 className="text-base font-bold text-[#0F3A4D] capitalize">
          {MESES[mes - 1]} de {ano}
        </h3>
        <div className="flex items-center gap-2">
          {!mesEhAtual && (
            <Button
              variant="outline"
              size="sm"
              onClick={voltarHoje}
              className="h-9 border-slate-300 text-slate-700 hover:bg-slate-50 text-xs"
            >
              Hoje
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => navegar(1)}
            aria-label="Próximo mês"
            className="h-9 gap-1 border-slate-300 text-slate-700 hover:bg-slate-50"
          >
            <span className="hidden sm:inline">Próximo</span>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Grade do calendário */}
      {carregando ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 shadow-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Carregando aniversariantes...</span>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-4 shadow-sm overflow-x-auto">
          <div className="min-w-[560px]">
            {/* Cabeçalho dos dias da semana */}
            <div className="grid grid-cols-7 mb-1" role="row">
              {DIAS_SEMANA.map((d) => (
                <div
                  key={d}
                  className="px-1 py-2 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500"
                >
                  {d}
                </div>
              ))}
            </div>
            {/* Semanas */}
            <div className="grid grid-cols-7 gap-1">
              {celulas.map((c, idx) =>
                c.tipo === 'vazio' ? (
                  <div key={`v-${idx}`} aria-hidden="true" className="min-h-[96px] rounded-lg" />
                ) : (
                  <Popover key={c.dia}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Dia ${c.dia}: ${c.aniversariantes.length} aniversariante${
                          c.aniversariantes.length === 1 ? '' : 's'
                        }`}
                        className={cn(
                          'min-h-[96px] rounded-lg border p-1.5 text-left align-top transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          ehHoje(c.dia)
                            ? 'border-[#2E9E6B] border-2 bg-emerald-50/70 font-bold'
                            : c.aniversariantes.length > 0
                              ? 'border-slate-200 bg-orange-50/50 hover:bg-orange-100/70'
                              : 'border-slate-100 hover:bg-slate-50',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-flex items-center justify-center h-6 w-6 rounded-full text-xs font-bold',
                            ehHoje(c.dia)
                              ? 'bg-[#2E9E6B] text-white'
                              : c.aniversariantes.length > 0
                                ? 'text-[#E07B39]'
                                : 'text-slate-500',
                          )}
                        >
                          {c.dia}
                        </span>
                        {/* Mobile: indicador de quantidade */}
                        <span className="sm:hidden mt-1 block text-[10px] text-[#E07B39] font-semibold truncate">
                          {c.aniversariantes.length > 0 ? `${c.aniversariantes.length} 🎂` : ''}
                        </span>
                        {/* Desktop: nomes + idade */}
                        <span className="hidden sm:block mt-1 space-y-0.5">
                          {c.aniversariantes.slice(0, 3).map((a) => (
                            <span
                              key={a.id}
                              className="block text-[10px] leading-tight text-[#1A2B3C] truncate"
                            >
                              {a.nome.split(' ')[0]} • {idadeQueFara(a.ano, ano)}
                            </span>
                          ))}
                          {c.aniversariantes.length > 3 && (
                            <span className="block text-[10px] text-slate-500 font-medium">
                              +{c.aniversariantes.length - 3} mais
                            </span>
                          )}
                        </span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-80 p-0"
                      align="start"
                      onOpenAutoFocus={(e) => e.preventDefault()}
                    >
                      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                        <p className="text-sm font-bold text-[#0F3A4D]">
                          {c.dia} de {MESES[mes - 1]}
                        </p>
                        <Badge
                          variant="outline"
                          className="border-orange-200 bg-orange-50 text-[#E07B39] text-xs"
                        >
                          {c.aniversariantes.length}{' '}
                          {c.aniversariantes.length === 1 ? 'aniversariante' : 'aniversariantes'}
                        </Badge>
                      </div>
                      {c.aniversariantes.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-400">
                          Nenhum aniversariante neste dia.
                        </p>
                      ) : (
                        <ul
                          role="list"
                          className="max-h-72 overflow-y-auto divide-y divide-slate-100"
                        >
                          {c.aniversariantes.map((a) => {
                            const partes = partesDataNascimento(a.dtanasc ?? '')
                            const fone = a.telefone?.trim()
                            return (
                              <li key={a.id} className="px-4 py-3 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-[#1A2B3C] leading-snug">
                                      {a.nome}
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      Faz {idadeQueFara(a.ano, ano)} anos
                                      {partes ? ` • ${partes.dia}/${partes.mes}/${partes.ano}` : ''}
                                    </p>
                                  </div>
                                  {a.vinculo === 'diretoria' || a.vinculo === 'funcionario' ? (
                                    <Badge
                                      variant="outline"
                                      className="border-teal-200 bg-teal-50 text-teal-800 text-[10px] shrink-0"
                                    >
                                      {a.vinculo === 'diretoria' ? 'Diretoria' : 'Funcionário'}
                                    </Badge>
                                  ) : null}
                                </div>
                                <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                                  {fone ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Phone className="h-3 w-3" aria-hidden="true" />
                                      {fone}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-slate-400">
                                      <Phone className="h-3 w-3" aria-hidden="true" />
                                      Sem telefone
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1">
                                    <Tag className="h-3 w-3" aria-hidden="true" />
                                    Controle {a.controle ?? '—'}
                                  </span>
                                </div>
                                <Link
                                  to={`/associados/${a.id}`}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-900"
                                >
                                  <User className="h-3 w-3" aria-hidden="true" />
                                  Ver perfil
                                  <span className="sr-only"> de {a.nome}</span>
                                </Link>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </PopoverContent>
                  </Popover>
                ),
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lista por dia (mobile: referência complementar à grade rolável) */}
      {!carregando && !erro && totalMes > 0 && (
        <div className="sm:hidden space-y-3">
          <h3 className="text-sm font-bold text-[#0F3A4D] flex items-center gap-2">
            <Cake className="h-4 w-4 text-[#E07B39]" />
            Aniversariantes de {MESES[mes - 1]} por dia
          </h3>
          {Object.entries(porDia)
            .map(([diaStr, lista]) => ({ dia: Number(diaStr), lista }))
            .sort((x, y) => x.dia - y.dia)
            .map(({ dia, lista }) => (
              <div
                key={dia}
                className={cn(
                  'rounded-xl border bg-white p-4 shadow-sm',
                  ehHoje(dia) ? 'border-[#2E9E6B] border-2' : 'border-slate-200',
                )}
              >
                <p className="text-xs font-bold text-[#E07B39] mb-2">
                  Dia {dia}
                  {ehHoje(dia) && <span className="ml-2 text-[#2E9E6B]">• hoje</span>}
                </p>
                <ul role="list" className="space-y-2.5">
                  {lista.map((a) => (
                    <li
                      key={a.id}
                      className="border-b border-slate-100 pb-2.5 last:border-0 last:pb-0"
                    >
                      <p className="text-sm font-semibold text-[#1A2B3C]">{a.nome}</p>
                      <p className="text-[11px] text-slate-500">
                        Faz {idadeQueFara(a.ano, ano)} anos • {a.telefone?.trim() || 'Sem telefone'}{' '}
                        • Controle {a.controle ?? '—'}
                      </p>
                      <Link
                        to={`/associados/${a.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 underline underline-offset-2 mt-1"
                      >
                        Ver perfil
                        <span className="sr-only"> de {a.nome}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

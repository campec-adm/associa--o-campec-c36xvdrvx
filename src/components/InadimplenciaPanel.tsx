import React, { useState } from 'react'
import {
  AlertTriangle,
  ChevronRight,
  CreditCard,
  FileText,
  Landmark,
  UserX,
  Users,
  Search,
  ExternalLink,
  HelpCircle,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { InadimplenciaStatsResult, InadimplenteMember } from '@/services/payments'
import { formatCompetenciaAbrev } from '@/lib/competencia'
import { formatCpf } from '@/lib/cpf'
import { cn } from '@/lib/utils'

interface InadimplenciaPanelProps {
  stats: InadimplenciaStatsResult | null
  loading?: boolean
  error?: string | null
  onRefresh?: () => void
  onSelectMember?: (memberId: string) => void
}

export function InadimplenciaPanel({
  stats,
  loading = false,
  error = null,
  onRefresh,
  onSelectMember,
}: InadimplenciaPanelProps) {
  const [selectedGroup, setSelectedGroup] = useState<{
    key: 'grupo_1' | 'grupo_2' | 'grupo_3_plus'
    label: string
    qtd: 1 | 2 | '3+'
    membros: InadimplenteMember[]
    destaque?: boolean
  } | null>(null)

  const [modalSearch, setModalSearch] = useState('')

  // Estado de carregamento inicial visível quando não há stats nem erro
  if (loading && !stats) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <RefreshCw className="h-5 w-5 animate-spin text-teal-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F3A4D]">Inadimplência</h3>
              <p className="text-xs text-slate-500">Carregando indicadores de inadimplência...</p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-28 rounded-lg bg-slate-100/70 animate-pulse" />
          <div className="h-28 rounded-lg bg-slate-100/70 animate-pulse" />
        </div>
      </div>
    )
  }

  // Bloco de erro visível (nunca renderiza null nem some em silêncio)
  if (error || (!stats && !loading)) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50/60 p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700 mt-0.5">
              <AlertTriangle className="h-5 w-5 text-red-600" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-red-900">
                Erro ao carregar estatísticas de inadimplência
              </h3>
              <p className="text-xs text-red-700 mt-0.5">
                {error ||
                  'Não foi possível obter os dados de inadimplência da associação no momento.'}
              </p>
            </div>
          </div>

          {onRefresh && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRefresh}
              disabled={loading}
              className="h-8 text-xs font-semibold bg-white text-red-800 border-red-300 hover:bg-red-50 hover:text-red-900 gap-1.5 self-start sm:self-auto shrink-0 shadow-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              <span>Tentar novamente</span>
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (!stats) return null

  const { por_forma_pagamento, por_quantidade, total_inadimplentes } = stats

  const handleOpenGroup = (
    key: 'grupo_1' | 'grupo_2' | 'grupo_3_plus',
    label: string,
    qtd: 1 | 2 | '3+',
    membros: InadimplenteMember[],
    destaque = false,
  ) => {
    setModalSearch('')
    setSelectedGroup({
      key,
      label,
      qtd,
      membros,
      destaque,
    })
  }

  // Filtrar membros na listagem detalhada dentro do modal
  const filteredModalMembers = (selectedGroup?.membros || []).filter((m) => {
    if (!modalSearch.trim()) return true
    const term = modalSearch.toLowerCase().trim()
    const cleanTermCpf = term.replace(/\D/g, '')
    const memberCpfClean = m.cpf.replace(/\D/g, '')
    return (
      m.nome.toLowerCase().includes(term) ||
      (cleanTermCpf && memberCpfClean.includes(cleanTermCpf)) ||
      m.forma_label.toLowerCase().includes(term)
    )
  })

  return (
    <section
      aria-labelledby="inadimplencia-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
    >
      {/* Cabeçalho do Bloco */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 id="inadimplencia-heading" className="text-base font-bold text-[#0F3A4D]">
                Inadimplência
              </h3>
              <Badge
                variant="outline"
                className="bg-slate-50 text-slate-700 border-slate-200 font-semibold text-[11px]"
              >
                {total_inadimplentes} associado{total_inadimplentes === 1 ? '' : 's'} com atraso
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Associados ativos com mensalidades não pagas de competências anteriores ao mês
              corrente. Pendência do mês atual não entra em atraso. Holerite (cód. 1): o pagamento
              da competência M é feito no dia 5 de M+1 — a competência do mês anterior só vira
              atraso a partir do dia 5 (mês vencido).
            </p>
          </div>
        </div>

        {onRefresh && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onRefresh}
            disabled={loading}
            className="h-8 text-xs text-slate-600 hover:text-slate-900 gap-1.5 self-start sm:self-auto"
            title="Atualizar indicadores"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin text-teal-600')} />
            <span>Atualizar</span>
          </Button>
        )}
      </div>

      {/* Grid com os Dois Recortes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recorte 1: Por Forma de Pagamento */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <CreditCard className="h-4 w-4 text-teal-700" />
              1. Por Forma de Pagamento
            </span>
            <span className="text-[11px] text-slate-400">Associados distintos</span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {/* Boleto */}
            <div className="rounded-lg border border-amber-200 bg-white p-3 shadow-xs hover:border-amber-300 transition-colors">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 mb-1">
                <FileText className="h-3.5 w-3.5 text-amber-600" />
                <span>Boleto</span>
              </div>
              <div className="text-2xl font-bold text-slate-800">
                {por_forma_pagamento.boleto.count}
              </div>
              <span className="text-[10px] text-slate-500 block">Cód. 3 no cadastro</span>
            </div>

            {/* Holerite */}
            <div className="rounded-lg border border-blue-200 bg-white p-3 shadow-xs hover:border-blue-300 transition-colors">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-900 mb-1">
                <Landmark className="h-3.5 w-3.5 text-blue-600" />
                <span>Holerite</span>
              </div>
              <div className="text-2xl font-bold text-slate-800">
                {por_forma_pagamento.holerite.count}
              </div>
              <span className="text-[10px] text-slate-500 block">Cód. 1 (Folha)</span>
            </div>

            {/* Débito em Conta */}
            <div className="rounded-lg border border-teal-200 bg-white p-3 shadow-xs hover:border-teal-300 transition-colors">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-900 mb-1">
                <CreditCard className="h-3.5 w-3.5 text-teal-600" />
                <span>Débito</span>
              </div>
              <div className="text-2xl font-bold text-slate-800">
                {por_forma_pagamento.debito.count}
              </div>
              <span className="text-[10px] text-slate-500 block">Cód. 2 (Conta)</span>
            </div>
          </div>

          {por_forma_pagamento.outro && por_forma_pagamento.outro.count > 0 && (
            <div className="text-[11px] text-slate-500 flex items-center justify-between px-1 pt-1">
              <span className="flex items-center gap-1">
                <HelpCircle className="h-3 w-3 text-slate-400" />
                Outros / Forma não cadastrada:
              </span>
              <span className="font-semibold text-slate-700">
                {por_forma_pagamento.outro.count} associado(s)
              </span>
            </div>
          )}
        </div>

        {/* Recorte 2: Por Quantidade de Mensalidades em Aberto (1, 2, 3+) */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-slate-700" />
              2. Por Qtde de Mensalidades em Aberto
            </span>
            <span className="text-[11px] text-slate-500 italic">Toque no card para ver lista</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Grupo 1: 1 mensalidade */}
            <button
              type="button"
              onClick={() =>
                handleOpenGroup(
                  'grupo_1',
                  '1 mensalidade em aberto',
                  1,
                  por_quantidade.grupo_1.membros,
                )
              }
              className="text-left rounded-lg border border-slate-200 bg-white p-3 shadow-xs hover:border-slate-300 hover:bg-slate-50/80 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 mb-1">
                <span>1 Mensalidade</span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="text-2xl font-bold text-slate-800">
                {por_quantidade.grupo_1.count}
              </div>
              <span className="text-[10px] text-slate-500 block truncate">1 mês anterior</span>
            </button>

            {/* Grupo 2: 2 mensalidades */}
            <button
              type="button"
              onClick={() =>
                handleOpenGroup(
                  'grupo_2',
                  '2 mensalidades em aberto',
                  2,
                  por_quantidade.grupo_2.membros,
                )
              }
              className="text-left rounded-lg border border-amber-300 bg-amber-50/50 p-3 shadow-xs hover:border-amber-400 hover:bg-amber-100/60 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-amber-900 mb-1">
                <span>2 Mensalidades</span>
                <ChevronRight className="h-3.5 w-3.5 text-amber-600 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="text-2xl font-bold text-amber-950">
                {por_quantidade.grupo_2.count}
              </div>
              <span className="text-[10px] text-amber-700 block truncate">Atraso moderado</span>
            </button>

            {/* Grupo 3+: 3+ mensalidades (Destacado em Vermelho) */}
            <button
              type="button"
              onClick={() =>
                handleOpenGroup(
                  'grupo_3_plus',
                  'Elegível para exclusão (3+ mensalidades não pagas)',
                  '3+',
                  por_quantidade.grupo_3_plus.membros,
                  true,
                )
              }
              className="text-left rounded-lg border-2 border-red-500 bg-red-50 p-3 shadow-sm hover:bg-red-100/70 hover:border-red-600 transition-all cursor-pointer group relative overflow-hidden"
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-red-900 mb-1">
                <span className="flex items-center gap-1">
                  <UserX className="h-3.5 w-3.5 text-red-600 shrink-0" />
                  3+ Mensalidades
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-red-600 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="text-2xl font-black text-red-700">
                {por_quantidade.grupo_3_plus.count}
              </div>
              <span className="text-[10px] font-bold text-red-800 block uppercase tracking-tight truncate">
                Elegível p/ exclusão
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Regra da Associação - Nota Explicativa */}
      <div className="flex items-start gap-2 rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
        <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-800">Regra Estatutária da Associação:</strong> O associado
          que acumular 3 mensalidades não pagas de competências vencidas torna-se passível de
          exclusão do quadro associativo. Excluídos são transferidos atomicamente para a coleção de
          excluídos e deixam de constar no quadro ativo de cobrança.
        </div>
      </div>

      {/* Modal com Lista Detalhada dos Associados do Grupo Selecionado */}
      <Dialog
        open={Boolean(selectedGroup)}
        onOpenChange={(open) => {
          if (!open) setSelectedGroup(null)
        }}
      >
        <DialogContent className="max-w-[760px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
                {selectedGroup?.destaque ? (
                  <UserX className="h-5 w-5 text-red-600" />
                ) : (
                  <Users className="h-5 w-5 text-teal-600" />
                )}
                <span>{selectedGroup?.label}</span>
              </DialogTitle>
              {selectedGroup?.destaque && (
                <Badge className="bg-red-100 text-red-800 border-red-300 font-bold uppercase text-[10px]">
                  Regra 3+ Estatuto
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs text-slate-500">
              Total de {selectedGroup?.membros.length || 0} associado(s) identificado(s) com esta
              faixa de atraso.
            </DialogDescription>
          </DialogHeader>

          {/* Campo de Busca Rápida na Lista */}
          <div className="pt-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                type="text"
                placeholder="Buscar associado por nome, CPF ou forma de pagamento..."
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                className="pl-9 h-9 text-xs bg-slate-50 border-slate-200"
              />
            </div>
          </div>

          {/* Tabela dos Associados */}
          <div className="max-h-[380px] overflow-y-auto border border-slate-200 rounded-lg bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-700 font-semibold sticky top-0 z-10 border-b border-slate-200">
                <tr>
                  <th className="px-3.5 py-2.5">Associado</th>
                  <th className="px-3 py-2.5">CPF</th>
                  <th className="px-3 py-2.5">Forma Desconto</th>
                  <th className="px-3 py-2.5 text-center">Qtde em Aberto</th>
                  <th className="px-3 py-2.5">Competências em Atraso</th>
                  <th className="px-3 py-2.5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredModalMembers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Nenhum associado encontrado para os termos da busca.
                    </td>
                  </tr>
                ) : (
                  filteredModalMembers.map((m) => {
                    return (
                      <tr
                        key={m.id}
                        className={cn(
                          'hover:bg-slate-50/80 transition-colors',
                          selectedGroup?.destaque && 'hover:bg-red-50/40',
                        )}
                      >
                        <td className="px-3.5 py-2.5 font-semibold text-slate-800">{m.nome}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                          {formatCpf(m.cpf) || m.cpf || '-'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold',
                              m.forma_key === 'boleto' &&
                                'bg-amber-100 text-amber-800 border border-amber-200',
                              m.forma_key === 'holerite' &&
                                'bg-blue-100 text-blue-800 border border-blue-200',
                              m.forma_key === 'debito' &&
                                'bg-teal-100 text-teal-800 border border-teal-200',
                              m.forma_key === 'outro' &&
                                'bg-slate-100 text-slate-700 border border-slate-200',
                            )}
                          >
                            {m.forma_label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-bold">
                          <span
                            className={cn(
                              'inline-block px-2 py-0.5 rounded text-xs',
                              m.total_em_aberto >= 3
                                ? 'bg-red-100 text-red-800 font-extrabold'
                                : 'bg-slate-100 text-slate-800',
                            )}
                          >
                            {m.total_em_aberto}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 max-w-[200px]">
                          <div className="flex flex-wrap gap-1">
                            {m.competencias.map((comp, idx) => (
                              <span
                                key={idx}
                                className="inline-block px-1.5 py-0.2 rounded text-[10px] font-medium bg-slate-100 text-slate-700 capitalize"
                              >
                                {formatCompetenciaAbrev(comp)}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {onSelectMember && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedGroup(null)
                                onSelectMember(m.id)
                              }}
                              className="h-7 text-[11px] gap-1 text-slate-700 hover:text-[#0F3A4D] hover:border-slate-400"
                              title="Abrir ficha do associado"
                            >
                              <span>Ver Cadastro</span>
                              <ExternalLink className="h-3 w-3" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
            <span>
              Exibindo <strong>{filteredModalMembers.length}</strong> de{' '}
              <strong>{selectedGroup?.membros.length}</strong> associados
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedGroup(null)}
            >
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

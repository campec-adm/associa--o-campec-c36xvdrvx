import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Award,
  UserPlus,
  Search,
  Eye,
  Edit2,
  Trash2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Calendar,
  CreditCard,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import { CargoDiretoria, DiretoriaMember } from '@/types/association'
import {
  getDiretoria,
  deleteDiretoriaMember,
  getCargoLabel,
  getCargoBadgeColor,
  CARGOS_DIRETORIA,
  CARGO_HIERARQUIA,
  formatCpf,
} from '@/services/diretoria'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { DiretoriaModal } from '@/components/DiretoriaModal'

export default function DiretoriaPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { toast } = useToast()

  const [members, setMembers] = useState<DiretoriaMember[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [cargoFilter, setCargoFilter] = useState('todos')
  const [statusMandato, setStatusMandato] = useState<'todos' | 'em_exercicio' | 'encerrados'>(
    'todos',
  )
  const [sortField, setSortField] = useState('cargo_hierarquia')

  // Modais
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedToEdit, setSelectedToEdit] = useState<DiretoriaMember | null>(null)

  // Diálogo de exclusão com opção de reverter vínculo
  const [deleteTarget, setDeleteTarget] = useState<DiretoriaMember | null>(null)
  const [reverterVinculo, setReverterVinculo] = useState(true)
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchDiretoriaList = useCallback(async () => {
    try {
      setLoading(true)
      // Se a ordenação for por hierarquia de cargo, PocketBase não tem esse campo numérico.
      // Nesse caso ordenamos no PocketBase por created (ou mantemos padrão) e aplicamos a hierarquia completa nos itens.
      const isHierarquiaSort = sortField === 'cargo_hierarquia' || sortField === '-cargo_hierarquia'
      const backendSort = isHierarquiaSort ? '-created' : sortField

      const res = await getDiretoria({
        page,
        perPage,
        search,
        cargo: cargoFilter,
        statusMandato,
        sort: backendSort,
      })

      let sortedItems = [...res.items]

      if (isHierarquiaSort) {
        const isDesc = sortField === '-cargo_hierarquia'
        sortedItems.sort((a, b) => {
          const rankA = CARGO_HIERARQUIA[a.cargo] ?? 99
          const rankB = CARGO_HIERARQUIA[b.cargo] ?? 99
          if (rankA !== rankB) {
            return isDesc ? rankB - rankA : rankA - rankB
          }
          // Dentro do mesmo cargo: ordenar por nome do associado; se ausente, CPF
          const nomeA = a.associado?.nome || a.cpf || ''
          const nomeB = b.associado?.nome || b.cpf || ''
          return nomeA.localeCompare(nomeB, 'pt-BR', { sensitivity: 'base' })
        })
      }

      setMembers(sortedItems)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao carregar diretoria',
        description: 'Não foi possível buscar os membros da diretoria.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, cargoFilter, statusMandato, sortField, toast])

  useEffect(() => {
    fetchDiretoriaList()
  }, [fetchDiretoriaList])

  // Realtime hook para sincronizar se novos membros da diretoria forem cadastrados/alterados
  useRealtime('diretoria', () => {
    fetchDiretoriaList()
  })

  const handleDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await deleteDiretoriaMember(deleteTarget.id, {
        reverterVinculoAssociado: reverterVinculo,
        cpf: deleteTarget.cpf,
      })
      toast({
        title: 'Membro removido da Diretoria',
        description: reverterVinculo
          ? 'O membro foi removido e o vínculo do associado revertido para "associado".'
          : 'O membro foi removido da diretoria com sucesso.',
      })
      setDeleteTarget(null)
      fetchDiretoriaList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao remover',
        description: err instanceof Error ? err.message : 'Falha ao remover registro.',
        variant: 'destructive',
      })
    } finally {
      setIsDeleting(false)
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchDiretoriaList()
  }

  const toggleSort = (field: string) => {
    if (field === 'cargo') {
      // Alterna entre ordem crescente e decrescente da hierarquia
      if (sortField === 'cargo_hierarquia') {
        setSortField('-cargo_hierarquia')
      } else {
        setSortField('cargo_hierarquia')
      }
      return
    }

    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  const formatMandato = (inicio?: string, fim?: string) => {
    const dInicio = inicio ? new Date(inicio).toLocaleDateString('pt-BR') : 'Não inf.'
    if (!fim || fim.trim() === '') {
      return (
        <div className="flex flex-col">
          <span className="font-medium text-slate-700">Desde {dInicio}</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
            <CheckCircle2 className="h-3 w-3" /> Em exercício
          </span>
        </div>
      )
    }
    const dFim = new Date(fim).toLocaleDateString('pt-BR')
    return (
      <div className="flex flex-col">
        <span className="text-slate-600">
          {dInicio} até {dFim}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
          <Clock className="h-3 w-3" /> Encerrado
        </span>
      </div>
    )
  }

  // Estatísticas rápidas de mandatos em exercício
  const emExercicioCount = members.filter((m) => !m.data_fim || m.data_fim.trim() === '').length

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Award className="h-7 w-7 text-[#2E9E6B]" />
            Diretoria Executiva e Conselhos
          </h2>
          <p className="text-sm text-slate-500">
            Gestão dos cargos oficiais da SACCAMPEC: Presidente, Vice-Presidente, Secretário,
            Tesoureiro, Conselho Deliberativo e Conselho Fiscal vinculados ao cadastro do associado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => {
              setSelectedToEdit(null)
              setModalOpen(true)
            }}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
          >
            <UserPlus className="h-4 w-4" />
            Nomear Membro da Diretoria / Conselho
          </Button>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Busca por nome ou CPF */}
          <div className="sm:col-span-5">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Buscar por nome ou CPF do associado..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
            </form>
          </div>

          {/* Filtro Cargo */}
          <div className="sm:col-span-3">
            <Select
              value={cargoFilter}
              onValueChange={(val) => {
                setCargoFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Cargo" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os Cargos</SelectItem>
                {CARGOS_DIRETORIA.map((c) => (
                  <SelectItem key={c.cargo} value={c.cargo}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Filtro Status Mandato */}
          <div className="sm:col-span-2">
            <Select
              value={statusMandato}
              onValueChange={(val: 'todos' | 'em_exercicio' | 'encerrados') => {
                setStatusMandato(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Mandato" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos Mandatos</SelectItem>
                <SelectItem value="em_exercicio">Em Exercício</SelectItem>
                <SelectItem value="encerrados">Encerrados</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Itens por página */}
          <div className="sm:col-span-2">
            <Select
              value={String(perPage)}
              onValueChange={(val) => {
                setPerPage(Number(val))
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10 por página</SelectItem>
                <SelectItem value="25">25 por página</SelectItem>
                <SelectItem value="50">50 por página</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Tabela de Diretoria */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Mobile View: Cards */}
        <div className="block md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-500">Carregando diretoria...</div>
          ) : members.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Nenhum membro da diretoria cadastrado com os filtros atuais.
            </div>
          ) : (
            members.map((dir) => {
              const assoc = dir.associado
              const enderecoCompleto = assoc?.endereco
                ? `${assoc.endereco}${assoc.numero ? `, ${assoc.numero}` : ''}${assoc.bairro ? ` - ${assoc.bairro}` : ''}${assoc.cidade ? ` - ${assoc.cidade}/${assoc.estado || ''}` : ''}`
                : 'Endereço não informado'

              const handleRowClick = () => {
                if (assoc?.id) {
                  navigate(`/associados/${assoc.id}`)
                } else {
                  setSelectedToEdit(dir)
                  setModalOpen(true)
                }
              }

              return (
                <div
                  key={dir.id}
                  onClick={handleRowClick}
                  className="p-4 space-y-3 hover:bg-teal-50/40 active:bg-teal-50/70 cursor-pointer transition-colors duration-150"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleRowClick()
                    }
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border ${getCargoBadgeColor(dir.cargo)}`}
                        >
                          {getCargoLabel(dir.cargo)}
                        </span>
                      </div>
                      <h4 className="font-bold text-[#1A2B3C] text-base mt-1">
                        {assoc?.nome || 'Associado não localizado'}
                      </h4>
                      <p className="text-xs text-slate-500 font-mono">CPF: {formatCpf(dir.cpf)}</p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50/80 p-2.5 rounded-lg border border-slate-100">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="text-slate-700">{enderecoCompleto}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>
                        Forma Pgto:{' '}
                        <strong>{getFormaDescontoLabel(assoc?.formadesconto, true)}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <div>{formatMandato(dir.data_inicio, dir.data_fim)}</div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {assoc && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/associados/${assoc.id}`)}
                        className="h-8 text-xs gap-1 border-teal-200 text-teal-800 hover:bg-teal-50"
                      >
                        <Eye className="h-3.5 w-3.5" /> Ver Associado
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedToEdit(dir)
                        setModalOpen(true)
                      }}
                      className="h-8 text-xs text-slate-600 hover:bg-slate-100"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDeleteTarget(dir)
                        setReverterVinculo(dir.associado?.vinculo === 'diretoria')
                      }}
                      className="h-8 text-xs text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Desktop View: Full Responsive Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b border-slate-200">
                <th
                  onClick={() => toggleSort('cargo')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Cargo <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">CPF</th>
                <th className="px-4 py-3 whitespace-nowrap">Nome do Associado</th>
                <th className="px-4 py-3 min-w-[220px]">Endereço Completo</th>
                <th className="px-3 py-3 whitespace-nowrap">Forma de Pgto</th>
                <th
                  onClick={() => toggleSort('data_inicio')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Mandato (Início / Fim) <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Carregando registros da diretoria...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Nenhum membro da diretoria registrado.
                  </td>
                </tr>
              ) : (
                members.map((dir) => {
                  const assoc = dir.associado
                  const enderecoCompleto = assoc?.endereco
                    ? `${assoc.endereco}${assoc.numero ? `, ${assoc.numero}` : ''}${assoc.compl ? ` - ${assoc.compl}` : ''}${assoc.bairro ? ` - ${assoc.bairro}` : ''}${assoc.cidade ? ` - ${assoc.cidade}/${assoc.estado || ''}` : ''}`
                    : '-'

                  const handleRowClick = () => {
                    if (assoc?.id) {
                      navigate(`/associados/${assoc.id}`)
                    } else {
                      setSelectedToEdit(dir)
                      setModalOpen(true)
                    }
                  }

                  return (
                    <tr
                      key={dir.id}
                      onClick={handleRowClick}
                      className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150 group"
                    >
                      {/* CARGO */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold border ${getCargoBadgeColor(dir.cargo)}`}
                        >
                          <Award className="h-3 w-3 mr-1" />
                          {getCargoLabel(dir.cargo)}
                        </span>
                      </td>

                      {/* CPF */}
                      <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {formatCpf(dir.cpf)}
                      </td>

                      {/* NOME */}
                      <td className="px-4 py-3">
                        {assoc ? (
                          <div onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => navigate(`/associados/${assoc.id}`)}
                              className="font-bold text-[#0F3A4D] hover:underline flex items-center gap-1 text-left"
                              title="Abrir detalhes do associado"
                            >
                              <span className="truncate max-w-[200px] inline-block">
                                {assoc.nome}
                              </span>
                              <ExternalLink className="h-3 w-3 shrink-0 text-[#2E9E6B]" />
                            </button>
                            <div className="flex items-center gap-1 text-[11px] text-slate-400">
                              <span>Cód: {assoc.controle || '-'}</span>
                              {assoc.vinculo === 'diretoria' && (
                                <span className="inline-flex items-center text-emerald-600 font-medium">
                                  &bull; Vínculo Diretoria (Isento)
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold text-slate-700">
                              Associado não localizado
                            </span>
                            <span className="text-[10px] text-amber-600 block">
                              (CPF não consta em associados)
                            </span>
                          </div>
                        )}
                      </td>

                      {/* ENDEREÇO */}
                      <td className="px-4 py-3 text-slate-600 max-w-[240px]">
                        <span className="line-clamp-2" title={enderecoCompleto}>
                          {enderecoCompleto}
                        </span>
                        {assoc?.cep && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            CEP: {assoc.cep}
                          </span>
                        )}
                      </td>

                      {/* FORMA DE PGTO */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800 border border-slate-200">
                          <CreditCard className="h-3 w-3 mr-1 text-slate-500" />
                          {getFormaDescontoLabel(assoc?.formadesconto, true)}
                        </span>
                      </td>

                      {/* INÍCIO / FIM MANDATO */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {formatMandato(dir.data_inicio, dir.data_fim)}
                      </td>

                      {/* AÇÕES */}
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {assoc && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Ver Cadastro Completo do Associado"
                              onClick={() => navigate(`/associados/${assoc.id}`)}
                              className="h-8 w-8 text-teal-700 hover:bg-teal-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Editar Cargo / Mandato"
                            onClick={() => {
                              setSelectedToEdit(dir)
                              setModalOpen(true)
                            }}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Remover da Diretoria"
                            onClick={() => {
                              setDeleteTarget(dir)
                              setReverterVinculo(dir.associado?.vinculo === 'diretoria')
                            }}
                            className="h-8 w-8 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

        {/* Paginação */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Mostrando <strong>{members.length}</strong> de <strong>{totalItems}</strong> membros
            (Página {page} de {totalPages || 1}) &bull;{' '}
            <span className="text-emerald-700 font-semibold">{emExercicioCount} em exercício</span>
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

      {/* Modal Cadastro/Edição de Membro da Diretoria */}
      <DiretoriaModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        memberToEdit={selectedToEdit}
        onSuccess={fetchDiretoriaList}
      />

      {/* Confirmação de Exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
              <Award className="h-5 w-5 text-red-600" />
              Remover Membro da Diretoria
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs text-slate-600">
              <p>
                Tem certeza que deseja remover{' '}
                <strong className="text-slate-800">
                  {deleteTarget?.associado?.nome || formatCpf(deleteTarget?.cpf || '')}
                </strong>{' '}
                do cargo de{' '}
                <strong className="text-slate-800">
                  {deleteTarget ? getCargoLabel(deleteTarget.cargo) : ''}
                </strong>
                ?
              </p>

              {deleteTarget?.associado?.vinculo === 'diretoria' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 mt-3 space-y-2">
                  <div className="flex items-start space-x-2.5">
                    <Checkbox
                      id="reverterVinculo"
                      checked={reverterVinculo}
                      onCheckedChange={(checked) => setReverterVinculo(Boolean(checked))}
                      className="mt-0.5 data-[state=checked]:bg-[#0F3A4D]"
                    />
                    <div className="space-y-0.5">
                      <label
                        htmlFor="reverterVinculo"
                        className="text-xs font-semibold text-amber-900 cursor-pointer block"
                      >
                        Reverter vínculo do associado de "Diretoria" para "Associado"
                      </label>
                      <p className="text-[11px] text-amber-800">
                        Se desmarcado, o associado continuará mantendo o vínculo "diretoria" no
                        sistema.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isDeleting}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Removendo...' : 'Sim, Remover da Diretoria'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

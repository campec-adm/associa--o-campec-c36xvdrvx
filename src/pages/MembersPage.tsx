import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Users,
  UserPlus,
  FileSpreadsheet,
  FolderArchive,
  Search,
  Filter,
  Eye,
  Edit2,
  Trash2,
  ArrowUpDown,
  Building,
  Shield,
  CheckCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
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
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { getMembers } from '@/services/members'
import { transferMemberToExcluidos, searchExcluidos } from '@/services/excluidos'
import { getAllExclusionReasons } from '@/services/exclusionReasons'
import { Member, Excluido, ExclusionReason } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { Label } from '@/components/ui/label'
import { CsvImportModal } from '@/components/CsvImportModal'
import { MemberModal } from '@/components/MemberModal'
import { DocumentBatchImportModal } from '@/components/DocumentBatchImportModal'
import { useRealtime } from '@/hooks/use-realtime'
import { CATEGORIAS_OFICIAIS, getCategoriaLabel } from '@/lib/constants/categories'

export default function MembersPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { toast } = useToast()

  const [members, setMembers] = useState<Member[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [categoria, setCategoria] = useState('todas')
  const [vinculo, setVinculo] = useState('todos')
  const [sortField, setSortField] = useState('nome')

  useEffect(() => {
    getAllExclusionReasons().then((reasons) => {
      setExclusionReasonsList(reasons)
    })
  }, [])

  // Sincroniza se o parâmetro `q` mudar na URL
  useEffect(() => {
    const urlQ = searchParams.get('q')
    if (urlQ !== null) {
      setSearch(urlQ)
    }
  }, [searchParams])

  // Modais
  const [csvModalOpen, setCsvModalOpen] = useState(false)
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [batchDocModalOpen, setBatchDocModalOpen] = useState(false)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [memberToDelete, setMemberToDelete] = useState<Member | null>(null)
  const [deleteMotivo, setDeleteMotivo] = useState('')
  const [deleteData, setDeleteData] = useState(() => new Date().toISOString().substring(0, 10))
  const [deleting, setDeleting] = useState(false)
  const [exclusionReasonsList, setExclusionReasonsList] = useState<ExclusionReason[]>([])

  // Excluídos encontrados na busca de fallback
  const [excluidosMatch, setExcluidosMatch] = useState<Excluido[]>([])
  const { user } = useAuth()

  const fetchMembers = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getMembers(page, perPage, search, categoria, vinculo, sortField)
      setMembers(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)

      // Se a busca ativa não retornou resultados e há termo digitado, pesquisar na coleção excluidos
      if (res.totalItems === 0 && search.trim().length >= 2) {
        const excluidosFound = await searchExcluidos(search.trim(), 5)
        setExcluidosMatch(excluidosFound)
      } else {
        setExcluidosMatch([])
      }
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao carregar associados',
        description: 'Não foi possível buscar a lista de associados.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, categoria, vinculo, sortField, toast])

  useEffect(() => {
    fetchMembers()
  }, [fetchMembers])

  // Realtime hook para sincronizar se outro usuário cadastrar/atualizar membro
  useRealtime('members', () => {
    fetchMembers()
  })

  const handleConfirmDelete = async () => {
    if (!memberToDelete) return
    if (!deleteMotivo.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Selecione ou informe o motivo da exclusão.',
        variant: 'destructive',
      })
      return
    }

    setDeleting(true)
    try {
      const operadorNome = user?.nome_completo || user?.name || user?.email || 'Usuário Autenticado'
      await transferMemberToExcluidos({
        member: memberToDelete,
        motivo: deleteMotivo.trim(),
        dataExclusao: deleteData,
        operador: operadorNome,
      })

      toast({
        title: 'Associado excluído com sucesso',
        description: 'O cadastro foi transferido para a base de excluídos.',
      })
      setMemberToDelete(null)
      setDeleteMotivo('')
      setDeleteData(new Date().toISOString().substring(0, 10))
      fetchMembers()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir associado',
        description: err instanceof Error ? err.message : 'Falha ao processar exclusão.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchMembers()
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  const getStatusBadge = () => {
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        ● Ativo
      </span>
    )
  }

  const getVinculoBadge = (v?: string) => {
    if (v === 'funcionario') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#2E9E6B] border border-[#2E9E6B]/30">
          ● Funcionário (Isento)
        </span>
      )
    }
    if (v === 'diretoria') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#0F3A4D] border border-teal-600/30">
          ● Diretoria (Isento)
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
        Associado
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Banner and Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Users className="h-7 w-7 text-[#2E9E6B]" />
            Quadro Geral de Associados
          </h2>
          <p className="text-sm text-slate-500">
            Base completa de associados cadastrados com controle cadastral, bancário e financeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => setBatchDocModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
          >
            <FolderArchive className="h-4 w-4 text-[#2E9E6B]" />
            Importar Documentos em Lote
          </Button>

          <Button
            onClick={() => setCsvModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#2E9E6B]" />
            Importar CSV
          </Button>

          <Button
            onClick={() => navigate('/adesao')}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm text-xs"
            title="Cadastrar novo associado pela ficha oficial de adesão"
          >
            <UserPlus className="h-4 w-4" />
            Novo Associado
          </Button>
        </div>
      </div>

      {/* Filters and Search Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Instant Search */}
          <div className="sm:col-span-5">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Buscar por nome, CPF ou e-mail..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
            </form>
          </div>

          {/* Filter Vinculo */}
          <div className="sm:col-span-3">
            <Select
              value={vinculo}
              onValueChange={(val) => {
                setVinculo(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Vínculo" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos Vínculos</SelectItem>
                <SelectItem value="associado">Associados</SelectItem>
                <SelectItem value="funcionario">Funcionários</SelectItem>
                <SelectItem value="diretoria">Diretoria</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Filter Categoria */}
          <div className="sm:col-span-2">
            <Select
              value={categoria}
              onValueChange={(val) => {
                setCategoria(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="todas">Todas Categorias</SelectItem>
                {CATEGORIAS_OFICIAIS.map((cat) => (
                  <SelectItem key={cat.numero} value={String(cat.numero)}>
                    {cat.numero}. {cat.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Items per page */}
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

      {/* Main Table / Mobile Cards */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Mobile View: Cards */}
        <div className="block md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-500">Carregando associados...</div>
          ) : members.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-slate-500 text-xs">
                Nenhum associado ativo encontrado para os filtros aplicados.
              </p>
              {/* Aviso destacado se encontrado na base de excluídos */}
              {excluidosMatch.length > 0 && (
                <div className="mt-4 space-y-2 text-left">
                  <div className="text-xs font-semibold text-rose-800 uppercase tracking-wider">
                    Registros encontrados na Base de Excluídos:
                  </div>
                  {excluidosMatch.map((exc) => {
                    const dataFmt = exc.data_exclusao
                      ? new Date(exc.data_exclusao).toLocaleDateString('pt-BR')
                      : 'Data não informada'
                    const motFmt = exc.motivo || 'motivo não informado'
                    return (
                      <div
                        key={exc.id}
                        onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                        className="rounded-xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm hover:bg-rose-100/80 cursor-pointer transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-rose-950 text-sm">{exc.nome}</span>
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-200 text-rose-900 border border-rose-400">
                                ● Associado Excluído
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-rose-800">
                              Associado Excluído por {motFmt} em {dataFmt}
                              {exc.operador ? ` (Operador: ${exc.operador})` : ''}
                            </p>
                            <p className="text-[11px] text-rose-700 font-mono">
                              CPF: {exc.cpf || 'Não informado'} | Controle: {exc.controle || '-'}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-rose-300 text-rose-900 hover:bg-rose-200 text-xs h-8 shrink-0"
                          >
                            <Eye className="h-3.5 w-3.5 mr-1" /> Ver Ficha
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            members.map((m) => (
              <div
                key={m.id}
                onClick={() => navigate(`/associados/${m.id}`)}
                className="p-4 space-y-2 hover:bg-teal-50/40 active:bg-teal-50/70 cursor-pointer transition-colors duration-150"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    navigate(`/associados/${m.id}`)
                  }
                }}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-bold text-[#1A2B3C] text-sm">{m.nome}</h4>
                      {getStatusBadge()}
                    </div>
                    <p className="text-xs text-slate-500">CPF: {m.cpf || 'Não informado'}</p>
                  </div>
                  {getVinculoBadge(m.vinculo)}
                </div>
                <div className="text-xs text-slate-600 space-y-1">
                  <div>
                    Tel: {m.telefone || '-'} &bull; Cat:{' '}
                    {m.categoria ? getCategoriaLabel(m.categoria, true) : '-'}
                  </div>
                  <div>
                    Mensalidade:{' '}
                    <strong>
                      {m.vinculo === 'funcionario' || m.vinculo === 'diretoria'
                        ? 'Isento'
                        : `R$ ${(m.valormensal || 0).toFixed(2)}`}
                    </strong>
                  </div>
                </div>
                <div
                  className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/associados/${m.id}`)}
                    className="h-8 text-xs gap-1 border-teal-200 text-teal-800 hover:bg-teal-50"
                  >
                    <Eye className="h-3.5 w-3.5" /> Ver Detalhes
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSelectedMember(m)
                      setMemberModalOpen(true)
                    }}
                    className="h-8 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop View: Full Responsive Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b border-slate-200">
                <th
                  onClick={() => toggleSort('nome')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Nome Completo <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">Situação</th>
                <th className="px-3 py-3 whitespace-nowrap">CPF</th>
                <th className="px-3 py-3 whitespace-nowrap">CEP</th>
                <th className="px-3 py-3 whitespace-nowrap">Vínculo</th>
                <th className="px-3 py-3 whitespace-nowrap">Categoria</th>
                <th className="px-3 py-3 whitespace-nowrap">Telefone</th>
                <th className="px-3 py-3 whitespace-nowrap">Cidade / UF</th>
                <th className="px-3 py-3 whitespace-nowrap">Valor Mensal</th>
                <th className="px-3 py-3 whitespace-nowrap">Seguro</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Carregando associados...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center">
                    <p className="text-slate-500 text-xs mb-3">
                      Nenhum associado ativo encontrado para o critério informado.
                    </p>
                    {/* Aviso destacado se encontrado na base de excluídos */}
                    {excluidosMatch.length > 0 && (
                      <div className="max-w-2xl mx-auto space-y-2 text-left">
                        <div className="text-xs font-semibold text-rose-800 uppercase tracking-wider">
                          Registros encontrados na Base de Excluídos:
                        </div>
                        {excluidosMatch.map((exc) => {
                          const dataFmt = exc.data_exclusao
                            ? new Date(exc.data_exclusao).toLocaleDateString('pt-BR')
                            : 'Data não informada'
                          const motFmt = exc.motivo || 'motivo não informado'
                          return (
                            <div
                              key={exc.id}
                              onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                              className="rounded-xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm hover:bg-rose-100/80 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-4">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-rose-950 text-sm">
                                      {exc.nome}
                                    </span>
                                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-200 text-rose-900 border border-rose-400">
                                      ● Associado Excluído
                                    </span>
                                  </div>
                                  <p className="text-xs font-semibold text-rose-800">
                                    Associado Excluído por {motFmt} em {dataFmt}
                                    {exc.operador ? ` (Operador: ${exc.operador})` : ''}
                                  </p>
                                  <p className="text-[11px] text-rose-700 font-mono">
                                    CPF: {exc.cpf || 'Não informado'} | Controle:{' '}
                                    {exc.controle || '-'}
                                  </p>
                                </div>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="border-rose-300 text-rose-900 hover:bg-rose-200 text-xs h-8 shrink-0"
                                >
                                  <Eye className="h-3.5 w-3.5 mr-1" /> Ver Ficha
                                </Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => navigate(`/associados/${m.id}`)}
                    className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150 group"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1A2B3C]">{m.nome}</div>
                      {m.email && <div className="text-[11px] text-slate-400">{m.email}</div>}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{getStatusBadge()}</td>
                    <td className="px-3 py-3 font-mono text-slate-600">{m.cpf || '-'}</td>
                    <td className="px-3 py-3 font-mono text-slate-600">{m.cep || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{getVinculoBadge(m.vinculo)}</td>
                    <td className="px-3 py-3 text-slate-700 font-medium">
                      {m.categoria ? (
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800 border border-slate-200">
                          {getCategoriaLabel(m.categoria, true)}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      {m.telefone || '-'}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      {m.cidade ? `${m.cidade}/${m.estado || 'SP'}` : '-'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {m.vinculo === 'funcionario' || m.vinculo === 'diretoria' ? (
                        <span className="font-semibold text-[#2E9E6B]">R$ 0,00</span>
                      ) : (
                        <span className="font-medium text-slate-700">
                          R$ {(m.valormensal || 0).toFixed(2)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {m.direito_seguro === 'S' ? (
                        <Badge
                          variant="outline"
                          className="text-emerald-700 border-emerald-300 bg-emerald-50"
                        >
                          Sim
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-slate-500 border-slate-200">
                          Não
                        </Badge>
                      )}
                    </td>
                    <td
                      className="px-3 py-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Ver Detalhes do Associado"
                          onClick={() => navigate(`/associados/${m.id}`)}
                          className="h-8 w-8 text-teal-700 hover:bg-teal-50"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Editar Cadastro"
                          onClick={() => {
                            setSelectedMember(m)
                            setMemberModalOpen(true)
                          }}
                          className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Excluir Associado"
                          onClick={() => {
                            setMemberToDelete(m)
                            setDeleteMotivo('')
                            setDeleteData(new Date().toISOString().substring(0, 10))
                          }}
                          className="h-8 w-8 text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Mostrando <strong>{members.length}</strong> de <strong>{totalItems}</strong> associados
            (Página {page} de {totalPages || 1})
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

      {/* Modal Importar CSV */}
      <CsvImportModal open={csvModalOpen} onOpenChange={setCsvModalOpen} onSuccess={fetchMembers} />

      {/* Modal Importador de Documentos em Lote */}
      <DocumentBatchImportModal
        open={batchDocModalOpen}
        onOpenChange={setBatchDocModalOpen}
        onSuccess={fetchMembers}
      />

      {/* Modal Editar Associado (Criação redireciona para ficha oficial /adesao) */}
      <MemberModal
        open={memberModalOpen && !!selectedMember}
        onOpenChange={(open) => {
          setMemberModalOpen(open)
          if (!open) setSelectedMember(null)
        }}
        memberToEdit={selectedMember}
        onSuccess={fetchMembers}
      />

      {/* Diálogo de Exclusão com Motivo e Data */}
      <AlertDialog
        open={!!memberToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setMemberToDelete(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-rose-600" />
              Excluir e Transferir Associado
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 text-xs">
              O associado <strong>{memberToDelete?.nome}</strong> será desvinculado da base ativa e
              transferido para a base de excluídos com o registro do operador logado (
              {user?.nome_completo || user?.name || user?.email || 'Você'}).
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Motivo da Exclusão <span className="text-rose-600">*</span>
              </Label>
              <Select value={deleteMotivo} onValueChange={setDeleteMotivo}>
                <SelectTrigger className="h-9 text-xs mt-1 bg-white border-slate-300">
                  <SelectValue placeholder="Selecione o motivo oficial..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {exclusionReasonsList.map((r) => (
                    <SelectItem key={r.id} value={`${r.codigo} - ${r.descricao}`}>
                      {r.codigo} - {r.descricao}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Data de Exclusão <span className="text-rose-600">*</span>
              </Label>
              <Input
                type="date"
                value={deleteData}
                onChange={(e) => setDeleteData(e.target.value)}
                className="h-9 text-xs mt-1 bg-white border-slate-300"
              />
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleConfirmDelete()
              }}
              disabled={deleting || !deleteMotivo.trim()}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleting ? 'Transferindo...' : 'Confirmar Exclusão'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

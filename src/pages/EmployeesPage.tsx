import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Briefcase,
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
  DollarSign,
  CheckCircle2,
  XCircle,
  FileBadge,
  Printer,
  Loader2,
  X,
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
import { EmployeeListItem, SituacaoEmployee } from '@/types/association'
import { getEmployees, removeEmployeeRole, formatSalario, formatCpf } from '@/services/employees'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { EmployeeModal } from '@/components/EmployeeModal'
import { EmployeePrintModal } from '@/components/EmployeePrintModal'

export default function EmployeesPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { toast } = useToast()

  const [employees, setEmployees] = useState<EmployeeListItem[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get('q') || '')
  const [situacaoFilter, setSituacaoFilter] = useState<
    'todos' | SituacaoEmployee | 'sem_complemento'
  >('todos')
  const [sortField, setSortField] = useState('nome')

  // Debounce para a busca instantânea (300ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)

    return () => clearTimeout(timer)
  }, [search])

  // Modais
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedToEdit, setSelectedToEdit] = useState<EmployeeListItem | null>(null)

  // Modal de Impressão (Ficha individual ou Relatório geral de todos)
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [printMode, setPrintMode] = useState<'single' | 'all'>('all')
  const [printEmployeeTarget, setPrintEmployeeTarget] = useState<EmployeeListItem | null>(null)
  const [allPrintEmployees, setAllPrintEmployees] = useState<EmployeeListItem[]>([])
  const [loadingPrintAll, setLoadingPrintAll] = useState(false)

  // Diálogo de exclusão com opção de reverter vínculo
  const [deleteTarget, setDeleteTarget] = useState<EmployeeListItem | null>(null)
  const [reverterVinculo, setReverterVinculo] = useState(true)
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchEmployeesList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getEmployees({
        page,
        perPage,
        search: debouncedSearch,
        situacao: situacaoFilter,
        sort: sortField,
      })

      setEmployees(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao carregar funcionários',
        description: 'Não foi possível buscar a lista de funcionários.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, debouncedSearch, situacaoFilter, sortField, toast])

  useEffect(() => {
    fetchEmployeesList()
  }, [fetchEmployeesList])

  // Realtime hook para sincronizar se membros ou funcionários forem alterados
  useRealtime('members', () => {
    fetchEmployeesList()
  })

  useRealtime('employees', () => {
    fetchEmployeesList()
  })

  const handleDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await removeEmployeeRole(deleteTarget.memberId, {
        employeeId: deleteTarget.employeeId,
        cpf: deleteTarget.cpf,
        reverterVinculo,
      })
      toast({
        title: 'Registro atualizado',
        description: reverterVinculo
          ? 'O vínculo do associado foi revertido para "associado" e removido do Quadro de Funcionários.'
          : 'O registro complementar foi removido.',
      })
      setDeleteTarget(null)
      fetchEmployeesList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao remover',
        description: err instanceof Error ? err.message : 'Falha ao remover funcionário.',
        variant: 'destructive',
      })
    } finally {
      setIsDeleting(false)
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setDebouncedSearch(search)
    setPage(1)
  }

  const handleClearSearch = () => {
    setSearch('')
    setDebouncedSearch('')
    setPage(1)
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  // Abertura de impressão individual da Ficha do Funcionário
  const handlePrintSingle = (emp: EmployeeListItem) => {
    setPrintMode('single')
    setPrintEmployeeTarget(emp)
    setPrintModalOpen(true)
  }

  // Abertura de impressão do relatório de Todos os Funcionários (conforme filtros atuais)
  const handlePrintAll = async () => {
    setLoadingPrintAll(true)
    try {
      // Busca todos os funcionários filtrados (sem o limite da página atual)
      const res = await getEmployees({
        page: 1,
        perPage: 9999,
        search: debouncedSearch,
        situacao: situacaoFilter,
        sort: sortField,
      })
      setAllPrintEmployees(res.items)
      setPrintMode('all')
      setPrintEmployeeTarget(null)
      setPrintModalOpen(true)
    } catch (err: unknown) {
      console.error('Erro ao buscar todos os funcionários para impressão:', err)
      toast({
        title: 'Erro ao preparar impressão',
        description: 'Não foi possível carregar o relatório de funcionários.',
        variant: 'destructive',
      })
    } finally {
      setLoadingPrintAll(false)
    }
  }

  // Contagem de estatísticas
  const ativosCount = employees.filter((e) =>
    e.hasEmployeeRecord ? e.situacao === 'ativo' : true,
  ).length
  const semComplementoCount = employees.filter((e) => !e.hasEmployeeRecord).length

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—'
    try {
      return new Date(dateStr).toLocaleDateString('pt-BR')
    } catch {
      return dateStr
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Briefcase className="h-7 w-7 text-[#2E9E6B]" />
            Quadro de Funcionários
          </h2>
          <p className="text-sm text-slate-500">
            Funcionários ativos da entidade derivados da tabela de Associados (vínculo "funcionario"
            com isenção automática de mensalidade). Cargo, salário e matrícula podem ser editados e
            complementados a qualquer momento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handlePrintAll}
            disabled={loadingPrintAll || loading}
            className="border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 gap-2 h-10 shadow-xs font-medium"
            title="Imprimir relatório completo de todos os funcionários com os filtros aplicados"
          >
            {loadingPrintAll ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
            ) : (
              <Printer className="h-4 w-4 text-[#0F3A4D]" />
            )}
            Imprimir Todos
          </Button>

          <Button
            onClick={() => {
              setSelectedToEdit(null)
              setModalOpen(true)
            }}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
          >
            <UserPlus className="h-4 w-4" />
            Adicionar / Vincular Funcionário
          </Button>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Busca por nome, CPF ou matrícula */}
          <div className="sm:col-span-6">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input
                placeholder="Buscar por nome, CPF, matrícula ou cargo..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 pr-8 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
              {search && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200/60 transition-colors"
                  title="Limpar pesquisa"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>

          {/* Filtro Situação */}
          <div className="sm:col-span-3">
            <Select
              value={situacaoFilter}
              onValueChange={(val: 'todos' | SituacaoEmployee | 'sem_complemento') => {
                setSituacaoFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Situação" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas as Situações</SelectItem>
                <SelectItem value="ativo">Ativos ({ativosCount})</SelectItem>
                <SelectItem value="inativo">Inativos</SelectItem>
                <SelectItem value="sem_complemento">
                  Sem Complemento ({semComplementoCount})
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Itens por página */}
          <div className="sm:col-span-3">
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

      {/* Tabela de Funcionários */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Mobile View: Cards */}
        <div className="block md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-500">Carregando funcionários...</div>
          ) : employees.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Nenhum funcionário encontrado com os filtros atuais.
            </div>
          ) : (
            employees.map((emp) => {
              const enderecoCompleto = emp.endereco
                ? `${emp.endereco}${emp.numero ? `, ${emp.numero}` : ''}${emp.compl ? ` - ${emp.compl}` : ''}${emp.bairro ? ` - ${emp.bairro}` : ''}${emp.cidade ? ` - ${emp.cidade}/${emp.estado || ''}` : ''}`
                : 'Endereço não informado'

              return (
                <div
                  key={emp.id}
                  onClick={() => navigate(`/associados/${emp.memberId}`)}
                  className="p-4 space-y-3 hover:bg-teal-50/40 active:bg-teal-50/70 cursor-pointer transition-colors duration-150"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate(`/associados/${emp.memberId}`)
                    }
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        {emp.situacao === 'ativo' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100">
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Ativo
                          </Badge>
                        ) : (
                          <Badge className="bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-100">
                            <XCircle className="h-3 w-3 mr-1" /> Inativo
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="text-emerald-700 bg-emerald-50/60 border-emerald-200"
                        >
                          Isento
                        </Badge>
                        {emp.matricula && (
                          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            Matr: {emp.matricula}
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-[#1A2B3C] text-base mt-1.5">{emp.nome}</h4>
                      <p className="text-xs text-slate-500 font-mono">CPF: {formatCpf(emp.cpf)}</p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50/80 p-2.5 rounded-lg border border-slate-100">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-200/60">
                      <span className="font-semibold text-slate-700">
                        {emp.cargo || (
                          <span className="text-slate-400 italic">Cargo a definir</span>
                        )}
                      </span>
                      <span className="font-bold text-emerald-700">
                        {formatSalario(emp.salario)}
                      </span>
                    </div>

                    <div className="flex items-start gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="text-slate-700">{enderecoCompleto}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>
                        Forma Pgto:{' '}
                        <strong>{getFormaDescontoLabel(emp.formadesconto, true)}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>
                        Admissão: <strong>{formatDate(emp.data_admissao)}</strong>
                      </span>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 flex-wrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handlePrintSingle(emp)}
                      className="h-8 text-xs gap-1 text-[#0F3A4D] border-slate-200 hover:bg-slate-50"
                      title="Imprimir Ficha Individual do Funcionário"
                    >
                      <Printer className="h-3.5 w-3.5 text-emerald-700" /> Imprimir Ficha
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/associados/${emp.memberId}`)}
                      className="h-8 text-xs gap-1 border-teal-200 text-teal-800 hover:bg-teal-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> Ver Associado
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedToEdit(emp)
                        setModalOpen(true)
                      }}
                      className="h-8 text-xs text-slate-600 hover:bg-slate-100"
                    >
                      <Edit2 className="h-3.5 w-3.5" /> Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDeleteTarget(emp)
                        setReverterVinculo(true)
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
                  onClick={() => toggleSort('matricula')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Matrícula <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">CPF</th>
                <th
                  onClick={() => toggleSort('nome')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Nome do Associado (Funcionário) <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-4 py-3 min-w-[200px]">Endereço</th>
                <th className="px-3 py-3 whitespace-nowrap">Forma de Pgto</th>
                <th className="px-3 py-3 whitespace-nowrap text-center">Isenção</th>
                <th
                  onClick={() => toggleSort('cargo')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Cargo <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('salario')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Salário <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('data_admissao')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Admissão <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('situacao')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap text-center"
                >
                  <div className="flex items-center justify-center gap-1">
                    Situação <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Carregando quadro de funcionários...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Nenhum funcionário encontrado.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const enderecoCompleto = emp.endereco
                    ? `${emp.endereco}${emp.numero ? `, ${emp.numero}` : ''}${emp.compl ? ` - ${emp.compl}` : ''}${emp.bairro ? ` - ${emp.bairro}` : ''}${emp.cidade ? ` - ${emp.cidade}/${emp.estado || ''}` : ''}`
                    : '—'

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => navigate(`/associados/${emp.memberId}`)}
                      className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150 group"
                    >
                      {/* MATRÍCULA */}
                      <td className="px-3 py-3 whitespace-nowrap font-mono text-slate-700">
                        {emp.matricula ? (
                          <span className="font-semibold">{emp.matricula}</span>
                        ) : (
                          <span className="text-slate-400 italic">—</span>
                        )}
                      </td>

                      {/* CPF */}
                      <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {formatCpf(emp.cpf)}
                      </td>

                      {/* NOME DO ASSOCIADO */}
                      <td className="px-4 py-3">
                        <div>
                          <span
                            className="font-bold text-[#0F3A4D] group-hover:underline flex items-center gap-1 text-left"
                            title="Abrir detalhes da ficha do associado"
                          >
                            <span className="truncate max-w-[220px] inline-block">{emp.nome}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[#2E9E6B]" />
                          </span>
                          <div className="flex items-center gap-1 text-[11px] text-slate-400">
                            <span className="inline-flex items-center text-emerald-600 font-medium">
                              &bull; Categoria 10 FUNC CAMPEC
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* ENDEREÇO */}
                      <td className="px-4 py-3 text-slate-600 max-w-[220px]">
                        <span className="line-clamp-2" title={enderecoCompleto}>
                          {enderecoCompleto}
                        </span>
                        {emp.cep && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            CEP: {emp.cep}
                          </span>
                        )}
                      </td>

                      {/* FORMA DE PGTO */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800 border border-slate-200">
                          <CreditCard className="h-3 w-3 mr-1 text-slate-500" />
                          {getFormaDescontoLabel(emp.formadesconto, true)}
                        </span>
                      </td>

                      {/* ISENÇÃO */}
                      <td className="px-3 py-3 whitespace-nowrap text-center">
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-[#E6F7EF] text-[#2E9E6B] border border-[#2E9E6B]/30">
                          ● Isento
                        </span>
                      </td>

                      {/* CARGO */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {emp.cargo ? (
                          <span className="font-semibold text-slate-800">{emp.cargo}</span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedToEdit(emp)
                              setModalOpen(true)
                            }}
                            className="text-slate-400 hover:text-[#0F3A4D] hover:underline italic flex items-center gap-1"
                            title="Clique para preencher o cargo"
                          >
                            <span>— (editar)</span>
                          </button>
                        )}
                      </td>

                      {/* SALÁRIO */}
                      <td className="px-3 py-3 whitespace-nowrap font-mono">
                        {emp.salario !== undefined && emp.salario !== null ? (
                          <span className="font-bold text-emerald-700">
                            {formatSalario(emp.salario)}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedToEdit(emp)
                              setModalOpen(true)
                            }}
                            className="text-slate-400 hover:text-[#0F3A4D] hover:underline italic flex items-center gap-1"
                            title="Clique para preencher o salário"
                          >
                            <span>— (editar)</span>
                          </button>
                        )}
                      </td>

                      {/* DATA ADMISSÃO */}
                      <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                        {formatDate(emp.data_admissao)}
                      </td>

                      {/* SITUAÇÃO */}
                      <td className="px-3 py-3 whitespace-nowrap text-center">
                        {emp.situacao === 'ativo' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 text-[11px]">
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Ativo
                          </Badge>
                        ) : (
                          <Badge className="bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-100 text-[11px]">
                            <XCircle className="h-3 w-3 mr-1" /> Inativo
                          </Badge>
                        )}
                      </td>

                      {/* AÇÕES */}
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Imprimir Ficha Individual do Funcionário"
                            onClick={() => handlePrintSingle(emp)}
                            className="h-8 w-8 text-[#0F3A4D] hover:bg-teal-50 hover:text-emerald-700"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Ver Cadastro Completo do Associado"
                            onClick={() => navigate(`/associados/${emp.memberId}`)}
                            className="h-8 w-8 text-teal-700 hover:bg-teal-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Editar Cargo, Salário e Dados Funcionais"
                            onClick={() => {
                              setSelectedToEdit(emp)
                              setModalOpen(true)
                            }}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Remover do Quadro de Funcionários"
                            onClick={() => {
                              setDeleteTarget(emp)
                              setReverterVinculo(true)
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
            Mostrando <strong>{employees.length}</strong> de <strong>{totalItems}</strong>{' '}
            funcionários isentos da tabela de Associados (Página {page} de {totalPages || 1}) &bull;{' '}
            <span className="text-emerald-700 font-semibold">{ativosCount} em atividade</span>
            {semComplementoCount > 0 && (
              <span className="text-slate-400">
                {' '}
                &bull; {semComplementoCount} com cargo/salário a preencher
              </span>
            )}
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

      {/* Modal Cadastro/Edição de Funcionário */}
      <EmployeeModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        itemToEdit={selectedToEdit}
        onSuccess={fetchEmployeesList}
      />

      {/* Modal de Impressão (Ficha individual ou Relatório geral) */}
      <EmployeePrintModal
        open={printModalOpen}
        onOpenChange={setPrintModalOpen}
        mode={printMode}
        employee={printEmployeeTarget}
        employeesList={allPrintEmployees}
        filterInfo={{
          search: debouncedSearch,
          situacaoLabel:
            situacaoFilter === 'todos'
              ? 'Todas as Situações'
              : situacaoFilter === 'ativo'
                ? 'Apenas Ativos'
                : situacaoFilter === 'inativo'
                  ? 'Apenas Inativos'
                  : 'Sem Complemento',
        }}
      />

      {/* Confirmação de Exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-red-600" />
              Remover do Quadro de Funcionários
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs text-slate-600">
              <p>
                Tem certeza que deseja desvincular{' '}
                <strong className="text-slate-800">
                  {deleteTarget?.nome || formatCpf(deleteTarget?.cpf || '')}
                </strong>
                {deleteTarget?.cargo ? ` (cargo: ${deleteTarget.cargo})` : ''} do Quadro de
                Funcionários?
              </p>

              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 mt-3 space-y-2">
                <div className="flex items-start space-x-2.5">
                  <Checkbox
                    id="reverterVinculoEmp"
                    checked={reverterVinculo}
                    onCheckedChange={(checked) => setReverterVinculo(Boolean(checked))}
                    className="mt-0.5 data-[state=checked]:bg-[#0F3A4D]"
                  />
                  <div className="space-y-0.5">
                    <label
                      htmlFor="reverterVinculoEmp"
                      className="text-xs font-semibold text-amber-900 cursor-pointer block"
                    >
                      Reverter vínculo do associado de "Funcionário" para "Associado"
                    </label>
                    <p className="text-[11px] text-amber-800">
                      Reverte o cadastro do associado para o vínculo comum (deixando de ser isento
                      por função). O registro complementar de cargo e salário em employees também
                      será excluído.
                    </p>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isDeleting}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Removendo...' : 'Sim, Remover Funcionário'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

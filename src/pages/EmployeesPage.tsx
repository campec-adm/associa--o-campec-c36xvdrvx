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
import { Employee, SituacaoEmployee } from '@/types/association'
import { getEmployees, deleteEmployee, formatSalario, formatCpf } from '@/services/employees'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { EmployeeModal } from '@/components/EmployeeModal'

export default function EmployeesPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { toast } = useToast()

  const [employees, setEmployees] = useState<Employee[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [situacaoFilter, setSituacaoFilter] = useState<'todos' | SituacaoEmployee>('todos')
  const [sortField, setSortField] = useState('-created')

  // Modais
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedToEdit, setSelectedToEdit] = useState<Employee | null>(null)

  // Diálogo de exclusão com opção de reverter vínculo
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null)
  const [reverterVinculo, setReverterVinculo] = useState(true)
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchEmployeesList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getEmployees({
        page,
        perPage,
        search,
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
  }, [page, perPage, search, situacaoFilter, sortField, toast])

  useEffect(() => {
    fetchEmployeesList()
  }, [fetchEmployeesList])

  // Realtime hook para sincronizar se funcionários forem cadastrados/alterados
  useRealtime('employees', () => {
    fetchEmployeesList()
  })

  const handleDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await deleteEmployee(deleteTarget.id, {
        reverterVinculoAssociado: reverterVinculo,
        cpf: deleteTarget.member_cpf,
      })
      toast({
        title: 'Funcionário removido',
        description: reverterVinculo
          ? 'O funcionário foi removido e o vínculo do associado revertido para "associado".'
          : 'O registro de funcionário foi removido com sucesso.',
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
    setPage(1)
    fetchEmployeesList()
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  // Contagem de ativos no resultado
  const ativosCount = employees.filter((e) => e.situacao === 'ativo').length

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-'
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
            Controle de funcionários da entidade vinculados pelo CPF ao cadastro de Associados
            (isenção automática de mensalidade).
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
            Cadastrar Funcionário
          </Button>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Busca por nome, CPF ou matrícula */}
          <div className="sm:col-span-6">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Buscar por nome, CPF, matrícula ou cargo..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
            </form>
          </div>

          {/* Filtro Situação */}
          <div className="sm:col-span-3">
            <Select
              value={situacaoFilter}
              onValueChange={(val: 'todos' | SituacaoEmployee) => {
                setSituacaoFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Situação" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas Situações</SelectItem>
                <SelectItem value="ativo">Ativo</SelectItem>
                <SelectItem value="inativo">Inativo</SelectItem>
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
              Nenhum funcionário cadastrado com os filtros atuais.
            </div>
          ) : (
            employees.map((emp) => {
              const assoc = emp.associado
              const enderecoCompleto = assoc?.endereco
                ? `${assoc.endereco}${assoc.numero ? `, ${assoc.numero}` : ''}${assoc.bairro ? ` - ${assoc.bairro}` : ''}${assoc.cidade ? ` - ${assoc.cidade}/${assoc.estado || ''}` : ''}`
                : 'Endereço não informado'

              return (
                <div key={emp.id} className="p-4 space-y-3 hover:bg-slate-50">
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
                        {emp.matricula && (
                          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            Matr: {emp.matricula}
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-[#1A2B3C] text-base mt-1.5">
                        {assoc?.nome || 'Associado não localizado'}
                      </h4>
                      <p className="text-xs text-slate-500 font-mono">
                        CPF: {formatCpf(emp.member_cpf)}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50/80 p-2.5 rounded-lg border border-slate-100">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-200/60">
                      <span className="font-semibold text-slate-700">
                        {emp.cargo || 'Cargo a definir'}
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
                        <strong>{getFormaDescontoLabel(assoc?.formadesconto, true)}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>
                        Admissão: <strong>{formatDate(emp.data_admissao)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    {assoc && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/associados/${assoc.id}`)}
                        className="h-8 text-xs gap-1"
                      >
                        <Eye className="h-3.5 w-3.5" /> Ver Associado
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedToEdit(emp)
                        setModalOpen(true)
                      }}
                      className="h-8 text-xs text-slate-600"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDeleteTarget(emp)
                        setReverterVinculo(emp.associado?.vinculo === 'funcionario')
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
                <th className="px-4 py-3 whitespace-nowrap">Nome do Associado</th>
                <th className="px-4 py-3 min-w-[200px]">Endereço</th>
                <th className="px-3 py-3 whitespace-nowrap">Forma de Pgto</th>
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
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Carregando quadro de funcionários...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Nenhum funcionário cadastrado.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const assoc = emp.associado
                  const enderecoCompleto = assoc?.endereco
                    ? `${assoc.endereco}${assoc.numero ? `, ${assoc.numero}` : ''}${assoc.compl ? ` - ${assoc.compl}` : ''}${assoc.bairro ? ` - ${assoc.bairro}` : ''}${assoc.cidade ? ` - ${assoc.cidade}/${assoc.estado || ''}` : ''}`
                    : '-'

                  return (
                    <tr
                      key={emp.id}
                      className="hover:bg-slate-50/80 transition-colors duration-150"
                    >
                      {/* MATRÍCULA */}
                      <td className="px-3 py-3 whitespace-nowrap font-mono text-slate-700">
                        {emp.matricula ? (
                          <span className="font-semibold">{emp.matricula}</span>
                        ) : (
                          <span className="text-slate-400 italic">Não inf.</span>
                        )}
                      </td>

                      {/* CPF */}
                      <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {formatCpf(emp.member_cpf)}
                      </td>

                      {/* NOME DO ASSOCIADO */}
                      <td className="px-4 py-3">
                        {assoc ? (
                          <div>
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
                              {assoc.vinculo === 'funcionario' && (
                                <span className="inline-flex items-center text-emerald-600 font-medium">
                                  &bull; Vínculo Funcionário (Isento)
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
                      <td className="px-4 py-3 text-slate-600 max-w-[220px]">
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

                      {/* CARGO */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {emp.cargo ? (
                          <span className="font-semibold text-slate-800">{emp.cargo}</span>
                        ) : (
                          <span className="text-slate-400 italic">A definir</span>
                        )}
                      </td>

                      {/* SALÁRIO */}
                      <td className="px-3 py-3 whitespace-nowrap font-mono">
                        {emp.salario !== undefined && emp.salario !== null ? (
                          <span className="font-bold text-emerald-700">
                            {formatSalario(emp.salario)}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">A definir</span>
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
                      <td className="px-3 py-3 text-right whitespace-nowrap">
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
                            title="Editar Dados do Funcionário"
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
                            title="Remover Funcionário"
                            onClick={() => {
                              setDeleteTarget(emp)
                              setReverterVinculo(emp.associado?.vinculo === 'funcionario')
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
            funcionários (Página {page} de {totalPages || 1}) &bull;{' '}
            <span className="text-emerald-700 font-semibold">{ativosCount} ativos</span>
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
        employeeToEdit={selectedToEdit}
        onSuccess={fetchEmployeesList}
      />

      {/* Confirmação de Exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D] flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-red-600" />
              Remover Registro de Funcionário
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs text-slate-600">
              <p>
                Tem certeza que deseja remover o cadastro funcional de{' '}
                <strong className="text-slate-800">
                  {deleteTarget?.associado?.nome || formatCpf(deleteTarget?.member_cpf || '')}
                </strong>
                {deleteTarget?.cargo ? ` (cargo: ${deleteTarget.cargo})` : ''}?
              </p>

              {deleteTarget?.associado?.vinculo === 'funcionario' && (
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
                        Se desmarcado, o associado continuará com o vínculo "funcionario" e as
                        regras de isenção no sistema.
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
              {isDeleting ? 'Removendo...' : 'Sim, Remover Funcionário'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

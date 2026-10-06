import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Users2,
  FileSpreadsheet,
  Search,
  Eye,
  Trash2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Phone,
  Mail,
  Info,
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
import { useRealtime } from '@/hooks/use-realtime'
import { Dependent } from '@/types/association'
import { getDependents, deleteDependent, formatCpf } from '@/services/dependents'
import {
  SITUACOES_DEPENDENTE,
  GRAUS_PARENTESCO,
  getSituacaoLabel,
  getSituacaoBadgeClass,
  getGrauParentescoLabel,
} from '@/lib/constants/dependents'
import { DependentDetailModal } from '@/components/DependentDetailModal'
import { CsvImportModal } from '@/components/CsvImportModal'

export default function DependentsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { toast } = useToast()

  const [dependents, setDependents] = useState<Dependent[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [situacao, setSituacao] = useState('todas')
  const [grauParentesco, setGrauParentesco] = useState('todos')
  const [sortField, setSortField] = useState('nome')

  // Modais
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [selectedDependent, setSelectedDependent] = useState<Dependent | null>(null)
  const [csvModalOpen, setCsvModalOpen] = useState(false)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)

  const fetchDependentsList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getDependents({
        page,
        perPage,
        search,
        situacao,
        grauParentesco,
        sort: sortField,
      })
      setDependents(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao carregar dependentes',
        description: 'Não foi possível buscar a lista de dependentes/beneficiários.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, situacao, grauParentesco, sortField, toast])

  useEffect(() => {
    fetchDependentsList()
  }, [fetchDependentsList])

  // Realtime hook para sincronizar se novos dependentes forem importados ou cadastrados
  useRealtime('dependents', () => {
    fetchDependentsList()
  })

  const handleDelete = async () => {
    if (!deleteConfirmId) return
    try {
      await deleteDependent(deleteConfirmId)
      toast({ title: 'Sucesso', description: 'Registro de dependente excluído com sucesso.' })
      setDeleteConfirmId(null)
      fetchDependentsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir',
        description: err instanceof Error ? err.message : 'Falha ao remover registro.',
        variant: 'destructive',
      })
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchDependentsList()
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Users2 className="h-7 w-7 text-[#2E9E6B]" />
            Dependentes & Beneficiários
          </h2>
          <p className="text-sm text-slate-500">
            Controle de dependentes e beneficiários vinculados aos associados titulares da
            SACCAMPEC.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => setCsvModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#2E9E6B]" />
            Importar CSV
          </Button>

          <Button
            onClick={() => navigate('/adesao')}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
            title="Inclusão e alteração de dependentes exclusivamente via formulário de adesão/atualização"
          >
            <ExternalLink className="h-4 w-4" />
            Formulário de Adesão / Atualização
          </Button>
        </div>
      </div>

      {/* Banner Orientador: dependente gera direitos */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-teal-100 p-2 text-teal-800 shrink-0 mt-0.5">
            <Info className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-teal-950">
              Alterações exclusivamente via formulário de adesão/atualização
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Como dependentes geram direitos e reflexos estatutários, qualquer inclusão ou
              alteração de dados deve ser realizada pelo formulário oficial de
              adesão/recadastramento (/adesao), nunca por edição direta nesta tela.
            </p>
          </div>
        </div>

        <Button
          onClick={() => navigate('/adesao')}
          variant="outline"
          size="sm"
          className="border-teal-300 text-teal-900 hover:bg-teal-100/60 font-semibold text-xs shrink-0 self-start sm:self-auto gap-1.5"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Acessar Formulário &rarr;
        </Button>
      </div>

      {/* Filtros e Busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Busca por nome ou CPF */}
          <div className="sm:col-span-5">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Buscar por nome, CPF (titular/dep) ou e-mail..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
            </form>
          </div>

          {/* Filtro Situação (D/B/C) */}
          <div className="sm:col-span-3">
            <Select
              value={situacao}
              onValueChange={(val) => {
                setSituacao(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Situação" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as Situações</SelectItem>
                {SITUACOES_DEPENDENTE.map((s) => (
                  <SelectItem key={s.codigo} value={s.codigo}>
                    {s.codigo} - {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Filtro Parentesco (F/P/M/O/T/E) */}
          <div className="sm:col-span-2">
            <Select
              value={grauParentesco}
              onValueChange={(val) => {
                setGrauParentesco(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Parentesco" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos Parentescos</SelectItem>
                {GRAUS_PARENTESCO.map((g) => (
                  <SelectItem key={g.codigo} value={g.codigo}>
                    {g.codigo} - {g.label}
                  </SelectItem>
                ))}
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

      {/* Tabela de Dependentes */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Mobile View: Cards */}
        <div className="block md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-500">Carregando dependentes...</div>
          ) : dependents.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Nenhum dependente ou beneficiário encontrado.
            </div>
          ) : (
            dependents.map((dep) => (
              <div
                key={dep.id}
                onClick={() => {
                  setSelectedDependent(dep)
                  setDetailModalOpen(true)
                }}
                className="p-4 space-y-2 hover:bg-teal-50/40 active:bg-teal-50/70 cursor-pointer transition-colors duration-150"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedDependent(dep)
                    setDetailModalOpen(true)
                  }
                }}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-bold text-[#1A2B3C] text-sm">{dep.nome}</h4>
                    <p className="text-xs text-slate-500">
                      CPF Dep:{' '}
                      <span className="font-mono">{formatCpf(dep.cpf_dep) || 'Não informado'}</span>
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${getSituacaoBadgeClass(dep.situacao)}`}
                  >
                    {getSituacaoLabel(dep.situacao)}
                  </span>
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  <div>
                    Parentesco: <strong>{getGrauParentescoLabel(dep.grau_parentesco)}</strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded border border-slate-100">
                    <span className="text-slate-500 block">Associado Titular Vinculado:</span>
                    {dep.titular ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate(`/associados/${dep.titular?.id}`)
                        }}
                        className="text-left font-semibold text-[#0F3A4D] hover:underline flex items-center gap-1"
                      >
                        {dep.titular.nome}
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    ) : (
                      <span className="font-mono text-slate-700">
                        CPF: {formatCpf(dep.cpf_titular)}
                      </span>
                    )}
                  </div>
                  {(dep.telefone || dep.email) && (
                    <div className="text-slate-500 text-[11px] pt-1">
                      {dep.telefone && <span>Tel: {dep.telefone} </span>}
                      {dep.email && <span>&bull; {dep.email}</span>}
                    </div>
                  )}
                </div>

                <div
                  className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedDependent(dep)
                      setDetailModalOpen(true)
                    }}
                    className="h-8 text-xs gap-1 border-teal-200 text-teal-800 hover:bg-teal-50"
                  >
                    <Eye className="h-3.5 w-3.5" /> Detalhes
                  </Button>
                  {dep.titular && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/associados/${dep.titular?.id}`)}
                      className="h-8 text-xs gap-1 text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Ver Titular
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Alterações exclusivamente pelo formulário de adesão"
                    onClick={() => {
                      const cleanCpf = dep.cpf_titular ? dep.cpf_titular.replace(/\D/g, '') : ''
                      navigate(`/adesao?cpf=${cleanCpf}`)
                    }}
                    className="h-8 text-xs text-teal-800 hover:bg-teal-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Excluir"
                    onClick={() => setDeleteConfirmId(dep.id)}
                    className="h-8 text-xs text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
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
                <th className="px-3 py-3 whitespace-nowrap">CPF Dependente</th>
                <th className="px-3 py-3 whitespace-nowrap">Titular Vinculado (CPF)</th>
                <th className="px-3 py-3 whitespace-nowrap">Parentesco</th>
                <th className="px-3 py-3 whitespace-nowrap">Situação</th>
                <th className="px-3 py-3 whitespace-nowrap">Telefone</th>
                <th className="px-3 py-3 whitespace-nowrap">E-mail</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Carregando registros...
                  </td>
                </tr>
              ) : dependents.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Nenhum dependente ou beneficiário cadastrado.
                  </td>
                </tr>
              ) : (
                dependents.map((dep) => (
                  <tr
                    key={dep.id}
                    onClick={() => {
                      setSelectedDependent(dep)
                      setDetailModalOpen(true)
                    }}
                    className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150 group"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1A2B3C]">{dep.nome}</div>
                    </td>
                    <td className="px-3 py-3 font-mono text-slate-600">
                      {formatCpf(dep.cpf_dep) || '-'}
                    </td>
                    <td className="px-3 py-3">
                      {dep.titular ? (
                        <div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/associados/${dep.titular?.id}`)
                            }}
                            className="font-medium text-[#0F3A4D] hover:underline flex items-center gap-1 text-left"
                            title="Abrir cadastro do associado titular"
                          >
                            <span className="truncate max-w-[170px] inline-block">
                              {dep.titular.nome}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[#2E9E6B]" />
                          </button>
                          <div className="font-mono text-[11px] text-slate-400">
                            {formatCpf(dep.cpf_titular)}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span className="font-mono text-slate-700">
                            {formatCpf(dep.cpf_titular)}
                          </span>
                          <span className="text-[10px] text-amber-600 block">
                            (Associado não localizado)
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-700 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800 border border-slate-200">
                        {getGrauParentescoLabel(dep.grau_parentesco)}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${getSituacaoBadgeClass(dep.situacao)}`}
                      >
                        {getSituacaoLabel(dep.situacao)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      {dep.telefone ? (
                        <span className="flex items-center gap-1 font-mono">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {dep.telefone}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 max-w-[150px] truncate">
                      {dep.email ? (
                        <span className="flex items-center gap-1 truncate" title={dep.email}>
                          <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                          <span className="truncate">{dep.email}</span>
                        </span>
                      ) : (
                        '-'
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
                          title="Visualizar Ficha do Dependente"
                          onClick={() => {
                            setSelectedDependent(dep)
                            setDetailModalOpen(true)
                          }}
                          className="h-8 w-8 text-teal-700 hover:bg-teal-50"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Alterações exclusivamente pelo formulário de adesão"
                          onClick={() => {
                            const cleanCpf = dep.cpf_titular
                              ? dep.cpf_titular.replace(/\D/g, '')
                              : ''
                            navigate(`/adesao?cpf=${cleanCpf}`)
                          }}
                          className="h-8 w-8 text-teal-800 hover:bg-teal-50"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Excluir"
                          onClick={() => setDeleteConfirmId(dep.id)}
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

        {/* Paginação */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Mostrando <strong>{dependents.length}</strong> de <strong>{totalItems}</strong>{' '}
            registros (Página {page} de {totalPages || 1})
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

      {/* Modal Detalhes/Visualização (somente consulta, sem edição direta) */}
      <DependentDetailModal
        open={detailModalOpen}
        onOpenChange={setDetailModalOpen}
        dependent={selectedDependent}
      />

      {/* Modal Importar CSV */}
      <CsvImportModal
        open={csvModalOpen}
        onOpenChange={setCsvModalOpen}
        defaultTarget="dependents"
        onSuccess={fetchDependentsList}
      />

      {/* Confirmação de Exclusão */}
      <AlertDialog
        open={!!deleteConfirmId}
        onOpenChange={(open) => !open && setDeleteConfirmId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D]">Confirmar Exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover este dependente/beneficiário do sistema? Esta ação não
              pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Sim, Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

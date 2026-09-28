import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  UserX,
  Plus,
  Search,
  Edit2,
  Trash2,
  AlertTriangle,
  RotateCcw,
  Users,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Info,
  CheckCircle2,
  Hash,
  FileText,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog'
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
import { useToast } from '@/hooks/use-toast'
import {
  getAllExclusionReasons,
  createExclusionReason,
  updateExclusionReason,
  deleteExclusionReason,
  countMembersByExclusionReason,
  getExclusionReasonsUsageCounts,
  checkDuplicateCode,
} from '@/services/exclusionReasons'
import { ExclusionReason } from '@/types/association'

type SortField = 'codigo' | 'descricao' | 'controle' | 'usage'
type SortOrder = 'asc' | 'desc'

export default function ExclusionReasonsPage() {
  const { toast } = useToast()

  const [reasons, setReasons] = useState<ExclusionReason[]>([])
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  // Ordenação
  const [sortField, setSortField] = useState<SortField>('codigo')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')

  // Modal de Criar / Editar
  const [formOpen, setFormOpen] = useState(false)
  const [editingReason, setEditingReason] = useState<ExclusionReason | null>(null)
  const [formData, setFormData] = useState<{
    codigo: string
    descricao: string
    controle: string
  }>({
    codigo: '',
    descricao: '',
    controle: '',
  })
  const [saving, setSaving] = useState(false)

  // Modal de Exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [reasonToDelete, setReasonToDelete] = useState<ExclusionReason | null>(null)
  const [reasonToDeleteUsage, setReasonToDeleteUsage] = useState<number>(0)
  const [deleting, setDeleting] = useState(false)

  const fetchReasonsList = useCallback(async () => {
    try {
      setLoading(true)
      const data = await getAllExclusionReasons()
      setReasons(data)

      // Carrega a contagem de uso para cada motivo em paralelo
      const counts = await getExclusionReasonsUsageCounts(data)
      setUsageCounts(counts)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar dados',
        description: 'Não foi possível carregar os motivos de exclusão.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchReasonsList()
  }, [fetchReasonsList])

  // Filtragem e ordenação
  const filteredAndSortedReasons = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = reasons.filter((r) => {
      if (!q) return true
      const cod = (r.codigo || '').toLowerCase()
      const desc = (r.descricao || '').toLowerCase()
      const ctrl = String(r.controle ?? '').toLowerCase()
      return cod.includes(q) || desc.includes(q) || ctrl.includes(q)
    })

    return filtered.sort((a, b) => {
      let comparison = 0
      if (sortField === 'codigo') {
        comparison = a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
      } else if (sortField === 'descricao') {
        comparison = a.descricao.localeCompare(b.descricao, 'pt-BR')
      } else if (sortField === 'controle') {
        const valA = a.controle ?? -1
        const valB = b.controle ?? -1
        comparison = valA - valB
      } else if (sortField === 'usage') {
        const countA = usageCounts[a.id] ?? 0
        const countB = usageCounts[b.id] ?? 0
        comparison = countA - countB
      }
      return sortOrder === 'asc' ? comparison : -comparison
    })
  }, [reasons, search, sortField, sortOrder, usageCounts])

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="ml-1 h-3.5 w-3.5 text-slate-400" />
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="ml-1 h-3.5 w-3.5 text-[#0F3A4D]" />
    ) : (
      <ArrowDown className="ml-1 h-3.5 w-3.5 text-[#0F3A4D]" />
    )
  }

  const handleOpenCreate = () => {
    setEditingReason(null)
    setFormData({
      codigo: '',
      descricao: '',
      controle: '',
    })
    setFormOpen(true)
  }

  const handleOpenEdit = (reason: ExclusionReason) => {
    setEditingReason(reason)
    setFormData({
      codigo: reason.codigo,
      descricao: reason.descricao,
      controle:
        reason.controle !== undefined && reason.controle !== null ? String(reason.controle) : '',
    })
    setFormOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanCodigo = formData.codigo.trim().toUpperCase()
    const cleanDescricao = formData.descricao.trim().toUpperCase()

    if (!cleanCodigo) {
      toast({
        title: 'Código obrigatório',
        description: 'Por favor, informe o código do motivo de exclusão (ex: A1, 10, 88).',
        variant: 'destructive',
      })
      return
    }

    if (!cleanDescricao) {
      toast({
        title: 'Descrição obrigatória',
        description: 'Por favor, informe a descrição do motivo de exclusão.',
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      // Validação de unicidade do código
      const isDuplicate = await checkDuplicateCode(cleanCodigo, editingReason?.id)
      if (isDuplicate) {
        toast({
          title: 'Código duplicado',
          description: `O código "${cleanCodigo}" já está cadastrado em outro motivo de exclusão. Escolha um código único.`,
          variant: 'destructive',
        })
        setSaving(false)
        return
      }

      const payload = {
        codigo: cleanCodigo,
        descricao: cleanDescricao,
        controle: formData.controle ? Number(formData.controle) : undefined,
      }

      if (editingReason) {
        await updateExclusionReason(editingReason.id, payload)
        toast({
          title: 'Motivo atualizado',
          description: `O motivo "${cleanCodigo} - ${cleanDescricao}" foi atualizado com sucesso.`,
        })
      } else {
        await createExclusionReason(payload)
        toast({
          title: 'Motivo cadastrado',
          description: `Novo motivo "${cleanCodigo} - ${cleanDescricao}" cadastrado com sucesso.`,
        })
      }

      setFormOpen(false)
      fetchReasonsList()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleOpenDelete = async (reason: ExclusionReason) => {
    setReasonToDelete(reason)
    // Busca a contagem atualizada em tempo real antes de abrir confirmação
    const currentUsage = await countMembersByExclusionReason(reason)
    setReasonToDeleteUsage(currentUsage)
    setDeleteConfirmOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!reasonToDelete) return

    setDeleting(true)
    try {
      await deleteExclusionReason(reasonToDelete.id)
      toast({
        title: 'Motivo excluído',
        description: `O motivo "${reasonToDelete.codigo} - ${reasonToDelete.descricao}" foi removido do cadastro.`,
      })
      setDeleteConfirmOpen(false)
      setReasonToDelete(null)
      fetchReasonsList()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao excluir',
        description:
          err instanceof Error
            ? err.message
            : 'Não foi possível remover o motivo. Verifique se ele está vinculado.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const totalMembersExcluidosUsingReasons = useMemo(() => {
    return Object.values(usageCounts).reduce((acc, curr) => acc + curr, 0)
  }, [usageCounts])

  return (
    <div className="space-y-6">
      {/* Header com título, subtítulo e ação principal */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
            Módulo Retaguarda &bull; Cadastros Base
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2 mt-0.5">
            <UserX className="h-7 w-7 text-[#2E9E6B]" />
            Motivos de Exclusão
          </h2>
          <p className="text-sm text-slate-500">
            Tabela oficial de códigos e justificativas para desligamento ou inativação de
            associados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchReasonsList}
            disabled={loading}
            className="h-10 text-slate-600 gap-1.5"
            title="Recarregar lista"
          >
            <RotateCcw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <Button
            onClick={handleOpenCreate}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Novo Motivo
          </Button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-100">
            <Hash className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total de Motivos</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">{reasons.length}</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 border border-amber-100">
            <Users className="h-5 w-5 text-amber-600" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Associados Vinculados</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">
              {loading ? '...' : totalMembersExcluidosUsingReasons}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
            <CheckCircle2 className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Unicidade de Código</p>
            <p className="text-sm font-semibold text-emerald-800">Garantida no Sistema</p>
          </div>
        </div>
      </div>

      {/* Barra de Pesquisa e Filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="text"
            placeholder="Pesquisar por código (ex: A1, 0, 10), descrição ou controle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 pl-9 text-xs sm:text-sm bg-slate-50/70 border-slate-200 focus:bg-white"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
            >
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* Tabela de Motivos */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th
                  onClick={() => handleToggleSort('codigo')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors w-28"
                >
                  <div className="flex items-center">
                    <span>Código</span>
                    {renderSortIndicator('codigo')}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('descricao')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors"
                >
                  <div className="flex items-center">
                    <span>Descrição Oficial</span>
                    {renderSortIndicator('descricao')}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('controle')}
                  className="px-3 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors text-center w-24"
                >
                  <div className="flex items-center justify-center">
                    <span>Controle</span>
                    {renderSortIndicator('controle')}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('usage')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors text-center w-36"
                >
                  <div className="flex items-center justify-center">
                    <span>Uso (Membros)</span>
                    {renderSortIndicator('usage')}
                  </div>
                </th>
                <th className="px-4 py-3 text-right w-24">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RotateCcw className="h-6 w-6 animate-spin text-[#0F3A4D]" />
                      <span>Carregando motivos de exclusão...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredAndSortedReasons.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                    <UserX className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-medium text-slate-700">Nenhum motivo encontrado</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {search
                        ? 'Tente ajustar os termos de pesquisa informados acima.'
                        : 'Clique em "Novo Motivo" para cadastrar o primeiro motivo de exclusão.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredAndSortedReasons.map((reason) => {
                  const usage = usageCounts[reason.id] ?? 0
                  return (
                    <tr key={reason.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 font-mono font-bold text-[#0F3A4D]">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-900 text-xs">
                          {reason.codigo}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-800 font-medium">
                        <div className="flex items-center gap-2">
                          <span>{reason.descricao}</span>
                          {reason.codigo === '0' && (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200"
                            >
                              Ativo / Regular
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center text-slate-500 font-mono">
                        {reason.controle !== undefined && reason.controle !== null
                          ? reason.controle
                          : '-'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {usage > 0 ? (
                          <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-300 font-semibold gap-1 text-[11px] px-2 py-0.5">
                            <Users className="h-3 w-3" />
                            {usage} {usage === 1 ? 'membro' : 'membros'}
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="bg-slate-100 text-slate-500 font-normal text-[11px] px-2 py-0.5"
                          >
                            0 membros
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEdit(reason)}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                            title="Editar motivo"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenDelete(reason)}
                            className="h-8 w-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            title="Excluir motivo"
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

        {/* Rodapé da tabela com total de registros filtrados */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Exibindo <strong>{filteredAndSortedReasons.length}</strong> de{' '}
            <strong>{reasons.length}</strong> motivo(s)
          </span>
          <span className="text-[11px] text-slate-400">
            Ordenado por: <strong>{sortField}</strong> (
            {sortOrder === 'asc' ? 'crescente' : 'decrescente'})
          </span>
        </div>
      </div>

      {/* Modal Criar / Editar Motivo */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#2E9E6B]" />
              {editingReason ? 'Editar Motivo de Exclusão' : 'Novo Motivo de Exclusão'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {editingReason
                ? 'Atualize os dados do motivo. O código deve continuar único na base.'
                : 'Cadastre um novo código e justificativa oficial de desligamento.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-1">
                <label className="font-semibold text-slate-700 block mb-1">Código *</label>
                <Input
                  required
                  value={formData.codigo}
                  onChange={(e) =>
                    setFormData({ ...formData, codigo: e.target.value.toUpperCase() })
                  }
                  placeholder="Ex: A1, 10"
                  className="h-9 uppercase font-mono font-bold"
                  maxLength={10}
                />
                <span className="text-[10px] text-slate-400">Único no sistema</span>
              </div>

              <div className="col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">
                  Nº Controle (Legado / Opcional)
                </label>
                <Input
                  type="number"
                  value={formData.controle}
                  onChange={(e) => setFormData({ ...formData, controle: e.target.value })}
                  placeholder="Ex: 14"
                  className="h-9 font-mono"
                />
                <span className="text-[10px] text-slate-400">Identificador numérico externo</span>
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Descrição Oficial do Motivo *
              </label>
              <Input
                required
                value={formData.descricao}
                onChange={(e) =>
                  setFormData({ ...formData, descricao: e.target.value.toUpperCase() })
                }
                placeholder="Ex: FALTA DE PAGAMENTO, SOLICITOU CANCELAMENTO"
                className="h-9 uppercase"
              />
              <span className="text-[10px] text-slate-400">
                Texto exibido nas fichas e no histórico do associado
              </span>
            </div>

            <div className="rounded-lg bg-teal-50/70 border border-teal-100 p-3 text-xs text-teal-900 flex items-start gap-2">
              <Info className="h-4 w-4 text-[#2E9E6B] shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed">
                O código e a descrição são convertidos automaticamente para letras maiúsculas para
                manter a consistência com a folha e com o banco de dados da CIP/PM.
              </div>
            </div>

            <DialogFooter className="pt-2 gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setFormOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
              >
                {saving ? 'Salvando...' : editingReason ? 'Salvar Alterações' : 'Cadastrar Motivo'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Exclusão (com alerta de uso caso haja membros vinculados) */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-rose-600">
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <AlertDialogTitle className="text-base text-slate-900 font-bold">
                Excluir Motivo de Exclusão
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-xs text-slate-600 space-y-2 pt-2">
              <span>
                Tem certeza de que deseja excluir o motivo{' '}
                <strong className="text-slate-900">
                  {reasonToDelete?.codigo} - {reasonToDelete?.descricao}
                </strong>
                ?
              </span>

              {reasonToDeleteUsage > 0 ? (
                <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-amber-900 mt-3">
                  <div className="font-bold flex items-center gap-1.5 text-xs text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    Atenção: Motivo em uso por associados!
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
                    Existem <strong>{reasonToDeleteUsage}</strong> associado(s) com este motivo
                    registrado no cadastro. A remoção desta opção não apaga os associados, mas este
                    código deixará de existir na tabela oficial de motivos de exclusão.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-slate-600 mt-2 text-[11px]">
                  Nenhum associado cadastrado está vinculado atualmente a este motivo. A exclusão é
                  segura.
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter className="mt-4 gap-2 sm:gap-0">
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleConfirmDelete()
              }}
              disabled={deleting}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleting
                ? 'Excluindo...'
                : reasonToDeleteUsage > 0
                  ? 'Confirmar Exclusão Mesmo em Uso'
                  : 'Sim, Excluir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

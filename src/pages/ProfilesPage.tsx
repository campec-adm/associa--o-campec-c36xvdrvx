import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  ShieldCheck,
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
  Lock,
  FileText,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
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
  getAllProfiles,
  createProfile,
  updateProfile,
  deleteProfile,
  countUsersByProfile,
  getProfilesUsageCounts,
  checkDuplicateProfileName,
  isBasicSystemProfile,
  normalizeProfileCode,
} from '@/services/profiles'
import { ProfileRecord } from '@/types/association'

type SortField = 'nome' | 'codigo' | 'usage'
type SortOrder = 'asc' | 'desc'

export default function ProfilesPage() {
  const { toast } = useToast()

  const [profiles, setProfiles] = useState<ProfileRecord[]>([])
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  // Ordenação
  const [sortField, setSortField] = useState<SortField>('nome')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')

  // Modal de Criar / Editar
  const [formOpen, setFormOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<ProfileRecord | null>(null)
  const [formData, setFormData] = useState<{
    nome: string
    codigo: string
    descricao: string
  }>({
    nome: '',
    codigo: '',
    descricao: '',
  })
  const [saving, setSaving] = useState(false)

  // Modal de Exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [profileToDelete, setProfileToDelete] = useState<ProfileRecord | null>(null)
  const [profileToDeleteUsage, setProfileToDeleteUsage] = useState<number>(0)
  const [deleting, setDeleting] = useState(false)

  const fetchProfilesList = useCallback(async () => {
    try {
      setLoading(true)
      const data = await getAllProfiles()
      setProfiles(data)

      const counts = await getProfilesUsageCounts(data)
      setUsageCounts(counts)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar perfis',
        description: 'Não foi possível carregar os perfis de acesso.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchProfilesList()
  }, [fetchProfilesList])

  // Filtragem e ordenação
  const filteredAndSortedProfiles = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = profiles.filter((p) => {
      if (!q) return true
      const nome = (p.nome || '').toLowerCase()
      const cod = (p.codigo || '').toLowerCase()
      const desc = (p.descricao || '').toLowerCase()
      return nome.includes(q) || cod.includes(q) || desc.includes(q)
    })

    return filtered.sort((a, b) => {
      let comparison = 0
      if (sortField === 'nome') {
        comparison = a.nome.localeCompare(b.nome, 'pt-BR')
      } else if (sortField === 'codigo') {
        comparison = (a.codigo || '').localeCompare(b.codigo || '', 'pt-BR')
      } else if (sortField === 'usage') {
        const countA = usageCounts[a.id] ?? 0
        const countB = usageCounts[b.id] ?? 0
        comparison = countA - countB
      }
      return sortOrder === 'asc' ? comparison : -comparison
    })
  }, [profiles, search, sortField, sortOrder, usageCounts])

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
    setEditingProfile(null)
    setFormData({
      nome: '',
      codigo: '',
      descricao: '',
    })
    setFormOpen(true)
  }

  const handleOpenEdit = (profile: ProfileRecord) => {
    setEditingProfile(profile)
    setFormData({
      nome: profile.nome,
      codigo: profile.codigo || normalizeProfileCode(profile.nome),
      descricao: profile.descricao || '',
    })
    setFormOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanNome = formData.nome.trim()
    const cleanCodigo = normalizeProfileCode(formData.codigo || cleanNome)
    const cleanDescricao = formData.descricao.trim()

    if (!cleanNome) {
      toast({
        title: 'Nome obrigatório',
        description: 'Por favor, informe o nome do perfil.',
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      // Validação de unicidade do nome
      const isDuplicate = await checkDuplicateProfileName(cleanNome, editingProfile?.id)
      if (isDuplicate) {
        toast({
          title: 'Perfil já cadastrado',
          description: `Já existe um perfil com o nome "${cleanNome}". Escolha um nome diferente.`,
          variant: 'destructive',
        })
        setSaving(false)
        return
      }

      // Se estiver editando um perfil básico nativo, impede alterar o código interno protegido
      if (editingProfile && isBasicSystemProfile(editingProfile)) {
        const origCode = normalizeProfileCode(editingProfile.codigo || editingProfile.nome)
        if (cleanCodigo !== origCode) {
          toast({
            title: 'Código do sistema protegido',
            description: `O código base dos perfis nativos (${origCode}) não pode ser renomeado para manter as permissões do sistema.`,
            variant: 'destructive',
          })
          setSaving(false)
          return
        }
      }

      const payload = {
        nome: cleanNome,
        codigo: cleanCodigo,
        descricao: cleanDescricao,
      }

      if (editingProfile) {
        await updateProfile(editingProfile.id, payload)
        toast({
          title: 'Perfil atualizado',
          description: `O perfil "${cleanNome}" foi atualizado com sucesso.`,
        })
      } else {
        await createProfile(payload)
        toast({
          title: 'Perfil cadastrado',
          description: `Novo perfil "${cleanNome}" criado com sucesso.`,
        })
      }

      setFormOpen(false)
      fetchProfilesList()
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

  const handleOpenDelete = async (profile: ProfileRecord) => {
    if (isBasicSystemProfile(profile)) {
      toast({
        title: 'Perfil protegido',
        description: `O perfil "${profile.nome}" é nativo do sistema e não pode ser excluído.`,
        variant: 'destructive',
      })
      return
    }

    setProfileToDelete(profile)
    const currentUsage = await countUsersByProfile(profile)
    setProfileToDeleteUsage(currentUsage)
    setDeleteConfirmOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!profileToDelete) return

    if (isBasicSystemProfile(profileToDelete)) {
      toast({
        title: 'Ação não permitida',
        description: 'Perfis nativos do sistema não podem ser removidos.',
        variant: 'destructive',
      })
      setDeleteConfirmOpen(false)
      return
    }

    setDeleting(true)
    try {
      await deleteProfile(profileToDelete.id)
      toast({
        title: 'Perfil excluído',
        description: `O perfil "${profileToDelete.nome}" foi removido com sucesso.`,
      })
      setDeleteConfirmOpen(false)
      setProfileToDelete(null)
      fetchProfilesList()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao excluir',
        description:
          err instanceof Error
            ? err.message
            : 'Não foi possível remover o perfil. Verifique se ele está vinculado a usuários.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const totalUsersUsingProfiles = useMemo(() => {
    return Object.values(usageCounts).reduce((acc, curr) => acc + curr, 0)
  }, [usageCounts])

  return (
    <div className="space-y-6">
      {/* Header com título, subtítulo e ação principal */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
            Módulo Retaguarda &bull; Gestão de Acessos
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2 mt-0.5">
            <ShieldCheck className="h-7 w-7 text-[#2E9E6B]" />
            Tabela de Perfis de Usuário
          </h2>
          <p className="text-sm text-slate-500">
            Cadastro e manutenção dos níveis de acesso que alimentam a criação de novos usuários no
            sistema.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchProfilesList}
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
            Novo Perfil
          </Button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-100">
            <ShieldCheck className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total de Perfis</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">{profiles.length}</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 border border-amber-100">
            <Users className="h-5 w-5 text-amber-600" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Usuários Vinculados</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">
              {loading ? '...' : totalUsersUsingProfiles}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
            <CheckCircle2 className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Perfis Básicos Protegidos</p>
            <p className="text-sm font-semibold text-emerald-800">
              Admin &bull; Analista &bull; Atendente
            </p>
          </div>
        </div>
      </div>

      {/* Barra de Pesquisa */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="text"
            placeholder="Pesquisar por nome do perfil, código ou descrição..."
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

      {/* Tabela de Perfis */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th
                  onClick={() => handleToggleSort('nome')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors w-48"
                >
                  <div className="flex items-center">
                    <span>Nome do Perfil</span>
                    {renderSortIndicator('nome')}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('codigo')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors w-36"
                >
                  <div className="flex items-center">
                    <span>Código Sistema</span>
                    {renderSortIndicator('codigo')}
                  </div>
                </th>
                <th className="px-4 py-3">Descrição</th>
                <th
                  onClick={() => handleToggleSort('usage')}
                  className="px-4 py-3 cursor-pointer select-none hover:bg-slate-200/60 transition-colors text-center w-36"
                >
                  <div className="flex items-center justify-center">
                    <span>Uso (Usuários)</span>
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
                      <span>Carregando perfis de acesso...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredAndSortedProfiles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                    <ShieldCheck className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-medium text-slate-700">Nenhum perfil encontrado</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {search
                        ? 'Tente ajustar os termos de pesquisa informados acima.'
                        : 'Clique em "Novo Perfil" para cadastrar um novo nível de acesso.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredAndSortedProfiles.map((p) => {
                  const usage = usageCounts[p.id] ?? 0
                  const isBasic = isBasicSystemProfile(p)
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 font-semibold text-[#0F3A4D]">
                        <div className="flex items-center gap-2">
                          <span>{p.nome}</span>
                          {isBasic && (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300 flex items-center gap-1 font-medium"
                              title="Perfil nativo essencial do sistema"
                            >
                              <Lock className="h-2.5 w-2.5" /> Básico
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-800 text-xs">
                          {p.codigo || normalizeProfileCode(p.nome)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {p.descricao || (
                          <span className="text-slate-400 italic">Sem descrição</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {usage > 0 ? (
                          <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-300 font-semibold gap-1 text-[11px] px-2 py-0.5">
                            <Users className="h-3 w-3" />
                            {usage} {usage === 1 ? 'usuário' : 'usuários'}
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="bg-slate-100 text-slate-500 font-normal text-[11px] px-2 py-0.5"
                          >
                            0 usuários
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEdit(p)}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                            title="Editar perfil"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenDelete(p)}
                            disabled={isBasic}
                            className={`h-8 w-8 ${
                              isBasic
                                ? 'text-slate-300 cursor-not-allowed'
                                : 'text-rose-600 hover:bg-rose-50 hover:text-rose-700'
                            }`}
                            title={
                              isBasic
                                ? 'Perfis básicos do sistema não podem ser excluídos'
                                : 'Excluir perfil'
                            }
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

        {/* Rodapé da tabela */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Exibindo <strong>{filteredAndSortedProfiles.length}</strong> de{' '}
            <strong>{profiles.length}</strong> perfil(is)
          </span>
          <span className="text-[11px] text-slate-400">
            Ordenado por: <strong>{sortField}</strong> (
            {sortOrder === 'asc' ? 'crescente' : 'decrescente'})
          </span>
        </div>
      </div>

      {/* Modal Criar / Editar Perfil */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#2E9E6B]" />
              {editingProfile ? 'Editar Perfil de Usuário' : 'Novo Perfil de Usuário'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {editingProfile
                ? 'Atualize os dados e a descrição deste perfil de acesso.'
                : 'Cadastre um novo perfil para ser associado a usuários do sistema.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Nome do Perfil *</label>
              <Input
                required
                value={formData.nome}
                onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                placeholder="Ex: Auditor Externo, Supervisor, Atendente"
                className="h-9 font-medium"
              />
              <span className="text-[10px] text-slate-400">
                Nome de exibição nas telas e seleção de usuários
              </span>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Código do Sistema (slug interno)
              </label>
              <Input
                value={formData.codigo}
                disabled={editingProfile ? isBasicSystemProfile(editingProfile) : false}
                onChange={(e) =>
                  setFormData({ ...formData, codigo: normalizeProfileCode(e.target.value) })
                }
                placeholder="Ex: auditor_externo"
                className="h-9 font-mono text-xs bg-slate-50/50 disabled:bg-slate-100 disabled:text-slate-500"
              />
              <span className="text-[10px] text-slate-400">
                {editingProfile && isBasicSystemProfile(editingProfile)
                  ? 'Código nativo bloqueado para edição.'
                  : 'Identificador técnico em minúsculas (gerado automaticamente do nome se vazio).'}
              </span>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Descrição do Perfil / Permissões
              </label>
              <Textarea
                rows={3}
                value={formData.descricao}
                onChange={(e) => setFormData({ ...formData, descricao: e.target.value })}
                placeholder="Descreva as responsabilidades e módulos acessíveis por este perfil..."
                className="text-xs resize-none"
              />
            </div>

            {editingProfile && isBasicSystemProfile(editingProfile) && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-emerald-900 flex items-start gap-2">
                <Info className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  Este é um perfil básico do sistema (<strong>{editingProfile.nome}</strong>). Você
                  pode ajustar a descrição e o nome de exibição, mas as regras internas de segurança
                  são preservadas.
                </div>
              </div>
            )}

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
                {saving ? 'Salvando...' : editingProfile ? 'Salvar Alterações' : 'Cadastrar Perfil'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Exclusão */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-rose-600">
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <AlertDialogTitle className="text-base text-slate-900 font-bold">
                Excluir Perfil de Usuário
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-xs text-slate-600 space-y-2 pt-2">
              <span>
                Tem certeza de que deseja excluir o perfil{' '}
                <strong className="text-slate-900">{profileToDelete?.nome}</strong>?
              </span>

              {profileToDeleteUsage > 0 ? (
                <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-amber-900 mt-3">
                  <div className="font-bold flex items-center gap-1.5 text-xs text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    Atenção: Perfil em uso por usuários do sistema!
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
                    Existem <strong>{profileToDeleteUsage}</strong> usuário(s) com este perfil
                    atribuído. Ao remover, esses usuários perderão essa classificação.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-slate-600 mt-2 text-[11px]">
                  Nenhum usuário cadastrado utiliza este perfil atualmente. A exclusão é segura.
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
                : profileToDeleteUsage > 0
                  ? 'Confirmar Exclusão Mesmo em Uso'
                  : 'Sim, Excluir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

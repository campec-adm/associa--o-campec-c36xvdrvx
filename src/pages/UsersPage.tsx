import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  UserCog,
  Plus,
  Shield,
  ShieldCheck,
  ShieldAlert,
  Edit2,
  Trash2,
  Search,
  ExternalLink,
  User as UserIcon,
  Users,
  CheckCircle2,
  XCircle,
  Link2,
  Unlink,
  Loader2,
  KeyRound,
  RotateCcw,
  AlertCircle,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import {
  getUsers,
  updateUser,
  createUser,
  deleteUser,
  adminResetUserPassword,
  changeOwnPassword,
} from '@/services/users'
import { extractFieldErrors, getErrorMessage } from '@/lib/pocketbase/errors'
import { getAllProfiles, normalizeProfileCode } from '@/services/profiles'
import { searchMembersAutocomplete } from '@/services/diretoria'
import { User, Member, ProfileRecord } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { formatCpf, normalizeCpf } from '@/lib/cpf'

export type UnifiedUserRow = {
  id: string
  source: 'user'
  nome: string
  cpf: string
  email: string
  perfil?: string
  usuario_sistema: boolean
  must_change_password?: boolean
  created?: string
  memberId?: string
  memberNome?: string
  originalUser: User
}

const FALLBACK_PROFILES = [
  { id: 'fb-admin', nome: 'Administrador', codigo: 'admin', descricao: 'Acesso total' },
  { id: 'fb-analista', nome: 'Analista', codigo: 'analista', descricao: 'Operacional avançado' },
  { id: 'fb-atendente', nome: 'Atendente', codigo: 'atendente', descricao: 'Atendimento básico' },
]

export default function UsersPage() {
  const { toast } = useToast()
  const { user: currentUser, perfil: currentPerfil, refreshUser } = useAuth()
  const isAdmin = currentPerfil === 'admin' || currentUser?.perfil === 'admin'

  const [users, setUsers] = useState<User[]>([])
  const [profiles, setProfiles] = useState<ProfileRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [profileFilter, setProfileFilter] = useState<string>('todos')
  const [vinculoFilter, setVinculoFilter] = useState<string>('todos')

  // Modal Criar / Editar Usuário Manual
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [formData, setFormData] = useState<{
    email: string
    nome_completo: string
    perfil: string
    usuario_sistema: boolean
    password?: string
    member_id?: string
    member_cpf?: string
    member_nome?: string
    service_id?: string
  }>({
    email: '',
    nome_completo: '',
    perfil: 'atendente',
    usuario_sistema: true,
    password: '',
    member_id: '',
    member_cpf: '',
    member_nome: '',
    service_id: '',
  })
  const [savingUser, setSavingUser] = useState(false)

  // Autocomplete incremental para associado vinculado
  const [memberSearchQuery, setMemberSearchQuery] = useState('')
  const [memberSearchResults, setMemberSearchResults] = useState<Member[]>([])
  const [memberSearchLoading, setMemberSearchLoading] = useState(false)
  const [showMemberSuggestions, setShowMemberSuggestions] = useState(false)
  const autocompleteContainerRef = useRef<HTMLDivElement>(null)

  // Modal de Exclusão
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [userToDelete, setUserToDelete] = useState<User | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Modal de Redefinição de Senha por Admin (ou Troca Própria se for a própria conta)
  const [resetModalOpen, setResetModalOpen] = useState(false)
  const [userToReset, setUserToReset] = useState<User | null>(null)
  const [currentPasswordForUser, setCurrentPasswordForUser] = useState('')
  const [newPasswordForUser, setNewPasswordForUser] = useState('')
  const [confirmPasswordForUser, setConfirmPasswordForUser] = useState('')
  const [adminOverrideWithoutOldPassword, setAdminOverrideWithoutOldPassword] = useState(false)
  const [resettingPassword, setResettingPassword] = useState(false)
  const [resetErrorMsg, setResetErrorMsg] = useState<string | null>(null)
  const isResettingSelf = Boolean(
    currentUser?.id && userToReset?.id && currentUser.id === userToReset.id,
  )

  // Carrega lista de usuários e perfis da retaguarda
  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const [usersRes, profilesRes] = await Promise.all([getUsers(), getAllProfiles()])
      setUsers(usersRes)
      setProfiles(
        profilesRes.length > 0 ? profilesRes : (FALLBACK_PROFILES as unknown as ProfileRecord[]),
      )
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar usuários',
        description: 'Não foi possível carregar os usuários ou perfis.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Fecha dropdown do autocomplete ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        autocompleteContainerRef.current &&
        !autocompleteContainerRef.current.contains(event.target as Node)
      ) {
        setShowMemberSuggestions(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Busca incremental com debounce na coleção members
  useEffect(() => {
    const query = memberSearchQuery.trim()
    if (query.length < 2) {
      setMemberSearchResults([])
      setMemberSearchLoading(false)
      return
    }

    const timer = setTimeout(async () => {
      try {
        setMemberSearchLoading(true)
        const results = await searchMembersAutocomplete(query)
        setMemberSearchResults(results)
        setShowMemberSuggestions(true)
      } catch (err) {
        console.error('Erro na busca de associados:', err)
      } finally {
        setMemberSearchLoading(false)
      }
    }, 250)

    return () => clearTimeout(timer)
  }, [memberSearchQuery])

  // Perfis disponíveis mesclando a coleção e os básicos
  const availableProfiles = useMemo(() => {
    if (profiles.length > 0) return profiles
    return FALLBACK_PROFILES as unknown as ProfileRecord[]
  }, [profiles])

  // Normaliza linhas de usuários para exibição consistente
  const userRows = useMemo<UnifiedUserRow[]>(() => {
    return users.map((u) => {
      const rawCpf = u.member_cpf || (u as { cpf?: string }).cpf || ''
      const cpfFormatted = rawCpf ? formatCpf(rawCpf) : '-'

      return {
        id: u.id,
        source: 'user',
        nome: u.nome_completo || u.name || 'Sem nome',
        cpf: cpfFormatted,
        email: u.email || '-',
        perfil: u.perfil || 'atendente',
        usuario_sistema: u.usuario_sistema !== false,
        must_change_password: Boolean(u.must_change_password),
        created: u.created,
        memberId: u.member_id,
        memberNome: u.member_nome,
        originalUser: u,
      }
    })
  }, [users])

  // Filtragem
  const filteredRows = useMemo(() => {
    return userRows.filter((row) => {
      // Filtro de perfil
      if (profileFilter !== 'todos') {
        const rowNorm = normalizeProfileCode(row.perfil)
        const filterNorm = normalizeProfileCode(profileFilter)
        if (rowNorm !== filterNorm && row.perfil !== profileFilter) {
          return false
        }
      }

      // Filtro de vínculo com associado
      if (vinculoFilter === 'vinculado' && !row.memberId) return false
      if (vinculoFilter === 'avulso' && row.memberId) return false

      // Busca por nome, email ou CPF
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim()
        const termCpf = normalizeCpf(term)
        const rowCpfNorm = normalizeCpf(row.cpf)

        const matchNome = row.nome.toLowerCase().includes(term)
        const matchEmail = row.email.toLowerCase().includes(term)
        const matchCpf = rowCpfNorm.includes(termCpf || term)
        const matchMemberNome = (row.memberNome || '').toLowerCase().includes(term)

        if (!matchNome && !matchEmail && !matchCpf && !matchMemberNome) {
          return false
        }
      }

      return true
    })
  }, [userRows, profileFilter, vinculoFilter, searchTerm])

  const handleOpenCreate = () => {
    setEditingUser(null)
    setFormData({
      email: '',
      nome_completo: '',
      perfil: availableProfiles[0]
        ? normalizeProfileCode(availableProfiles[0].codigo || availableProfiles[0].nome)
        : 'atendente',
      usuario_sistema: true,
      password: '',
      member_id: '',
      member_cpf: '',
      member_nome: '',
      service_id: '',
    })
    setMemberSearchQuery('')
    setMemberSearchResults([])
    setShowMemberSuggestions(false)
    setUserModalOpen(true)
  }

  const handleOpenEditUser = (u: User) => {
    setEditingUser(u)
    setFormData({
      email: u.email,
      nome_completo: u.nome_completo || u.name || '',
      perfil: u.perfil ? normalizeProfileCode(u.perfil) : 'atendente',
      usuario_sistema: u.usuario_sistema ?? true,
      password: '',
      member_id: u.member_id || '',
      member_cpf: u.member_cpf || '',
      member_nome: u.member_nome || '',
      service_id: u.service_id || '',
    })
    setMemberSearchQuery('')
    setMemberSearchResults([])
    setShowMemberSuggestions(false)
    setUserModalOpen(true)
  }

  const handleSelectMember = (m: Member) => {
    setFormData((prev) => ({
      ...prev,
      member_id: m.id,
      member_cpf: m.cpf || '',
      member_nome: m.nome || '',
      nome_completo: prev.nome_completo || m.nome || '',
      email: prev.email || m.email || '',
    }))
    setMemberSearchQuery('')
    setShowMemberSuggestions(false)
  }

  const handleRemoveMemberLink = () => {
    setFormData((prev) => ({
      ...prev,
      member_id: '',
      member_cpf: '',
      member_nome: '',
    }))
  }

  const handleToggleAccess = async (row: UnifiedUserRow) => {
    if (!isAdmin) {
      toast({
        title: 'Ação não permitida',
        description: 'Apenas administradores podem alterar o acesso ao sistema.',
        variant: 'destructive',
      })
      return
    }

    const nextVal = !row.usuario_sistema
    try {
      await updateUser(row.originalUser.id, { usuario_sistema: nextVal })
      if (currentUser?.id === row.originalUser.id) {
        await refreshUser()
      }
      toast({
        title: 'Acesso atualizado',
        description: `Acesso do usuário ${nextVal ? 'habilitado' : 'desabilitado'} com sucesso.`,
      })
      loadData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao atualizar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    }
  }

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanEmail = formData.email.trim().toLowerCase()
    const cleanNome = formData.nome_completo.trim()

    if (!cleanEmail) {
      toast({ title: 'Atenção', description: 'O e-mail é obrigatório.', variant: 'destructive' })
      return
    }
    if (!cleanNome) {
      toast({
        title: 'Atenção',
        description: 'O nome completo é obrigatório.',
        variant: 'destructive',
      })
      return
    }

    // Verificar duplicidade de associado já vinculado a outro usuário
    if (formData.member_id) {
      const duplicateUser = users.find(
        (u) =>
          u.id !== editingUser?.id &&
          ((u.member_id && u.member_id === formData.member_id) ||
            (u.member_cpf &&
              formData.member_cpf &&
              normalizeCpf(u.member_cpf) === normalizeCpf(formData.member_cpf))),
      )

      if (duplicateUser) {
        toast({
          title: 'Associado já vinculado',
          description: `Este associado já está vinculado ao usuário "${duplicateUser.nome_completo || duplicateUser.email}". Escolha outro ou desvincule.`,
          variant: 'destructive',
        })
        return
      }
    }

    setSavingUser(true)
    try {
      if (editingUser) {
        await updateUser(editingUser.id, {
          nome_completo: cleanNome,
          name: cleanNome,
          perfil: formData.perfil,
          usuario_sistema: formData.usuario_sistema,
          member_id: formData.member_id || '',
          member_cpf: formData.member_cpf ? normalizeCpf(formData.member_cpf) : '',
          member_nome: formData.member_nome || '',
          service_id: formData.service_id || '',
        })
        if (currentUser?.id === editingUser.id) {
          await refreshUser()
        }
        toast({ title: 'Sucesso', description: 'Usuário atualizado com sucesso!' })
      } else {
        await createUser({
          email: cleanEmail,
          nome_completo: cleanNome,
          perfil: formData.perfil,
          usuario_sistema: formData.usuario_sistema,
          service_id: formData.service_id || '',
          password: formData.password || 'Skip@Pass',
          passwordConfirm: formData.password || 'Skip@Pass',
          member_id: formData.member_id || '',
          member_cpf: formData.member_cpf ? normalizeCpf(formData.member_cpf) : '',
          member_nome: formData.member_nome || '',
        })
        toast({ title: 'Sucesso', description: 'Novo usuário criado com sucesso!' })
      }
      setUserModalOpen(false)
      loadData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setSavingUser(false)
    }
  }

  const handleOpenDelete = (u: User) => {
    if (u.id === currentUser?.id) {
      toast({
        title: 'Atenção',
        description: 'Você não pode excluir seu próprio usuário logado.',
        variant: 'destructive',
      })
      return
    }
    setUserToDelete(u)
    setDeleteConfirmOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!userToDelete) return
    setDeleting(true)
    try {
      await deleteUser(userToDelete.id)
      toast({ title: 'Usuário removido com sucesso' })
      setDeleteConfirmOpen(false)
      setUserToDelete(null)
      loadData()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao remover',
        description: err instanceof Error ? err.message : 'Falha ao remover o usuário.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const getPerfilBadge = (p?: string) => {
    const code = normalizeProfileCode(p)
    const profObj = availableProfiles.find(
      (item) => normalizeProfileCode(item.codigo || item.nome) === code || item.nome === p,
    )
    const label = profObj ? profObj.nome : p || 'Atendente'

    if (code === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200">
          <ShieldAlert className="h-3 w-3" /> {label}
        </span>
      )
    }
    if (code === 'analista') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
          <ShieldCheck className="h-3 w-3" /> {label}
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-teal-100 text-teal-800 border border-teal-200">
        <Shield className="h-3 w-3" /> {label}
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
            Módulo Retaguarda &bull; Gestão de Acessos
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2 mt-0.5">
            <UserCog className="h-7 w-7 text-[#2E9E6B]" />
            Gerenciamento de Usuários do Sistema
          </h2>
          <p className="text-sm text-slate-500">
            Cadastro de usuários manuais com seleção de perfil dinâmico e vínculo opcional à base de
            associados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="h-10 text-slate-600 gap-1.5"
            title="Recarregar lista"
          >
            <RotateCcw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          {isAdmin && (
            <Button
              onClick={handleOpenCreate}
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
            >
              <Plus className="h-4 w-4" />
              Novo Usuário Manual
            </Button>
          )}
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-100">
            <Users className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total de Usuários</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">{users.length}</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
            <Link2 className="h-5 w-5 text-[#2E9E6B]" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Vinculados a Associados</p>
            <p className="text-2xl font-bold text-[#0F3A4D]">
              {users.filter((u) => Boolean(u.member_id)).length}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 border border-amber-100">
            <ShieldCheck className="h-5 w-5 text-amber-600" />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Tabela de Perfis</p>
              <Link
                to="/perfis"
                className="text-[11px] font-semibold text-[#0F3A4D] hover:underline hover:text-[#2E9E6B]"
              >
                Gerenciar &rarr;
              </Link>
            </div>
            <p className="text-2xl font-bold text-[#0F3A4D]">{availableProfiles.length}</p>
          </div>
        </div>
      </div>

      {/* Filtros e Barra de Pesquisa */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Pesquisar por nome, CPF, e-mail ou associado vinculado..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-9 text-xs"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
            >
              Limpar
            </button>
          )}
        </div>

        <div className="flex gap-2 items-center flex-wrap sm:flex-nowrap">
          <Select value={profileFilter} onValueChange={setProfileFilter}>
            <SelectTrigger className="w-[160px] h-9 text-xs">
              <SelectValue placeholder="Perfil" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Perfis</SelectItem>
              {availableProfiles.map((p) => {
                const code = normalizeProfileCode(p.codigo || p.nome)
                return (
                  <SelectItem key={p.id} value={code}>
                    {p.nome}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>

          <Select value={vinculoFilter} onValueChange={setVinculoFilter}>
            <SelectTrigger className="w-[160px] h-9 text-xs">
              <SelectValue placeholder="Vínculo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos Vínculos</SelectItem>
              <SelectItem value="vinculado">Com Associado</SelectItem>
              <SelectItem value="avulso">Sem Associado</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Tabela de Usuários */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th className="px-4 py-3">Nome / Usuário</th>
                <th className="px-3 py-3">CPF</th>
                <th className="px-3 py-3">E-mail</th>
                <th className="px-3 py-3">Perfil de Acesso</th>
                <th className="px-3 py-3">Associado Vinculado</th>
                <th className="px-3 py-3">Acesso ao Sistema</th>
                <th className="px-3 py-3">Status de Senha</th>
                <th className="px-3 py-3">Data Cadastro</th>
                <th className="px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RotateCcw className="h-6 w-6 animate-spin text-[#0F3A4D]" />
                      <span>Carregando usuários do sistema...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                    <UserIcon className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-medium text-slate-700">Nenhum usuário encontrado</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {searchTerm
                        ? 'Tente ajustar os filtros ou os termos de pesquisa.'
                        : 'Clique em "Novo Usuário Manual" para cadastrar.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isActive = row.usuario_sistema

                  return (
                    <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-[#1A2B3C]">
                        <div className="flex items-center gap-2">
                          <UserIcon className="h-4 w-4 text-slate-500 shrink-0" />
                          <span>{row.nome}</span>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-slate-600 font-mono">{row.cpf}</td>

                      <td className="px-3 py-3 text-slate-600 font-mono">{row.email}</td>

                      <td className="px-3 py-3">{getPerfilBadge(row.perfil)}</td>

                      <td className="px-3 py-3">
                        {row.memberId ? (
                          <Link
                            to={`/associados/${row.memberId}`}
                            className="inline-flex items-center gap-1.5 text-xs text-[#0F3A4D] hover:text-[#2E9E6B] font-medium"
                            title="Abrir ficha cadastral do associado"
                          >
                            <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 flex items-center gap-1 font-medium">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              <span>{row.memberNome || 'Ver Ficha'}</span>
                              <ExternalLink className="h-3 w-3 opacity-60" />
                            </Badge>
                          </Link>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="bg-slate-100 text-slate-500 border border-slate-200 font-normal"
                          >
                            Não vinculado
                          </Badge>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            disabled={!isAdmin}
                            checked={isActive}
                            onCheckedChange={() => handleToggleAccess(row)}
                          />
                          <span
                            className={
                              isActive
                                ? 'text-emerald-700 font-medium inline-flex items-center gap-1'
                                : 'text-slate-400 font-medium inline-flex items-center gap-1'
                            }
                          >
                            {isActive ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                Sim (Ativo)
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3.5 w-3.5 text-slate-400" />
                                Não (Inativo)
                              </>
                            )}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        {row.must_change_password ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200"
                            title="O usuário precisará definir uma nova senha no próximo login"
                          >
                            <KeyRound className="h-3 w-3 text-amber-600" />
                            Troca pendente
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200"
                            title="Senha definida pelo próprio usuário"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            Definida
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-slate-500">
                        {row.created ? new Date(row.created).toLocaleDateString('pt-BR') : '-'}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {isAdmin && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setUserToReset(row.originalUser)
                                setCurrentPasswordForUser('')
                                setNewPasswordForUser('')
                                setConfirmPasswordForUser('')
                                setAdminOverrideWithoutOldPassword(false)
                                setResetErrorMsg(null)
                                setResetModalOpen(true)
                              }}
                              className="h-8 w-8 text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                              title="Redefinir senha deste usuário"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEditUser(row.originalUser)}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                            title="Editar Usuário e Vínculo"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenDelete(row.originalUser)}
                            className="h-8 w-8 text-red-500 hover:bg-red-50"
                            title="Excluir Usuário"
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
            Exibindo <strong>{filteredRows.length}</strong> de <strong>{users.length}</strong>{' '}
            usuário(s)
          </span>
        </div>
      </div>

      {/* Modal Criar / Editar Usuário Manual */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent className="max-w-[540px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <UserCog className="h-5 w-5 text-[#2E9E6B]" />
              {editingUser ? 'Editar Usuário do Sistema' : 'Novo Usuário Manual'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {editingUser
                ? 'Atualize os dados de acesso, o perfil e o vínculo de associado.'
                : 'Cadastre um novo operador com perfil da tabela de perfis e vínculo opcional a um associado.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveUser} className="space-y-4 py-2 text-xs">
            {/* Campo Vínculo Opcional com Associado */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-800 flex items-center gap-1.5 text-xs">
                  <Link2 className="h-4 w-4 text-[#2E9E6B]" />
                  Vincular Associado (Opcional)
                </label>
                {formData.member_id && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleRemoveMemberLink}
                    className="h-6 text-[11px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 gap-1"
                  >
                    <Unlink className="h-3 w-3" /> Desvincular
                  </Button>
                )}
              </div>

              {formData.member_id ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-emerald-950 text-xs">
                      {formData.member_nome || 'Associado Vinculado'}
                    </p>
                    <p className="text-[11px] text-emerald-700 font-mono">
                      CPF: {formData.member_cpf ? formatCpf(formData.member_cpf) : 'Não informado'}
                    </p>
                  </div>
                  <Badge className="bg-emerald-600 text-white text-[10px]">Vinculado</Badge>
                </div>
              ) : (
                <div ref={autocompleteContainerRef} className="relative">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <Input
                      type="text"
                      placeholder="Buscar associado por nome ou CPF para vincular..."
                      value={memberSearchQuery}
                      onChange={(e) => setMemberSearchQuery(e.target.value)}
                      onFocus={() => {
                        if (memberSearchResults.length > 0) setShowMemberSuggestions(true)
                      }}
                      className="h-9 pl-9 text-xs bg-white"
                    />
                    {memberSearchLoading && (
                      <Loader2 className="absolute right-3 top-2.5 h-3.5 w-3.5 animate-spin text-slate-400" />
                    )}
                  </div>

                  {showMemberSuggestions && memberSearchResults.length > 0 && (
                    <div className="absolute z-50 left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                      {memberSearchResults.map((m) => (
                        <div
                          key={m.id}
                          onClick={() => handleSelectMember(m)}
                          className="p-2.5 hover:bg-slate-50 cursor-pointer transition-colors text-left flex items-center justify-between"
                        >
                          <div>
                            <p className="font-semibold text-slate-800 text-xs">{m.nome}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              CPF: {m.cpf ? formatCpf(m.cpf) : 'Sem CPF'} &bull; Cat:{' '}
                              {m.categoria || 'Geral'}
                            </p>
                          </div>
                          <span className="text-[10px] text-[#2E9E6B] font-semibold">
                            Selecionar &rarr;
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {showMemberSuggestions &&
                    !memberSearchLoading &&
                    memberSearchQuery.trim().length >= 2 &&
                    memberSearchResults.length === 0 && (
                      <div className="absolute z-50 left-0 right-0 mt-1 p-3 text-center text-[11px] text-slate-500 rounded-lg border border-slate-200 bg-white shadow-lg">
                        Nenhum associado encontrado para "{memberSearchQuery}".
                      </div>
                    )}

                  <span className="text-[10px] text-slate-400 block mt-1">
                    Ao selecionar, os campos Nome e E-mail serão preenchidos automaticamente.
                  </span>
                </div>
              )}
            </div>

            {/* Dados do Usuário */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Nome Completo *</label>
                <Input
                  required
                  value={formData.nome_completo}
                  onChange={(e) => setFormData({ ...formData, nome_completo: e.target.value })}
                  placeholder="Ex: João da Silva"
                  className="h-9"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">E-mail *</label>
                <Input
                  type="email"
                  required
                  disabled={!!editingUser}
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="usuario@associacao.org.br"
                  className="h-9 disabled:bg-slate-100"
                />
              </div>

              {!editingUser && (
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                    <KeyRound className="h-3 w-3 text-slate-500" />
                    Senha Inicial
                  </label>
                  <PasswordInput
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    placeholder="Padrão: Skip@Pass (mínimo 8 caracteres)"
                    className="h-9"
                    autoComplete="new-password"
                  />
                  <span className="text-[10px] text-slate-400">
                    Se vazio, será usada a senha padrão do sistema (Skip@Pass).
                  </span>
                </div>
              )}

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Perfil de Acesso *</label>
                  <Link
                    to="/perfis"
                    target="_blank"
                    className="text-[11px] text-[#0F3A4D] hover:underline hover:text-[#2E9E6B]"
                  >
                    Gerenciar Perfis &rarr;
                  </Link>
                </div>
                <Select
                  value={formData.perfil}
                  onValueChange={(val: string) => setFormData({ ...formData, perfil: val })}
                >
                  <SelectTrigger className="h-9 bg-white">
                    <SelectValue placeholder="Selecione um perfil cadastrado" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableProfiles.map((p) => {
                      const code = normalizeProfileCode(p.codigo || p.nome)
                      return (
                        <SelectItem key={p.id} value={code}>
                          {p.nome} {p.descricao ? `— ${p.descricao}` : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Acesso ao Sistema Switch */}
            <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-200">
              <div>
                <span className="font-semibold text-slate-800 block">Acesso ao Sistema Ativo</span>
                <span className="text-[11px] text-slate-500">
                  Permite autenticar e utilizar o sistema web
                </span>
              </div>
              <Switch
                checked={formData.usuario_sistema}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, usuario_sistema: checked })
                }
              />
            </div>

            <DialogFooter className="pt-2 gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={savingUser}
                onClick={() => setUserModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingUser}
                className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
              >
                {savingUser
                  ? 'Salvando...'
                  : editingUser
                    ? 'Salvar Alterações'
                    : 'Cadastrar Usuário'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Exclusão */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-rose-600">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base text-slate-900 font-bold">
              Excluir Usuário do Sistema
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-600 space-y-2 pt-2">
              <span>
                Tem certeza de que deseja remover o usuário{' '}
                <strong className="text-slate-900">{userToDelete?.email}</strong> (
                {userToDelete?.nome_completo || userToDelete?.name})?
              </span>
              <p className="text-[11px] text-slate-500 mt-2">
                O histórico do associado vinculado (se houver) não será excluído, apenas o acesso ao
                sistema deste operador.
              </p>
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
              {deleting ? 'Excluindo...' : 'Sim, Excluir Usuário'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal Redefinir Senha por Administrador / Troca de Senha Própria */}
      <Dialog
        open={resetModalOpen}
        onOpenChange={(val) => {
          setResetModalOpen(val)
          if (!val) {
            setResetErrorMsg(null)
            setCurrentPasswordForUser('')
            setNewPasswordForUser('')
            setConfirmPasswordForUser('')
            setAdminOverrideWithoutOldPassword(false)
          }
        }}
      >
        <DialogContent
          className={`max-w-[460px] rounded-xl border-t-4 p-6 shadow-2xl ${
            isResettingSelf && !adminOverrideWithoutOldPassword
              ? 'border-t-[#0F3A4D]'
              : 'border-t-amber-600'
          }`}
        >
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound
                className={`h-5 w-5 ${
                  isResettingSelf && !adminOverrideWithoutOldPassword
                    ? 'text-[#2E9E6B]'
                    : 'text-amber-600'
                }`}
              />
              {isResettingSelf
                ? adminOverrideWithoutOldPassword
                  ? 'Redefinição Administrativa da Minha Conta'
                  : 'Alterar Minha Senha'
                : 'Redefinir Senha de Usuário'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {isResettingSelf ? (
                adminOverrideWithoutOldPassword ? (
                  <>
                    Você está aplicando a{' '}
                    <strong className="text-slate-700">redefinição administrativa</strong> na sua
                    própria conta ({currentUser?.email}) como administrador, sem necessidade de
                    informar a senha atual.
                  </>
                ) : (
                  <>
                    Você está alterando a senha da sua{' '}
                    <strong className="text-slate-700">própria conta</strong> ({currentUser?.email}
                    ). Por padrão, informe sua senha atual.
                  </>
                )
              ) : (
                <>
                  Definir uma nova senha para{' '}
                  <strong className="text-slate-700">
                    {userToReset?.nome_completo || userToReset?.email}
                  </strong>{' '}
                  sem necessidade de saber a senha atual dele.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setResetErrorMsg(null)
              if (!userToReset) return

              const requiresCurrentPassword = isResettingSelf && !adminOverrideWithoutOldPassword

              if (requiresCurrentPassword && !currentPasswordForUser.trim()) {
                const msg = 'Informe a sua senha atual para alterar a senha da própria conta.'
                setResetErrorMsg(msg)
                toast({
                  title: 'Senha atual obrigatória',
                  description: msg,
                  variant: 'destructive',
                })
                return
              }

              if (!newPasswordForUser.trim()) {
                const msg = 'Informe a nova senha.'
                setResetErrorMsg(msg)
                toast({
                  title: 'Atenção',
                  description: msg,
                  variant: 'destructive',
                })
                return
              }

              if (newPasswordForUser.length < 6) {
                const msg = 'A nova senha deve ter no mínimo 6 caracteres.'
                setResetErrorMsg(msg)
                toast({
                  title: 'Atenção',
                  description: msg,
                  variant: 'destructive',
                })
                return
              }

              if (requiresCurrentPassword && newPasswordForUser === currentPasswordForUser) {
                const msg = 'A nova senha deve ser diferente da senha atual.'
                setResetErrorMsg(msg)
                toast({
                  title: 'Atenção',
                  description: msg,
                  variant: 'destructive',
                })
                return
              }

              if (newPasswordForUser !== confirmPasswordForUser) {
                const msg = 'A confirmação de nova senha não coincide.'
                setResetErrorMsg(msg)
                toast({
                  title: 'Atenção',
                  description: msg,
                  variant: 'destructive',
                })
                return
              }

              setResettingPassword(true)
              try {
                if (isResettingSelf) {
                  if (adminOverrideWithoutOldPassword) {
                    // Administrador redefinindo a própria senha sem oldPassword
                    await adminResetUserPassword(userToReset.id, newPasswordForUser, false)
                    await refreshUser()
                    await loadData()
                    toast({
                      title: 'Senha redefinida com sucesso!',
                      description:
                        'A redefinição administrativa da sua conta foi aplicada e sua sessão foi mantida ativa.',
                    })
                  } else {
                    // Fluxo padrão para a própria conta: com validação de oldPassword
                    await changeOwnPassword(
                      userToReset.id,
                      currentPasswordForUser,
                      newPasswordForUser,
                    )
                    await refreshUser()
                    await loadData()
                    toast({
                      title: 'Senha alterada com sucesso!',
                      description:
                        'Sua nova senha foi gravada e sua sessão foi mantida ativa com sucesso.',
                    })
                  }
                } else {
                  // Fluxo para terceiros: redefinição administrativa (marca must_change_password)
                  await adminResetUserPassword(userToReset.id, newPasswordForUser, true)
                  await loadData()
                  toast({
                    title: 'Senha redefinida com sucesso!',
                    description: `A nova senha foi gravada para o usuário ${userToReset.email}.`,
                  })
                }
                setResetModalOpen(false)
                setUserToReset(null)
                setCurrentPasswordForUser('')
                setNewPasswordForUser('')
                setConfirmPasswordForUser('')
                setAdminOverrideWithoutOldPassword(false)
                setResetErrorMsg(null)
              } catch (err: unknown) {
                console.error('Erro ao redefinir/alterar senha:', err)

                // Extrair erros detalhados por campo via utilitário extractFieldErrors
                const fieldErrors = extractFieldErrors(err)
                let friendlyMsg = ''

                if (fieldErrors.oldPassword) {
                  friendlyMsg = `Senha atual: ${fieldErrors.oldPassword}`
                } else if (fieldErrors.password) {
                  friendlyMsg = `Nova senha: ${fieldErrors.password}`
                } else if (fieldErrors.passwordConfirm) {
                  friendlyMsg = `Confirmação de senha: ${fieldErrors.passwordConfirm}`
                } else {
                  const generic = getErrorMessage(err)
                  const lower = generic.toLowerCase()

                  if (
                    lower.includes('oldpassword') ||
                    lower.includes('failed to authenticate') ||
                    lower.includes('invalid old password')
                  ) {
                    friendlyMsg =
                      'A senha atual informada está incorreta. Verifique e tente novamente.'
                  } else if (lower.includes('min') || lower.includes('length')) {
                    friendlyMsg =
                      'A nova senha não atende aos requisitos mínimos de caracteres (mínimo 6 caracteres).'
                  } else if (
                    generic &&
                    generic !== 'An unexpected error occurred.' &&
                    !lower.includes('failed to update record')
                  ) {
                    friendlyMsg = generic
                  } else {
                    // Se o erro do PocketBase for genérico "Failed to update record.",
                    // tenta capturar detalhes internos de validação ou exibir explicação amigável
                    friendlyMsg = isResettingSelf
                      ? 'Não foi possível alterar sua senha. Verifique os dados informados ou use o toggle de redefinição administrativa sem senha atual.'
                      : `Não foi possível redefinir a senha do usuário ${userToReset?.email || ''}: ${generic || 'Erro na gravação das credenciais'}`
                  }
                }

                setResetErrorMsg(friendlyMsg)
                toast({
                  title: isResettingSelf ? 'Erro ao alterar senha' : 'Erro ao redefinir senha',
                  description: friendlyMsg,
                  variant: 'destructive',
                })
              } finally {
                setResettingPassword(false)
              }
            }}
            className="space-y-4 pt-2 text-xs"
          >
            {resetErrorMsg && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{resetErrorMsg}</span>
              </div>
            )}

            {/* Opção administrativa para redefinir a própria conta sem senha atual se for admin */}
            {isResettingSelf && isAdmin && (
              <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5 pr-2">
                    <label
                      htmlFor="admin-override-toggle"
                      className="font-semibold text-slate-800 text-xs block cursor-pointer"
                    >
                      Redefinição administrativa — não é necessária a senha atual
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Como administrador, você pode redefinir diretamente sua própria senha caso
                      tenha esquecido a senha atual.
                    </p>
                  </div>
                  <Switch
                    id="admin-override-toggle"
                    checked={adminOverrideWithoutOldPassword}
                    onCheckedChange={(checked) => {
                      setAdminOverrideWithoutOldPassword(checked)
                      setResetErrorMsg(null)
                    }}
                    disabled={resettingPassword}
                  />
                </div>
              </div>
            )}

            {isResettingSelf && !adminOverrideWithoutOldPassword && (
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">
                  Senha Atual (Sua Conta) *
                </label>
                <PasswordInput
                  required
                  value={currentPasswordForUser}
                  onChange={(e) => setCurrentPasswordForUser(e.target.value)}
                  placeholder="Digite sua senha atual"
                  className="h-9 text-xs"
                  autoComplete="current-password"
                  disabled={resettingPassword}
                />
                <span className="text-[10px] text-slate-500 block">
                  Para alterar normalmente a senha do seu usuário logado, informe a senha atual.
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 block">Nova Senha *</label>
              <PasswordInput
                required
                value={newPasswordForUser}
                onChange={(e) => setNewPasswordForUser(e.target.value)}
                placeholder="Mínimo de 6 caracteres"
                className="h-9 text-xs"
                autoComplete="new-password"
                disabled={resettingPassword}
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 block">Confirmar Nova Senha *</label>
              <PasswordInput
                required
                value={confirmPasswordForUser}
                onChange={(e) => setConfirmPasswordForUser(e.target.value)}
                placeholder="Repita a nova senha"
                className="h-9 text-xs"
                autoComplete="new-password"
                disabled={resettingPassword}
              />
            </div>

            {isResettingSelf ? (
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-2.5 text-[11px] text-teal-900 space-y-1">
                <div className="font-semibold flex items-center gap-1 text-[#0F3A4D]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#2E9E6B]" />
                  Troca Própria com Sessão Ativa
                </div>
                <p>
                  Sua sessão permanecerá conectada nesta mesma tela após salvar a nova senha, sem
                  necessidade de fazer login novamente.
                </p>
              </div>
            ) : (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-800 space-y-1">
                <div className="font-semibold flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                  Redefinição Administrativa
                </div>
                <p>
                  Ao redefinir esta senha provisória, o operador será automaticamente solicitado a
                  definir sua própria senha pessoal no próximo login.
                </p>
              </div>
            )}

            <DialogFooter className="pt-2 gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={resettingPassword}
                onClick={() => setResetModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={resettingPassword}
                className={
                  isResettingSelf && !adminOverrideWithoutOldPassword
                    ? 'bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-1.5'
                    : 'bg-amber-600 text-white hover:bg-amber-700 gap-1.5'
                }
              >
                {resettingPassword ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : isResettingSelf ? (
                  adminOverrideWithoutOldPassword ? (
                    'Redefinir Diretamente (Admin)'
                  ) : (
                    'Salvar Minha Nova Senha'
                  )
                ) : (
                  'Salvar Nova Senha'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

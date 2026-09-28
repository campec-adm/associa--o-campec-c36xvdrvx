import React, { useState, useEffect, useCallback, useMemo } from 'react'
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
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import {
  getUsers,
  getSystemMembers,
  updateUser,
  createUser,
  deleteUser,
  updateMemberSystemAccess,
} from '@/services/users'
import { User, Member, PerfilType } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { formatCpf, normalizeCpf } from '@/lib/cpf'

export type UnifiedUserRow = {
  id: string
  source: 'user' | 'member'
  nome: string
  cpf: string
  email: string
  perfil?: PerfilType
  usuario_sistema: boolean
  created?: string
  memberId?: string
  originalUser?: User
  originalMember?: Member
}

export default function UsersPage() {
  const { toast } = useToast()
  const { user: currentUser, perfil: currentPerfil } = useAuth()
  const isAdmin = currentPerfil === 'admin' || currentUser?.perfil === 'admin'

  const [users, setUsers] = useState<User[]>([])
  const [systemMembers, setSystemMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [profileFilter, setProfileFilter] = useState<string>('todos')
  const [originFilter, setOriginFilter] = useState<string>('todos')

  // Modais para Usuário do Sistema
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [formData, setFormData] = useState<{
    email: string
    nome_completo: string
    perfil: PerfilType
    usuario_sistema: boolean
    password?: string
  }>({
    email: '',
    nome_completo: '',
    perfil: 'atendente',
    usuario_sistema: true,
    password: '',
  })

  // Modal para editar perfil/acesso de associado
  const [editMemberModalOpen, setEditMemberModalOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<Member | null>(null)
  const [memberFormData, setMemberFormData] = useState<{
    perfil: PerfilType
    usuario_sistema: boolean
  }>({
    perfil: 'atendente',
    usuario_sistema: true,
  })

  const fetchUsersList = useCallback(async () => {
    try {
      setLoading(true)
      const [usersRes, membersRes] = await Promise.all([getUsers(), getSystemMembers()])
      setUsers(usersRes)
      setSystemMembers(membersRes)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar usuários',
        description: 'Não foi possível carregar os usuários e associados.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchUsersList()
  }, [fetchUsersList])

  // Lista unificada sem duplicatas
  const unifiedRows = useMemo<UnifiedUserRow[]>(() => {
    const list: UnifiedUserRow[] = []

    // Mapeamentos para detecção de duplicatas
    const seenEmails = new Set<string>()
    const seenCpfs = new Set<string>()

    // 1. Adicionar usuários manuais (coleção users)
    for (const u of users) {
      const emailNorm = (u.email || '').trim().toLowerCase()
      if (emailNorm) seenEmails.add(emailNorm)

      // Se o usuário tiver associado vinculado ou campo de cpf (se existir)
      const cpfRaw = (u as { cpf?: string }).cpf || ''
      const cpfNorm = normalizeCpf(cpfRaw)
      if (cpfNorm) seenCpfs.add(cpfNorm)

      // Verificar se coincide com algum associado da lista do sistema para vincular o memberId
      const matchingMember = systemMembers.find((m) => {
        const mEmail = (m.email || '').trim().toLowerCase()
        const mCpf = normalizeCpf(m.cpf || '')
        return (
          (emailNorm && mEmail && emailNorm === mEmail) || (cpfNorm && mCpf && cpfNorm === mCpf)
        )
      })

      if (matchingMember) {
        const mCpf = normalizeCpf(matchingMember.cpf || '')
        if (mCpf) seenCpfs.add(mCpf)
      }

      list.push({
        id: `user-${u.id}`,
        source: 'user',
        nome: u.nome_completo || u.name || 'Sem nome',
        cpf: matchingMember?.cpf
          ? formatCpf(matchingMember.cpf)
          : cpfNorm
            ? formatCpf(cpfNorm)
            : '-',
        email: u.email || '-',
        perfil: u.perfil || 'atendente',
        usuario_sistema: u.usuario_sistema !== false,
        created: u.created,
        memberId: matchingMember?.id,
        originalUser: u,
        originalMember: matchingMember,
      })
    }

    // 2. Adicionar associados com usuario_sistema = true que ainda não foram cobertos por um usuário manual
    for (const m of systemMembers) {
      const mEmailNorm = (m.email || '').trim().toLowerCase()
      const mCpfNorm = normalizeCpf(m.cpf || '')

      const alreadyInUsers =
        (mEmailNorm && seenEmails.has(mEmailNorm)) || (mCpfNorm && seenCpfs.has(mCpfNorm))

      if (!alreadyInUsers) {
        if (mEmailNorm) seenEmails.add(mEmailNorm)
        if (mCpfNorm) seenCpfs.add(mCpfNorm)

        list.push({
          id: `member-${m.id}`,
          source: 'member',
          nome: m.nome || 'Associado Sem Nome',
          cpf: m.cpf ? formatCpf(m.cpf) : '-',
          email: m.email || '-',
          perfil: m.perfil || 'atendente',
          usuario_sistema: Boolean(m.usuario_sistema),
          created: m.created,
          memberId: m.id,
          originalMember: m,
        })
      }
    }

    return list
  }, [users, systemMembers])

  // Filtragem e busca instantânea
  const filteredRows = useMemo(() => {
    return unifiedRows.filter((row) => {
      // Filtro de perfil
      if (profileFilter !== 'todos' && row.perfil !== profileFilter) {
        return false
      }

      // Filtro de origem
      if (originFilter === 'usuarios' && row.source !== 'user') return false
      if (originFilter === 'associados' && row.source !== 'member') return false

      // Busca por nome, email ou CPF
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim()
        const termCpf = normalizeCpf(term)
        const rowCpfNorm = normalizeCpf(row.cpf)

        const matchNome = row.nome.toLowerCase().includes(term)
        const matchEmail = row.email.toLowerCase().includes(term)
        const matchCpf = rowCpfNorm.includes(termCpf || term)

        if (!matchNome && !matchEmail && !matchCpf) {
          return false
        }
      }

      return true
    })
  }, [unifiedRows, profileFilter, originFilter, searchTerm])

  const handleOpenCreate = () => {
    setEditingUser(null)
    setFormData({
      email: '',
      nome_completo: '',
      perfil: 'atendente',
      usuario_sistema: true,
      password: '',
    })
    setUserModalOpen(true)
  }

  const handleOpenEditUser = (u: User) => {
    setEditingUser(u)
    setFormData({
      email: u.email,
      nome_completo: u.nome_completo || u.name || '',
      perfil: u.perfil || 'atendente',
      usuario_sistema: u.usuario_sistema ?? true,
      password: '',
    })
    setUserModalOpen(true)
  }

  const handleOpenEditMember = (m: Member) => {
    setEditingMember(m)
    setMemberFormData({
      perfil: m.perfil || 'atendente',
      usuario_sistema: m.usuario_sistema ?? true,
    })
    setEditMemberModalOpen(true)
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
      if (row.source === 'user' && row.originalUser) {
        await updateUser(row.originalUser.id, { usuario_sistema: nextVal })
        // Se também tiver vínculo com associado, atualiza em sincronia
        if (row.originalMember) {
          await updateMemberSystemAccess(row.originalMember.id, { usuario_sistema: nextVal })
        }
      } else if (row.source === 'member' && row.originalMember) {
        await updateMemberSystemAccess(row.originalMember.id, { usuario_sistema: nextVal })
      }

      toast({
        title: 'Acesso atualizado',
        description: `Acesso do usuário ${nextVal ? 'habilitado' : 'desabilitado'} com sucesso.`,
      })
      fetchUsersList()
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
    if (!formData.email.trim()) {
      toast({ title: 'Atenção', description: 'O e-mail é obrigatório.', variant: 'destructive' })
      return
    }

    try {
      if (editingUser) {
        await updateUser(editingUser.id, {
          nome_completo: formData.nome_completo,
          name: formData.nome_completo,
          perfil: formData.perfil,
          usuario_sistema: formData.usuario_sistema,
        })
        toast({ title: 'Sucesso', description: 'Usuário atualizado com sucesso!' })
      } else {
        await createUser({
          email: formData.email,
          nome_completo: formData.nome_completo,
          perfil: formData.perfil,
          usuario_sistema: formData.usuario_sistema,
          password: formData.password || 'Skip@Pass',
          passwordConfirm: formData.password || 'Skip@Pass',
        })
        toast({ title: 'Sucesso', description: 'Novo usuário criado com sucesso!' })
      }
      setUserModalOpen(false)
      fetchUsersList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    }
  }

  const handleSaveMemberAccess = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingMember) return

    try {
      await updateMemberSystemAccess(editingMember.id, {
        perfil: memberFormData.perfil,
        usuario_sistema: memberFormData.usuario_sistema,
      })
      toast({ title: 'Sucesso', description: 'Acesso do associado atualizado com sucesso!' })
      setEditMemberModalOpen(false)
      fetchUsersList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    }
  }

  const handleDelete = async (row: UnifiedUserRow) => {
    if (row.source === 'user' && row.originalUser) {
      const u = row.originalUser
      if (u.id === currentUser?.id) {
        toast({
          title: 'Atenção',
          description: 'Você não pode excluir seu próprio usuário logado.',
          variant: 'destructive',
        })
        return
      }
      if (!confirm(`Deseja realmente remover o usuário ${u.email}?`)) return

      try {
        await deleteUser(u.id)
        toast({ title: 'Usuário removido' })
        fetchUsersList()
      } catch (err: unknown) {
        toast({
          title: 'Erro',
          description: err instanceof Error ? err.message : 'Falha ao remover.',
          variant: 'destructive',
        })
      }
    } else if (row.source === 'member' && row.originalMember) {
      if (!confirm(`Deseja desativar o acesso ao sistema do associado ${row.nome}?`)) return
      try {
        await updateMemberSystemAccess(row.originalMember.id, { usuario_sistema: false })
        toast({ title: 'Acesso ao sistema removido para o associado' })
        fetchUsersList()
      } catch (err: unknown) {
        toast({
          title: 'Erro',
          description: err instanceof Error ? err.message : 'Falha ao remover acesso.',
          variant: 'destructive',
        })
      }
    }
  }

  const getPerfilBadge = (p?: PerfilType) => {
    if (p === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200">
          <ShieldAlert className="h-3 w-3" /> Administrador
        </span>
      )
    }
    if (p === 'analista') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
          <ShieldCheck className="h-3 w-3" /> Analista
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-teal-100 text-teal-800 border border-teal-200">
        <Shield className="h-3 w-3" /> Atendente
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <UserCog className="h-7 w-7 text-[#2E9E6B]" />
            Gerenciamento de Usuários do Sistema
          </h2>
          <p className="text-sm text-slate-500">
            Usuários manuais e associados com acesso habilitado ao sistema web, perfis e permissões.
          </p>
        </div>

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

      {/* Permissions Guide Info Box */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-xs grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-lg bg-purple-50/60 p-3 border border-purple-100">
          <strong className="text-purple-900 block font-semibold mb-1">Perfil Administrador</strong>
          <span className="text-purple-800">
            Acesso total: gerencia usuários, configurações, importação CSV, pagamentos, associados,
            benefícios e agenda.
          </span>
        </div>
        <div className="rounded-lg bg-blue-50/60 p-3 border border-blue-100">
          <strong className="text-blue-900 block font-semibold mb-1">Perfil Analista</strong>
          <span className="text-blue-800">
            Acesso operacional avançado: mensalidades, relatórios de cobrança, serviços, benefícios
            e associados.
          </span>
        </div>
        <div className="rounded-lg bg-teal-50/60 p-3 border border-teal-100">
          <strong className="text-teal-900 block font-semibold mb-1">Perfil Atendente</strong>
          <span className="text-teal-800">
            Atendimento na ponta: visualização e cadastro de associados e agenda semanal de
            atendimentos.
          </span>
        </div>
      </div>

      {/* Filtros e Barra de Pesquisa Instantânea */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Pesquisar por nome, CPF ou e-mail..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-9 text-xs"
          />
        </div>

        <div className="flex gap-2 items-center">
          <Select value={profileFilter} onValueChange={setProfileFilter}>
            <SelectTrigger className="w-[140px] h-9 text-xs">
              <SelectValue placeholder="Perfil" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos Perfis</SelectItem>
              <SelectItem value="admin">Administrador</SelectItem>
              <SelectItem value="analista">Analista</SelectItem>
              <SelectItem value="atendente">Atendente</SelectItem>
            </SelectContent>
          </Select>

          <Select value={originFilter} onValueChange={setOriginFilter}>
            <SelectTrigger className="w-[150px] h-9 text-xs">
              <SelectValue placeholder="Origem" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas Origens</SelectItem>
              <SelectItem value="usuarios">Usuários Manuais</SelectItem>
              <SelectItem value="associados">Associados</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Users & System Members Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th className="px-4 py-3">Nome / Usuário</th>
                <th className="px-3 py-3">CPF</th>
                <th className="px-3 py-3">E-mail</th>
                <th className="px-3 py-3">Perfil de Acesso</th>
                <th className="px-3 py-3">Origem / Vínculo</th>
                <th className="px-3 py-3">Acesso ao Sistema</th>
                <th className="px-3 py-3">Data Cadastro</th>
                <th className="px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Carregando usuários do sistema e associados...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Nenhum usuário ou associado encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isActive = row.usuario_sistema

                  return (
                    <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-[#1A2B3C]">
                        <div className="flex items-center gap-2">
                          {row.source === 'user' ? (
                            <UserIcon className="h-4 w-4 text-slate-500 shrink-0" />
                          ) : (
                            <Users className="h-4 w-4 text-[#2E9E6B] shrink-0" />
                          )}
                          <span>{row.nome}</span>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-slate-600 font-mono">{row.cpf}</td>

                      <td className="px-3 py-3 text-slate-600 font-mono">{row.email}</td>

                      <td className="px-3 py-3">{getPerfilBadge(row.perfil)}</td>

                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {row.source === 'user' && (
                            <Badge
                              variant="outline"
                              className="bg-slate-50 text-slate-700 border-slate-300 font-normal"
                            >
                              Usuário Manual
                            </Badge>
                          )}
                          {(row.source === 'member' || row.memberId) && (
                            <Link
                              to={`/associados/${row.memberId}`}
                              className="inline-flex items-center gap-1 text-xs text-[#0F3A4D] hover:text-[#2E9E6B] hover:underline font-medium"
                              title="Abrir ficha do associado"
                            >
                              <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 flex items-center gap-1">
                                Associado
                                <ExternalLink className="h-3 w-3" />
                              </Badge>
                            </Link>
                          )}
                        </div>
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

                      <td className="px-3 py-3 text-slate-500">
                        {row.created ? new Date(row.created).toLocaleDateString('pt-BR') : '-'}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {row.source === 'user' && row.originalUser && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleOpenEditUser(row.originalUser!)}
                                className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                                title="Editar Perfil"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleDelete(row)}
                                className="h-8 w-8 text-red-500 hover:bg-red-50"
                                title="Excluir Usuário"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}

                          {row.source === 'member' && row.originalMember && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleOpenEditMember(row.originalMember!)}
                                className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                                title="Editar Permissões do Associado"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleDelete(row)}
                                className="h-8 w-8 text-amber-600 hover:bg-amber-50"
                                title="Desativar Acesso ao Sistema"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Criar / Editar Usuário Manual */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              {editingUser ? 'Editar Usuário do Sistema' : 'Novo Usuário do Sistema'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveUser} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Nome Completo</label>
              <Input
                required
                value={formData.nome_completo}
                onChange={(e) => setFormData({ ...formData, nome_completo: e.target.value })}
                placeholder="Ex: João Silva"
                className="h-9"
              />
            </div>

            <div>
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
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Senha Inicial</label>
                <Input
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Padrão: Skip@Pass (mínimo 8 caracteres)"
                  className="h-9"
                />
              </div>
            )}

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Perfil de Acesso *</label>
              <Select
                value={formData.perfil}
                onValueChange={(val: PerfilType) => setFormData({ ...formData, perfil: val })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="atendente">Atendente (Associados & Serviços)</SelectItem>
                  <SelectItem value="analista">
                    Analista (Mensalidades, Benefícios & Agenda)
                  </SelectItem>
                  <SelectItem value="admin">Administrador (Acesso Irrestrito)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-200">
              <div>
                <span className="font-semibold text-slate-800 block">Usuário do Sistema</span>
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

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setUserModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]">
                Salvar Usuário
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Editar Acesso/Perfil de Associado */}
      <Dialog open={editMemberModalOpen} onOpenChange={setEditMemberModalOpen}>
        <DialogContent className="max-w-[480px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              Acesso ao Sistema do Associado
            </DialogTitle>
          </DialogHeader>

          {editingMember && (
            <form onSubmit={handleSaveMemberAccess} className="space-y-4 py-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-3 border border-slate-200 space-y-1">
                <p className="text-slate-800 font-semibold text-sm">{editingMember.nome}</p>
                <p className="text-slate-500 text-xs font-mono">
                  CPF: {editingMember.cpf ? formatCpf(editingMember.cpf) : 'Não informado'} |
                  E-mail: {editingMember.email || 'Não informado'}
                </p>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Perfil de Acesso *
                </label>
                <Select
                  value={memberFormData.perfil}
                  onValueChange={(val: PerfilType) =>
                    setMemberFormData({ ...memberFormData, perfil: val })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="atendente">Atendente (Associados & Serviços)</SelectItem>
                    <SelectItem value="analista">
                      Analista (Mensalidades, Benefícios & Agenda)
                    </SelectItem>
                    <SelectItem value="admin">Administrador (Acesso Irrestrito)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-200">
                <div>
                  <span className="font-semibold text-slate-800 block">
                    Acesso ao Sistema (Sim/Não)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Habilitar login e permissões no sistema web
                  </span>
                </div>
                <Switch
                  checked={memberFormData.usuario_sistema}
                  onCheckedChange={(checked) =>
                    setMemberFormData({ ...memberFormData, usuario_sistema: checked })
                  }
                />
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditMemberModalOpen(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" className="bg-[#2E9E6B] text-white hover:bg-[#258257]">
                  Atualizar Acesso
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

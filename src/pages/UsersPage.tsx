import React, { useState, useEffect, useCallback } from 'react'
import {
  UserCog,
  Plus,
  Shield,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  UserX,
  Mail,
  Edit2,
  Trash2,
} from 'lucide-react'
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
import { getUsers, updateUser, createUser, deleteUser } from '@/services/users'
import { User, PerfilType } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'

export default function UsersPage() {
  const { toast } = useToast()
  const { user: currentUser } = useAuth()

  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)

  // Modais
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

  const fetchUsersList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getUsers()
      setUsers(res)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar usuários',
        description: 'Não foi possível carregar os usuários.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchUsersList()
  }, [fetchUsersList])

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

  const handleOpenEdit = (u: User) => {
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

  const handleToggleAccess = async (u: User, currentVal: boolean) => {
    try {
      await updateUser(u.id, { usuario_sistema: !currentVal })
      toast({
        title: 'Acesso atualizado',
        description: `Usuário ${!currentVal ? 'habilitado' : 'desabilitado'} com sucesso.`,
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

  const handleSave = async (e: React.FormEvent) => {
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

  const handleDelete = async (u: User) => {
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
  }

  const getPerfilBadge = (p?: PerfilType) => {
    if (p === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-purple-100 text-purple-800">
          <ShieldAlert className="h-3 w-3" /> Administrador (Acesso Total)
        </span>
      )
    }
    if (p === 'analista') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-blue-100 text-blue-800">
          <ShieldCheck className="h-3 w-3" /> Analista (Financeiro & Serviços)
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-teal-100 text-teal-800">
        <Shield className="h-3 w-3" /> Atendente (Associados & Agenda)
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
            Controle de acessos, flag "Usuário do Sistema" e atribuição de perfis de permissão.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Novo Usuário
        </Button>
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

      {/* Users Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th className="px-4 py-3">Nome / Usuário</th>
                <th className="px-3 py-3">E-mail</th>
                <th className="px-3 py-3">Perfil de Acesso</th>
                <th className="px-3 py-3">Usuário do Sistema</th>
                <th className="px-3 py-3">Data Cadastro</th>
                <th className="px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Carregando usuários...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Nenhum usuário encontrado.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isActive = u.usuario_sistema !== false
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-[#1A2B3C]">
                        {u.nome_completo || u.name || 'Sem nome'}
                      </td>
                      <td className="px-3 py-3 text-slate-600 font-mono">{u.email}</td>
                      <td className="px-3 py-3">{getPerfilBadge(u.perfil)}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isActive}
                            onCheckedChange={() => handleToggleAccess(u, isActive)}
                          />
                          <span
                            className={
                              isActive
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-400 font-medium'
                            }
                          >
                            {isActive ? 'Sim (Habilitado)' : 'Não (Bloqueado)'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-500">
                        {u.created ? new Date(u.created).toLocaleDateString('pt-BR') : '-'}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEdit(u)}
                            className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                            title="Editar Perfil"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDelete(u)}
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
      </div>

      {/* Modal Criar / Editar Usuário */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              {editingUser ? 'Editar Usuário do Sistema' : 'Novo Usuário do Sistema'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2 text-xs">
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
    </div>
  )
}

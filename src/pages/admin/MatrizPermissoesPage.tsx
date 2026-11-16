import React, { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import {
  MENU_PERMISSIONS,
  PermissaoMenuKey,
  menusPorSecao,
  perfisDefault,
} from '@/lib/menuPermissions'
import pb from '@/lib/pocketbase/client'
import {
  getAllUserMenuPermissions,
  parseMenusField,
  saveUserMenuPermissions,
  UserMenuPermissionRecord,
} from '@/services/permissionsService'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'
import { Users as UsersIcon, ShieldCheck, Save, Search, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface UsuarioRow {
  id: string
  nome: string
  email: string
  perfil: string
  member_cpf?: string
  /** true quando o usuário já tem registro salvo na matriz (senão: padrão por perfil) */
  temRegistro: boolean
  /** true quando o usuário tem vínculo ativo na diretoria (afeta o padrão do Jurídico) */
  isDiretoria: boolean
}

const ALL_KEYS = MENU_PERMISSIONS.map((m) => m.key)

export const MatrizPermissoesPage: React.FC = () => {
  const { user: loggedUser } = useAuth()
  const { toast } = useToast()
  const { bumpVersion } = usePermissoes()
  const [usuarios, setUsuarios] = useState<UsuarioRow[]>([])
  const [permisssoes, setPermisssoes] = useState<Record<string, UserMenuPermissionRecord>>({})
  const [matrix, setMatrix] = useState<Record<string, Record<string, boolean>>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const list = await pb.collection('users').getFullList<{
        id: string
        nome_completo?: string
        name?: string
        email: string
        perfil?: string
        member_cpf?: string
      }>({ sort: 'nome_completo' })
      const usersRaw = list.map((u) => ({
        id: u.id,
        nome: u.nome_completo || u.name || u.email,
        email: u.email,
        perfil: u.perfil || 'atendente',
        member_cpf: u.member_cpf,
      }))

      const recs = await getAllUserMenuPermissions()
      const byUser: Record<string, UserMenuPermissionRecord> = {}
      for (const r of recs) byUser[r.user] = r

      // Diretoria (afeta o padrão do Jurídico) — só para usuários sem registro
      const semRegistro = usersRaw.filter((u) => !byUser[u.id])
      const diretoriaMap: Record<string, boolean> = {}
      await Promise.all(
        semRegistro.map(async (u) => {
          if (u.perfil === 'admin') return
          diretoriaMap[u.id] = await isUserDiretoriaOrAdmin(u.member_cpf, u.perfil).catch(
            () => false,
          )
        }),
      )

      const users: UsuarioRow[] = usersRaw.map((u) => ({
        ...u,
        temRegistro: Boolean(byUser[u.id]),
        isDiretoria: Boolean(diretoriaMap[u.id]),
      }))
      setUsuarios(users)
      setPermisssoes(byUser)

      const m: Record<string, Record<string, boolean>> = {}
      for (const u of users) {
        const rec = byUser[u.id]
        // Sem registro salvo: pré-marcado com o comportamento ATUAL (por perfil + diretoria),
        // de forma que salvar sem editar nada não muda o acesso de ninguém.
        const menus = rec ? parseMenusField(rec.menus) : perfisDefault(u.perfil, u.isDiretoria)
        const row: Record<string, boolean> = {}
        for (const k of ALL_KEYS) {
          // Admin sempre marcado (linha/coluna travada)
          row[k] = u.perfil === 'admin' ? true : menus.includes(k)
        }
        m[u.id] = row
      }
      setMatrix(m)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar',
        description: 'Não foi possível carregar usuários e permissões.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const usuariosFiltrados = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return usuarios
    return usuarios.filter(
      (u) =>
        u.nome.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.perfil.toLowerCase().includes(q),
    )
  }, [usuarios, search])

  const toggleCell = (userId: string, key: PermissaoMenuKey, value: boolean) => {
    setMatrix((prev) => ({
      ...prev,
      [userId]: { ...prev[userId], [key]: value },
    }))
  }

  const toggleRow = (key: PermissaoMenuKey, value: boolean) => {
    setMatrix((prev) => {
      const next: Record<string, Record<string, boolean>> = { ...prev }
      for (const u of usuarios) {
        if (u.perfil === 'admin') continue
        next[u.id] = { ...next[u.id], [key]: value }
      }
      return next
    })
  }

  const toggleAll = (value: boolean) => {
    setMatrix((prev) => {
      const next: Record<string, Record<string, boolean>> = { ...prev }
      for (const u of usuarios) {
        if (u.perfil === 'admin') continue
        const row: Record<string, boolean> = {}
        for (const k of ALL_KEYS) row[k] = value
        next[u.id] = row
      }
      return next
    })
  }

  const toggleColumn = (userId: string, value: boolean) => {
    setMatrix((prev) => {
      const row: Record<string, boolean> = {}
      for (const k of ALL_KEYS) row[k] = value
      return { ...prev, [userId]: row }
    })
  }

  const nonAdmin = usuarios.filter((u) => u.perfil !== 'admin')

  const isColumnChecked = (u: UsuarioRow) => {
    if (u.perfil === 'admin') return true
    return ALL_KEYS.every((k) => matrix[u.id]?.[k])
  }

  const isRowChecked = (key: PermissaoMenuKey) => {
    if (nonAdmin.length === 0) return false
    return nonAdmin.every((u) => matrix[u.id]?.[key])
  }

  const isAllChecked = () => {
    if (nonAdmin.length === 0) return false
    return nonAdmin.every((u) => ALL_KEYS.every((k) => matrix[u.id]?.[k]))
  }

  const salvar = async () => {
    setSaving(true)
    try {
      let alterados = 0
      for (const u of usuarios) {
        if (u.perfil === 'admin') continue // admin sempre tem acesso total
        const row = matrix[u.id]
        if (!row) continue
        const menus = ALL_KEYS.filter((k) => row[k])
        const existing = permisssoes[u.id]
        if (existing && parseMenusField(existing.menus).join(',') === menus.join(',')) {
          continue // sem mudança
        }
        await saveUserMenuPermissions(u.id, menus, loggedUser?.id)
        alterados++
      }
      toast({
        title: 'Permissões salvas',
        description: alterados
          ? `Matriz atualizada para ${alterados} usuário(s).`
          : 'Nenhuma alteração pendente.',
      })
      bumpVersion()
      await carregar()
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao salvar',
        description: 'Não foi possível salvar a matriz de permissões.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const secoes = menusPorSecao()

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-[#2E9E6B]" />
          <p className="text-sm text-slate-500">Carregando matriz de permissões...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-[#2E9E6B]" />
              <div>
                <CardTitle className="text-lg">Matriz de Permissões</CardTitle>
                <p className="text-xs text-slate-500">
                  Definição de acesso aos menus POR USUÁRIO. Admin sempre com acesso total.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Buscar usuário..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 w-56"
                />
              </div>
              <Button
                onClick={salvar}
                disabled={saving}
                className="bg-[#2E9E6B] hover:bg-[#278559]"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-2" />
                )}
                Salvar
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-auto max-h-[65vh] border-t">
            <table className="w-full min-w-max text-sm border-collapse">
              <thead className="sticky top-0 z-20 bg-slate-100 shadow-sm">
                <tr>
                  <th className="sticky left-0 z-30 bg-slate-100 px-3 py-2 text-left font-semibold text-slate-700 min-w-[220px] border-b border-r">
                    Menu
                  </th>
                  <th className="px-2 py-2 border-b text-center min-w-[44px]">
                    <Checkbox
                      checked={isAllChecked()}
                      onCheckedChange={(v) => toggleAll(Boolean(v))}
                      aria-label="Todos os menus para todos os usuários"
                    />
                    <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                      Todos
                    </span>
                  </th>
                  {usuariosFiltrados.map((u) => (
                    <th
                      key={u.id}
                      className="px-2 py-2 border-b border-l text-center min-w-[110px] max-w-[130px]"
                    >
                      <div className="flex flex-col items-center gap-0.5">
                        <span
                          className="truncate text-xs font-semibold text-slate-800 w-full"
                          title={u.nome}
                        >
                          {u.nome}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[9px] px-1 py-0',
                            u.perfil === 'admin'
                              ? 'bg-[#2E9E6B]/10 text-[#2E9E6B] border-[#2E9E6B]/30'
                              : 'text-slate-500',
                          )}
                        >
                          {u.perfil}
                        </Badge>
                        {u.perfil === 'admin' ? (
                          <span className="text-[9px] text-slate-400 mt-0.5">acesso total</span>
                        ) : (
                          <label className="flex items-center gap-1 mt-0.5 cursor-pointer">
                            <Checkbox
                              checked={isColumnChecked(u)}
                              onCheckedChange={(v) => toggleColumn(u.id, Boolean(v))}
                              aria-label={`Todos os menus para ${u.nome}`}
                            />
                            <span className="text-[10px] font-normal text-slate-500">Todos</span>
                          </label>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {secoes.map(({ section, menus }) => (
                  <Fragment key={section}>
                    <tr className="bg-slate-50">
                      <td
                        colSpan={usuariosFiltrados.length + 2}
                        className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b"
                      >
                        <span className="flex items-center gap-1.5">
                          <UsersIcon className="h-3 w-3" />
                          {section}
                        </span>
                      </td>
                    </tr>
                    {menus.map((m) => (
                      <tr key={m.key} className="hover:bg-teal-50/40">
                        <td className="sticky left-0 z-10 bg-white px-3 py-1.5 border-b border-r text-sm text-slate-700">
                          {m.label}
                        </td>
                        <td className="px-2 py-1.5 border-b text-center">
                          <Checkbox
                            checked={isRowChecked(m.key)}
                            onCheckedChange={(v) => toggleRow(m.key, Boolean(v))}
                            aria-label={`Todos para ${m.label}`}
                          />
                        </td>
                        {usuariosFiltrados.map((u) => {
                          const isAdmin = u.perfil === 'admin'
                          return (
                            <td key={u.id} className="px-2 py-1.5 border-b border-l text-center">
                              <Checkbox
                                checked={Boolean(matrix[u.id]?.[m.key])}
                                disabled={isAdmin}
                                onCheckedChange={(v) => toggleCell(u.id, m.key, Boolean(v))}
                                aria-label={`${u.nome} - ${m.label}`}
                              />
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-slate-400">
        {MENU_PERMISSIONS.length} menus × {usuarios.length} usuários. "Todos" na linha
        marca/desmarca aquele menu para todos os usuários; o "Todos" no cabeçalho de cada coluna
        marca/desmarca todos os menus daquele usuário; o "Todos" geral (canto superior)
        marca/desmarca tudo. Admin sempre tem acesso total (coluna travada). As mudanças valem para
        os usuários após recarregar a página.
      </p>
    </div>
  )
}

export default MatrizPermissoesPage

import { useEffect, useState, useContext, createContext, ReactNode, useMemo } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { PermissaoMenuKey, perfisDefault } from '@/lib/menuPermissions'
import {
  getAllUserMenuPermissions,
  parseMenusField,
  UserMenuPermissionRecord,
} from '@/services/permissionsService'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'

/**
 * Contexto global de permissões de menu POR USUÁRIO (Matriz de Permissões).
 *
 * - admin: sempre todas as chaves (menusPermitidos === null significa "tudo").
 * - Com registro salvo na matriz: exatamente as chaves marcadas.
 * - Sem registro: comportamento atual (derivado do perfil + diretoria) => null.
 *
 * `menusPermitidos === null` NÃO significa acesso total (exceto para admin):
 * significa "sem registro na matriz — usar o padrão por perfil", calculado
 * pelos consumidores via perfisDefault/perfilDefaultPara. Recarrega quando o
 * usuário logado muda ou quando a Matriz de Permissões salva (bumpVersion).
 */

interface PermissoesContextValue {
  /** null = sem registro na matriz (usar padrão por perfil); admin => null também */
  menusPermitidos: PermissaoMenuKey[] | null
  temRegistro: boolean
  isDiretoria: boolean
  loading: boolean
  bumpVersion: () => void
}

const PermissoesContext = createContext<PermissoesContextValue>({
  menusPermitidos: null,
  temRegistro: false,
  isDiretoria: false,
  loading: true,
  bumpVersion: () => {},
})

export const PermissoesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, perfil, isAuthenticated } = useAuth()
  const [all, setAll] = useState<UserMenuPermissionRecord[]>([])
  const [isDiretoria, setIsDiretoria] = useState(false)
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)

  const bumpVersion = () => setVersion((v) => v + 1)

  useEffect(() => {
    let active = true
    if (user && perfil !== 'admin') {
      isUserDiretoriaOrAdmin(user.member_cpf, perfil)
        .then((res) => {
          if (active) setIsDiretoria(res)
        })
        .catch(() => {
          if (active) setIsDiretoria(false)
        })
    } else {
      setIsDiretoria(false)
    }
    return () => {
      active = false
    }
  }, [user, perfil])

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!isAuthenticated) {
        setAll([])
        setLoading(false)
        return
      }
      try {
        const recs = await getAllUserMenuPermissions()
        if (active) setAll(recs)
      } catch {
        if (active) setAll([])
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [isAuthenticated, version])

  const value = useMemo<PermissoesContextValue>(() => {
    if (!user || perfil === 'admin') {
      return { menusPermitidos: null, temRegistro: false, isDiretoria, loading, bumpVersion }
    }
    const rec = all.find((r) => r.user === user.id)
    return {
      menusPermitidos: rec ? parseMenusField(rec.menus) : null,
      temRegistro: Boolean(rec),
      isDiretoria,
      loading,
      bumpVersion,
    }
  }, [user, perfil, all, isDiretoria, loading])

  return <PermissoesContext.Provider value={value}>{children}</PermissoesContext.Provider>
}

export function usePermissoes(): PermissoesContextValue {
  return useContext(PermissoesContext)
}

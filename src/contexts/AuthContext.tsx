import React, { createContext, useContext, useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { User, PerfilType } from '@/types/association'

interface AuthContextType {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  perfil: PerfilType
  login: (email: string, pass: string) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const mapAuthModel = (model: unknown): User | null => {
    if (!model) return null
    const m = model as Record<string, unknown>
    return {
      id: String(m.id || ''),
      email: String(m.email || ''),
      name: String(m.name || ''),
      nome_completo: String(m.nome_completo || m.name || ''),
      perfil: (m.perfil as PerfilType) || 'atendente',
      usuario_sistema: Boolean(m.usuario_sistema ?? true),
      must_change_password: Boolean(m.must_change_password),
      avatar: String(m.avatar || ''),
      created: String(m.created || ''),
      updated: String(m.updated || ''),
    }
  }

  const refreshUser = async () => {
    if (pb.authStore.isValid && pb.authStore.record) {
      try {
        // Tenta renovar o token e dados via authRefresh() se possível
        try {
          const authRefreshData = await pb.collection('users').authRefresh<User>()
          if (authRefreshData?.record) {
            setUser(authRefreshData.record)
            return
          }
        } catch (refreshErr: unknown) {
          // Se authRefresh falhou por 401 ou 404, o token no servidor expirou ou foi invalidado
          const status =
            refreshErr && typeof refreshErr === 'object' && 'status' in refreshErr
              ? Number((refreshErr as { status?: unknown }).status)
              : 0
          if (status === 401 || status === 404) {
            console.warn(
              '[AuthContext] Sessão rejeitada pelo backend (401/404) ao renovar token:',
              refreshErr,
            )
            // Não limpamos silenciosamente se o usuário ainda tem o record; tentamos buscar getOne
          }
        }

        const refreshed = await pb.collection('users').getOne<User>(pb.authStore.record.id)
        setUser(refreshed)
      } catch (err: unknown) {
        const status =
          err && typeof err === 'object' && 'status' in err
            ? Number((err as { status?: unknown }).status)
            : 0

        // Se o backend explicitamente retornou 401/404 na leitura do perfil com o token atual,
        // a sessão está irrevogavelmente inválida no servidor.
        if (status === 401 || status === 404) {
          console.error(
            '[AuthContext] Sessão do usuário não é mais válida no backend (status ' + status + ').',
          )
          pb.authStore.clear()
          setUser(null)
          return
        }

        // Para falhas pontuais de rede (offline, timeout), mantém o modelo que já estava em memória
        setUser(mapAuthModel(pb.authStore.record))
      }
    } else {
      setUser(null)
    }
  }

  useEffect(() => {
    if (pb.authStore.isValid && pb.authStore.record) {
      setUser(mapAuthModel(pb.authStore.record))
      refreshUser()
    } else {
      setUser(null)
    }
    setIsLoading(false)

    const unsubscribe = pb.authStore.onChange((_token, model) => {
      setUser(mapAuthModel(model))
    })

    return () => {
      unsubscribe()
    }
  }, [])

  const login = async (email: string, pass: string) => {
    const authData = await pb.collection('users').authWithPassword<User>(email, pass)
    setUser(authData.record)
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
  }

  const perfil = user?.perfil || 'atendente'

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user && pb.authStore.isValid,
        isLoading,
        perfil,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

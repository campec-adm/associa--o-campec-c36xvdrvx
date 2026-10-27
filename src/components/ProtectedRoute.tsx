import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { PerfilType } from '@/types/association'
import { Loader2 } from 'lucide-react'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'
import { useToast } from '@/hooks/use-toast'

interface ProtectedRouteProps {
  children: React.ReactNode
  allowedPerfis?: PerfilType[]
  allowDiretoria?: boolean
  redirectTo?: string
  deniedMessage?: string
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  allowedPerfis,
  allowDiretoria,
  redirectTo = '/servicos',
  deniedMessage,
}) => {
  const { isAuthenticated, isLoading, perfil, user } = useAuth()
  const location = useLocation()
  const { toast } = useToast()
  const [isDiretoria, setIsDiretoria] = React.useState<boolean | null>(null)
  const deniedToastFiredRef = React.useRef(false)

  React.useEffect(() => {
    let active = true
    // Se o perfil é admin ou se o perfil já está explicitamente na lista de allowedPerfis,
    // não precisamos consultar a coleção 'diretoria'
    if (allowDiretoria && user && perfil !== 'admin') {
      if (allowedPerfis && allowedPerfis.includes(perfil)) {
        setIsDiretoria(false)
        return
      }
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
  }, [allowDiretoria, user, perfil, allowedPerfis])

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#F5F7FA]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
          <p className="text-sm font-medium text-[#5A6D7E]">Carregando sistema de gestão...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        state={{
          from: location,
          sessionExpired: Boolean(pb.authStore.token && !pb.authStore.isValid),
        }}
        replace
      />
    )
  }

  // Se o usuário precisa obrigatoriamente trocar de senha (primeiro acesso ou reset administrativo),
  // a tela de layout ou a rota protegida exibirá o ChangePasswordModal de modo bloqueante.
  // Deixamos a renderização prosseguir para o Layout onde o modal bloqueante é montado.

  // Verifica se o usuário tem flag de acesso ao sistema
  if (user && user.usuario_sistema === false) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#F5F7FA] p-6">
        <div className="max-w-md rounded-xl bg-white p-8 text-center shadow-lg border border-red-100">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-[#C0392B]">
            <span className="text-2xl font-bold">!</span>
          </div>
          <h2 className="text-xl font-bold text-[#1A2B3C]">Acesso Bloqueado</h2>
          <p className="mt-2 text-sm text-[#5A6D7E]">
            Seu usuário está configurado como sem acesso ao sistema (Usuário do Sistema: Não). Entre
            em contato com um administrador da associação.
          </p>
        </div>
      </div>
    )
  }

  // Se precisa verificar se é membro da diretoria e ainda está checando
  if (allowDiretoria && perfil !== 'admin' && isDiretoria === null) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#F5F7FA]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
          <p className="text-sm font-medium text-[#5A6D7E]">Verificando permissões de acesso...</p>
        </div>
      </div>
    )
  }

  const hasPerfilAccess = allowedPerfis ? allowedPerfis.includes(perfil) : true
  const hasDiretoriaAccess = allowDiretoria ? Boolean(isDiretoria) : false

  if (allowedPerfis && !hasPerfilAccess && !hasDiretoriaAccess) {
    const finalMessage =
      deniedMessage || 'Acesso restrito: você não possui permissão para acessar este módulo.'

    if (!deniedToastFiredRef.current) {
      deniedToastFiredRef.current = true
      toast({
        title: 'Acesso Restrito',
        description: finalMessage,
        variant: 'destructive',
      })
    }

    // Se o usuário tentar acessar um módulo restrito e a rota destino padrão for '/',
    // evitamos jogar na raiz silenciosamente para perfis que utilizam a agenda
    const targetRedirect =
      redirectTo === '/' && perfil === 'profissional' ? '/servicos' : redirectTo

    return (
      <Navigate
        to={targetRedirect}
        state={{
          accessDenied: true,
          message: finalMessage,
          from: location,
        }}
        replace
      />
    )
  }

  return <>{children}</>
}

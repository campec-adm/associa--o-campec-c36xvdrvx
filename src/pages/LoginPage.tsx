import React, { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Lock, Mail, Loader2, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { login } = useAuth()
  const { toast } = useToast()

  const [email, setEmail] = useState('saccampec@gmail.com')
  const [password, setPassword] = useState('Skip@Pass')
  const [loading, setLoading] = useState(false)

  const locationState = location.state as {
    from?: { pathname: string }
    sessionExpired?: boolean
  } | null
  const from = locationState?.from?.pathname || '/'
  const sessionExpired = Boolean(locationState?.sessionExpired)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      await login(email, password)
      toast({
        title: 'Bem-vindo(a)!',
        description: 'Login efetuado com sucesso no sistema.',
      })
      navigate(from, { replace: true })
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Falha no login',
        description: 'E-mail ou senha incorretos. Verifique suas credenciais.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA] px-4 py-12">
      <div className="w-full max-w-md space-y-8 rounded-2xl bg-white p-8 shadow-xl border border-slate-200">
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white p-1 shadow-md border border-slate-200">
            <img src="/logo-campec.png" alt="Logo CAMPEC" className="h-12 w-auto object-contain" />
          </div>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-[#0F3A4D]">CAMPEC</h2>
          <p className="text-xs font-medium text-slate-500">
            Associação dos Policiais Militares &bull; SACCAMPEC
          </p>
        </div>

        {sessionExpired && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex items-start gap-2">
            <Lock className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <span>
              Sua credencial de acesso foi alterada ou expirou. Por favor, entre novamente para
              continuar com sua nova senha.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-slate-700">E-mail de Acesso</Label>
              <div className="relative mt-1">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="saccampec@gmail.com"
                  className="pl-9 h-11 text-xs sm:text-sm"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Senha</Label>
              <div className="mt-1">
                <PasswordInput
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  startIcon={<Lock className="h-4 w-4" />}
                  className="h-11 text-xs sm:text-sm"
                  disabled={loading}
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-teal-50/70 p-3 text-xs text-teal-900 border border-teal-200/60">
            <div className="font-semibold mb-1">Acesso Padrão de Administrador:</div>
            <div>
              E-mail: <strong>saccampec@gmail.com</strong>
            </div>
            <div>
              Senha: <strong>Skip@Pass</strong>
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] font-semibold text-sm gap-2 shadow-md"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Entrando...
              </>
            ) : (
              <>
                Acessar Sistema
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="text-center text-[11px] text-slate-400">
          Ambiente restrito aos associados e colaboradores autorizados.
        </div>
      </div>
    </div>
  )
}

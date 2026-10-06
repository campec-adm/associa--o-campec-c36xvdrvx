import React, { useState } from 'react'
import {
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { changeOwnPassword } from '@/services/users'

interface ChangePasswordModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isEnforced?: boolean
  onSuccess?: () => void
}

export function ChangePasswordModal({
  open,
  onOpenChange,
  isEnforced = false,
  onSuccess,
}: ChangePasswordModalProps) {
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [showOldPassword, setShowOldPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const resetForm = () => {
    setOldPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowOldPassword(false)
    setShowNewPassword(false)
    setShowConfirmPassword(false)
    setErrorMsg(null)
    setSuccess(false)
  }

  const handleClose = () => {
    if (isEnforced) {
      // Quando forçado (primeiro acesso / troca obrigatória), não permite fechar sem concluir
      return
    }
    resetForm()
    onOpenChange(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!user?.id) {
      setErrorMsg('Sessão inválida. Por favor, recarregue a página.')
      return
    }

    if (!oldPassword.trim()) {
      setErrorMsg('Informe a sua senha atual.')
      return
    }

    if (!newPassword.trim()) {
      setErrorMsg('Informe a nova senha desejada.')
      return
    }

    if (newPassword.length < 6) {
      setErrorMsg('A nova senha deve possuir pelo menos 6 caracteres.')
      return
    }

    if (newPassword === oldPassword) {
      setErrorMsg('A nova senha deve ser diferente da senha atual.')
      return
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('A confirmação da nova senha não coincide.')
      return
    }

    setLoading(true)
    try {
      await changeOwnPassword(user.id, oldPassword, newPassword)
      // Após a troca e reautenticação automática no service, atualiza o usuário no contexto
      await refreshUser()
      setSuccess(true)
      toast({
        title: 'Senha definida com sucesso!',
        description: 'Sua nova senha foi salva com segurança e seu acesso foi mantido ativo.',
      })
      setTimeout(() => {
        resetForm()
        onOpenChange(false)
        if (onSuccess) onSuccess()
      }, 1500)
    } catch (err: unknown) {
      console.error('Erro ao alterar senha:', err)
      const message =
        err && typeof err === 'object' && 'response' in err
          ? JSON.stringify((err as { response?: unknown }).response)
          : err instanceof Error
            ? err.message
            : String(err)

      if (
        message.toLowerCase().includes('oldpassword') ||
        message.toLowerCase().includes('failed to authenticate') ||
        message.toLowerCase().includes('invalid old password')
      ) {
        setErrorMsg('A senha atual informada está incorreta. Verifique e tente novamente.')
      } else if (message.toLowerCase().includes('min')) {
        setErrorMsg('A nova senha não atende aos requisitos mínimos de tamanho.')
      } else {
        setErrorMsg('Não foi possível alterar sua senha. Verifique se a senha atual está correta.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val) {
          if (isEnforced) return
          handleClose()
        } else {
          onOpenChange(val)
        }
      }}
    >
      <DialogContent
        className="max-w-[460px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl"
        onPointerDownOutside={(e) => {
          if (isEnforced) e.preventDefault()
        }}
        onEscapeKeyDown={(e) => {
          if (isEnforced) e.preventDefault()
        }}
      >
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-100 mt-0.5">
              <KeyRound className="h-5 w-5 text-[#2E9E6B]" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-[#0F3A4D]">
                {isEnforced ? 'Definir Nova Senha — Primeiro Acesso' : 'Alterar Minha Senha'}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {isEnforced
                  ? 'Por segurança, defina sua própria senha pessoal antes de continuar no sistema.'
                  : user?.email || 'Atualize a senha de acesso à sua conta'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {success ? (
          <div className="py-6 flex flex-col items-center justify-center text-center space-y-2">
            <div className="h-12 w-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h4 className="text-sm font-semibold text-slate-900">Senha alterada com sucesso!</h4>
            <p className="text-xs text-slate-500">
              Sua sessão continua ativa e seus próximos logins usarão a nova credencial.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            {errorMsg && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Senha Atual */}
            <div className="space-y-1.5">
              <Label htmlFor="old-password" className="text-xs font-semibold text-slate-700">
                Senha Atual *
              </Label>
              <div className="relative">
                <Input
                  id="old-password"
                  type={showOldPassword ? 'text' : 'password'}
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder="Digite sua senha atual"
                  disabled={loading}
                  required
                  className="pr-10 text-xs h-9"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowOldPassword(!showOldPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showOldPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Nova Senha */}
            <div className="space-y-1.5">
              <Label htmlFor="new-password" className="text-xs font-semibold text-slate-700">
                Nova Senha *
              </Label>
              <div className="relative">
                <Input
                  id="new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo de 6 caracteres"
                  disabled={loading}
                  required
                  className="pr-10 text-xs h-9"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Confirmar Nova Senha */}
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password" className="text-xs font-semibold text-slate-700">
                Confirmar Nova Senha *
              </Label>
              <div className="relative">
                <Input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a nova senha"
                  disabled={loading}
                  required
                  className="pr-10 text-xs h-9"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {isEnforced && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Este é o seu primeiro acesso (ou sua senha foi reiniciada pelo administrador).
                  Defina uma senha pessoal segura para liberar seu acesso às funções do sistema.
                </span>
              </div>
            )}

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-500 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#2E9E6B] shrink-0" />
              <span>A nova senha deve ter no mínimo 6 caracteres e ser diferente da atual.</span>
            </div>

            <DialogFooter className="pt-2 gap-2 sm:gap-0">
              {!isEnforced && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={handleClose}
                  className="text-xs h-9"
                >
                  Cancelar
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={loading}
                className={`bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] text-xs h-9 gap-1.5 ${isEnforced ? 'w-full' : ''}`}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : isEnforced ? (
                  'Salvar e Acessar o Sistema'
                ) : (
                  'Salvar Nova Senha'
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

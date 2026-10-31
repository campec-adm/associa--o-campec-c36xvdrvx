import React, { useState } from 'react'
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
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
} from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { sendFuneralInfoEmail } from '@/services/funeralPublicService'
import { Member } from '@/types/association'

export interface SendFuneralEmailModalProps {
  isOpen: boolean
  onClose: () => void
  member?: Member | null
}

export function SendFuneralEmailModal({ isOpen, onClose, member }: SendFuneralEmailModalProps) {
  const { toast } = useToast()
  const [email, setEmail] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [smtpWarning, setSmtpWarning] = useState<string | null>(null)
  const [publicUrlCopied, setPublicUrlCopied] = useState(false)

  const publicUrl = `${window.location.origin}/auxilio-funeral`

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setPublicUrlCopied(true)
      toast({
        title: 'Link copiado!',
        description: 'Link público copiado para a área de transferência.',
      })
      setTimeout(() => setPublicUrlCopied(false), 3000)
    } catch (_) {
      toast({
        title: 'Falha ao copiar',
        description: publicUrl,
      })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSmtpWarning(null)

    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
      toast({
        title: 'E-mail inválido',
        description: 'Por favor, digite um endereço de e-mail válido.',
        variant: 'destructive',
      })
      return
    }

    setIsSending(true)
    try {
      const res = await sendFuneralInfoEmail({
        targetEmail: cleanEmail,
        memberName: member?.nome,
        memberCpf: member?.cpf,
      })

      if (res.success) {
        toast({
          title: 'E-mail enviado com sucesso!',
          description: `As orientações com o link público foram enviadas para ${cleanEmail}.`,
        })
        setEmail('')
        onClose()
      } else {
        // Falha graciosa (ex.: SMTP do saccampec@gmail.com ainda não configurado)
        setSmtpWarning(
          res.message ||
            'O registro foi gravado no sistema, porém o servidor SMTP oficial (saccampec@gmail.com) ainda não está configurado. Copie o link abaixo para enviar manualmente ao interessado.',
        )
        toast({
          title: 'Aviso de envio de e-mail',
          description:
            'O envio automático requer a configuração do SMTP oficial. O link pode ser copiado abaixo.',
          variant: 'default',
        })
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar envio.'
      setSmtpWarning(
        `Falha ao processar o envio: ${msg}. Você pode copiar o link público diretamente.`,
      )
    } finally {
      setIsSending(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          setSmtpWarning(null)
          onClose()
        }
      }}
    >
      <DialogContent className="max-w-md rounded-2xl p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-800 text-white shadow-xs">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900">
                Enviar link por e-mail
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Orientações do Auxílio Funeral do Titular
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {member && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-600">
              Atendimento referente a: <strong className="text-slate-900">{member.nome}</strong>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="target-email" className="text-xs font-semibold text-slate-700">
              E-mail do Interessado / Solicitante <span className="text-red-500">*</span>
            </Label>
            <Input
              id="target-email"
              type="email"
              placeholder="interessado@exemplo.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (smtpWarning) setSmtpWarning(null)
              }}
              required
              autoFocus
              className="h-10 text-xs text-slate-900"
            />
            <p className="text-[11px] text-slate-500">
              O sistema enviará uma mensagem contendo o link da página pública{' '}
              <code>/auxilio-funeral</code>.
            </p>
          </div>

          {/* Mensagem clara quando SMTP não estiver ativo */}
          {smtpWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  <strong className="block font-bold">
                    Servidor SMTP Pendente de Configuração
                  </strong>
                  <p className="text-[11.5px] text-slate-700">{smtpWarning}</p>
                </div>
              </div>
            </div>
          )}

          {/* Opção rápida de cópia direta do link público */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 block">
              Link da Página Pública:
            </span>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={publicUrl}
                className="h-8 text-xs font-mono bg-white text-slate-700 border-slate-200"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyLink}
                className="h-8 text-xs shrink-0 gap-1"
                title="Copiar link"
              >
                {publicUrlCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <DialogFooter className="pt-2 flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSending}
              className="text-xs h-9"
            >
              Fechar
            </Button>
            <Button
              type="submit"
              disabled={isSending || !email}
              className="bg-teal-800 hover:bg-teal-900 text-white text-xs h-9 gap-1.5 font-semibold"
            >
              {isSending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Enviando...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Disparar E-mail</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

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
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { LegalCaseEventTipo } from '@/types/association'
import { createLegalCaseEvent } from '@/services/legalCases'
import { useAuth } from '@/contexts/AuthContext'
import { Calendar, Mail, UserCheck, Loader2 } from 'lucide-react'

interface NewLegalCaseEventModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  caseId: string
  onSuccess: () => void
}

export const NewLegalCaseEventModal: React.FC<NewLegalCaseEventModalProps> = ({
  open,
  onOpenChange,
  caseId,
  onSuccess,
}) => {
  const { user } = useAuth()
  const todayStr = new Date().toISOString().slice(0, 10)

  const [tipo, setTipo] = useState<LegalCaseEventTipo>('atendimento')
  const [data, setData] = useState(todayStr)
  const [descricao, setDescricao] = useState('')
  const [autor, setAutor] = useState(user?.nome_completo || user?.name || user?.email || 'Operador')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!descricao.trim()) {
      alert('Informe a descrição do evento.')
      return
    }

    setSubmitting(true)
    try {
      await createLegalCaseEvent({
        case: caseId,
        tipo,
        data,
        descricao,
        autor,
      })

      // Limpar formulário
      setDescricao('')
      setTipo('atendimento')
      setData(todayStr)
      onSuccess()
      onOpenChange(false)
    } catch (err: unknown) {
      console.error('Erro ao registrar evento:', err)
      alert(err instanceof Error ? err.message : 'Falha ao registrar evento.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-200">
              <Calendar className="h-5 w-5 text-teal-700" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-[#0F3A4D]">
                Registrar no Histórico
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Adicione um atendimento presencial/remoto ou uma troca de e-mails.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium text-slate-700">Tipo de Evento *</Label>
              <Select value={tipo} onValueChange={(v: LegalCaseEventTipo) => setTipo(v)}>
                <SelectTrigger className="text-xs h-9 mt-1 bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="atendimento">
                    <span className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Atendimento
                    </span>
                  </SelectItem>
                  <SelectItem value="email">
                    <span className="flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-blue-600" />
                      Troca de E-mails
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-medium text-slate-700">Data do Evento *</Label>
              <Input
                type="date"
                required
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="text-xs bg-white h-9 mt-1"
              />
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium text-slate-700">Autor / Responsável</Label>
            <Input
              value={autor}
              onChange={(e) => setAutor(e.target.value)}
              placeholder="Nome de quem realizou o atendimento ou enviou o e-mail"
              className="text-xs bg-white h-9 mt-1"
            />
          </div>

          <div>
            <Label className="text-xs font-medium text-slate-700">
              Descrição / Resumo do Registro *
            </Label>
            <Textarea
              required
              rows={4}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder={
                tipo === 'email'
                  ? 'Ex: Enviado e-mail solicitando cópia dos contracheques para instrução do pedido...'
                  : 'Ex: Realizado atendimento presencial com o associado. Esclarecidas dúvidas sobre os prazos...'
              }
              className="text-xs bg-white mt-1 resize-none"
            />
          </div>

          <DialogFooter className="pt-2 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Registrar Evento'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default NewLegalCaseEventModal

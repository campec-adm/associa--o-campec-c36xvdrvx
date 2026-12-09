import { useState } from 'react'
import { Mail, Send, Loader2, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import {
  preverAvisoBoletosDuplicados,
  dispararAvisoBoletosDuplicados,
  type SemEmailItem,
  type FalhaItem,
} from '@/services/avisoBoletosDuplicados'

/**
 * 0.0.429 — Botão "Avisar associados (boletos duplicados)" na aba Duplicados
 * Cancelados (Asaas) de /financeiro. Fluxo:
 *  1. Clique abre o modal buscando a PRÉ-VISUALIZAÇÃO (sem envio): N a enviar,
 *     lista de quem não tem e-mail, quem já recebeu.
 *  2. "Confirma envio para N associados?" — botão de confirmação dispara o POST
 *     com confirmar=true.
 *  3. Resposta/trilha: enviados, sem e-mail (nome/CPF), falhas.
 */
export function AvisoBoletosDuplicadosButton() {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [carregando, setCarregando] = useState(false)
  const [carregado, setCarregado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [previsao, setPrevisao] = useState<{
    total_cpfs: number
    a_enviar: number
    ja_enviados: number
    total_boletos: number
    sem_email: SemEmailItem[]
    sem_member: SemEmailItem[]
  } | null>(null)
  const [resultado, setResultado] = useState<{
    enviados: number
    sem_email: SemEmailItem[]
    falhas: FalhaItem[]
    ja_enviados_antes: number
  } | null>(null)

  const carregarPrevisao = async () => {
    const prev = await preverAvisoBoletosDuplicados()
    setPrevisao({
      total_cpfs: prev.total_cpfs,
      a_enviar: prev.a_enviar,
      ja_enviados: prev.ja_enviados,
      total_boletos: prev.total_boletos,
      sem_email: prev.sem_email || [],
      sem_member: prev.sem_member || [],
    })
    setCarregado(true)
  }

  const abrirModal = async () => {
    setOpen(true)
    setCarregando(true)
    setCarregado(false)
    setPrevisao(null)
    setResultado(null)
    try {
      await carregarPrevisao()
    } catch (err) {
      toast({
        title: 'Erro ao carregar pré-visualização',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
      setOpen(false)
    } finally {
      setCarregando(false)
    }
  }

  const confirmarEnvio = async () => {
    if (!previsao) return
    setEnviando(true)
    try {
      const res = await dispararAvisoBoletosDuplicados()
      setResultado({
        enviados: res.enviados,
        sem_email: res.sem_email || [],
        falhas: res.falhas || [],
        ja_enviados_antes: res.ja_enviados_antes,
      })
      toast({
        title: 'Envio concluído',
        description: `${res.enviados} e-mail(s) enviado(s), ${(res.sem_email || []).length} sem e-mail, ${(res.falhas || []).length} falha(s).`,
      })
      // Recarrega a pré-visualização: quem recebeu sai da lista (idempotência)
      try {
        await carregarPrevisao()
      } catch (_) {
        /* ignora */
      }
    } catch (err) {
      toast({
        title: 'Erro no envio',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setEnviando(false)
    }
  }

  const listaSemEmail: SemEmailItem[] = resultado ? resultado.sem_email : previsao?.sem_email || []

  const textoAviso =
    '"Em razão de mudança de sistema, alguns boletos foram enviados duplicados. ' +
    'Peço que, caso recebam dois boletos, desconsiderem um deles ou entrem em contato com a ' +
    'Campec (11) 2221-3535. Pedimos desculpas e estamos trabalhando para solucionar ' +
    'esse inconveniente. Boas Festas!"'

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (!v) {
          setResultado(null)
          setCarregado(false)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold h-9 shadow-xs"
          onClick={abrirModal}
        >
          <Mail className="h-4 w-4" />
          Avisar associados (boletos duplicados)
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Aviso — boletos duplicados (dezembro)</DialogTitle>
          <DialogDescription>
            Envia o e-mail de aviso aos associados de boleto de dez/2026 com e-mail cadastrado.
            Envio único por CPF — quem já recebeu não recebe de novo.
          </DialogDescription>
        </DialogHeader>

        {carregando && (
          <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando pré-visualização...
          </div>
        )}

        {carregado && previsao && !resultado && (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <p className="font-semibold">Confirma envio para {previsao.a_enviar} associados?</p>
              <p className="text-xs mt-1">
                {previsao.total_boletos} boleto(s) de mensalidade (boleto) em 12/2026,{' '}
                {previsao.total_cpfs} CPF(s) no total.{' '}
                {previsao.ja_enviados > 0 && `${previsao.ja_enviados} já receberam antes.`}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs text-slate-600 italic">{textoAviso}</p>
            </div>

            {previsao.sem_email.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-700">
                  Sem e-mail cadastrado ({previsao.sem_email.length}):
                </p>
                <ul className="text-xs text-slate-500 max-h-32 overflow-y-auto list-disc pl-4">
                  {previsao.sem_email.map((s, i) => (
                    <li key={`se-${i}`}>
                      {s.nome} {s.cpf ? `— CPF ${s.cpf}` : '(sem CPF)'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {previsao.sem_member.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-700">
                  Pagamentos sem associado vinculado ({previsao.sem_member.length}):
                </p>
                <ul className="text-xs text-slate-500 max-h-24 overflow-y-auto list-disc pl-4">
                  {previsao.sem_member.map((s, i) => (
                    <li key={`sm-${i}`}>{s.nome || '(sem nome)'}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {resultado && (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
              <p className="font-semibold">Envio concluído</p>
              <p className="text-xs mt-1">
                {resultado.enviados} e-mail(s) enviado(s).{' '}
                {resultado.ja_enviados_antes > 0 &&
                  `${resultado.ja_enviados_antes} já tinham recebido antes (não remetido).`}
              </p>
            </div>
            {listaSemEmail.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-700">
                  Sem e-mail cadastrado ({listaSemEmail.length}):
                </p>
                <ul className="text-xs text-slate-500 max-h-32 overflow-y-auto list-disc pl-4">
                  {listaSemEmail.map((s, i) => (
                    <li key={`rse-${i}`}>
                      {s.nome} {s.cpf ? `— CPF ${s.cpf}` : '(sem CPF)'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {resultado.falhas.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
                <p className="text-xs font-semibold flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Falhas ({resultado.falhas.length}) — podem ser reenviados num próximo disparo
                </p>
                <ul className="text-xs mt-1 list-disc pl-4">
                  {resultado.falhas.map((f, i) => (
                    <li key={`f-${i}`}>
                      {f.nome} — CPF {f.cpf}: {f.erro}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={enviando}>
            {resultado ? 'Fechar' : 'Cancelar'}
          </Button>
          {!resultado && carregado && previsao && previsao.a_enviar > 0 && (
            <Button onClick={confirmarEnvio} disabled={enviando} className="gap-1.5">
              {enviando ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Enviando...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Confirmar envio para {previsao.a_enviar} associados
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

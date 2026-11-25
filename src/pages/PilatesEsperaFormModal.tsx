import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { formatCpf, isValidCpf, normalizeCpf } from '@/lib/cpf'
import {
  PILATES_DIAS,
  PILATES_SLOTS,
  ehNaoSocio,
  STATUS_INTERESSADO_OPTIONS,
  type StatusInteressado,
} from '@/services/pilates'
import { slotLabel } from '@/services/pilatesPresencaService'
import { entrarListaEspera, editarPretendente, contatoPorCpf } from '@/services/pilatesService'
import type { PilatesEspera } from '@/services/pilates'

/**
 * Formulário "Entrar na lista de espera" — sócio (busca) ou pretendente
 * NÃO sócio (dados próprios + status do interessado).
 * Usado tanto pela aba Lista de Espera (novo/editar) quanto pelo
 * aviso "Turma cheia" da matrícula.
 */
export default function PilatesEsperaFormModal({
  open,
  onOpenChange,
  diaInicial,
  slotInicial,
  registro,
  onSalvo,
  podeMarcar,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  diaInicial?: number
  slotInicial?: string
  /** Registro existente → modo edição (dia/horário travados). */
  registro?: PilatesEspera | null
  onSalvo?: () => Promise<void> | void
  podeMarcar: boolean
}) {
  const { toast } = useToast()
  const editando = Boolean(registro)
  const naoSocioEditando = registro ? ehNaoSocio(registro) : false

  const [tipo, setTipo] = useState<'socio' | 'naoSocio'>('naoSocio')
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [socioSel, setSocioSel] = useState<{ id: string; nome: string; cpf: string } | null>(null)

  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [statusInteressado, setStatusInteressado] = useState<StatusInteressado>('nao_associado')

  const [dia, setDia] = useState(diaInicial ?? 1)
  const [slot, setSlot] = useState(slotInicial ?? PILATES_SLOTS[0].id)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (!open) return
    if (registro) {
      setDia(registro.dia_semana)
      setSlot(registro.slot)
      setNome(registro.member_nome || '')
      setCpf(formatCpf(registro.member_cpf || ''))
      setTelefone(registro.telefone || '')
      setEmail(registro.email || '')
      setStatusInteressado(registro.status_interessado || 'nao_associado')
      setTipo(naoSocioEditando ? 'naoSocio' : 'socio')
      setSocioSel(
        naoSocioEditando
          ? null
          : { id: registro.member, nome: registro.member_nome || '', cpf: registro.member_cpf },
      )
      setBusca(
        naoSocioEditando
          ? ''
          : `${registro.member_nome || ''} — ${formatCpf(registro.member_cpf || '')}`,
      )
    } else {
      setDia(diaInicial ?? 1)
      setSlot(slotInicial ?? PILATES_SLOTS[0].id)
      setTipo('naoSocio')
      setNome('')
      setCpf('')
      setTelefone('')
      setEmail('')
      setStatusInteressado('nao_associado')
      setBusca('')
      setSocios([])
      setSocioSel(null)
    }
  }, [open, registro, diaInicial, slotInicial])

  // Sócio escolhido → puxa telefone/e-mail do cadastro (mesmo comportamento da grade)
  useEffect(() => {
    if (tipo !== 'socio' || !socioSel) return
    let active = true
    contatoPorCpf([socioSel.cpf]).then((contatos) => {
      if (!active) return
      const c = contatos[normalizeCpf(socioSel.cpf)]
      if (c) {
        setTelefone(c.telefone || '')
        setEmail(c.email || '')
      }
    })
    return () => {
      active = false
    }
  }, [socioSel, tipo])

  const buscaSocios = async (termo: string) => {
    if (termo.trim().length < 2) {
      setSocios([])
      return
    }
    try {
      const digits = termo.replace(/\D/g, '')
      const isCpf = digits.length >= 5 && !/[a-zA-Z]/.test(termo)
      let filter = `nome ~ '${termo.replace(/'/g, "\\'")}'`
      if (isCpf) {
        const cpfNorm = normalizeCpf(termo)
        if (cpfNorm) filter = `cpf = '${cpfNorm}'`
      }
      const res = await pb.collection('members').getList(1, 10, {
        filter,
        sort: 'nome',
        requestKey: null,
      })
      setSocios(
        (res.items as unknown as Array<{ id: string; nome?: string; cpf?: string }>).map((m) => ({
          id: m.id,
          nome: m.nome || '',
          cpf: m.cpf ? formatCpf(m.cpf) : '',
        })),
      )
    } catch {
      setSocios([])
    }
  }

  // Sempre trata como não sócio se não houver member
  const efetivoTipo: 'socio' | 'naoSocio' = editando
    ? naoSocioEditando
      ? 'naoSocio'
      : 'socio'
    : tipo

  const salvar = async () => {
    try {
      setSalvando(true)
      if (editando && registro) {
        await editarPretendente(registro.id, {
          telefone,
          email,
          statusInteressado,
        })
        toast({ title: 'Pretendente atualizado' })
      } else if (efetivoTipo === 'socio') {
        if (!socioSel) {
          toast({
            title: 'Selecione o sócio',
            description: 'Busque e escolha o sócio na lista.',
            variant: 'destructive',
          })
          return
        }
        await entrarListaEspera({
          memberId: socioSel.id,
          nome: socioSel.nome,
          cpf: socioSel.cpf,
          diaSemana: dia,
          slot,
        })
        toast({ title: 'Sócio entrou na lista de espera' })
      } else {
        if (!nome.trim()) {
          toast({
            title: 'Nome obrigatório',
            description: 'Informe o nome do pretendente.',
            variant: 'destructive',
          })
          return
        }
        const cpfNorm = normalizeCpf(cpf)
        if (!cpfNorm || !isValidCpf(cpfNorm)) {
          toast({
            title: 'CPF inválido',
            description: 'Informe um CPF válido com 11 dígitos.',
            variant: 'destructive',
          })
          return
        }
        await entrarListaEspera({
          nome,
          cpf: cpfNorm,
          diaSemana: dia,
          slot,
          telefone,
          email,
          statusInteressado,
        })
        toast({ title: 'Pretendente entrou na lista de espera' })
      }
      onOpenChange(false)
      await onSalvo?.()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível salvar.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar pretendente' : 'Entrar na lista de espera'}</DialogTitle>
          <DialogDescription>
            {editando
              ? 'Atualize o contato e o status do interessado (dia e horário permanecem).'
              : 'Sócio (busca) ou pretendente não sócio, com contato e status do interessado.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {!editando && (
            <div className="space-y-1">
              <Label>Quem entra na fila</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={tipo === 'naoSocio' ? 'default' : 'outline'}
                  onClick={() => setTipo('naoSocio')}
                >
                  Não sócio
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={tipo === 'socio' ? 'default' : 'outline'}
                  onClick={() => setTipo('socio')}
                >
                  Sócio
                </Button>
              </div>
            </div>
          )}

          {efetivoTipo === 'socio' && (
            <div className="space-y-1">
              <Label htmlFor="espera-socio">Sócio</Label>
              <Input
                id="espera-socio"
                placeholder="Nome ou CPF…"
                value={busca}
                onChange={(e) => {
                  setBusca(e.target.value)
                  buscaSocios(e.target.value)
                }}
              />
              {socios.length > 0 && (
                <div className="max-h-32 space-y-1 overflow-auto rounded border border-slate-100 p-1">
                  {socios.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="w-full rounded px-2 py-1 text-left text-sm hover:bg-slate-50"
                      onClick={() => {
                        setSocioSel(s)
                        setBusca(`${s.nome} — ${s.cpf}`)
                        setSocios([])
                      }}
                    >
                      {s.nome} <span className="text-xs text-slate-500">{s.cpf}</span>
                    </button>
                  ))}
                </div>
              )}
              {socioSel && !socios.length && (
                <p className="text-xs text-emerald-700">Selecionado: {socioSel.nome}</p>
              )}
            </div>
          )}

          {efetivoTipo === 'naoSocio' && (
            <>
              <div className="space-y-1">
                <Label htmlFor="espera-nome">Nome completo</Label>
                <Input
                  id="espera-nome"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="espera-cpf">CPF</Label>
                <Input
                  id="espera-cpf"
                  inputMode="numeric"
                  value={formatCpf(cpf)}
                  onChange={(e) => setCpf(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="espera-telefone">Telefone</Label>
                  <Input
                    id="espera-telefone"
                    type="tel"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="espera-email">E-mail</Label>
                  <Input
                    id="espera-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Status do interessado</Label>
                <div className="flex flex-wrap gap-1">
                  {STATUS_INTERESSADO_OPTIONS.map((o) => (
                    <Button
                      key={o.valor}
                      type="button"
                      size="sm"
                      variant={statusInteressado === o.valor ? 'default' : 'outline'}
                      onClick={() => setStatusInteressado(o.valor)}
                    >
                      {o.label}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="space-y-1">
            <Label>Dia</Label>
            <div className="flex flex-wrap gap-1">
              {PILATES_DIAS.map((d) => (
                <Button
                  key={d.valor}
                  type="button"
                  size="sm"
                  variant={dia === d.valor ? 'default' : 'outline'}
                  disabled={editando}
                  onClick={() => setDia(d.valor)}
                >
                  {d.curto}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <Label>Horário de preferência</Label>
            <div className="flex flex-wrap gap-1">
              {PILATES_SLOTS.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="sm"
                  variant={slot === s.id ? 'default' : 'outline'}
                  disabled={editando}
                  onClick={() => setSlot(s.id)}
                >
                  {slotLabel(s.id)}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando || !podeMarcar}>
            {salvando ? 'Salvando…' : editando ? 'Salvar' : 'Entrar na lista'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

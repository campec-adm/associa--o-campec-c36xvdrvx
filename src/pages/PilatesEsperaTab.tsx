import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Pencil, UserPlus, UserCheck, UserX } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { formatCpf } from '@/lib/cpf'
import { ehNaoSocio, STATUS_INTERESSADO_LABELS, type PilatesEspera } from '@/services/pilates'
import {
  listEspera,
  listMatriculas,
  promoverDaEspera,
  removerDaEspera,
  contatoPorCpf,
} from '@/services/pilatesService'
import { SLOT_BY_ID } from '@/services/pilates'
import PilatesEsperaFormModal from '@/pages/PilatesEsperaFormModal'
import BolaAdimplencia, {
  useBolasAdimplencia,
  memberIdPorCpf,
} from '@/components/pilates/BolaAdimplencia'

const DIAS_LABEL: Record<number, string> = {
  1: 'Segunda',
  2: 'Terça',
  3: 'Quarta',
  4: 'Quinta',
  5: 'Sexta',
}

function badgeStatusInteressado(status?: PilatesEspera['status_interessado']) {
  if (!status) return null
  const cor =
    status === 'excluido'
      ? 'bg-red-100 text-red-800 border-red-200'
      : status === 'aguardando_associacao'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : status === 'aguardando_exclusao'
          ? 'bg-orange-100 text-orange-800 border-orange-200'
          : 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <Badge variant="outline" className={`text-[11px] ${cor}`}>
      {STATUS_INTERESSADO_LABELS[status]}
    </Badge>
  )
}

/** Aba "Lista de Espera" da tela /pilates (0.0.368: aceita não sócios). */
export default function PilatesEsperaTab({ podeMarcar }: { podeMarcar: boolean }) {
  const { toast } = useToast()
  const [itens, setItens] = useState<PilatesEspera[]>([])
  const [carregando, setCarregando] = useState(true)
  const [contatos, setContatos] = useState<Record<string, { telefone: string; email: string }>>({})
  const [formOpen, setFormOpen] = useState(false)
  const [editando, setEditando] = useState<PilatesEspera | null>(null)
  const [promovendoId, setPromovendoId] = useState<string | null>(null)
  const [memberIdsPorCpf, setMemberIdsPorCpf] = useState<Record<string, string>>({})

  // Bola de adimplência: pretendente sócio usa a do member vinculado (mesma
  // regra da Agenda); não sócio fica cinza.
  useEffect(() => {
    let active = true
    const cpfs = [
      ...new Set(itens.filter((e) => !ehNaoSocio(e) && e.member_cpf).map((e) => e.member_cpf)),
    ].filter((cpf) => memberIdsPorCpf[cpf] === undefined)
    if (cpfs.length === 0) return
    ;(async () => {
      const novos: Record<string, string> = {}
      await Promise.all(
        cpfs.map(async (cpf) => {
          novos[cpf] = (await memberIdPorCpf(cpf)) || ''
        }),
      )
      if (active) setMemberIdsPorCpf((prev) => ({ ...prev, ...novos }))
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens])

  const alvosAdimplencia = itens
    .filter((e) => !ehNaoSocio(e) && memberIdsPorCpf[e.member_cpf])
    .map((e) => ({ key: e.id, memberId: memberIdsPorCpf[e.member_cpf] }))
  const bolas = useBolasAdimplencia(alvosAdimplencia, [alvosAdimplencia])
  const bolaDe = (e: PilatesEspera) => {
    if (ehNaoSocio(e)) return 'cinza'
    const mid = memberIdsPorCpf[e.member_cpf]
    if (!mid) return 'cinza'
    return bolas[e.id] || 'cinza'
  }

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = await listEspera()
      setItens(lista)
    } catch (err) {
      console.error('Erro ao carregar lista de espera:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível carregar a lista de espera.',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  // Contato de sócios vem do cadastro (por CPF); não sócio usa os campos próprios
  useEffect(() => {
    const cpfsSocios = itens.filter((e) => !ehNaoSocio(e) && e.member_cpf).map((e) => e.member_cpf)
    if (cpfsSocios.length === 0) return
    let active = true
    contatoPorCpf(cpfsSocios).then((c) => {
      if (active) setContatos(c)
    })
    return () => {
      active = false
    }
  }, [itens])

  const promover = async (registro: PilatesEspera) => {
    if (promovendoId) return
    setPromovendoId(registro.id)
    try {
      // Lotação atual do dia/horário é recalculada no momento da promoção
      const matriculas = (await listMatriculas()).filter(
        (m) => m.dia_semana === registro.dia_semana && m.slot === registro.slot,
      )
      const cap = SLOT_BY_ID[registro.slot]?.capacidade || 0
      const r = await promoverDaEspera(registro, matriculas.length, cap)
      if (!r.ok) {
        toast({ title: 'Turma cheia', description: r.erro, variant: 'destructive' })
      } else if (r.adesaoEncaminhada) {
        toast({
          title: 'Pedido de adesão encaminhado',
          description:
            'Pretendente não sócio: registre/acompanhe a ficha de adesão. Ele só inicia o pilates após a aprovação.',
        })
      } else {
        toast({ title: 'Sócio matriculado no horário' })
      }
      await carregar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível promover.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    } finally {
      setPromovendoId(null)
    }
  }

  const desistir = async (registro: PilatesEspera) => {
    try {
      await removerDaEspera(registro.id)
      toast({ title: 'Marcado como desistente' })
      await carregar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível atualizar.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-800">Lista de Espera</h2>
          <p className="text-xs text-slate-500">
            Sócios e pretendentes não sócios, ordenados por dia e horário. Não sócio promovido entra
            com pedido de adesão antes de iniciar o pilates.
          </p>
        </div>
        <Button
          size="sm"
          disabled={!podeMarcar}
          onClick={() => {
            setEditando(null)
            setFormOpen(true)
          }}
        >
          <UserPlus className="mr-1 h-4 w-4" /> Entrar na lista
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {carregando ? (
            <p className="p-6 text-center text-sm text-slate-500">Carregando…</p>
          ) : itens.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">
              Nenhum pretendente na lista de espera.
            </p>
          ) : (
            <div className="overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead>CPF</TableHead>
                    <TableHead>Status do interessado</TableHead>
                    <TableHead>Contato</TableHead>
                    <TableHead>Dia</TableHead>
                    <TableHead>Horário</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {itens.map((e) => {
                    const naoSocio = ehNaoSocio(e)
                    const contato = naoSocio
                      ? { telefone: e.telefone || '', email: e.email || '' }
                      : contatos[e.member_cpf] || { telefone: '', email: '' }
                    return (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium text-slate-800">
                          <span className="flex items-center gap-2">
                            <BolaAdimplencia nivel={bolaDe(e)} />
                            {e.member_nome || '—'}
                          </span>
                          {naoSocio && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              não sócio
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-slate-600">{formatCpf(e.member_cpf)}</TableCell>
                        <TableCell>
                          {naoSocio ? (
                            badgeStatusInteressado(e.status_interessado)
                          ) : (
                            <span className="text-xs text-slate-400">sócio</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {contato.telefone && <div>{contato.telefone}</div>}
                          {contato.email && <div className="text-slate-400">{contato.email}</div>}
                          {!contato.telefone && !contato.email && '—'}
                        </TableCell>
                        <TableCell className="text-slate-600">{DIAS_LABEL[e.dia_semana]}</TableCell>
                        <TableCell className="text-slate-600">{e.slot}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              title="Editar contato e status"
                              disabled={!podeMarcar}
                              onClick={() => {
                                setEditando(e)
                                setFormOpen(true)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span className="sr-only">Editar</span>
                            </Button>
                            {e.status === 'aguardando' && (
                              <>
                                <Button
                                  size="sm"
                                  title={
                                    naoSocio
                                      ? 'Encaminhar pedido de adesão'
                                      : 'Matricular no horário'
                                  }
                                  disabled={!podeMarcar || promovendoId === e.id}
                                  onClick={() => promover(e)}
                                >
                                  <UserCheck className="mr-1 h-3.5 w-3.5" />
                                  Promover
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title="Desistir da vaga"
                                  disabled={!podeMarcar}
                                  onClick={() => desistir(e)}
                                >
                                  <UserX className="h-3.5 w-3.5" />
                                  <span className="sr-only">Desistir</span>
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <PilatesEsperaFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        registro={editando}
        podeMarcar={podeMarcar}
        onSalvo={carregar}
      />
    </div>
  )
}

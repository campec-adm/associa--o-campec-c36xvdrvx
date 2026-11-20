import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogDescription } from '@/components/ui/dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import {
  Dumbbell,
  AlertTriangle,
  UserPlus,
  Clock,
  UserCheck,
  UserX,
  ListPlus,
  RefreshCw,
  Info,
} from 'lucide-react'
import {
  PILATES_DIAS,
  PILATES_SLOTS,
  SLOT_BY_ID,
  FALTAS_ALERTA,
  FALTAS_PERDA,
  nivelFalta,
} from '@/services/pilates'
import type { PilatesMatricula, PilatesPresenca, PilatesEspera } from '@/services/pilates'
import {
  listMatriculas,
  listEspera,
  listPresencasDoMesRef,
  listLogsAcessoPilatesDoDia,
  matricular,
  entrarListaEspera,
  desistir,
  liberarVaga,
  registrarPresencaManual,
  aplicarPerdaPorFaltas,
  buscarSocios,
  adimplenciaPorMember,
  contarFaltas,
  diaSemana,
  dataLocal,
  mesCorrente,
  removerDaEspera,
  promoverDaEspera,
} from '@/services/pilatesService'
import pb from '@/lib/pocketbase/client'
import {
  statusAula,
  presencaDerivadaDeLog,
  type StatusAula,
} from '@/services/pilatesPresencaService'
import { useAuth } from '@/contexts/AuthContext'
import { Ticket, PenLine, CircleSlash, CheckCircle2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { AdimplenciaStatus } from '@/services/legalCases'

interface PilatesPageProps {
  diaSelecionado?: number // usado em testes/manuais: força o dia da grade
}

interface LinhaAluno {
  matricula: PilatesMatricula
  faltas: number
  presencas: number
  nivel: 'ok' | 'aviso' | 'perdeu'
}

interface LinhaPresenca {
  matricula: PilatesMatricula
  presenca?: PilatesPresenca
  confirmada: boolean
}

interface LinhaEspera {
  espera: PilatesEspera
  slot: string
  dia: number
}

const PERIODO_LABEL: Record<string, string> = {
  manha: 'Manhã / Meio-dia (limite 5)',
  tarde: 'Tarde (limite 8)',
}

export default function PilatesPage({ diaSelecionado }: PilatesPageProps) {
  const { toast } = useToast()
  const hoje = new Date()
  const hojeDia = diaSelecionado ?? diaSemana(hoje)
  const hojeISO = dataLocal(hoje)

  const [loading, setLoading] = useState(true)
  const [matriculas, setMatriculas] = useState<PilatesMatricula[]>([])
  const [presencas, setPresencas] = useState<PilatesPresenca[]>([])
  const [espera, setEspera] = useState<PilatesEspera[]>([])
  const [adimplencia, setAdimplencia] = useState<Record<string, AdimplenciaStatus>>({})
  const [diaAtivo, setDiaAtivo] = useState<number>(hojeDia >= 1 && hojeDia <= 5 ? hojeDia : 1)
  const [matriculasDia, setMatriculasDia] = useState<PilatesMatricula[]>([])

  /** Data do card de presenças manuais (default = hoje). */
  const [dataPresencas, setDataPresencas] = useState<string>(hojeISO)
  /** Mês de referência das faltas (derivado da data escolhida no card). */
  const mesFaltas = dataPresencas.slice(0, 7)

  // Remoção da lista de espera (confirmação)
  const [removerEspera, setRemoverEspera] = useState<PilatesEspera | null>(null)

  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [selecionado, setSelecionado] = useState<{ id: string; nome: string; cpf: string } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)

  // Indicadores de presença (🎫 acesso / 🖊️ manual):
  const { perfil } = useAuth()
  /** Pode marcar presença manual: somente atendente e admin (profissional NÃO marca). */
  const podeMarcarPresenca = perfil === 'admin' || perfil === 'atendente'
  /** Access_logs com destino Pilates no dia do card → indicador 🎫 (dia inteiro). */
  const [logsAcessoDia, setLogsAcessoDia] = useState<
    Array<{ id: string; cpf: string; nome: string; horaEntrada: string }>
  >([])
  /** Relógio para reavaliar "aula em andamento / terminada" sem recarregar. */
  const [agora, setAgora] = useState<Date>(new Date())

  const carregar = async () => {
    setLoading(true)
    try {
      const [mats, pres, esp] = await Promise.all([
        listMatriculas(),
        listPresencasDoMesRef(mesFaltas),
        listEspera(),
      ])
      setMatriculas(mats)
      setPresencas(pres)
      setEspera(esp)
      const unicos = Array.from(new Set(mats.map((m) => m.member))).map((id) => ({ memberId: id }))
      setAdimplencia(await adimplenciaPorMember(unicos))
    } finally {
      setLoading(false)
    }
  }

  // Acessos com destino Pilates do dia exibido (indicador 🎫, dia inteiro)
  useEffect(() => {
    let ativo = true
    listLogsAcessoPilatesDoDia(dataPresencas).then((logs) => {
      if (ativo) setLogsAcessoDia(logs)
    })
    return () => {
      ativo = false
    }
  }, [dataPresencas])

  // Relógio: reavalia status "sem registro → ausente" ao fim do horário da aula
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])

  // Recarrega as presenças quando o mês de referência muda (data retroativa)
  useEffect(() => {
    let ativo = true
    listPresencasDoMesRef(mesFaltas).then((p) => {
      if (ativo) setPresencas(p)
    })
    return () => {
      ativo = false
    }
  }, [mesFaltas])

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Matrículas do dia ativo
  useEffect(() => {
    setMatriculasDia(matriculas.filter((m) => m.dia_semana === diaAtivo))
  }, [matriculas, diaAtivo])

  /** Alunos de um horário, com faltas do mês e adimplência. */
  const alunosDoHorario = (slotId: string): LinhaAluno[] => {
    return matriculasDia
      .filter((m) => m.slot === slotId)
      .map((m) => {
        const { faltas, presencas: qt } = contarFaltas(m, presencas)
        return {
          matricula: m,
          faltas,
          presencas: qt,
          nivel: nivelFalta(faltas),
        }
      })
      .sort((a, b) => a.matricula.member_nome.localeCompare(b.matricula.member_nome))
  }

  const filaDoHorario = (dia: number, slotId: string): PilatesEspera[] =>
    espera
      .filter((e) => e.dia_semana === dia && e.slot === slotId)
      .sort((a, b) => a.created.localeCompare(b.created))

  const presencasDoDiaNoSlot = (slotId: string): LinhaPresenca[] => {
    return alunosDoHorario(slotId).map((a) => {
      const st = statusDoAluno(a.matricula)
      const pres =
        presencas.find(
          (p) =>
            p.data === dataPresencas &&
            p.origem !== 'falta_manual' &&
            (p.matricula === a.matricula.id ||
              (p.member_cpf && a.matricula.member_cpf && p.member_cpf === a.matricula.member_cpf)),
        ) ||
        (st === 'presente_acesso' && logAcessoDoAluno(a.matricula)
          ? presencaDerivadaDeLog(logAcessoDoAluno(a.matricula)!, a.matricula.id)
          : undefined)
      return {
        matricula: a.matricula,
        presenca: pres,
        confirmada: st === 'presente_acesso' || Boolean(pres),
      }
    })
  }

  const faltososDoMes = (): LinhaAluno[] => {
    const out: LinhaAluno[] = []
    for (const m of matriculas) {
      const { faltas } = contarFaltas(m, presencas, new Date(`${mesFaltas}T12:00:00`))
      if (faltas >= FALTAS_ALERTA) {
        out.push({ matricula: m, faltas, presencas: 0, nivel: nivelFalta(faltas) })
      }
    }
    return out.sort((a, b) => b.faltas - a.faltas)
  }

  const handleMatricular = async () => {
    if (!selecionado) return
    const slot = SLOT_BY_ID[modalMatricula.slot]
    const lotacao = alunosDoHorario(modalMatricula.slot).length
    setBusy(true)
    try {
      const res = await matricular({
        memberId: selecionado.id,
        nome: selecionado.nome,
        cpf: selecionado.cpf,
        diaSemana: modalMatricula.dia,
        slot: modalMatricula.slot,
        lotacaoAtual: lotacao,
        capacidade: slot.capacidade,
      })
      if (!res.ok && res.cheia) {
        const naFila = await entrarListaEspera({
          memberId: selecionado.id,
          nome: selecionado.nome,
          cpf: selecionado.cpf,
          diaSemana: modalMatricula.dia,
          slot: modalMatricula.slot,
        })
        toast({
          title: 'Turma cheia',
          description: `${selecionado.nome} foi colocado na lista de espera do horário ${slot.inicio}-${slot.fim}.`,
          variant: 'default',
        })
        setEspera((prev) => [...prev, naFila])
      } else if (res.ok) {
        toast({ title: 'Matrícula realizada com sucesso.' })
        await carregar()
      }
      setModalMatricula({ aberto: false, dia: 1, slot: '0740' })
      setSelecionado(null)
      setBusca('')
    } catch (err) {
      toast({
        title: 'Erro ao matricular',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleColocarNaEspera = async (dia: number, slot: string) => {
    if (!selecionado) return
    setBusy(true)
    try {
      const nova = await entrarListaEspera({
        memberId: selecionado.id,
        nome: selecionado.nome,
        cpf: selecionado.cpf,
        diaSemana: dia,
        slot,
      })
      setEspera((prev) => [...prev, nova])
      toast({ title: 'Sócio colocado na lista de espera.' })
      setModalMatricula({ aberto: false, dia: 1, slot: '0740' })
      setSelecionado(null)
      setBusca('')
    } catch (err) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDesistir = async (m: PilatesMatricula, lotacao: number, cap: number) => {
    setBusy(true)
    try {
      await desistir(m, lotacao, cap)
      toast({ title: 'Vaga liberada', description: 'Próximo da lista de espera será promovido.' })
      await carregar()
    } finally {
      setBusy(false)
    }
  }

  const handlePerda = async (linha: LinhaAluno, lotacao: number, cap: number) => {
    setBusy(true)
    try {
      const perdeu = await aplicarPerdaPorFaltas(linha.matricula, linha.faltas, lotacao, cap)
      if (!perdeu) {
        await liberarVaga(linha.matricula, 'perdeu', { lotacaoAtual: lotacao, capacidade: cap })
      }
      toast({
        title: 'Perda de horário registrada',
        description: 'Vaga liberada e fila de espera promovida.',
      })
      await carregar()
    } finally {
      setBusy(false)
    }
  }

  const handlePresencaManual = async (m: PilatesMatricula, falta: boolean) => {
    setBusy(true)
    try {
      await registrarPresencaManual({
        matricula: m,
        data: dataPresencas,
        origem: falta ? 'falta_manual' : 'manual',
      })
      toast({
        title: falta ? 'Falta manual registrada.' : 'Presença manual confirmada.',
        description: `Data do registro: ${dataPresencas.split('-').reverse().join('/')}.`,
      })
      await carregar()
    } finally {
      setBusy(false)
    }
  }

  /** Desfaz a presença manual (apaga o registro 'manual' do dia). */
  const desfazerPresenca = async (m: PilatesMatricula) => {
    setBusy(true)
    try {
      const reg = presencas.find(
        (p) =>
          p.data === dataPresencas &&
          p.origem === 'manual' &&
          (p.matricula === m.id || (p.member_cpf && m.member_cpf && p.member_cpf === m.member_cpf)),
      )
      if (reg && !reg.id.startsWith('log-')) {
        await pb.collection('pilates_presencas').delete(reg.id)
        toast({ title: 'Presença manual desfeita.' })
      } else {
        toast({
          title: 'Nada a desfazer',
          description: 'A presença deste aluno veio do controle de acesso.',
        })
      }
      await carregar()
    } catch (err) {
      toast({
        title: 'Erro ao desfazer presença',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleRemoverDaEspera = async (e: PilatesEspera) => {
    setBusy(true)
    try {
      await removerDaEspera(e.id)
      toast({ title: `${e.member_nome} removido da lista de espera.` })
      await carregar()
    } catch (err) {
      toast({
        title: 'Erro ao remover da lista de espera',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
      setRemoverEspera(null)
    }
  }

  /** Cor do dot do aluno: verde adimplente, amarelo inadimplente, vermelho não sócio. */
  const corAdimplencia = (memberId: string): { bg: string; titulo: string } => {
    const s = adimplencia[memberId]
    if (!s) return { bg: 'bg-slate-200', titulo: 'Consultando adimplência…' }
    if (s.status === 'adimplente' || s.status === 'isento')
      return { bg: 'bg-emerald-500', titulo: s.label || 'Adimplente' }
    if (s.status === 'inadimplente')
      return { bg: 'bg-amber-400', titulo: s.label || 'Inadimplente' }
    if (s.status === 'nao_socio') return { bg: 'bg-red-500', titulo: 'Não sócio' }
    return { bg: 'bg-slate-200', titulo: s.label || 'Não calculado' }
  }

  /** Access_log de destino Pilates do aluno na data (por CPF) — indicador 🎫. */
  const logAcessoDoAluno = (m: PilatesMatricula) => {
    const cpf = (m.member_cpf || '').replace(/\D/g, '')
    if (!cpf || dataPresencas !== hojeISO) return null
    return (
      logsAcessoDia.find((l) => (l.cpf || '').replace(/\D/g, '') === cpf && l.horaEntrada) || null
    )
  }

  /** Status consolidado do aluno na data do card (presente por acesso/manual/ausente). */
  const statusDoAluno = (m: PilatesMatricula): StatusAula =>
    statusAula(m, presencas, new Date(`${dataPresencas}T12:00:00`))

  /** Aula do slot está em andamento AGORA (dia de hoje e dia ativo = hoje). */
  const aulaEmAndamento = (slotId: string): boolean => {
    if (dataPresencas !== hojeISO || diaAtivo !== (diaSemana(new Date()) || -1)) return false
    const s = SLOT_BY_ID[slotId]
    if (!s) return false
    const minutos = agora.getHours() * 60 + agora.getMinutes()
    const [hi, mi] = s.inicio.split(':').map(Number)
    const [hf, mf] = s.fim.split(':').map(Number)
    return minutos >= hi * 60 + mi && minutos <= hf * 60 + mf
  }

  const faltosos = faltososDoMes()

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
            <Dumbbell className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Controle do Pilates</h1>
            <p className="text-sm text-slate-500">
              Grade semanal de turmas • matrículas • presenças • lista de espera
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            Competência {mesCorrente()}
          </Badge>
          <Button variant="outline" size="sm" onClick={carregar} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Aviso de fim de semana */}
      {hojeDia === 0 && (
        <Alert className="border-amber-300 bg-amber-50">
          <Info className="h-4 w-4 text-amber-600" />
          <AlertTitle>Hoje não há aulas</AlertTitle>
          <AlertDescription>
            O Pilates funciona de segunda a sexta-feira. Hoje é fim de semana — presenças de /acesso
            com destino Pilates não são confirmadas automaticamente.
          </AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      <Tabs value={String(diaAtivo)} onValueChange={(v) => setDiaAtivo(Number(v))}>
        <TabsList>
          {PILATES_DIAS.map((d) => (
            <TabsTrigger key={d.valor} value={String(d.valor)}>
              {d.curto}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* Grade semanal do dia ativo */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading
          ? Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)
          : PILATES_SLOTS.map((slot) => {
              const alunos = alunosDoHorario(slot.id)
              const fila = filaDoHorario(diaAtivo, slot.id)
              const cheia = alunos.length >= slot.capacidade
              return (
                <Card key={slot.id} className={cheia ? 'border-amber-300' : ''}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-base">
                      <span className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-teal-600" />
                        {slot.inicio} - {slot.fim}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          cheia
                            ? 'border-red-300 bg-red-50 text-red-700'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        }
                      >
                        {alunos.length}/{slot.capacidade}
                        {cheia ? ' • Cheia' : ''}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {PERIODO_LABEL[slot.periodo] && (
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        {PERIODO_LABEL[slot.periodo]}
                      </p>
                    )}
                    {alunos.length === 0 && (
                      <p className="text-sm text-slate-400">Sem alunos matriculados.</p>
                    )}
                    {alunos.map((a) => {
                      const st = statusDoAluno(a.matricula)
                      const logAcesso = logAcessoDoAluno(a.matricula)
                      return (
                        <div
                          key={a.matricula.id}
                          className="flex items-center justify-between rounded-lg border px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-800">
                              {/* Indicador 🎫: entrada no controle de acesso (destino Pilates) no dia — dia inteiro */}
                              <span
                                className={
                                  logAcesso
                                    ? 'shrink-0 text-emerald-600'
                                    : 'shrink-0 text-slate-300'
                                }
                                title={
                                  logAcesso
                                    ? `Presente — registro no controle de acesso às ${logAcesso.horaEntrada.slice(0, 5)}`
                                    : 'Sem registro no controle de acesso hoje'
                                }
                              >
                                <Ticket className="inline-block h-3.5 w-3.5 align-[-2px]" />
                              </span>
                              {/* Indicador 🖊️: presença manual (atendente/admin marcam; profissional só vê) */}
                              {podeMarcarPresenca ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  className="rounded p-0.5 disabled:opacity-50"
                                  title={
                                    st === 'presente_manual'
                                      ? 'Presença manual registrada — clique para desfazer'
                                      : 'Marcar presença manual (antecipada)'
                                  }
                                  onClick={() => {
                                    if (st === 'presente_manual') {
                                      void desfazerPresenca(a.matricula)
                                    } else {
                                      void handlePresencaManual(a.matricula, false)
                                    }
                                  }}
                                >
                                  <PenLine
                                    className={`inline-block h-3.5 w-3.5 align-[-2px] ${
                                      st === 'presente_manual'
                                        ? 'text-teal-600'
                                        : 'text-slate-400 hover:text-teal-600'
                                    }`}
                                  />
                                </button>
                              ) : (
                                <span
                                  className={
                                    st === 'presente_manual'
                                      ? 'shrink-0 text-teal-600'
                                      : 'shrink-0 text-slate-300'
                                  }
                                  title={
                                    st === 'presente_manual'
                                      ? 'Presença manual registrada'
                                      : 'Sem presença manual (somente atendente/admin marcam)'
                                  }
                                >
                                  <PenLine className="inline-block h-3.5 w-3.5 align-[-2px]" />
                                </span>
                              )}
                              <span className="truncate">{a.matricula.member_nome}</span>
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {a.faltas} falta(s) no mês
                              {a.nivel === 'aviso' && (
                                <span className="ml-2 font-semibold text-amber-700">
                                  ⚠ {FALTAS_ALERTA}ª+ falta
                                </span>
                              )}
                              {a.nivel === 'perdeu' && (
                                <span className="ml-2 font-semibold text-red-700">
                                  perdeu o horário
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {st === 'presente_acesso' && (
                              <Badge
                                variant="outline"
                                className="h-5 border-emerald-300 bg-emerald-50 px-1.5 text-[10px] text-emerald-700"
                              >
                                <Ticket className="mr-1 inline h-3 w-3" />
                                {logAcesso
                                  ? `Acesso ${logAcesso.horaEntrada.slice(0, 5)}`
                                  : 'Presente (acesso)'}
                              </Badge>
                            )}
                            {st === 'presente_manual' && (
                              <Badge
                                variant="outline"
                                className="h-5 border-teal-300 bg-teal-50 px-1.5 text-[10px] text-teal-700"
                              >
                                <PenLine className="mr-1 inline h-3 w-3" />
                                Manual
                              </Badge>
                            )}
                            {st === 'ausente' && (
                              <Badge
                                variant="outline"
                                className="h-5 border-red-300 bg-red-50 px-1.5 text-[10px] text-red-700"
                              >
                                <CircleSlash className="mr-1 inline h-3 w-3" />
                                Ausente
                              </Badge>
                            )}
                            {st === 'sem_registro' && (
                              <span
                                className="text-[10px] font-medium text-slate-400"
                                title="Aula em andamento — sem registro de entrada ainda. Ausência é automática ao fim do horário."
                              >
                                aguardando
                              </span>
                            )}
                            <span
                              className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${corAdimplencia(a.matricula.member).bg}`}
                              title={corAdimplencia(a.matricula.member).titulo}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-red-600 hover:bg-red-50"
                              disabled={busy}
                              onClick={() =>
                                handleDesistir(a.matricula, alunos.length, slot.capacidade)
                              }
                            >
                              <UserX className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      )
                    })}

                    {fila.length > 0 && (
                      <div className="rounded-lg border border-dashed bg-slate-50 p-2">
                        <p className="text-[11px] font-semibold uppercase text-slate-500">
                          Lista de espera ({fila.length})
                        </p>
                        <ul className="mt-1 space-y-1">
                          {fila.map((e, idx) => (
                            <li
                              key={e.id}
                              className="flex items-center justify-between gap-1 text-xs"
                            >
                              <span className="min-w-0 truncate">
                                {idx + 1}. {e.member_nome}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                {alunos.length < slot.capacidade && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px]"
                                    disabled={busy}
                                    onClick={async () => {
                                      const promovido = await promoverDaEspera(
                                        e,
                                        alunos.length,
                                        slot.capacidade,
                                      )
                                      if (promovido) {
                                        toast({
                                          title: `${promovido.member_nome} promovido da lista de espera.`,
                                        })
                                        await carregar()
                                      } else {
                                        toast({
                                          title: 'Não foi possível promover',
                                          description: 'A turma já está cheia.',
                                          variant: 'destructive',
                                        })
                                      }
                                    }}
                                  >
                                    Promover
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-2 text-[11px] text-red-600 hover:bg-red-50"
                                  disabled={busy}
                                  onClick={() => setRemoverEspera(e)}
                                >
                                  Remover
                                </Button>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <Button
                      size="sm"
                      className="w-full"
                      variant={cheia ? 'outline' : 'default'}
                      onClick={() => {
                        setModalMatricula({ aberto: true, dia: diaAtivo, slot: slot.id })
                        setSelecionado(null)
                        setBusca('')
                      }}
                    >
                      <UserPlus className="mr-2 h-4 w-4" />
                      {cheia ? 'Turma cheia — lista de espera' : 'Matricular aluno'}
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
      </div>

      {/* Legenda dos indicadores de presença */}
      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="font-semibold uppercase tracking-wide text-slate-500">
          Presença na aula:
        </span>
        <span className="flex items-center gap-1.5">
          <Ticket className="h-3.5 w-3.5 text-emerald-600" />
          Entrada no controle de acesso (dia inteiro da aula, sem tolerância de horário)
        </span>
        <span className="flex items-center gap-1.5">
          <PenLine className="h-3.5 w-3.5 text-teal-600" />
          Presença manual (somente atendente/admin; permite marcar antecipada)
        </span>
        <span className="flex items-center gap-1.5">
          <CircleSlash className="h-3.5 w-3.5 text-red-500" />
          Ausente automática ao fim do horário da aula, sem registro
        </span>
      </div>

      {/* Presenças por data */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <UserCheck className="h-5 w-5 text-teal-600" />
            Presenças de {dataPresencas.split('-').reverse().join('/')} —{' '}
            {PILATES_DIAS.find((d) => d.valor === diaAtivo)?.label}
            <span className="ml-auto flex items-center gap-2 text-sm font-normal">
              <Label htmlFor="pilates-data" className="text-xs font-medium text-slate-600">
                Data:
              </Label>
              <Input
                id="pilates-data"
                type="date"
                value={dataPresencas}
                max={hojeISO}
                className="h-8 w-40 text-sm"
                onChange={(e) => setDataPresencas(e.target.value || hojeISO)}
              />
              {dataPresencas !== hojeISO && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2 text-xs"
                  onClick={() => setDataPresencas(hojeISO)}
                >
                  Voltar para hoje
                </Button>
              )}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {PILATES_SLOTS.map((slot) => {
            const linhas = presencasDoDiaNoSlot(slot.id)
            if (linhas.length === 0) return null
            return (
              <div key={slot.id} className="mb-4">
                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">
                  {slot.inicio} - {slot.fim}
                </p>
                <div className="space-y-1">
                  {linhas.map((l) => {
                    const st = statusDoAluno(l.matricula)
                    const logAcesso = logAcessoDoAluno(l.matricula)
                    return (
                      <div
                        key={l.matricula.id}
                        className="flex items-center justify-between rounded border px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {/* Indicador 🎫: acesso no dia (dia inteiro, sem tolerância) */}
                          <span
                            className={
                              logAcesso ? 'shrink-0 text-emerald-600' : 'shrink-0 text-slate-300'
                            }
                            title={
                              logAcesso
                                ? `Presente — registro no controle de acesso às ${logAcesso.horaEntrada.slice(0, 5)}`
                                : 'Sem registro no controle de acesso nesta data'
                            }
                          >
                            <Ticket className="inline-block h-3.5 w-3.5 align-[-2px]" />
                          </span>
                          {/* Indicador 🖊️: presença manual (atendente/admin) */}
                          {podeMarcarPresenca ? (
                            <button
                              type="button"
                              disabled={busy}
                              className="rounded p-0.5 disabled:opacity-50"
                              title={
                                st === 'presente_manual'
                                  ? 'Presença manual registrada — clique para desfazer'
                                  : 'Marcar presença manual (antecipada)'
                              }
                              onClick={() => {
                                if (st === 'presente_manual') {
                                  void desfazerPresenca(l.matricula)
                                } else {
                                  void handlePresencaManual(l.matricula, false)
                                }
                              }}
                            >
                              <PenLine
                                className={`inline-block h-3.5 w-3.5 align-[-2px] ${
                                  st === 'presente_manual'
                                    ? 'text-teal-600'
                                    : 'text-slate-400 hover:text-teal-600'
                                }`}
                              />
                            </button>
                          ) : (
                            <span
                              className={
                                st === 'presente_manual'
                                  ? 'shrink-0 text-teal-600'
                                  : 'shrink-0 text-slate-300'
                              }
                              title={
                                st === 'presente_manual'
                                  ? 'Presença manual registrada'
                                  : 'Sem presença manual (somente atendente/admin marcam)'
                              }
                            >
                              <PenLine className="inline-block h-3.5 w-3.5 align-[-2px]" />
                            </span>
                          )}
                          <span className="truncate text-sm">{l.matricula.member_nome}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {st === 'presente_acesso' ? (
                            <Badge
                              className="border-emerald-300 bg-emerald-50 text-emerald-700"
                              variant="outline"
                            >
                              <Ticket className="mr-1 inline h-3 w-3" />
                              Presente — acesso
                              {logAcesso ? ` (${logAcesso.horaEntrada.slice(0, 5)})` : ''}
                            </Badge>
                          ) : st === 'presente_manual' ? (
                            <Badge
                              className="border-teal-300 bg-teal-50 text-teal-700"
                              variant="outline"
                            >
                              <PenLine className="mr-1 inline h-3 w-3" />
                              Presente — manual
                            </Badge>
                          ) : st === 'ausente' ? (
                            <>
                              <Badge
                                className="border-red-300 bg-red-50 text-red-700"
                                variant="outline"
                              >
                                <CircleSlash className="mr-1 inline h-3 w-3" />
                                Ausente
                              </Badge>
                              {podeMarcarPresenca && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs"
                                    disabled={busy}
                                    onClick={() => handlePresencaManual(l.matricula, false)}
                                  >
                                    <UserCheck className="mr-1 h-3.5 w-3.5" /> Presença manual
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs text-red-600"
                                    disabled={busy}
                                    onClick={() => handlePresencaManual(l.matricula, true)}
                                  >
                                    <UserX className="mr-1 h-3.5 w-3.5" /> Falta manual
                                  </Button>
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              <Badge variant="outline" className="border-slate-300 text-slate-600">
                                Aguardando (aula em andamento)
                              </Badge>
                              {podeMarcarPresenca && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs"
                                  disabled={busy}
                                  onClick={() => handlePresencaManual(l.matricula, false)}
                                >
                                  <UserCheck className="mr-1 h-3.5 w-3.5" /> Presença manual
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {matriculasDia.length === 0 && (
            <p className="text-sm text-slate-400">Nenhum aluno matriculado neste dia.</p>
          )}
        </CardContent>
      </Card>

      {/* Painel de faltas do mês */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Faltas do mês ({mesFaltas}) — alerta a partir da {FALTAS_ALERTA}ª falta, perda acima de{' '}
            {FALTAS_PERDA}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {mesFaltas !== mesCorrente() && (
            <p className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
              Exibindo o mês <b>{mesFaltas}</b> (retroativo, conforme a data do card de presenças).{' '}
              <button
                className="font-medium text-teal-700 underline"
                onClick={() => setDataPresencas(hojeISO)}
              >
                Voltar ao mês corrente
              </button>
            </p>
          )}
          {faltosos.length === 0 && (
            <p className="text-sm text-slate-400">Nenhum aluno com 3+ faltas em {mesFaltas}.</p>
          )}
          <div className="space-y-2">
            {faltosos.map((f) => (
              <div
                key={f.matricula.id}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                  f.nivel === 'perdeu' ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div>
                  <p className="text-sm font-medium text-slate-800">{f.matricula.member_nome}</p>
                  <p className="text-xs text-slate-500">
                    {PILATES_DIAS.find((d) => d.valor === f.matricula.dia_semana)?.curto} •{' '}
                    {SLOT_BY_ID[f.matricula.slot]?.inicio}-{SLOT_BY_ID[f.matricula.slot]?.fim} •{' '}
                    {f.faltas} falta(s)
                  </p>
                </div>
                {f.nivel !== 'perdeu' && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs text-red-600"
                    disabled={busy}
                    onClick={() =>
                      handlePerda(
                        f,
                        alunosDoHorario(f.matricula.slot).length,
                        SLOT_BY_ID[f.matricula.slot].capacidade,
                      )
                    }
                  >
                    Perdeu o horário
                  </Button>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Lista de espera global */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ListPlus className="h-5 w-5 text-teal-600" />
            Lista de espera por horário
          </CardTitle>
        </CardHeader>
        <CardContent>
          {espera.filter((e) => e.status === 'aguardando').length === 0 && (
            <p className="text-sm text-slate-400">Nenhum sócio aguardando vaga.</p>
          )}
          <div className="space-y-3">
            {PILATES_DIAS.map((d) => {
              const doDia = espera
                .filter((e) => e.dia_semana === d.valor && e.status === 'aguardando')
                .sort((a, b) => a.created.localeCompare(b.created))
              if (doDia.length === 0) return null
              return (
                <div key={d.valor}>
                  <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{d.label}</p>
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {doDia.map((e) => {
                      const cap = SLOT_BY_ID[e.slot]?.capacidade || 0
                      const lot = matriculas.filter(
                        (m) => m.dia_semana === e.dia_semana && m.slot === e.slot,
                      ).length
                      return (
                        <div key={e.id} className="rounded-lg border px-3 py-2 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-800">{e.member_nome}</p>
                              <p className="text-xs text-slate-500">
                                {SLOT_BY_ID[e.slot]?.inicio}-{SLOT_BY_ID[e.slot]?.fim} • {lot}/{cap}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {lot < cap && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[11px]"
                                  disabled={busy}
                                  onClick={async () => {
                                    const promovido = await promoverDaEspera(e, lot, cap)
                                    if (promovido) {
                                      toast({
                                        title: `${promovido.member_nome} promovido da lista de espera.`,
                                      })
                                      await carregar()
                                    } else {
                                      toast({
                                        title: 'Não foi possível promover',
                                        description: 'A turma já está cheia.',
                                        variant: 'destructive',
                                      })
                                    }
                                  }}
                                >
                                  Promover
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-[11px] text-red-600 hover:bg-red-50"
                                disabled={busy}
                                onClick={() => setRemoverEspera(e)}
                              >
                                Remover
                              </Button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Modal de matrícula */}
      <Dialog
        open={modalMatricula.aberto}
        onOpenChange={(o) => setModalMatricula({ ...modalMatricula, aberto: o })}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Matricular sócio — {PILATES_DIAS.find((d) => d.valor === modalMatricula.dia)?.label}
            </DialogTitle>
            <DialogDescription>
              Horário {SLOT_BY_ID[modalMatricula.slot]?.inicio}-
              {SLOT_BY_ID[modalMatricula.slot]?.fim} (limite{' '}
              {SLOT_BY_ID[modalMatricula.slot]?.capacidade}). Somente sócios podem se matricular.
            </DialogDescription>
          </DialogHeader>
          <input
            className="w-full rounded-md border px-3 py-2 text-sm"
            placeholder="Buscar sócio por nome ou CPF..."
            value={busca}
            onChange={async (e) => {
              const v = e.target.value
              setBusca(v)
              setSelecionado(null)
              if (v.trim().length >= 3) {
                setSocios(await buscarSocios(v))
              } else {
                setSocios([])
              }
            }}
          />
          {socios.length > 0 && (
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border">
              {socios.map((s) => (
                <li
                  key={s.id}
                  className={`cursor-pointer rounded px-3 py-2 text-sm hover:bg-slate-50 ${
                    selecionado?.id === s.id ? 'bg-teal-50' : ''
                  }`}
                  onClick={() => setSelecionado(s)}
                >
                  <span className="font-medium">{s.nome}</span>{' '}
                  <span className="text-xs text-slate-500">{s.cpf}</span>
                </li>
              ))}
            </ul>
          )}
          {selecionado && (
            <div className="rounded-md border bg-slate-50 p-2 text-sm">
              Matricular <b>{selecionado.nome}</b> às {SLOT_BY_ID[modalMatricula.slot]?.inicio} de{' '}
              {PILATES_DIAS.find((d) => d.valor === modalMatricula.dia)?.label}?
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">
              Turma com {alunosDoHorario(modalMatricula.slot).length}/
              {SLOT_BY_ID[modalMatricula.slot]?.capacidade} alunos
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setModalMatricula({ aberto: false, dia: 1, slot: '0740' })}
              >
                Cancelar
              </Button>
              <Button onClick={handleMatricular} disabled={!selecionado || busy}>
                Confirmar matrícula
              </Button>
              <Button
                variant="secondary"
                onClick={() => handleColocarNaEspera(modalMatricula.dia, modalMatricula.slot)}
                disabled={!selecionado || busy}
              >
                Colocar na lista de espera
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmação de remoção da lista de espera */}
      <AlertDialog
        open={removerEspera !== null}
        onOpenChange={(o) => {
          if (!o) setRemoverEspera(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover da lista de espera?</AlertDialogTitle>
            <AlertDialogDescription>
              {removerEspera && (
                <>
                  Remover <b>{removerEspera.member_nome}</b> da fila de espera do horário{' '}
                  {SLOT_BY_ID[removerEspera.slot]?.inicio}-{SLOT_BY_ID[removerEspera.slot]?.fim} de{' '}
                  {PILATES_DIAS.find((d) => d.valor === removerEspera.dia_semana)?.label}? Ele sai
                  da fila e será mantido no histórico como desistente.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={busy}
              onClick={(ev) => {
                ev.preventDefault()
                if (removerEspera) handleRemoverDaEspera(removerEspera)
              }}
            >
              Remover da fila
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import {
  AlertTriangle,
  Clock,
  Dumbbell,
  Info,
  ListPlus,
  RefreshCw,
  Search,
  UserPlus,
  UserX,
} from 'lucide-react'
import {
  FALTAS_ALERTA,
  FALTAS_PERDA,
  PILATES_DIAS,
  PILATES_SLOTS,
  SLOT_BY_ID,
  nivelFalta,
  type PilatesEspera,
  type PilatesMatricula,
  type PilatesPresenca,
} from '@/services/pilates'
import {
  estadoPresencaNoDia,
  slotLabel,
  type EstadoPresenca,
} from '@/services/pilatesPresencaService'
import { nameMatches } from '@/services/accessSearch'
import PilatesEsperaTab from '@/pages/PilatesEsperaTab'
import PilatesEsperaFormModal from '@/pages/PilatesEsperaFormModal'
import BolaAdimplencia, {
  useBolasAdimplencia,
  type BolaAdimplenciaNivel,
} from '@/components/pilates/BolaAdimplencia'
import {
  aplicarPerdaPorFaltas,
  buscarSocios,
  contarFaltas,
  dataLocal,
  desistir,
  desmarcarPresencaManual,
  entrarListaEspera,
  listMatriculas,
  listPresencasDoMesRef,
  matricular,
  mesCorrente,
  promoverDaEspera,
  registrarPresencaManual,
  removerDaEspera,
} from '@/services/pilatesService'

interface LinhaAluno {
  matricula: PilatesMatricula
  estado: EstadoPresenca
  faltas: number
  presencas: number
}

/** Indicadores 🎫/🖊️ ao lado do nome — SEMPRE totalmente visíveis, em cor viva. */
function IndicadoresPresenca({
  estado,
  faltas,
  podeMarcar,
  podeMarcarHoje,
  onToggleManual,
  busy,
}: {
  estado: EstadoPresenca
  faltas: number
  podeMarcar: boolean
  podeMarcarHoje: boolean
  onToggleManual: () => void
  busy?: boolean
}) {
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <span
        title={
          estado.porAcesso
            ? `Presente pelo controle de acesso${estado.hora ? ` às ${estado.hora}` : ''}`
            : 'Sem registro no controle de acesso hoje'
        }
        className={`rounded px-0.5 leading-none text-base ${
          estado.porAcesso ? 'bg-green-100 ring-1 ring-green-500' : ''
        }`}
      >
        🎫
      </span>
      <button
        type="button"
        disabled={!podeMarcar || !podeMarcarHoje || Boolean(busy)}
        onClick={onToggleManual}
        title={
          estado.manual
            ? 'Presença manual registrada — clique para desmarcar'
            : podeMarcar && podeMarcarHoje
              ? 'Registrar presença manual'
              : 'Presença manual só no dia da aula (atendente/admin)'
        }
        className={`rounded px-0.5 leading-none text-base ${
          estado.manual ? 'bg-blue-100 ring-1 ring-blue-500' : ''
        } ${podeMarcar && podeMarcarHoje ? 'cursor-pointer hover:bg-slate-100' : 'cursor-default'}`}
      >
        🖊️
      </button>
      {faltas >= FALTAS_ALERTA && (
        <span title={`${faltas} faltas neste mês`} className="text-sm font-bold text-rose-600">
          {nivelFalta(faltas) === 'perdeu' ? '⛔' : '⚠️'}
        </span>
      )}
    </span>
  )
}

export default function PilatesPage() {
  const { perfil } = useAuth()
  const { toast } = useToast()
  const podeMarcar = perfil === 'admin' || perfil === 'atendente'

  const [loading, setLoading] = useState(true)
  const [matriculas, setMatriculas] = useState<PilatesMatricula[]>([])
  const [espera, setEspera] = useState<PilatesEspera[]>([])
  const [presencas, setPresencas] = useState<PilatesPresenca[]>([])
  const [diaSel, setDiaSel] = useState(() => {
    const d = new Date().getDay()
    return d >= 1 && d <= 5 ? d : 1
  })
  const [aba, setAba] = useState<'grade' | 'busca' | 'espera'>('grade')
  const [termo, setTermo] = useState('')
  const [faltososOpen, setFaltososOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Modais
  const [matriculaOpen, setMatriculaOpen] = useState(false)
  const [matDia, setMatDia] = useState(1)
  const [matSlot, setMatSlot] = useState(PILATES_SLOTS[0].id)
  const [matBusca, setMatBusca] = useState('')
  const [matSocios, setMatSocios] = useState<
    Array<{ id: string; nome: string; cpf: string; vinculo?: string }>
  >([])
  const [matSalvando, setMatSalvando] = useState(false)
  const [matriculaAlvo, setMatriculaAlvo] = useState<PilatesMatricula | null>(null)
  const [perdaOpen, setPerdaOpen] = useState(false)
  const [obsOpen, setObsOpen] = useState(false)
  const [obsTexto, setObsTexto] = useState('')
  const [esperaOpen, setEsperaOpen] = useState(false)
  const [esperaFormOpen, setEsperaFormOpen] = useState(false)

  // Bola de adimplência (verde/vermelho/cinza) por member — mesma regra da Agenda
  const alvosAdimplencia = useMemo(
    () =>
      matriculas.map((m) => ({
        key: m.id,
        memberId: m.member || null,
      })),
    [matriculas],
  )
  const bolas = useBolasAdimplencia(alvosAdimplencia, [matriculas])
  const bolaDe = (l: LinhaAluno): BolaAdimplenciaNivel => bolas[l.matricula.id] || 'cinza'

  const dataRef = dataLocal()
  const podeMarcarHoje = (() => {
    const d = new Date().getDay()
    return d === diaSel && d >= 1 && d <= 5
  })()

  const carregar = useCallback(async () => {
    try {
      const [mats, esp, pres] = await Promise.all([
        listMatriculas(),
        (async () => {
          try {
            const list = await pb.collection('pilates_espera').getFullList({
              filter: "status = 'aguardando'",
              sort: 'created',
              requestKey: null,
            })
            return list as unknown as PilatesEspera[]
          } catch {
            return [] as PilatesEspera[]
          }
        })(),
        listPresencasDoMesRef(mesCorrente()),
      ])
      setMatriculas(mats)
      setEspera(esp)
      setPresencas(pres)
    } catch (err) {
      console.warn('[pilates] Erro ao carregar dados:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
    // Atualização periódica: relógio (falta automática no fim da aula) e presenças novas
    const t = setInterval(carregar, 60_000)
    return () => clearInterval(t)
  }, [carregar])

  const linhas = useMemo<LinhaAluno[]>(() => {
    const agora = new Date()
    return matriculas.map((m) => {
      const comData = { ...m, _dataRef: dataRef }
      return {
        matricula: comData,
        estado: estadoPresencaNoDia(comData, presencas),
        ...contarFaltas(comData, presencas, agora),
      }
    })
  }, [matriculas, presencas, dataRef])

  const linhasDoDia = useMemo(
    () =>
      linhas
        .filter((l) => l.matricula.dia_semana === diaSel)
        .sort(
          (a, b) =>
            a.matricula.slot.localeCompare(b.matricula.slot) ||
            a.matricula.member_nome.localeCompare(b.matricula.member_nome),
        ),
    [linhas, diaSel],
  )

  const faltosos = useMemo(
    () => linhas.filter((l) => l.faltas >= FALTAS_ALERTA).sort((a, b) => b.faltas - a.faltas),
    [linhas],
  )

  const resultados = useMemo(() => {
    const t = termo.trim()
    if (t.length < 2) return []
    const digitos = t.replace(/\D/g, '')
    return linhas
      .filter(
        (l) =>
          (digitos.length >= 5 && l.matricula.member_cpf.replace(/\D/g, '').includes(digitos)) ||
          nameMatches(l.matricula.member_nome, t),
      )
      .sort((a, b) => a.matricula.member_nome.localeCompare(b.matricula.member_nome))
  }, [linhas, termo])

  const buscaSocios = useCallback(async (t: string) => {
    setMatSocios(await buscarSocios(t))
  }, [])

  const toggleManual = async (linha: LinhaAluno) => {
    setBusyId(linha.matricula.id)
    try {
      if (linha.estado.manual) {
        await desmarcarPresencaManual(linha.matricula, dataRef, presencas)
        toast({ title: 'Presença manual desmarcada' })
      } else {
        await registrarPresencaManual({
          matricula: linha.matricula,
          data: dataRef,
          origem: 'manual',
        })
        toast({ title: 'Presença manual registrada' })
      }
      await carregar()
    } catch (err) {
      console.warn('[pilates] Erro na presença manual:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível atualizar a presença manual.',
        variant: 'destructive',
      })
    } finally {
      setBusyId(null)
    }
  }

  const confirmarPerda = async () => {
    if (!matriculaAlvo) return
    try {
      const l = linhas.find((x) => x.matricula.id === matriculaAlvo.id)
      const ok = await aplicarPerdaPorFaltas(
        matriculaAlvo,
        l?.faltas ?? FALTAS_PERDA + 1,
        l ? PILATES_SLOTS.find((s) => s.id === matriculaAlvo.slot)?.capacidade || 0 : 0,
        PILATES_SLOTS.find((s) => s.id === matriculaAlvo.slot)?.capacidade || 0,
      )
      setPerdaOpen(false)
      setMatriculaAlvo(null)
      await carregar()
      toast(
        ok
          ? {
              title: 'Horário perdido',
              description: 'Matrícula marcada como "perdeu" e vaga ofertada à fila de espera.',
            }
          : { title: 'Nada alterado', description: 'A matrícula não está mais ativa.' },
      )
    } catch (err) {
      console.warn('[pilates] Erro ao aplicar perda:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível aplicar a perda do horário.',
        variant: 'destructive',
      })
    }
  }

  const confirmarDesistencia = async (linha: LinhaAluno) => {
    try {
      const cap = PILATES_SLOTS.find((s) => s.id === linha.matricula.slot)?.capacidade || 0
      await desistir(
        linha.matricula,
        linhasDoDia.filter((x) => x.matricula.slot === linha.matricula.slot).length,
        cap,
      )
      await carregar()
      toast({
        title: 'Desistência registrada',
        description: 'Vaga ofertada ao próximo da lista de espera.',
      })
    } catch (err) {
      console.warn('[pilates] Erro ao registrar desistência:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível registrar a desistência.',
        variant: 'destructive',
      })
    }
  }

  const salvarMatricula = async () => {
    const socio = matSocios.find((s) => s.id)
    if (!socio) return
    const cap = SLOT_BY_ID[matSlot]?.capacidade || 0
    const lotacao = linhas.filter(
      (l) => l.matricula.dia_semana === matDia && l.matricula.slot === matSlot,
    ).length
    setMatSalvando(true)
    try {
      const res = await matricular({
        memberId: socio.id,
        nome: socio.nome,
        cpf: socio.cpf,
        diaSemana: matDia,
        slot: matSlot,
        lotacaoAtual: lotacao,
        capacidade: cap,
      })
      if (!res.ok && res.cheia) {
        setEsperaOpen(true)
      } else {
        toast({ title: 'Matrícula realizada' })
        setMatriculaOpen(false)
      }
      await carregar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível matricular.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
      if (msg.includes('duplicada')) setMatriculaOpen(false)
    } finally {
      setMatSalvando(false)
    }
  }

  const salvarEspera = async () => {
    const socio = matSocios.find((s) => s.id)
    if (!socio) return
    try {
      await entrarListaEspera({
        memberId: socio.id,
        nome: socio.nome,
        cpf: socio.cpf,
        diaSemana: matDia,
        slot: matSlot,
      })
      toast({ title: 'Entrou na lista de espera' })
      setEsperaOpen(false)
      setMatriculaOpen(false)
      await carregar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível entrar na lista de espera.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    }
  }

  const salvarObservacao = async () => {
    if (!matriculaAlvo) return
    try {
      await pb.collection('pilates_matriculas').update(matriculaAlvo.id, { observacao: obsTexto })
      toast({ title: 'Observação salva' })
      setObsOpen(false)
      setMatriculaAlvo(null)
      await carregar()
    } catch (err) {
      console.warn('[pilates] Erro ao salvar observação:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível salvar a observação.',
        variant: 'destructive',
      })
    }
  }

  const promover = async (esp: PilatesEspera, slot: string, diaSemanaNum: number) => {
    const cap = SLOT_BY_ID[slot]?.capacidade || 0
    const lotacao = linhas.filter(
      (l) => l.matricula.dia_semana === diaSemanaNum && l.matricula.slot === slot,
    ).length
    try {
      const prom = await promoverDaEspera(esp, lotacao, cap)
      if (!prom.ok) {
        toast({ title: 'Turma cheia', description: prom.erro, variant: 'destructive' })
      } else if (prom.adesaoEncaminhada) {
        toast({
          title: 'Pedido de adesão encaminhado',
          description:
            'Pretendente não sócio: ele só inicia o pilates após a adesão ser aprovada e a matrícula ser feita.',
        })
      } else {
        toast({ title: 'Sócio promovido da lista de espera' })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível promover.'
      toast({ title: 'Erro', description: msg, variant: 'destructive' })
    }
    await carregar()
  }

  const lotacaoDoSlot = (slot: string) =>
    linhasDoDia.filter((l) => l.matricula.slot === slot).length

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Dumbbell className="h-7 w-7 text-[#2E9E6B]" />
          <div>
            <h1 className="text-xl font-bold text-slate-800">Controle de Pilates</h1>
            <p className="text-xs text-slate-500">
              Presença 🎫 acesso &middot; 🖊️ manual &middot; faltas do mês {mesCorrente()}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={carregar}>
            <RefreshCw className="mr-1 h-4 w-4" /> Atualizar
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setMatDia(diaSel)
              setMatSlot(PILATES_SLOTS[0].id)
              setMatBusca('')
              setMatSocios([])
              setMatriculaOpen(true)
            }}
          >
            <UserPlus className="mr-1 h-4 w-4" /> Matricular
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEsperaFormOpen(true)}
            title="Cadastrar pretendente na lista de espera (sócio ou não sócio), sem exigir turma cheia"
          >
            <Clock className="mr-1 h-4 w-4" /> Lista de espera
          </Button>
        </div>
      </div>

      <Tabs value={aba} onValueChange={(v) => setAba(v as 'grade' | 'busca' | 'espera')}>
        <TabsList>
          <TabsTrigger value="grade">Grade do dia</TabsTrigger>
          <TabsTrigger value="busca">Pesquisa de aluno</TabsTrigger>
          <TabsTrigger value="espera">
            Lista de Espera
            {espera.length > 0 && (
              <Badge variant="secondary" className="ml-1.5 px-1.5 text-[10px]">
                {espera.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap gap-2">
        {PILATES_DIAS.map((d) => (
          <Button
            key={d.valor}
            size="sm"
            variant={diaSel === d.valor ? 'default' : 'outline'}
            onClick={() => setDiaSel(d.valor)}
          >
            {d.label}
          </Button>
        ))}
      </div>

      {aba === 'grade' && (
        <div className="space-y-4">
          {/* Cards de vagas/lotação por horário */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {PILATES_SLOTS.map((slot) => {
              const qtd = linhasDoDia.filter((l) => l.matricula.slot === slot.id).length
              const vagas = Math.max(0, slot.capacidade - qtd)
              const cheia = vagas === 0
              return (
                <Card key={`vagas-${slot.id}`} className="border-slate-200">
                  <CardContent className="space-y-1 p-3">
                    <p className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      <Clock className="h-3 w-3 text-slate-400" />
                      {slotLabel(slot.id)}
                      <span className="font-normal text-slate-400">
                        {slot.periodo === 'manha' ? 'Manhã' : 'Tarde'}
                      </span>
                    </p>
                    <p className="text-sm text-slate-700">
                      <span className="text-lg font-bold">{qtd}</span>
                      <span className="text-slate-400"> / {slot.capacidade} alunos</span>
                    </p>
                    {cheia ? (
                      <Badge variant="destructive" className="text-[10px]">
                        Lotado
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        {vagas} vaga{vagas > 1 ? 's' : ''} disponíve{vagas > 1 ? 'is' : 'l'}
                      </Badge>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {PILATES_SLOTS.map((slot) => {
            const alunos = linhasDoDia.filter((l) => l.matricula.slot === slot.id)
            const fila = espera.filter((e) => e.dia_semana === diaSel && e.slot === slot.id)
            const cheia = alunos.length >= slot.capacidade
            return (
              <Card key={slot.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <Clock className="h-4 w-4 text-slate-500" />
                    {slotLabel(slot.id)}
                    <span className="text-xs font-normal text-slate-500">
                      {slot.periodo === 'manha' ? 'Manhã' : 'Tarde'}
                    </span>
                    <Badge variant={cheia ? 'destructive' : 'secondary'}>
                      {alunos.length}/{slot.capacidade}
                    </Badge>
                    {fila.length > 0 && (
                      <Badge variant="outline" title={fila.map((f) => f.member_nome).join(', ')}>
                        <ListPlus className="mr-1 h-3 w-3" /> {fila.length} na espera
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  {alunos.length === 0 && (
                    <p className="text-sm text-slate-400">Sem alunos matriculados.</p>
                  )}
                  {alunos.map((l) => (
                    <div
                      key={l.matricula.id}
                      className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <BolaAdimplencia nivel={bolaDe(l)} />
                        <IndicadoresPresenca
                          estado={l.estado}
                          faltas={l.faltas}
                          podeMarcar={podeMarcar}
                          podeMarcarHoje={podeMarcarHoje}
                          onToggleManual={() => toggleManual(l)}
                          busy={busyId === l.matricula.id}
                        />
                        <span className="truncate font-medium text-slate-800">
                          {l.matricula.member_nome}
                        </span>
                        {l.matricula.observacao && (
                          <span title={l.matricula.observacao} className="shrink-0">
                            <Info className="h-3.5 w-3.5 text-amber-600" />
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-slate-500">
                          {l.estado.via === 'acesso' && l.estado.hora
                            ? `entrou ${l.estado.hora}`
                            : `${l.faltas} falta(s)`}
                        </span>
                        {podeMarcar && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setMatriculaAlvo(l.matricula)
                                setObsTexto(l.matricula.observacao || '')
                                setObsOpen(true)
                              }}
                            >
                              Obs.
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600"
                              onClick={() => confirmarDesistencia(l)}
                            >
                              <UserX className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {podeMarcar && fila.length > 0 && !cheia && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-1"
                      onClick={() => promover(fila[0], slot.id, diaSel)}
                    >
                      Promover próximo da espera
                    </Button>
                  )}
                </CardContent>
              </Card>
            )
          })}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Alunos com {FALTAS_ALERTA}+ faltas no mês
                <Badge variant={faltosos.length > 0 ? 'destructive' : 'secondary'}>
                  {faltosos.length}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setFaltososOpen((v) => !v)}
                >
                  {faltososOpen ? 'Ocultar' : 'Mostrar'}
                </Button>
              </CardTitle>
            </CardHeader>
            {faltososOpen && (
              <CardContent className="space-y-1">
                {faltosos.length === 0 && (
                  <p className="text-sm text-slate-400">Nenhum aluno no limite de faltas.</p>
                )}
                {faltosos.map((l) => (
                  <div
                    key={l.matricula.id}
                    className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <BolaAdimplencia nivel={bolaDe(l)} />
                      <IndicadoresPresenca
                        estado={l.estado}
                        faltas={l.faltas}
                        podeMarcar={podeMarcar}
                        podeMarcarHoje={podeMarcarHoje}
                        onToggleManual={() => toggleManual(l)}
                        busy={busyId === l.matricula.id}
                      />
                      <span className="truncate font-medium text-slate-800">
                        {l.matricula.member_nome}
                      </span>
                      <span className="text-xs text-slate-500">
                        {PILATES_DIAS.find((d) => d.valor === l.matricula.dia_semana)?.curto} ·{' '}
                        {slotLabel(l.matricula.slot)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant={nivelFalta(l.faltas) === 'perdeu' ? 'destructive' : 'outline'}
                      >
                        {l.faltas} falta(s)
                        {nivelFalta(l.faltas) === 'perdeu'
                          ? ` — perde (limite ${FALTAS_PERDA})`
                          : ''}
                      </Badge>
                      {podeMarcar && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600"
                          onClick={() => {
                            setMatriculaAlvo(l.matricula)
                            setPerdaOpen(true)
                          }}
                        >
                          Perder horário
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            )}
          </Card>
        </div>
      )}

      {aba === 'busca' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Search className="h-4 w-4 text-slate-500" /> Pesquisa de aluno
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="Nome do aluno ou CPF / matrícula…"
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
            />
            {termo.trim().length >= 2 && resultados.length === 0 && (
              <p className="text-sm text-slate-400">
                Nenhum aluno matriculado encontrado para "{termo}".
              </p>
            )}
            {resultados.map((l) => (
              <div
                key={l.matricula.id}
                className="flex items-center justify-between gap-2 rounded border border-slate-100 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <IndicadoresPresenca
                    estado={l.estado}
                    faltas={l.faltas}
                    podeMarcar={podeMarcar}
                    podeMarcarHoje={podeMarcarHoje}
                    onToggleManual={() => toggleManual(l)}
                    busy={busyId === l.matricula.id}
                  />
                  <div className="min-w-0 flex items-center gap-2">
                    <BolaAdimplencia nivel={bolaDe(l)} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">
                        {l.matricula.member_nome}
                      </p>
                      <p className="text-xs text-slate-500">
                        {PILATES_DIAS.find((d) => d.valor === l.matricula.dia_semana)?.label} ·{' '}
                        {slotLabel(l.matricula.slot)} · {l.faltas} falta(s) no mês
                      </p>
                    </div>
                  </div>
                </div>
                {l.matricula.observacao && (
                  <span title={l.matricula.observacao} className="shrink-0">
                    <Info className="h-3.5 w-3.5 text-amber-600" />
                  </span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {aba === 'espera' && <PilatesEsperaTab podeMarcar={podeMarcar} />}

      {/* Modal de matrícula */}
      <Dialog open={matriculaOpen} onOpenChange={setMatriculaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Matricular sócio</DialogTitle>
            <DialogDescription>
              Busque o sócio e escolha o dia e o horário da turma.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Sócio</Label>
              <Input
                placeholder="Nome ou CPF…"
                value={matBusca}
                onChange={(e) => {
                  setMatBusca(e.target.value)
                  if (e.target.value.trim().length >= 2) buscaSocios(e.target.value)
                  else setMatSocios([])
                }}
              />
              {matSocios.length > 0 && (
                <div className="max-h-32 space-y-1 overflow-auto rounded border border-slate-100 p-1">
                  {matSocios.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="w-full rounded px-2 py-1 text-left text-sm hover:bg-slate-50"
                      onClick={() => {
                        setMatBusca(`${s.nome} — ${s.cpf}`)
                        setMatSocios([s])
                      }}
                    >
                      {s.nome} <span className="text-xs text-slate-500">{s.cpf}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1">
              <Label>Dia</Label>
              <div className="flex flex-wrap gap-1">
                {PILATES_DIAS.map((d) => (
                  <Button
                    key={d.valor}
                    size="sm"
                    variant={matDia === d.valor ? 'default' : 'outline'}
                    onClick={() => setMatDia(d.valor)}
                  >
                    {d.curto}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label>Horário (lotação atual)</Label>
              <div className="flex flex-wrap gap-1">
                {PILATES_SLOTS.map((s) => (
                  <Button
                    key={s.id}
                    size="sm"
                    variant={matSlot === s.id ? 'default' : 'outline'}
                    onClick={() => setMatSlot(s.id)}
                  >
                    {slotLabel(s.id)} (
                    {
                      linhas.filter(
                        (l) => l.matricula.dia_semana === matDia && l.matricula.slot === s.id,
                      ).length
                    }
                    /{s.capacidade})
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMatriculaOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={salvarMatricula}
              disabled={matSalvando || !matSocios.some((s) => s.id)}
            >
              {matSalvando ? 'Salvando…' : 'Matricular'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Turma cheia → lista de espera */}
      <AlertDialog open={esperaOpen} onOpenChange={setEsperaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turma cheia</AlertDialogTitle>
            <AlertDialogDescription>
              Não há vaga neste dia/horário. Deseja colocar o sócio na lista de espera?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setEsperaOpen(false)
                setMatriculaOpen(false)
              }}
            >
              Não
            </AlertDialogCancel>
            <AlertDialogAction onClick={salvarEspera}>Entrar na lista de espera</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmação de perda de horário */}
      <AlertDialog open={perdaOpen} onOpenChange={setPerdaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Aplicar perda do horário?</AlertDialogTitle>
            <AlertDialogDescription>
              A matrícula de {matriculaAlvo?.member_nome} sairá do quadro ativo (status "perdeu") e
              a vaga será ofertada ao próximo da lista de espera. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setPerdaOpen(false)
                setMatriculaAlvo(null)
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={confirmarPerda}>
              Aplicar perda
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Observação da matrícula */}
      <Dialog open={obsOpen} onOpenChange={setObsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Observação — {matriculaAlvo?.member_nome}</DialogTitle>
            <DialogDescription>Texto interno visível na grade ao lado do nome.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>Observação</Label>
            <textarea
              className="min-h-[80px] w-full rounded-md border border-slate-200 p-2 text-sm"
              value={obsTexto}
              onChange={(e) => setObsTexto(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setObsOpen(false)
                setMatriculaAlvo(null)
              }}
            >
              Cancelar
            </Button>
            <Button onClick={salvarObservacao}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cadastro direto de pretendente na lista de espera (sócio ou não sócio) */}
      <PilatesEsperaFormModal
        open={esperaFormOpen}
        onOpenChange={setEsperaFormOpen}
        podeMarcar={podeMarcar}
        onSalvo={carregar}
      />
    </div>
  )
}

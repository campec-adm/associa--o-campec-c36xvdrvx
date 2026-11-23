import { useEffect, useMemo, useState } from 'react'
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
  UserX,
  ListPlus,
  RefreshCw,
  Info,
  Search,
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
  matricular,
  entrarListaEspera,
  desistir,
  liberarVaga,
  aplicarPerdaPorFaltas,
  buscarSocios,
  contarFaltas,
  diaSemana,
  dataLocal,
  mesCorrente,
  removerDaEspera,
  promoverDaEspera,
  cpfsPorMatricula,
  registrarPresencaManual,
  desmarcarPresencaManual,
} from '@/services/pilatesService'
import {
  statusAula,
  estadoPresencaNoDia,
  slotLabel,
  type StatusAula,
  type EstadoPresenca,
} from '@/services/pilatesPresencaService'
import { useAuth } from '@/contexts/AuthContext'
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

interface PilatesPageProps {
  diaSelecionado?: number // usado em testes/manuais: força o dia da grade
}

interface LinhaAluno {
  matricula: PilatesMatricula
  faltas: number
  presencas: number
  nivel: 'ok' | 'aviso' | 'perdeu'
}

const PERIODO_LABEL: Record<string, string> = {
  manha: 'Manhã / Meio-dia (limite 5)',
  tarde: 'Tarde (limite 8)',
}

/** Normaliza texto para comparação (sem acentos, maiúsculas). */
const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()

/** Extrai apenas dígitos. */
const digits = (s: string): string => s.replace(/\D/g, '')

export default function PilatesPage({ diaSelecionado }: PilatesPageProps) {
  const { toast } = useToast()
  const hoje = new Date()
  const hojeDia = diaSelecionado ?? diaSemana(hoje)
  const hojeISO = dataLocal(hoje)

  const [loading, setLoading] = useState(true)
  const [matriculas, setMatriculas] = useState<PilatesMatricula[]>([])
  const [presencas, setPresencas] = useState<PilatesPresenca[]>([])
  const [espera, setEspera] = useState<PilatesEspera[]>([])
  const [diaAtivo, setDiaAtivo] = useState<number>(hojeDia >= 1 && hojeDia <= 5 ? hojeDia : 1)
  const [matriculasDia, setMatriculasDia] = useState<PilatesMatricula[]>([])

  /** Data de referência das faltas (default = hoje; deriva o mês de competência). */
  const [dataRef, setDataRef] = useState<string>(hojeISO)
  /** Mês de referência das faltas (derivado da data escolhida). */
  const mesFaltas = dataRef.slice(0, 7)

  /** Busca pontual de aluno (nome / matrícula / CPF). */
  const [buscaAluno, setBuscaAluno] = useState('')
  /** CPFs encontrados pela busca por número de matrícula (members.controle). */
  const [cpfsMatricula, setCpfsMatricula] = useState<string[]>([])

  // Remoção da lista de espera (confirmação)
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [selecionado, setSelecionado] = useState<{ id: string; nome: string; cpf: string } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [selecionado, setSelecionado] = useState<{ id: string; nome: string; cpf: string } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)

  const carregar = async () => {
=======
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

  const carregar = async () => {
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [selecionado, setSelecionado] = useState<{ id: string; nome: string; cpf: string } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  // Modal de matrícula
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
=======
  const [modalMatricula, setModalMatricula] = useState<{
    aberto: boolean
    dia: number
    slot: string
  }>({ aberto: false, dia: 1, slot: '0740' })
=======
  }

  /** Rótulo da situação do aluno no dia da busca. */>({ aberto: false, dia: 1, slot: '0740' })
  const [busca, setBusca] = useState('')
  const [socios, setSocios] = useState<Array<{ id: string; nome: string; cpf: string }>>([])
  const [selecionado, setSelecionado] = useState<{ id: string; nome: string; cpf: string } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)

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
    } finally {
      setLoading(false)
    }
  }

  // Recarrega as presenças quando o mês de referência muda (data retroativa)
  useEffect(() => {
    let ativo = true
    listPresencasDoMesRef(mesFaltas).then((p) => {
      if (ativo) setPresencas(p)
    })
  
  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
=======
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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
      </div>) => {
      ativo = false
    }
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
      </div>) => {
      ativo = false
    }
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======
  }, [mesFaltas])
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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
      </div>) => {
      ativo = false
    }
  }, [mesFaltas])
=======
  }, [mesFaltas])

  /** Alunos de um horário, com faltas do mês. */
  const alunosDoHorario = (slotId: string): LinhaAluno[] => {
    return matriculasDia
      .filter((m) => m.slot === slotId)
      .map((m) => {
        const { faltas, presencas: qt } = contarFaltas(
          m,
          presencas,
          new Date(`${mesFaltas}T12:00:00`),
        )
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

  /** Resultado da busca pontual de aluno por nome / matrícula / CPF. */
  const resultadoBusca = useMemo(() => {
    const termo = norm(buscaAluno)
    const dig = digits(buscaAluno)
    if (termo.length < 3) return null
    const encontrados = matriculas.filter((m) => {
      const peloNome = norm(m.member_nome).includes(termo)
      const peloCpf = dig.length >= 5 && digits(m.member_cpf || '').startsWith(dig)
      const pelaMatricula = cpfsMatricula.some((c) => digits(c) === digits(m.member_cpf || ''))
      return peloNome || peloCpf || pelaMatricula
    })
    return encontrados.map((m) => {
      const { faltas, presencas: qt } = contarFaltas(
        m,
        presencas,
        new Date(`${mesFaltas}T12:00:00`),
      )
      return {
        matricula: m,
        faltas,
        presencas: qt,
        nivel: nivelFalta(faltas),
        statusDia: statusAula(m, presencas, new Date(`${dataRef}T12:00:00`)),
      }
    })
  }, [buscaAluno, matriculas, presencas, mesFaltas, dataRef, cpfsMatricula])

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

  const faltosos = faltososDoMes()

  const { perfil } = useAuth()
  /** Presença manual apenas para atendente/admin (🖊️ clicável). */
  const podeMarcarManual = perfil === 'atendente' || perfil === 'admin'

  /** Estado de presença do aluno no dia de referência (🎫 acesso / 🖊️ manual). */
  const estadoPresenca = (m: PilatesMatricula): EstadoPresenca =>
    estadoPresencaNoDia({ ...m, _dataRef: dataRef }, presencas)

  /** Marca presença manual (🖊️) do aluno no dia de referência. */
  const handleMarcarPresenca = async (m: PilatesMatricula) => {
    setBusy(true)
    try {
      await registrarPresencaManual({ matricula: m, data: dataRef, origem: 'manual' })
      toast({
        title: 'Presença registrada',
        description: `${m.member_nome} — ${slotLabel(m.slot)} (manual).`,
      })
      await carregar()
    } catch (err) {
      toast({
        title: 'Erro ao marcar presença',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  /** Desfaz a presença manual (🖊️) do aluno no dia de referência (clique de novo). */
  const handleDesmarcarPresenca = async (m: PilatesMatricula) => {
    setBusy(true)
    try {
      await desmarcarPresencaManual(m, dataRef, presencas)
      toast({
        title: 'Presença manual removida',
        description: `${m.member_nome} — ${slotLabel(m.slot)}.`,
      })
      await carregar()
    } catch (err) {
      toast({
        title: 'Erro ao desfazer presença manual',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  /** Indicadores de presença ao lado do nome: 🎫 acesso • 🖊️ manual — SEMPRE em cor viva, sem opacity/grayscale. */
  const IndicadoresPresenca = ({ m }: { m: PilatesMatricula }) => {
    const est = estadoPresenca(m)
    return (
      <span className="flex shrink-0 items-center gap-1 text-sm leading-none">
        <span
          aria-label="Presença pelo controle de acesso"
          title={
            est.porAcesso
              ? `Entrada no controle de acesso${est.hora ? ` às ${est.hora}` : ''} (vale o dia inteiro da aula)`
              : 'Sem entrada no controle de acesso (destino Pilates) na data'
          }
          className={est.porAcesso ? 'font-bold text-emerald-600' : 'font-bold text-slate-400'}
        >
          🎫
        </span>
        <button
          type="button"
          disabled={busy || !podeMarcarManual}
          title={
            !podeMarcarManual
              ? 'Presença manual: apenas atendente/admin'
              : est.manual
                ? `Presença manual registrada${est.hora ? ` às ${est.hora}` : ''} — clique para desfazer`
                : 'Marcar presença manual'
          }
          aria-label="Presença manual"
          onClick={() => (est.manual ? handleDesmarcarPresenca(m) : handleMarcarPresenca(m))}
          className={`rounded outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed ${
            est.manual ? 'font-bold text-blue-600' : 'font-bold text-slate-400'
          } ${podeMarcarManual ? 'cursor-pointer hover:text-blue-500' : 'cursor-not-allowed'}`}
        >
      </span>
    )
  }


  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

  return (
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
          🖊️
        </button>
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
=======
      </span>
    )
  }

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
=======

  /** Rótulo da situação do aluno no dia da busca. */
  const labelStatusDia = (st: StatusAula): { texto: string; cor: string } => {
    switch (st) {
      case 'presente_acesso':
        return { texto: 'Presente (controle de acesso)', cor: 'text-emerald-700' }
      case 'presente_manual':
        return { texto: 'Presente (manual)', cor: 'text-teal-700' }
      case 'ausente':
        return { texto: 'Ausente', cor: 'text-red-700' }
      default:
        return { texto: 'Aguardando / sem registro', cor: 'text-slate-500' }
    }
  }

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
              Grade semanal de turmas • matrículas • lista de espera • faltas do mês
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

      {/* Busca pontual de aluno */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Search className="h-5 w-5 text-teal-600" />
            Consultar aluno
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full max-w-sm">
              <Label htmlFor="pilates-busca" className="text-xs font-medium text-slate-600">
                Nome, matrícula ou CPF
              </Label>
              <Input
                id="pilates-busca"
                placeholder="Ex.: Maria Silva, 12345 ou 000.000.000-00"
                value={buscaAluno}
                onChange={(e) => setBuscaAluno(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="pilates-data-busca" className="text-xs font-medium text-slate-600">
                Data de referência
              </Label>
              <Input
                id="pilates-data-busca"
                type="date"
                value={dataRef}
                max={hojeISO}
                className="mt-1 h-9 w-40"
                onChange={(e) => setDataRef(e.target.value || hojeISO)}
              />
            </div>
            {buscaAluno && (
              <Button variant="ghost" size="sm" className="h-9" onClick={() => setBuscaAluno('')}>
                Limpar
              </Button>
            )}
          </div>
          {buscaAluno.trim().length < 3 && (
            <p className="text-xs text-slate-400">
              Digite pelo menos 3 caracteres para consultar a situação do aluno no mês.
            </p>
          )}
          {buscaAluno.trim().length >= 3 && (resultadoBusca?.length ?? 0) === 0 && (
            <p className="text-sm text-slate-400">
              Nenhum aluno matriculado encontrado para "{buscaAluno}".
            </p>
          )}
          {(resultadoBusca?.length ?? 0) > 0 && (
            <div className="space-y-2">
              {resultadoBusca!.map((r) => {
                const st = labelStatusDia(r.statusDia)
                const slot = SLOT_BY_ID[r.matricula.slot]
                return (
                  <div
                    key={r.matricula.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-medium text-slate-800">
                        {r.matricula.member_nome}
                        <IndicadoresPresenca m={r.matricula} />
                      </p>
                      <p className="text-xs text-slate-500">
                        {PILATES_DIAS.find((d) => d.valor === r.matricula.dia_semana)?.curto} •{' '}
                        {slot ? `${slot.inicio}-${slot.fim}` : '—'} • {r.faltas} falta(s) em{' '}
                        {mesFaltas} • {r.presencas} presença(s)
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant="outline"
                        className={
                          r.nivel === 'perdeu'
                            ? 'border-red-300 bg-red-50 text-red-700'
                            : r.nivel === 'aviso'
                              ? 'border-amber-300 bg-amber-50 text-amber-700'
                              : 'border-slate-300 text-slate-600'
                        }
                      >
                        {r.nivel === 'perdeu'
                          ? 'Perdeu o horário'
                          : r.nivel === 'aviso'
                            ? `⚠ ${r.faltas}ª falta`
                            : 'Regular'}
                      </Badge>
                      <span className={`text-xs font-medium ${st.cor}`}>{st.texto}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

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
                    {alunos.map((a) => (
                      <div
                        key={a.matricula.id}
                        className="flex items-center justify-between rounded-lg border px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="flex items-center gap-2 truncate text-sm font-medium text-slate-800">
                            {a.matricula.member_nome}
                            <IndicadoresPresenca m={a.matricula} />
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
                    ))}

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

      {/* Painel de faltas do mês (apenas alunos com 3+ faltas) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Alunos com {FALTAS_ALERTA} faltas no mês ({mesFaltas}) — perda acima de {FALTAS_PERDA}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {mesFaltas !== mesCorrente() && (
            <p className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
              Exibindo o mês <b>{mesFaltas}</b> (retroativo, conforme a data de referência).{' '}
              <button
                className="font-medium text-teal-700 underline"
                onClick={() => setDataRef(hojeISO)}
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

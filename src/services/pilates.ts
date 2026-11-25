/**
 * Controle do Pilates — constantes e tipos compartilhados.
 * Regras de negócio: turmas de 2ª a 6ª-feira, 9 faixas horárias,
 * limite 5 alunos (manhã/meio-dia) e 8 (tarde), lista de espera por horário.
 */

/** Faixas horárias das turmas (2ª a 6ª). Código curto usado como slotId. */
export interface PilatesSlot {
  id: string
  inicio: string // HH:mm
  fim: string // HH:mm
  periodo: 'manha' | 'tarde'
  capacidade: number
}

export const PILATES_SLOTS: PilatesSlot[] = [
  { id: '0740', inicio: '07:40', fim: '08:30', periodo: 'manha', capacidade: 5 },
  { id: '0840', inicio: '08:40', fim: '09:30', periodo: 'manha', capacidade: 5 },
  { id: '0940', inicio: '09:40', fim: '10:30', periodo: 'manha', capacidade: 5 },
  { id: '1040', inicio: '10:40', fim: '11:30', periodo: 'manha', capacidade: 5 },
  { id: '1140', inicio: '11:40', fim: '12:30', periodo: 'manha', capacidade: 5 },
  { id: '1240', inicio: '12:40', fim: '13:30', periodo: 'manha', capacidade: 5 },
  { id: '1340', inicio: '13:40', fim: '14:30', periodo: 'tarde', capacidade: 8 },
  { id: '1440', inicio: '14:40', fim: '15:30', periodo: 'tarde', capacidade: 8 },
  { id: '1540', inicio: '15:40', fim: '16:30', periodo: 'tarde', capacidade: 8 },
]

export const PILATES_DIAS: Array<{ valor: number; label: string; curto: string }> = [
  { valor: 1, label: 'Segunda-feira', curto: 'Seg' },
  { valor: 2, label: 'Terça-feira', curto: 'Ter' },
  { valor: 3, label: 'Quarta-feira', curto: 'Qua' },
  { valor: 4, label: 'Quinta-feira', curto: 'Qui' },
  { valor: 5, label: 'Sexta-feira', curto: 'Sex' },
]

export const SLOT_BY_ID: Record<string, PilatesSlot> = Object.fromEntries(
  PILATES_SLOTS.map((s) => [s.id, s]),
)

/** Aula do horário corrente (chegou 08:45 → slot 0840). null fora de qualquer faixa. */
export function slotCorrente(horaHHmm?: string): PilatesSlot | null {
  const h = (horaHHmm || '').trim().slice(0, 5)
  if (!/^\d{2}:\d{2}$/.test(h)) return null
  const minutes = Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))
  return (
    PILATES_SLOTS.find((s) => {
      const [hi, mi] = s.inicio.split(':').map(Number)
      const [hf, mf] = s.fim.split(':').map(Number)
      return minutes >= hi * 60 + mi && minutes <= hf * 60 + mf
    }) || null
  )
}

/** Estado de uma matrícula. */
export type MatriculaStatus = 'ativo' | 'perdeu' | 'inativo'

export interface PilatesMatricula {
  /** (somente frontend) data de referência AAAA-MM-DD para lookup de presenças */
  _dataRef?: string
  id: string
  member: string // id do sócio (relação)
  member_nome: string
  member_cpf: string
  dia_semana: number // 1..5
  slot: string // id da faixa horária (0740..1540)
  status: MatriculaStatus
  faltas_mes: number
  faltas_mes_ref: string // AAAA-MM contabilizado
  data_perda: string
  observacao: string
  created: string
}

export interface PilatesPresenca {
  id: string
  matricula: string
  data: string // AAAA-MM-DD
  slot: string
  origem: 'acesso' | 'manual' | 'falta_manual' | 'falta_auto'
  access_log: string
  hora: string
  created: string
  /** Desnormalizado (presente no fallback derivado de access_logs). */
  member_cpf?: string
  member_nome?: string
}

export type StatusInteressado =
  | 'nao_associado'
  | 'aguardando_associacao'
  | 'aguardando_exclusao'
  | 'excluido'

export const STATUS_INTERESSADO_LABELS: Record<StatusInteressado, string> = {
  nao_associado: 'Não associado',
  aguardando_associacao: 'Aguardando associação',
  aguardando_exclusao: 'Aguardando exclusão',
  excluido: 'Excluído',
}

export const STATUS_INTERESSADO_OPTIONS = (
  Object.keys(STATUS_INTERESSADO_LABELS) as StatusInteressado[]
).map((v) => ({ valor: v, label: STATUS_INTERESSADO_LABELS[v] }))

export interface PilatesEspera {
  id: string
  member: string
  member_nome: string
  member_cpf: string
  dia_semana: number
  slot: string
  status: 'aguardando' | 'promovido' | 'desistente'
  /** Campos próprios do pretendente NÃO sócio (member vazio). */
  telefone?: string
  email?: string
  status_interessado?: StatusInteressado
  created: string
}

/** Registro é de pretendente não sócio quando não há vínculo com member. */
export function ehNaoSocio(e: Pick<PilatesEspera, 'member'>): boolean {
  return !e.member
}

/** Alerta de faltas: 3 = aviso, > 4 = perde o horário. */
export const FALTAS_ALERTA = 3
export const FALTAS_PERDA = 4

export function nivelFalta(faltas: number): 'ok' | 'aviso' | 'perdeu' {
  if (faltas > FALTAS_PERDA) return 'perdeu'
  if (faltas >= FALTAS_ALERTA) return 'aviso'
  return 'ok'
}

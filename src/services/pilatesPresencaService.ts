import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'
import {
  PILATES_SLOTS,
  slotCorrente,
  type PilatesMatricula,
  type PilatesPresenca,
} from '@/services/pilates'
import { dataLocal } from '@/services/pilatesService'

/** Rótulo curto do slot para tooltips/exibições (ex.: 08:40-09:30). */
export function slotLabel(slotId: string): string {
  const s = PILATES_SLOTS.find((x) => x.id === slotId)
  return s ? `${s.inicio}-${s.fim}` : slotId || '—'
}

export interface EstadoPresenca {
  /** Indicador 🎫 — entrou no controle de acesso no dia da aula (dia inteiro, sem tolerância). */
  porAcesso: boolean
  /** Indicador 🖊️ — presença registrada manualmente pela retaguarda. */
  manual: boolean
  /** Origem da presença válida quando presente (acesso tem prioridade de exibição). */
  via: 'acesso' | 'manual' | null
  /** Hora da entrada registrada (quando conhecida). */
  hora: string
  /** Registro de presença persistido (manual ou derivado de access_logs). */
  presenca?: PilatesPresenca
}

/**
 * Estado de presença do aluno em UMA data (AAAA-MM-DD), combinando:
 * (a) pilates_presencas (origem 'acesso' — hook automático, ou 'manual');
 * (b) fallback: access_logs com destino Pilates naquele dia (regra: DIA INTEIRO,
 *     sem tolerância de horário — qualquer entrada com destino Pilates confirma).
 */
export function estadoPresencaNoDia(
  matricula: PilatesMatricula,
  presencas: PilatesPresenca[],
): EstadoPresenca {
  const registros = presencas.filter(
    (p) =>
      p.data === matricula._dataRef &&
      (p.matricula === matricula.id ||
        (p.member_cpf && matricula.member_cpf && p.member_cpf === matricula.member_cpf)),
  )
  const porAcesso = registros.find((p) => p.origem === 'acesso')
  const manual = registros.find((p) => p.origem === 'manual')
  if (porAcesso) {
    return {
      porAcesso: true,
      manual: Boolean(manual),
      via: 'acesso',
      hora: porAcesso.hora || '',
      presenca: porAcesso,
    }
  }
  if (manual) {
    return {
      porAcesso: false,
      manual: true,
      via: 'manual',
      hora: manual.hora || '',
      presenca: manual,
    }
  }
  return { porAcesso: false, manual: false, via: null, hora: '' }
}

/**
 * Verifica se o sócio registrou entrada no controle de acesso (destino Pilates)
 * na DATA informada — regra dia inteiro: qualquer horário de entrada confirma.
 * Usado como fonte real do indicador 🎫 (pilates_presencas só é criado pelo
 * hook quando a hora cai dentro da faixa; o indicador é mais amplo).
 */
export async function temAcessoNoDia(cpf: string, data: string): Promise<boolean> {
  const clean = normalizeCpf(cpf || '')
  if (!clean || !data) return false
  try {
    const res = await pb.collection('access_logs').getList(1, 1, {
      filter: `cpf = '${clean}' && dataEntrada >= '${data} 00:00:00' && dataEntrada <= '${data} 23:59:59'`,
      requestKey: null,
    })
    return res.totalItems > 0
  } catch (err) {
    console.warn('[pilatesPresenca] Erro ao consultar access_logs:', err)
    return false
  }
}

/**
 * Consulta em LOTE: quais CPFs têm entrada no controle de acesso com destino
 * Pilates na data (dia inteiro, sem tolerância). Devolve mapa cpf → access_log.
 */
export async function acessosPilatesNoDia(
  cpfs: string[],
  data: string,
): Promise<Record<string, { id: string; hora: string }>> {
  const limpos = Array.from(new Set(cpfs.map((c) => normalizeCpf(c || '')).filter(Boolean)))
  const out: Record<string, { id: string; hora: string }> = {}
  if (limpos.length === 0 || !data) return out
  try {
    const inList = limpos.map((c) => `'${c.replace(/'/g, "\\'")}'`).join(',')
    const logs = await pb.collection('access_logs').getFullList({
      filter: `cpf IN (${inList}) && dataEntrada >= '${data} 00:00:00' && dataEntrada <= '${data} 23:59:59'`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    for (const log of logs as unknown as Array<{
      id: string
      cpf?: string
      codigo?: string
      horaEntrada?: string
    }>) {
      const cpfLog = normalizeCpf(log.cpf || '')
      if (!cpfLog || out[cpfLog]) continue
      out[cpfLog] = { id: log.id, hora: (log.horaEntrada || '').slice(0, 5) }
    }
  } catch (err) {
    console.warn('[pilatesPresenca] Erro ao consultar acessos do dia:', err)
  }
  return out
}

/** Status consolidado da linha do aluno (grade + card de presenças). */
export type StatusAula = 'presente_acesso' | 'presente_manual' | 'sem_registro' | 'ausente'

export function statusAula(
  matricula: PilatesMatricula,
  presencas: PilatesPresenca[],
  ref = new Date(),
): StatusAula {
  const estado = estadoPresencaNoDia({ ...matricula, _dataRef: dataLocal(ref) }, presencas)
  if (estado.via === 'acesso') return 'presente_acesso'
  if (estado.via === 'manual') return 'presente_manual'
  // Sem presença: ausente apenas quando o horário da aula já terminou;
  // durante a aula (ou antes dela) o aluno está 'sem registro'.
  const slot = PILATES_SLOTS.find((s) => s.id === matricula.slot)
  if (slot) {
    const [fh, fm] = slot.fim.split(':').map(Number)
    const agoraMin = ref.getHours() * 60 + ref.getMinutes()
    const refDia = dataLocal(ref)
    if (refDia === dataLocal() && agoraMin <= fh * 60 + fm) return 'sem_registro'
    if (refDia > dataLocal()) return 'sem_registro'
  }
  return 'ausente'
}

/** Converte um access_log em PilatesPresenca derivada (origem 'acesso'). */
export function presencaDerivadaDeLog(
  log: { id: string; cpf?: string; nome?: string; dataEntrada?: string; horaEntrada?: string },
  matriculaId: string,
): PilatesPresenca {
  const data = (log.dataEntrada || '').slice(0, 10)
  const hora = (log.horaEntrada || '').slice(0, 5)
  const slot = slotCorrente(hora)
  return {
    id: `log-${log.id}`,
    matricula: matriculaId,
    data,
    slot: slot?.id || '',
    origem: 'acesso',
    access_log: log.id,
    hora,
    created: '',
    member_cpf: log.cpf || '',
    member_nome: log.nome || '',
  }
}

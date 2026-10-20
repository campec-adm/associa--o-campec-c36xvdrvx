/**
 * Helper para formatação de competência de mensalidade (mes_referencia).
 *
 * Evita o bug de fuso horário em que datas como "2026-10-01 00:00:00.000Z"
 * ou "2026-10-01T00:00:00.000Z", ao passarem por `new Date().toLocaleDateString()`
 * em horário local brasileiro (UTC-3), são convertidas para 30/09 às 21:00,
 * deslocando indevidamente o mês exibido para trás (ex.: outubro virando setembro).
 *
 * Este utilitário extrai diretamente o ano e o mês da string sem aplicar fuso local.
 */

const MESES_EXTENSO = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

const MESES_ABREV = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
]

export interface ParsedCompetencia {
  year: number
  month: number // 1 a 12
  yearMonth: string // "YYYY-MM"
}

/**
 * Extrai ano e mês (1 a 12) de qualquer string de data/competência
 * (ex: "2026-10-01", "2026-10-01 00:00:00.000Z", "2026-10", "202610")
 */
export function parseCompetenciaParts(raw?: string | null): ParsedCompetencia | null {
  if (!raw) return null
  const str = String(raw).trim()
  if (!str) return null

  // Padrão YYYY-MM ou YYYY-MM-DD...
  const matchIso = str.match(/^(\d{4})[-/](\d{1,2})/)
  if (matchIso) {
    const year = parseInt(matchIso[1], 10)
    const month = parseInt(matchIso[2], 10)
    if (month >= 1 && month <= 12) {
      return {
        year,
        month,
        yearMonth: `${year}-${String(month).padStart(2, '0')}`,
      }
    }
  }

  // Padrão compacto AAAAMM (ex: "202610")
  const matchCompact = str.match(/^(\d{4})(\d{2})$/)
  if (matchCompact) {
    const year = parseInt(matchCompact[1], 10)
    const month = parseInt(matchCompact[2], 10)
    if (month >= 1 && month <= 12) {
      return {
        year,
        month,
        yearMonth: `${year}-${String(month).padStart(2, '0')}`,
      }
    }
  }

  // Fallback seguro em UTC se vier em outro formato Date parseável
  try {
    const d = new Date(str)
    if (!isNaN(d.getTime())) {
      const year = d.getUTCFullYear()
      const month = d.getUTCMonth() + 1
      return {
        year,
        month,
        yearMonth: `${year}-${String(month).padStart(2, '0')}`,
      }
    }
  } catch {
    // ignora
  }

  return null
}

/**
 * Formata a competência no formato padrão "MM/AAAA" (ex: "10/2026").
 */
export function formatCompetenciaNumeric(raw?: string | null, fallback = '-'): string {
  const parsed = parseCompetenciaParts(raw)
  if (!parsed) return fallback
  return `${String(parsed.month).padStart(2, '0')}/${parsed.year}`
}

/**
 * Formata a competência por extenso "mês de ano" (ex: "outubro de 2026").
 */
export function formatCompetenciaExtenso(raw?: string | null, fallback = '-'): string {
  const parsed = parseCompetenciaParts(raw)
  if (!parsed) return fallback
  const nomeMes = MESES_EXTENSO[parsed.month - 1]
  return `${nomeMes} de ${parsed.year}`
}

/**
 * Formata a competência abreviada "mês/ano" (ex: "out. de 2026" ou "out/2026").
 */
export function formatCompetenciaAbrev(raw?: string | null, fallback = '-'): string {
  const parsed = parseCompetenciaParts(raw)
  if (!parsed) return fallback
  const nomeMes = MESES_ABREV[parsed.month - 1]
  return `${nomeMes} de ${parsed.year}`
}

/**
 * Retorna ano e mês correntes (1 a 12) a partir de uma data de referência (padrão: agora).
 */
export function getCurrentCompetencia(referenceDate = new Date()): ParsedCompetencia {
  const year = referenceDate.getFullYear()
  const month = referenceDate.getMonth() + 1
  return {
    year,
    month,
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
  }
}

/**
 * Retorna se a competência informada é de um MÊS ANTERIOR ao mês atual (mês vencido).
 *
 * REGRA DO NEGÓCIO:
 * - Mês corrente (ex: outubro/2026 em outubro/2026) -> NÃO é vencido (retorna false).
 * - Mês futuro (ex: novembro/2026) -> NÃO é vencido (retorna false).
 * - Mês anterior (ex: setembro/2026 ou anterior) -> É vencido (retorna true).
 *
 * Utiliza parseCompetenciaParts para extrair o ano e o mês diretamente da string
 * (ex: "2026-10-01 00:00:00.000Z"), SEM aplicar conversão de fuso horário UTC vs Brasil.
 */
export function isCompetenciaVencida(
  rawCompetencia?: string | null,
  referenceDate = new Date(),
): boolean {
  const parsed = parseCompetenciaParts(rawCompetencia)
  if (!parsed) return false

  const currentYear = referenceDate.getFullYear()
  const currentMonth = referenceDate.getMonth() + 1

  if (parsed.year < currentYear) return true
  if (parsed.year > currentYear) return false
  return parsed.month < currentMonth
}

/**
 * Retorna se a competência informada coincide com o mês corrente.
 */
export function isCompetenciaMesCorrente(
  rawCompetencia?: string | null,
  referenceDate = new Date(),
): boolean {
  const parsed = parseCompetenciaParts(rawCompetencia)
  if (!parsed) return false

  const currentYear = referenceDate.getFullYear()
  const currentMonth = referenceDate.getMonth() + 1

  return parsed.year === currentYear && parsed.month === currentMonth
}

/**
 * Avalia se uma mensalidade é considerada em atraso (inadimplente).
 *
 * Uma mensalidade só é atraso se NÃO estiver paga E sua competência for de mês vencido
 * (anterior ao mês corrente). Mensalidade do mês corrente pendente NÃO é atraso.
 */
export function isMensalidadeAtrasada(
  payment?: { status?: string | null; mes_referencia?: string | null } | null,
  referenceDate = new Date(),
): boolean {
  if (!payment) return false
  if (payment.status === 'pago') return false
  return isCompetenciaVencida(payment.mes_referencia, referenceDate)
}

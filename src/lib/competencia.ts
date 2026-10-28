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

const MESES_MAP_PT: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  março: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
}

/**
 * Normaliza string removendo acentos e convertendo para minúsculas
 */
function normalizeAscii(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Extrai competência (ano, mês 1..12 e "YYYY-MM") a partir da descrição de cobrança Asaas.
 * Exemplos aceitos:
 * - "Mensalidade Associativa referente ao mês 11"
 * - "Mensalidade Associativa referente ao mês 10/2026"
 * - "Mensalidade Associativa referente ao mês novembro"
 * - "Mensalidade Associativa referente ao mês nov/2026"
 * - "Mensalidade referente ao mês de Outubro de 2026"
 * - "Referente ao mês 12/26"
 *
 * Se o ano não vier especificado, usa o ano de fallback (data de vencimento/pagamento).
 */
export function extractCompetenciaFromDescription(
  description?: string | null,
  fallbackDate?: string | Date | null,
): ParsedCompetencia | null {
  if (!description) return null
  const descRaw = String(description).trim()
  if (!descRaw) return null

  // Ano padrão a partir do fallbackDate
  let defaultYear = new Date().getFullYear()
  if (fallbackDate) {
    try {
      const d = typeof fallbackDate === 'string' ? new Date(fallbackDate) : fallbackDate
      if (!isNaN(d.getTime())) {
        defaultYear = d.getUTCFullYear()
      }
    } catch {
      /* intentionally ignored */
    }
  }

  const norm = normalizeAscii(descRaw)

  // 1. Procurar padrão específico de competência associativa:
  // "referente ao mes [de]? <mes> [/ [de]? <ano>]?"
  // ou "referente a competencia <mes>..."
  const regexPatterns = [
    // Padrão com "mes" ou "competencia":
    // ex: "referente ao mes 10/2026", "referente ao mes 11", "referente ao mes de novembro de 2026"
    /(?:referente\s+(?:ao?\s+)?(?:mes|competencia)(?:\s+de)?)\s+([a-z0-9/.\s-]+)/i,
    // Padrão genérico "mensalidade [associativa]? [de]? <mes>..."
    /(?:mensalidade(?:\s+associativa)?(?:\s+de)?)\s+([a-z0-9/.\s-]+)/i,
  ]

  for (const regex of regexPatterns) {
    const match = norm.match(regex)
    if (match && match[1]) {
      const targetStr = match[1].trim()

      // Tentar formato numérico mes/ano: ex "10/2026" ou "10-2026" ou "10/26"
      const matchNumYear = targetStr.match(/^(\d{1,2})[/-](\d{2,4})/)
      if (matchNumYear) {
        const m = parseInt(matchNumYear[1], 10)
        let y = parseInt(matchNumYear[2], 10)
        if (y < 100) y += 2000
        if (m >= 1 && m <= 12 && y >= 2000 && y <= 2100) {
          return {
            year: y,
            month: m,
            yearMonth: `${y}-${String(m).padStart(2, '0')}`,
          }
        }
      }

      // Tentar formato numérico apenas mês: ex "11" ou "09"
      const matchNumOnly = targetStr.match(/^(\d{1,2})(?:\b|[^\d])/)?.[1]
      if (matchNumOnly) {
        const m = parseInt(matchNumOnly, 10)
        if (m >= 1 && m <= 12) {
          return {
            year: defaultYear,
            month: m,
            yearMonth: `${defaultYear}-${String(m).padStart(2, '0')}`,
          }
        }
      }

      // Tentar formato nome do mês por extenso/abrev: ex "novembro", "nov/2026", "outubro de 2026"
      const matchNamed = targetStr.match(/^([a-zç]+)(?:(?:\s+de\s+|[/-])(\d{2,4}))?/)
      if (matchNamed) {
        const nomeMes = matchNamed[1]
        const m = MESES_MAP_PT[nomeMes]
        if (m) {
          let y = defaultYear
          if (matchNamed[2]) {
            let parsedY = parseInt(matchNamed[2], 10)
            if (parsedY < 100) parsedY += 2000
            if (parsedY >= 2000 && parsedY <= 2100) {
              y = parsedY
            }
          }
          return {
            year: y,
            month: m,
            yearMonth: `${y}-${String(m).padStart(2, '0')}`,
          }
        }
      }
    }
  }

  // 2. Fallback amplo: se qualquer mês por extenso aparecer no texto
  // Ex: "Mensalidade Associativa Novembro 2026"
  for (const [nome, mNum] of Object.entries(MESES_MAP_PT)) {
    // Buscar palavra exata do mês
    const wordRegex = new RegExp(`\\b${nome}\\b(?:\\s+(?:de\\s+)?(\\d{2,4}))?`, 'i')
    const wordMatch = norm.match(wordRegex)
    if (wordMatch) {
      let y = defaultYear
      if (wordMatch[1]) {
        let parsedY = parseInt(wordMatch[1], 10)
        if (parsedY < 100) parsedY += 2000
        if (parsedY >= 2000 && parsedY <= 2100) {
          y = parsedY
        }
      }
      return {
        year: y,
        month: mNum,
        yearMonth: `${y}-${String(mNum).padStart(2, '0')}`,
      }
    }
  }

  return null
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

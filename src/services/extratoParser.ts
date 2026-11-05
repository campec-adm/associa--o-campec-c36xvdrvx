// Parser para arquivos de Extrato Bancário nos formatos OFX e CSV

export interface ParsedExtratoLinha {
  data: string // YYYY-MM-DD
  descricao: string
  valor: number // positivo = entrada, negativo = saída
  documento?: string
}

/**
 * Normaliza valores monetários em formato brasileiro ou internacional
 * Ex.: "-150,00" -> -150; "1.250,50" -> 1250.5; "1250.50" -> 1250.5
 */
export function parseExtratoAmount(raw: string | number): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw
  if (!raw) return 0

  let str = String(raw).trim()
  if (!str) return 0

  // Se tiver parênteses para negativo: (150.00) -> -150.00
  let isNegative = false
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true
    str = str.slice(1, -1).trim()
  } else if (str.startsWith('-')) {
    isNegative = true
    str = str.substring(1).trim()
  } else if (str.endsWith('-')) {
    isNegative = true
    str = str.slice(0, -1).trim()
  }

  // Se tiver vírgula e ponto (ex 1.250,50 ou 1,250.50)
  if (str.includes(',') && str.includes('.')) {
    const lastComma = str.lastIndexOf(',')
    const lastDot = str.lastIndexOf('.')
    if (lastComma > lastDot) {
      // 1.250,50
      str = str.replace(/\./g, '').replace(',', '.')
    } else {
      // 1,250.50
      str = str.replace(/,/g, '')
    }
  } else if (str.includes(',')) {
    // 1250,50
    str = str.replace(',', '.')
  }

  // Remove caracteres que não sejam dígitos e ponto
  str = str.replace(/[^0-9.]/g, '')
  const val = parseFloat(str)
  if (isNaN(val)) return 0

  return isNegative ? -val : val
}

/**
 * Converte datas de formatos diversos (YYYYMMDD, YYYY-MM-DD, DD/MM/YYYY) para YYYY-MM-DD
 */
export function parseExtratoDate(raw: string): string {
  if (!raw) return new Date().toISOString().substring(0, 10)
  const str = String(raw).trim()

  // OFX: YYYYMMDD ou YYYYMMDDHHMMSS...
  if (/^\d{8}/.test(str)) {
    const y = str.substring(0, 4)
    const m = str.substring(4, 6)
    const d = str.substring(6, 8)
    return `${y}-${m}-${d}`
  }

  // DD/MM/YYYY ou DD-MM-YYYY
  const brMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (brMatch) {
    const d = brMatch[1].padStart(2, '0')
    const m = brMatch[2].padStart(2, '0')
    const y = brMatch[3]
    return `${y}-${m}-${d}`
  }

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (isoMatch) {
    const y = isoMatch[1]
    const m = isoMatch[2].padStart(2, '0')
    const d = isoMatch[3].padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  return new Date().toISOString().substring(0, 10)
}

/**
 * Parser de arquivo OFX (Open Financial Exchange) padrão bancário brasileiro
 * Extrai transações dos blocos <STMTTRN>
 */
export function parseOfxText(content: string): ParsedExtratoLinha[] {
  if (!content) return []

  const linhas: ParsedExtratoLinha[] = []

  // Limpeza básica e quebra de blocos <STMTTRN>
  // Em OFX 1.0, tags podem não ter fechamento </TAG>
  const stmttrnRegex = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>)|$)/gi

  let match: RegExpExecArray | null
  while ((match = stmttrnRegex.exec(content)) !== null) {
    const block = match[1]
    if (!block) continue

    const getTag = (tagName: string): string => {
      // Tenta com tag de fechamento ou até próxima tag < ou quebra de linha
      const r = new RegExp(`<${tagName}>([^<\\r\\n]+)`, 'i')
      const m = block.match(r)
      return m ? m[1].trim() : ''
    }

    const dtposted = getTag('DTPOSTED')
    const trnamt = getTag('TRNAMT')
    const memo = getTag('MEMO')
    const name = getTag('NAME')
    const checknum = getTag('CHECKNUM') || getTag('FITID')

    if (!dtposted || !trnamt) continue

    const data = parseExtratoDate(dtposted)
    const valor = parseExtratoAmount(trnamt)
    const descricao = [name, memo].filter(Boolean).join(' - ') || 'Lançamento extrato'

    linhas.push({
      data,
      descricao,
      valor,
      documento: checknum,
    })
  }

  return linhas
}

/**
 * Parser de CSV simples para pré-visualização e mapeamento de colunas
 */
export interface CsvPreview {
  headers: string[]
  rows: string[][]
}

export function parseCsvRows(content: string, delimiter?: string): CsvPreview {
  if (!content) return { headers: [], rows: [] }

  const lines = content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) return { headers: [], rows: [] }

  // Detectar delimitador se não fornecido (; ou , ou \t)
  let sep = delimiter
  if (!sep) {
    const firstLine = lines[0]
    const countSemi = (firstLine.match(/;/g) || []).length
    const countComma = (firstLine.match(/,/g) || []).length
    const countTab = (firstLine.match(/\t/g) || []).length
    if (countSemi >= countComma && countSemi >= countTab && countSemi > 0) sep = ';'
    else if (countTab > countComma && countTab > 0) sep = '\t'
    else sep = ','
  }

  const parseLine = (line: string): string[] => {
    const result: string[] = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
      } else if (char === sep && !inQuotes) {
        result.push(current.trim())
        current = ''
      } else {
        current += char
      }
    }
    result.push(current.trim())
    return result
  }

  const headers = parseLine(lines[0])
  const rows = lines
    .slice(1)
    .map(parseLine)
    .filter((r) => r.some((c) => c !== ''))

  return { headers, rows }
}

export interface CsvColumnMapping {
  dataColIndex: number
  descricaoColIndex: number
  valorColIndex: number
  tipoColIndex?: number // opcional, ex: D/C
}

export function buildExtratoLinhasFromCsv(
  rows: string[][],
  mapping: CsvColumnMapping,
): ParsedExtratoLinha[] {
  const result: ParsedExtratoLinha[] = []

  for (const r of rows) {
    const rawData = r[mapping.dataColIndex] || ''
    const rawDesc = r[mapping.descricaoColIndex] || ''
    const rawValor = r[mapping.valorColIndex] || ''
    if (!rawData && !rawValor) continue

    const data = parseExtratoDate(rawData)
    let valor = parseExtratoAmount(rawValor)

    // Se tiver coluna de tipo (D/C ou Debito/Credito) e valor estiver positivo
    if (mapping.tipoColIndex !== undefined && mapping.tipoColIndex >= 0) {
      const rawTipo = String(r[mapping.tipoColIndex] || '')
        .toUpperCase()
        .trim()
      if ((rawTipo === 'D' || rawTipo.startsWith('DEB')) && valor > 0) {
        valor = -valor
      } else if ((rawTipo === 'C' || rawTipo.startsWith('CRED')) && valor < 0) {
        valor = Math.abs(valor)
      }
    }

    result.push({
      data,
      descricao: rawDesc || 'Lançamento extrato',
      valor,
    })
  }

  return result
}

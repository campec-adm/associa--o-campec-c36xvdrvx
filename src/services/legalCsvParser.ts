/**
 * Parser de CSV compatível com RFC 4180
 * Tolerante a:
 * - Quebras de linha CRLF (\r\n) e LF (\n) mesmo dentro de campos entre aspas
 * - Aspas escapadas com ""
 * - Vírgulas e pontos-e-vírgulas internos a campos entre aspas
 * - UTF-8 com ou sem BOM
 * - Detecção automática de cabeçalho
 */

export interface ParsedCsvTable {
  headers: string[]
  rows: Record<string, string>[]
  rawRowsCount: number
}

/**
 * Lê o texto CSV e retorna as linhas como arrays de strings, respeitando aspas e quebras de linha multilinha.
 */
export function parseCsvRawMatrix(text: string, delimiter = ','): string[][] {
  let cleanText = text
  if (cleanText.charCodeAt(0) === 0xfeff) {
    cleanText = cleanText.slice(1)
  }

  const result: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  const len = cleanText.length

  for (let i = 0; i < len; i++) {
    const char = cleanText[i]

    if (char === '"') {
      if (inQuotes) {
        // Verifica se a próxima é outra aspa (escape "")
        if (i + 1 < len && cleanText[i + 1] === '"') {
          currentField += '"'
          i++ // consome a segunda aspa
        } else {
          // fecha aspas
          inQuotes = false
        }
      } else {
        // abre aspas
        inQuotes = true
      }
    } else if (char === delimiter && !inQuotes) {
      currentRow.push(currentField)
      currentField = ''
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      // Tratar \r\n ou \n ou \r
      if (char === '\r' && i + 1 < len && cleanText[i + 1] === '\n') {
        i++ // consome o \n
      }
      currentRow.push(currentField)
      currentField = ''
      // Só adiciona a linha se tiver pelo menos um campo não vazio ou se tiver múltiplos campos
      if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0].trim().length > 0)) {
        result.push(currentRow)
      }
      currentRow = []
    } else {
      currentField += char
    }
  }

  // Último campo/linha
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField)
    if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0].trim().length > 0)) {
      result.push(currentRow)
    }
  }

  return result
}

/**
 * Converte a matriz de linhas brutas em objetos chave-valor mapeados pelos cabeçalhos
 */
export function parseCsvWithHeaders(text: string, delimiter = ','): ParsedCsvTable {
  const matrix = parseCsvRawMatrix(text, delimiter)
  if (matrix.length === 0) {
    return { headers: [], rows: [], rawRowsCount: 0 }
  }

  const rawHeaders = matrix[0]
  // Normaliza cabeçalhos: trim, minúsculo
  const headers = rawHeaders.map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/^["']|["']$/g, ''),
  )

  const rows: Record<string, string>[] = []
  for (let i = 1; i < matrix.length; i++) {
    const rowValues = matrix[i]
    // Pula linhas totalmente em branco
    const isAllEmpty = rowValues.every((val) => val.trim().length === 0)
    if (isAllEmpty) continue

    const rowObj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      rowObj[h] = rowValues[idx] !== undefined ? rowValues[idx] : ''
    })
    rows.push(rowObj)
  }

  return {
    headers,
    rows,
    rawRowsCount: rows.length,
  }
}

/**
 * Tipo de arquivo detectado pelo cabeçalho
 */
export type LegacyFileType = 'acoes' | 'andamentos' | 'consultas' | 'desconhecido'

export function detectLegacyFileType(headers: string[]): LegacyFileType {
  const normalized = headers.map((h) => h.toLowerCase().trim())
  const has = (key: string) => normalized.includes(key.toLowerCase().trim())

  // AÇÕES: contém 'instancia', 'adverso', 'processo' e ('nonme' ou 'nome')
  if (has('instancia') && (has('adverso') || has('adv_adverso')) && has('processo')) {
    return 'acoes'
  }

  // ANDAMENTOS: contém 'processo', 'origem', 'observacao'
  if (has('processo') && has('origem') && has('observacao')) {
    return 'andamentos'
  }

  // CONSULTAS: contém 'assunto', 'parecer', 'usuario'
  if (has('assunto') && has('parecer') && (has('usuario') || has('operador'))) {
    return 'consultas'
  }

  // Verificações flexíveis adicionais
  if (has('parecer')) return 'consultas'
  if (has('observacao') && has('origem')) return 'andamentos'
  if (has('pasta_matriz') || has('nonme') || has('vara') || has('forum') || has('comarca')) {
    return 'acoes'
  }

  return 'desconhecido'
}

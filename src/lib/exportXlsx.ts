/**
 * Exportação genérica para XLSX (SheetJS Community).
 *
 * Regras fixas:
 * - Datas NUNCA passam por `new Date()` — a data é extraída por substring
 *   da string ISO (regra 0.0.438: evita deslocamento de fuso).
 * - Toda célula é gravada como texto; o Excel nunca reinterpreta valores.
 */

import * as XLSX from 'xlsx'

export type SheetInput = {
  /** Nome da aba (máx. 31 caracteres, sem []:*?/\ — sanitizado automaticamente). */
  name: string
  /** Linhas em formato objeto coluna -> valor. A 1ª linha define as colunas. */
  rows: Array<Record<string, unknown>>
  /** Ordem opcional das colunas (chaves da 1ª linha). */
  columns?: string[]
}

/** Extrai "YYYY-MM-DD" de qualquer string ISO-like, sem `new Date`. */
export function isoToDateText(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!match) return null
  return `${match[3]}/${match[2]}/${match[1]}`
}

function sanitizeSheetName(raw: string, index: number): string {
  const clean = raw.replace(/[[\]:*?/\\]/g, '-').trim() || `Aba ${index + 1}`
  return clean.length > 31 ? clean.slice(0, 31) : clean
}

function looksLikeIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T\s]/.test(value)
}

function toCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (Array.isArray(value)) return value.map((v) => toCell(v)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  const text = String(value)
  if (looksLikeIsoDate(text)) {
    const onlyDate = isoToDateText(text)
    if (onlyDate) return onlyDate
  }
  return text
}

/** Cria e baixa um .xlsx — um workbook com uma aba por entrada. */
export function exportXlsx(filenameBase: string, sheets: SheetInput | SheetInput[]): void {
  const inputs = Array.isArray(sheets) ? sheets : [sheets]
  const usedNames = new Set<string>()

  const workbook = XLSX.utils.book_new()
  inputs.forEach((input, index) => {
    const rows = Array.isArray(input.rows) ? input.rows : []
    const header = input.columns ?? (rows[0] ? Object.keys(rows[0]) : [])
    const aoa: unknown[][] = [header]
    rows.forEach((row) => {
      aoa.push(header.map((col) => toCell(row[col])))
    })
    const worksheet = XLSX.utils.aoa_to_sheet(aoa)

    worksheet['!cols'] = header.map((col) => ({
      wch: Math.min(
        40,
        Math.max(col.length + 2, ...rows.map((r) => String(r[col] ?? '').length + 2), 8),
      ),
    }))

    let name = sanitizeSheetName(input.name, index)
    let suffix = 2
    while (usedNames.has(name)) {
      const base = sanitizeSheetName(input.name, index)
      name = base.length > 28 ? base.slice(0, 28) + ` (${suffix})` : `${base} (${suffix})`
      suffix += 1
    }
    usedNames.add(name)
    XLSX.utils.book_append_sheet(workbook, worksheet, name)
  })

  const base =
    filenameBase
      .trim()
      .replace(/[\\/:*?"<>|]/g, '-')
      .slice(0, 120) || 'exportacao'
  XLSX.writeFile(workbook, `${base}.xlsx`, {
    bookType: 'xlsx',
    compression: true,
  })
}

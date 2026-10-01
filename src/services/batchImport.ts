import { ClientResponseError } from 'pocketbase'
import { extractFieldErrors, getErrorMessage } from '@/lib/pocketbase/errors'

export interface ImportItemFailure {
  rowIndex: number // Linha no CSV original (1-based, incluindo cabeçalho como linha 1, portanto primeira linha de dados é linha 2)
  name: string
  cpf: string
  controle?: string | number
  reason: string
  attempts: number
  statusHttp?: number
  rawRow: Record<string, string>
}

export interface BatchProcessingProgress {
  processed: number
  total: number
  inserted: number
  updated: number
  ignored: number
  failed: number
  currentBatch: number
  totalBatches: number
  speedLinesPerSec: number
  percent: number
  currentStatusText?: string
}

export interface BatchProcessingOptions<T> {
  items: T[]
  batchSize?: number
  batchPauseMs?: number
  maxRetries?: number
  initialBackoffMs?: number
  maxBackoffMs?: number
  processItem: (item: T, signal: AbortSignal) => Promise<'inserted' | 'updated' | 'ignored'>
  onProgress?: (progress: BatchProcessingProgress) => void
  getItemInfo: (item: T) => {
    rowIndex: number
    name: string
    cpf: string
    controle?: string | number
    rawRow: Record<string, string>
  }
}

export interface BatchProcessingResult {
  total: number
  inserted: number
  updated: number
  ignored: number
  failures: ImportItemFailure[]
  isCancelled: boolean
}

/**
 * Identifica se um erro é 429 Too Many Requests ou Rate Limit do PocketBase.
 */
export function isRateLimitError(err: unknown): boolean {
  if (!err) return false
  if (err instanceof ClientResponseError) {
    if (err.status === 429) return true
    if (
      typeof err.response?.message === 'string' &&
      err.response.message.toLowerCase().includes('too many requests')
    ) {
      return true
    }
  }
  const status =
    (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode
  if (status === 429) return true
  const msg = String((err as { message?: string })?.message || '').toLowerCase()
  return msg.includes('429') || msg.includes('too many requests') || msg.includes('rate limit')
}

/**
 * Formata a mensagem amigável de erro para o relatório de falhas
 */
export function formatImportErrorReason(
  err: unknown,
  attempts: number,
  maxAttempts?: number,
): string {
  if (isRateLimitError(err)) {
    const maxInfo = maxAttempts ? ` de ${maxAttempts}` : ''
    return `429 — limite de requisições excedido após ${attempts}${maxInfo} tentativa(s)`
  }

  if (err instanceof ClientResponseError) {
    const fieldErrors = extractFieldErrors(err)
    const fieldKeys = Object.keys(fieldErrors)
    if (fieldKeys.length > 0) {
      const details = fieldKeys.map((k) => `${k}: ${fieldErrors[k]}`).join('; ')
      if (
        details.toLowerCase().includes('unique') ||
        details.toLowerCase().includes('já existe') ||
        details.toLowerCase().includes('duplicad')
      ) {
        return `Dado duplicado no banco (${details})`
      }
      return `Erro de validação (${details})`
    }
    const genericMsg = getErrorMessage(err)
    if (err.status) {
      return `Erro HTTP ${err.status}: ${genericMsg}`
    }
    return genericMsg
  }

  if (err instanceof Error) {
    return err.message
  }

  return 'Falha desconhecida no processamento'
}

/**
 * Função utilitária de sleep com suporte a AbortSignal
 */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Operação cancelada', 'AbortError'))
      return
    }

    const timer = setTimeout(() => {
      resolve()
    }, ms)

    if (signal) {
      const abortHandler = () => {
        clearTimeout(timer)
        reject(new DOMException('Operação cancelada', 'AbortError'))
      }
      signal.addEventListener('abort', abortHandler, { once: true })
    }
  })
}

/**
 * Executa o processamento em lotes com controle de ritmo, pausa entre blocos e backoff exponencial para 429.
 */
export async function processInBatches<T>(
  options: BatchProcessingOptions<T>,
  abortSignal: AbortSignal,
): Promise<BatchProcessingResult> {
  const {
    items,
    batchSize = 15,
    batchPauseMs = 350,
    maxRetries = 5,
    initialBackoffMs = 1000,
    maxBackoffMs = 10000,
    processItem,
    onProgress,
    getItemInfo,
  } = options

  const total = items.length
  let inserted = 0
  let updated = 0
  let ignored = 0
  const failures: ImportItemFailure[] = []
  const startTime = Date.now()

  const totalBatches = Math.ceil(total / batchSize)
  let isCancelled = false

  const updateProgress = (processed: number, currentBatch: number, statusText?: string) => {
    if (!onProgress) return
    const elapsedSeconds = Math.max((Date.now() - startTime) / 1000, 0.1)
    const speed = Math.round((processed / elapsedSeconds) * 10) / 10
    const percent = total > 0 ? Math.round((processed / total) * 100) : 100

    onProgress({
      processed,
      total,
      inserted,
      updated,
      ignored,
      failed: failures.length,
      currentBatch,
      totalBatches,
      speedLinesPerSec: speed,
      percent,
      currentStatusText: statusText,
    })
  }

  let processedCount = 0
  updateProgress(0, 0, 'Iniciando importação...')

  for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
    if (abortSignal.aborted) {
      isCancelled = true
      break
    }

    const startIdx = batchIdx * batchSize
    const endIdx = Math.min(startIdx + batchSize, total)
    const batchItems = items.slice(startIdx, endIdx)

    // Processa os itens do bloco sequencialmente ou com leve ritmo
    for (const item of batchItems) {
      if (abortSignal.aborted) {
        isCancelled = true
        break
      }

      let attempts = 0
      let success = false
      let lastError: unknown = null

      while (attempts < maxRetries && !success) {
        if (abortSignal.aborted) {
          isCancelled = true
          break
        }

        attempts++
        try {
          const outcome = await processItem(item, abortSignal)
          if (outcome === 'inserted') inserted++
          else if (outcome === 'updated') updated++
          else if (outcome === 'ignored') ignored++
          success = true
        } catch (err: unknown) {
          lastError = err

          // Se for cancelamento explícito, para
          if (err instanceof DOMException && err.name === 'AbortError') {
            isCancelled = true
            break
          }

          // Se for 429 / Rate limit e ainda temos tentativas disponíveis
          if (isRateLimitError(err) && attempts < maxRetries) {
            // Backoff exponencial: 1s, 2s, 4s, 8s... limitado por maxBackoffMs com jitter de 20%
            const baseBackoff = Math.min(initialBackoffMs * Math.pow(2, attempts - 1), maxBackoffMs)
            const jitter = Math.random() * 300
            const waitTime = Math.round(baseBackoff + jitter)

            updateProgress(
              processedCount,
              batchIdx + 1,
              `Rate limit (429) detectado. Aguardando ${(waitTime / 1000).toFixed(1)}s para nova tentativa (${attempts}/${maxRetries})...`,
            )

            try {
              await delay(waitTime, abortSignal)
            } catch {
              isCancelled = true
              break
            }
            continue
          }

          // Para outros erros (ex.: validação, 400, etc), não adianta tentar 5x
          break
        }
      }

      if (isCancelled) break

      if (!success && lastError) {
        const info = getItemInfo(item)
        const reason = formatImportErrorReason(lastError, attempts)
        const statusHttp = lastError instanceof ClientResponseError ? lastError.status : undefined

        failures.push({
          rowIndex: info.rowIndex,
          name: info.name,
          cpf: info.cpf,
          controle: info.controle,
          reason,
          attempts,
          statusHttp,
          rawRow: info.rawRow,
        })
      }

      processedCount++
      updateProgress(processedCount, batchIdx + 1)
    }

    if (isCancelled) break

    // Pausa controlada entre lotes para evitar disparo de rate limit
    if (batchIdx < totalBatches - 1 && batchPauseMs > 0) {
      try {
        await delay(batchPauseMs, abortSignal)
      } catch {
        isCancelled = true
        break
      }
    }
  }

  updateProgress(
    processedCount,
    totalBatches,
    isCancelled ? 'Importação cancelada pelo usuário' : 'Processamento concluído',
  )

  return {
    total,
    inserted,
    updated,
    ignored,
    failures,
    isCancelled,
  }
}

/**
 * Gera um arquivo CSV no navegador com os detalhes de todas as linhas que falharam
 */
export interface DocumentImportItemFailure {
  fileName: string
  cpfDetected: string | null
  memberFound: string | null
  tipo: string
  reason: string
  attempts: number
  statusHttp?: number
}

/**
 * Gera um arquivo CSV no navegador com os detalhes dos documentos que falharam ou foram rejeitados
 */
export function downloadDocumentFailuresCsv(failures: DocumentImportItemFailure[]): void {
  if (failures.length === 0) return

  const headers = [
    'Arquivo',
    'CPF_Detectado',
    'Associado',
    'Tipo_Documento',
    'Motivo_Rejeicao',
    'Tentativas',
    'Status_HTTP',
  ]

  const escapeCsvCol = (val: unknown): string => {
    if (val === undefined || val === null) return '""'
    const str = String(val).replace(/"/g, '""')
    return `"${str}"`
  }

  const csvRows: string[] = []
  csvRows.push('\uFEFF' + headers.map(escapeCsvCol).join(';'))

  for (const f of failures) {
    const row = [
      escapeCsvCol(f.fileName),
      escapeCsvCol(f.cpfDetected || ''),
      escapeCsvCol(f.memberFound || ''),
      escapeCsvCol(f.tipo),
      escapeCsvCol(f.reason),
      escapeCsvCol(f.attempts),
      escapeCsvCol(f.statusHttp ?? ''),
    ]
    csvRows.push(row.join(';'))
  }

  const csvString = csvRows.join('\r\n')
  const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `relatorio_falhas_documentos_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function downloadFailuresCsv(
  failures: ImportItemFailure[],
  type: 'members' | 'dependents' | 'exclusion_reasons' | 'member_exclusions' | string,
  originalHeaders?: string[],
): void {
  if (failures.length === 0) return

  // Colunas de diagnóstico prioritárias + todas as colunas originais do CSV para permitir reimportação direta
  const diagnosticHeaders = [
    'Linha_CSV_Original',
    'Motivo_Rejeicao',
    'Tentativas_Realizadas',
    'Nome_Identificado',
    'CPF_Identificado',
    'Controle_Identificado',
  ]

  // Junta headers adicionais do rawRow se existirem
  const extraHeaders =
    originalHeaders && originalHeaders.length > 0
      ? originalHeaders
      : Object.keys(failures[0]?.rawRow || {})

  const allHeaders = [
    ...diagnosticHeaders,
    ...extraHeaders.filter((h) => !diagnosticHeaders.includes(h)),
  ]

  const escapeCsvCol = (val: unknown): string => {
    if (val === undefined || val === null) return '""'
    const str = String(val).replace(/"/g, '""')
    return `"${str}"`
  }

  const csvRows: string[] = []
  // BOM UTF-8 para Excel abrir com acentuação correta
  csvRows.push('\uFEFF' + allHeaders.map(escapeCsvCol).join(';'))

  for (const f of failures) {
    const rowValues = allHeaders.map((header) => {
      switch (header) {
        case 'Linha_CSV_Original':
          return escapeCsvCol(f.rowIndex)
        case 'Motivo_Rejeicao':
          return escapeCsvCol(f.reason)
        case 'Tentativas_Realizadas':
          return escapeCsvCol(f.attempts)
        case 'Nome_Identificado':
          return escapeCsvCol(f.name)
        case 'CPF_Identificado':
          return escapeCsvCol(f.cpf)
        case 'Controle_Identificado':
          return escapeCsvCol(f.controle || '')
        default:
          return escapeCsvCol(f.rawRow[header] || '')
      }
    })
    csvRows.push(rowValues.join(';'))
  }

  const csvString = csvRows.join('\r\n')
  const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `relatorio_falhas_${type}_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

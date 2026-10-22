import pb from '@/lib/pocketbase/client'
import { isRateLimitError, delay } from '@/services/batchImport'
import { createImportLogSafe } from '@/services/importLogs'

export interface CorruptedPaymentRecord {
  id: string
  nome?: string
  cpf?: string
  valor: number
  mes_referencia: string
  status: string
  forma_cobranca?: string
  origem?: string
  data_pagamento?: string
  created: string
}

export interface CorruptedPaymentsPreview {
  totalCount: number
  sampleRecords: CorruptedPaymentRecord[]
  filterDescription: string
}

export interface CleanupProgress {
  deletedCount: number
  totalCount: number
  failedCount: number
  percent: number
  statusText: string
}

export interface CleanupResult {
  success: boolean
  totalTarget: number
  deletedCount: number
  failedCount: number
  logId?: string | null
  cancelled?: boolean
}

/**
 * Filtro de segurança exato para a carga corrompida de 22/10/2026:
 * - valor = 2026.09 (competência lida como valor pelo bug corrigido na v0.0.159)
 * - mes_referencia = '2026-09-01' (00:00:00.000Z)
 * - created >= '2026-10-22 22:24:00' AND created <= '2026-10-23 00:00:00'
 */
export const CORRUPTED_PAYMENTS_FILTER =
  "valor = 2026.09 && mes_referencia = '2026-09-01 00:00:00.000Z' && created >= '2026-10-22 22:24:00' && created <= '2026-10-23 00:00:00'"

/**
 * Consulta a contagem total e uma amostra (primeiros ~20 registros)
 * dos pagamentos corrompidos para prévia de confirmação.
 */
export async function getCorruptedPaymentsPreview(
  sampleLimit = 20,
): Promise<CorruptedPaymentsPreview> {
  const result = await pb.collection('payments').getList<CorruptedPaymentRecord>(1, sampleLimit, {
    filter: CORRUPTED_PAYMENTS_FILTER,
    sort: 'created',
    requestKey: null,
  })

  return {
    totalCount: result.totalItems,
    sampleRecords: result.items,
    filterDescription:
      "valor = 2026.09 AND mes_referencia = '2026-09-01' AND created entre 22/10/2026 22:24:00 e 23/10/2026 00:00:00",
  }
}

/**
 * Busca todos os IDs dos registros que atendem ao filtro estrito de segurança.
 */
export async function fetchAllCorruptedPaymentIds(): Promise<string[]> {
  const allRecords = await pb.collection('payments').getFullList<{ id: string }>({
    filter: CORRUPTED_PAYMENTS_FILTER,
    fields: 'id',
    sort: 'created',
    requestKey: null,
  })
  return allRecords.map((r) => r.id)
}

/**
 * Exclui em lote todos os lançamentos corrompidos com tratamento de rate limit
 * (pausa entre lotes e backoff exponencial em caso de HTTP 429), registrando
 * ao final uma entrada na coleção `import_logs`.
 */
export async function executeCorruptedPaymentsCleanup(params: {
  operadorNome: string
  batchSize?: number
  batchPauseMs?: number
  onProgress?: (progress: CleanupProgress) => void
  abortSignal?: AbortSignal
}): Promise<CleanupResult> {
  const { operadorNome, batchSize = 25, batchPauseMs = 300, onProgress, abortSignal } = params

  // 1. Busca todos os IDs a serem removidos
  const targetIds = await fetchAllCorruptedPaymentIds()
  const totalCount = targetIds.length

  if (totalCount === 0) {
    return {
      success: true,
      totalTarget: 0,
      deletedCount: 0,
      failedCount: 0,
    }
  }

  let deletedCount = 0
  let failedCount = 0
  let cancelled = false

  const reportProgress = (statusText: string) => {
    if (!onProgress) return
    const processed = deletedCount + failedCount
    const percent = totalCount > 0 ? Math.round((processed / totalCount) * 100) : 0
    onProgress({
      deletedCount,
      totalCount,
      failedCount,
      percent,
      statusText,
    })
  }

  reportProgress('Iniciando limpeza de registros corrompidos...')

  // 2. Loop de deleção em blocos
  const maxRetries = 5

  for (let i = 0; i < totalCount; i += batchSize) {
    if (abortSignal?.aborted) {
      cancelled = true
      break
    }

    const currentBatch = targetIds.slice(i, i + batchSize)

    for (const paymentId of currentBatch) {
      if (abortSignal?.aborted) {
        cancelled = true
        break
      }

      let attempts = 0
      let success = false

      while (attempts < maxRetries && !success) {
        if (abortSignal?.aborted) {
          cancelled = true
          break
        }

        attempts++
        try {
          await pb.collection('payments').delete(paymentId, { requestKey: null })
          success = true
          deletedCount++
        } catch (err: unknown) {
          if (isRateLimitError(err) && attempts < maxRetries) {
            const waitTime = Math.min(1000 * Math.pow(2, attempts - 1), 8000) + Math.random() * 200
            reportProgress(
              `Rate limit detectado. Aguardando ${(waitTime / 1000).toFixed(1)}s (tentativa ${attempts}/${maxRetries})...`,
            )
            try {
              await delay(waitTime, abortSignal)
            } catch {
              cancelled = true
              break
            }
            continue
          }
          // Outro erro ou estouro de tentativas
          console.warn(`[Cleanup] Falha ao excluir pagamento ${paymentId}:`, err)
          failedCount++
          break
        }
      }

      if (cancelled) break
      reportProgress(`Removendo registros (${deletedCount}/${totalCount})...`)
    }

    if (cancelled) break

    // Pausa controlada entre blocos para respirar e prevenir 429
    if (i + batchSize < totalCount && batchPauseMs > 0) {
      try {
        await delay(batchPauseMs, abortSignal)
      } catch {
        cancelled = true
        break
      }
    }
  }

  // 3. Registrar histórico persistente em import_logs
  let logId: string | null = null
  try {
    const logRecord = await createImportLogSafe({
      tipo: 'payments',
      arquivo: 'LIMPEZA — carga corrompida 22/10/2026',
      operador: operadorNome || 'Administrador',
      data_importacao: new Date().toISOString(),
      linhas_lidas: totalCount,
      criados: 0,
      atualizados: 0,
      ignorados: 0,
      erros: deletedCount, // Registra o total de registros corrompidos removidos
      excecoes: failedCount,
      detalhes: [
        {
          motivo: `Limpeza de carga corrompida de 22/10/2026 concluída. Total de ${deletedCount} lançamento(s) com valor R$ 2026,09 excluído(s) com sucesso.${failedCount > 0 ? ` ${failedCount} falha(s).` : ''}`,
          tipo: 'cleanup_success',
          detalhesExtras: {
            totalAlvo: totalCount,
            removidos: deletedCount,
            falhas: failedCount,
            filtro: CORRUPTED_PAYMENTS_FILTER,
            dataExecucao: new Date().toISOString(),
            cancelado: cancelled,
          },
        },
      ],
    })
    logId = logRecord?.id || null
  } catch (logErr) {
    console.warn('[Cleanup] Não foi possível salvar log em import_logs (não fatal):', logErr)
  }

  reportProgress(
    cancelled
      ? `Operação cancelada. ${deletedCount} registros removidos de ${totalCount}.`
      : `Limpeza concluída! ${deletedCount} registro(s) removido(s) com sucesso.`,
  )

  return {
    success: deletedCount > 0 || totalCount === 0,
    totalTarget: totalCount,
    deletedCount,
    failedCount,
    logId,
    cancelled,
  }
}

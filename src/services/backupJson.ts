/**
 * Exportação de backup completo do sistema (somente leitura).
 *
 * v0.0.465 — Botão "Exportar backup" exclusivo do perfil admin, na tela
 * Exportação de Dados & Backup (/exportacao), que baixa um único arquivo
 * backup-campec-AAAA-MM-DD.json com as coleções principais do sistema.
 *
 * Nada grava ou altera no banco: todas as buscas são getList (somente leitura),
 * paginadas em lotes de 500 até completar todos os registros de cada coleção.
 */
import pb from '@/lib/pocketbase/client'

/** Versão do sistema — MESMA string do rodapé (src/components/Layout.tsx). */
const APP_VERSION = '0.0.465'

/** Tamanho do lote de paginação (mesmo padrão do CSV/XLSX em dataExport.ts). */
const BATCH_SIZE = 500

/** Coleções principais incluídas no backup. */
const BACKUP_COLLECTIONS = [
  'members',
  'payments',
  'excluidos',
  'documents',
  'member_benefits',
  'adhesion_requests',
  'solicitacoes_exclusao',
] as const

export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number]

export interface BackupResult {
  fileName: string
  totalRecords: number
  counts: Record<string, number>
}

/**
 * Lê TODOS os registros de uma coleção, paginando em lotes até completar.
 * Somente leitura (getList). Chama onProgress com (lidos, total).
 */
async function fetchAllRecords(
  collection: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = []
  let page = 1
  let totalItems = 0
  let hasMore = true

  while (hasMore) {
    const res = await pb.collection(collection).getList(page, BATCH_SIZE, {
      sort: '-created,id',
      requestKey: null,
    })

    totalItems = res.totalItems
    all.push(...(res.items as Record<string, unknown>[]))

    if (onProgress) onProgress(all.length, totalItems)

    if (all.length >= totalItems || res.items.length < BATCH_SIZE) {
      hasMore = false
    } else {
      page += 1
    }
  }

  return all
}

/** Data local do dia em formato AAAA-MM-DD (nome do arquivo). */
function todayLocalDateStr(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Gera e baixa o arquivo backup-campec-AAAA-MM-DD.json contendo as coleções
 * principais, a versão do sistema e a data/hora da exportação.
 */
export async function exportBackupJson(
  onProgress?: (colecao: string, loaded: number, total: number) => void,
): Promise<BackupResult> {
  const counts: Record<string, number> = {}
  let totalRecords = 0

  const backup: Record<string, unknown> = {
    sistema: 'SACCAMPEC',
    versao_sistema: APP_VERSION,
    data_hora_exportacao: new Date().toISOString(),
    colecoes: {},
  }

  for (const collection of BACKUP_COLLECTIONS) {
    const records = await fetchAllRecords(collection, (loaded, total) =>
      onProgress?.(collection, loaded, total),
    )
    ;(backup.colecoes as Record<string, unknown>)[collection] = records
    counts[collection] = records.length
    totalRecords += records.length
  }

  // Nota: campos de arquivo (ficha_pdf, arquivos etc.) vêm apenas como nomes
  // de arquivo — o conteúdo binário não é incluído (backup de dados, não de arquivos).

  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `backup-campec-${todayLocalDateStr()}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  return { fileName: a.download, totalRecords, counts }
}

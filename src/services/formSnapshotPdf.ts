/**
 * Snapshot IMUTÁVEL de formulários "COMO ENVIADOS" (v0.0.333) — núcleo compartilhado.
 *
 * Princípio (decisão da Diretoria): o documento arquivado é a fotografia do que o
 * associado enviou, na hora em que enviou, com assinatura e anexos originais.
 * NADA de gerar ficha sob demanda — regerar é indício de fraude.
 *
 * Regras:
 *  - O snapshot é gerado NO ENVIO do pedido (portal ou balcão) e arquivado UMA vez.
 *  - Registros antigos sem snapshot são RECONSTRUÍDOS uma única vez, com marca
 *    visível "Reconstrução do original — gerado em DD/MM/AAAA por <usuário>",
 *    trilha idempotente em system_notifications (chave em dados_json) e depois
 *    travados (nunca regerados).
 */

import pb from '@/lib/pocketbase/client'
import { toPublicBackendUrl, fetchBackendFileBlob } from '@/lib/publicUrls'

export const SNAPSHOT_RECONSTRUCAO_PREFIX = 'Reconstrução do original — gerado em'

const ATTACHMENT_RETRY_ATTEMPTS = 3
const ATTACHMENT_RETRY_DELAY_MS = 500

/** Dados do usuário logado, para a marca de reconstrução (injetado pela UI). */
export interface SnapshotAutor {
  nome: string
  id?: string
}

/** Extrai nome/id do usuário logado a partir do authStore do PocketBase. */
export function getSnapshotAutorFromAuth(): SnapshotAutor {
  try {
    const model = pb.authStore.model as Record<string, unknown> | null
    if (!model) return { nome: 'Sistema' }
    return {
      nome:
        (model['nome_completo'] as string) ||
        (model['name'] as string) ||
        (model['email'] as string) ||
        'Sistema',
      id: (model['id'] as string) || undefined,
    }
  } catch {
    return { nome: 'Sistema' }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/** Converte um File/Blob em data-URL (com retry). Devolve '' em caso de falha. */
export async function fileToDataUrlWithRetry(
  file: File | Blob | null | undefined,
  label: string,
): Promise<string> {
  if (!file) return ''
  for (let attempt = 1; attempt <= ATTACHMENT_RETRY_ATTEMPTS; attempt++) {
    try {
      const dataUrl = await blobToDataUrl(file)
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        throw new Error('Conteúdo ilegível')
      }
      return dataUrl
    } catch (err) {
      console.warn(
        `[formSnapshotPdf] Tentativa ${attempt}/${ATTACHMENT_RETRY_ATTEMPTS} falhou para ${label}:`,
        err,
      )
      if (attempt < ATTACHMENT_RETRY_ATTEMPTS) await sleep(ATTACHMENT_RETRY_DELAY_MS * attempt)
    }
  }
  console.warn(`[formSnapshotPdf] Anexo ${label} não carregou — seguindo sem ele.`)
  return ''
}

/** Baixa autenticamente um anexo arquivado no PocketBase e devolve data-URL ('' quando ausente). */
export async function fetchRecordAttachmentDataUrl(
  record: Record<string, unknown>,
  collectionIdOrName: string,
  filename: string | undefined,
  label: string,
): Promise<string> {
  if (!filename) return ''
  for (let attempt = 1; attempt <= ATTACHMENT_RETRY_ATTEMPTS; attempt++) {
    try {
      const rawUrl = pb.files.getURL(record, filename)
      const url = toPublicBackendUrl(rawUrl)
      const blob = await fetchBackendFileBlob(url)
      if (blob.size <= 0) throw new Error('Arquivo vazio retornado pelo backend')
      const dataUrl = await blobToDataUrl(blob)
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        throw new Error('Conteúdo baixado não é um arquivo válido')
      }
      return dataUrl
    } catch (err) {
      console.warn(
        `[formSnapshotPdf] Tentativa ${attempt}/${ATTACHMENT_RETRY_ATTEMPTS} falhou para ${label}:`,
        err,
      )
      if (attempt < ATTACHMENT_RETRY_ATTEMPTS) await sleep(ATTACHMENT_RETRY_DELAY_MS * attempt)
    }
  }
  console.warn(`[formSnapshotPdf] Anexo ${label} (${filename}) não carregou.`)
  return ''
}

/**
 * Descrição arquivada do snapshot.
 * - Envio original: "<tipo> arquivada como enviada em DD/MM/AAAA HH:MM (Protocolo: X)"
 * - Reconstrução:   "<tipo> — Reconstrução do original — gerado em DD/MM/AAAA por <usuário>"
 */
export function buildSnapshotDescricao(params: {
  tipoLabel: string
  protocolo: string
  reconstrucao?: boolean
  autorNome?: string
}): string {
  const agora = new Date()
  const dataBr = agora.toLocaleDateString('pt-BR')
  if (params.reconstrucao) {
    return `${params.tipoLabel} — ${SNAPSHOT_RECONSTRUCAO_PREFIX} ${dataBr} por ${
      params.autorNome || 'Sistema'
    } (Protocolo: ${params.protocolo})`
  }
  const horaBr = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${params.tipoLabel} arquivada como enviada em ${dataBr} ${horaBr} (Protocolo: ${params.protocolo})`
}

/** Chave de idempotência da trilha em system_notifications. */
export function buildSnapshotNotifChave(
  tipo: string,
  recordId: string,
  reconstrucao: boolean,
): string {
  return `ficha_snapshot_${tipo}_${recordId}${reconstrucao ? '_reconstrucao' : ''}`
}

/** Registra a trilha do snapshot em system_notifications (idempotente pela chave). */
export async function registrarSnapshotNotificacao(params: {
  tipo: string
  recordId: string
  titulo: string
  mensagem: string
  link?: string
  reconstrucao: boolean
}): Promise<void> {
  try {
    const chave = buildSnapshotNotifChave(params.tipo, params.recordId, params.reconstrucao)
    const col = pb.collection('system_notifications')
    const existente = await col.getList(1, 1, {
      filter: `dados_json.chave_idempotencia = '${chave}'`,
      fields: 'id',
    })
    if (existente.totalItems > 0) return
    await col.create({
      tipo: 'system',
      titulo: params.titulo,
      mensagem: params.mensagem,
      link: params.link || '',
      dados_json: { chave_idempotencia: chave, reconstrucao: params.reconstrucao },
    })
  } catch (err) {
    console.warn('[formSnapshotPdf] Falha ao registrar trilha de snapshot:', err)
  }
}

/** Arquivo do snapshot (nome estável). */
export function buildSnapshotFile(blob: Blob, fileName: string): File {
  return new File([blob], fileName, { type: 'application/pdf' })
}

/** Resultado padrão do arquivamento de um snapshot. */
export interface SnapshotArchiveResult {
  ok: boolean
  message: string
  reconstruido?: boolean
}

/** Verifica se um campo file de record já tem snapshot arquivado. */
export function snapshotJaArquivado(record: Record<string, unknown>, field: string): boolean {
  const v = record[field] as string[] | string | undefined | null
  if (!v) return false
  return Array.isArray(v) ? v.length > 0 : v.length > 0
}

/** Dados do usuário logado para as telas (compat). */
export function usuarioLogado(): SnapshotAutor {
  return getSnapshotAutorFromAuth()
}

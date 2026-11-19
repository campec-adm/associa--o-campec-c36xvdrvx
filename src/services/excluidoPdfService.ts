import { Excluido } from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'
import { fetchBackendFileBlob, toPublicBackendUrl } from '@/lib/publicUrls'
import pb from '@/lib/pocketbase/client'

/**
 * Ficha de Pedido de Exclusão em PDF — apenas LEITURA/DOWNLOAD do snapshot
 * imutável arquivado no momento do envio do pedido (v0.0.335).
 *
 * O PDF nasce server-side no hook de criação de solicitacoes_exclusao
 * (ficha_exclusao_pdf.js) e é gravado no campo file `ficha_pdf` da própria
 * ficha do excluído (ou da solicitação, enquanto pendente). NÃO existe mais
 * geração client-side nem regeração sob demanda — o arquivado é fotografia
 * do que foi enviado, com assinatura e documento originais embutidos.
 */

export const EXCLUIDO_FICHA_MARKER = 'Snapshot do envio'

/** Data-URL autenticada do anexo (assinatura | documento) do excluído; '' quando vazio. */
export function getExcluidoAnexoUrl(excluido: Excluido, field: 'assinatura' | 'documento'): string {
  const filename = excluido[field]
  if (!filename) return ''
  return toPublicBackendUrl(
    pb.files.getURL(excluido as unknown as Record<string, unknown>, filename),
  )
}

/**
 * Parser tolerante de datas do PocketBase (formato '2026-11-18 00:00:00.000Z',
 * com espaço em vez de 'T', além de ISO padrão e 'YYYY-MM-DD').
 * Retorna null quando não dá para interpretar — nunca um Date inválido.
 */
export function parsePbDate(valor?: string | null): Date | null {
  if (!valor) return null
  const raw = String(valor).trim()
  if (!raw) return null
  let normalized = raw
  if (/^\d{4}-\d{2}-\d{2} /.test(raw)) {
    normalized = raw.replace(' ', 'T')
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    normalized = raw + 'T00:00:00'
  }
  const d = new Date(normalized)
  return isNaN(d.getTime()) ? null : d
}

/** Nome do arquivo PDF arquivado (download). */
export function getExcluidoFichaFileName(excluido: Excluido): string {
  const cleanCpf = normalizeCpf(excluido.cpf) || excluido.id
  return `ficha_exclusao_${excluido.controle || 'sem_controle'}_${cleanCpf}.pdf`
}

/** Baixa o snapshot arquivado (campo ficha_pdf da ficha do excluído). */
export async function downloadExcluidoFichaPdf(
  excluido: Excluido,
): Promise<{ ok: boolean; message: string }> {
  const filename = excluido.ficha_pdf && excluido.ficha_pdf.length > 0 ? excluido.ficha_pdf[0] : ''
  if (!filename) {
    return {
      ok: false,
      message: 'Nenhuma ficha em PDF arquivada para este excluído (snapshot gerado no envio).',
    }
  }
  try {
    const url = toPublicBackendUrl(
      pb.files.getURL(excluido as unknown as Record<string, unknown>, filename),
    )
    // fetch autenticado (Authorization do authStore) — fetch cru responde 404
    // porque o PocketBase exige token para servir o arquivo (v0.0.347).
    const blob = await fetchBackendFileBlob(url)
    const fileUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = fileUrl
    a.download = getExcluidoFichaFileName(excluido)
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(fileUrl), 1000)
    return { ok: true, message: 'Ficha em PDF baixada (snapshot arquivado no envio).' }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, message: `Falha ao baixar ficha em PDF: ${msg}` }
  }
}

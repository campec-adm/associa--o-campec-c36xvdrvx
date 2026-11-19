import pb from '@/lib/pocketbase/client'
import { PendingItem, SystemNotificationRecord } from '@/services/notifications'
import { AdhesionRequest, BenefitRequest, SolicitacaoExclusao } from '@/types/association'
import { getAdhesionFileUrl } from '@/services/adhesions'
import { getBenefitRequestFileUrl } from '@/services/benefitRequests'
import { getSolicitacaoExclusaoFileUrl } from '@/services/solicitacoesExclusao'
import { toPublicBackendUrl } from '@/lib/publicUrls'

/**
 * Sino "Imprimir para Arquivo em Papel" — lado frontend.
 *
 * O hook servidor (pocketbase/hooks/impressao_arquivo_sino.js, v0.0.342) grava em
 * system_notifications uma notificação com dados_json.chave_idempotencia iniciada
 * por 'impressao_' quando um pedido atinge a 2ª Aprovação. Aqui fazemos o parse
 * dessa notificação e executamos a ação: abrir o PDF arquivado no ato do envio
 * (campo ficha_pdf) na tela de impressão do navegador.
 */

/** Coleções de origem suportadas pelo sino de impressão */
export type ImpressaoColecao = 'adhesion_requests' | 'benefit_requests' | 'solicitacoes_exclusao'

export interface ImpressaoDados {
  colecao: ImpressaoColecao
  registro_id: string
  /** Nome do arquivo ficha_pdf se vier nos dados_json (normalmente vem do registro) */
  ficha_pdf?: string
}

/**
 * Faz o parse de uma notificação do sino (item.type === 'system') e identifica
 * se é uma ação "Imprimir para arquivo em papel" (chave_idempotencia começa com
 * 'impressao_'). Retorna null para qualquer outra notificação.
 */
export function parseImpressaoDados(item: PendingItem): ImpressaoDados | null {
  if (item.type !== 'system') return null

  const raw =
    item.data && 'dados_json' in item.data
      ? (item.data as SystemNotificationRecord).dados_json
      : undefined
  if (!raw) return null

  let dados: Record<string, unknown> | null = null
  if (typeof raw === 'string') {
    try {
      dados = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return null
    }
  } else if (typeof raw === 'object') {
    dados = raw as Record<string, unknown>
  }
  if (!dados) return null

  const chave = typeof dados.chave_idempotencia === 'string' ? dados.chave_idempotencia : ''
  if (!chave.startsWith('impressao_')) return null

  const colecao = typeof dados.origem_entidade === 'string' ? dados.origem_entidade : ''
  const registroId = typeof dados.registro_id === 'string' ? dados.registro_id : ''
  if (!colecao || !registroId) return null

  const colecoesValidas: ImpressaoColecao[] = [
    'adhesion_requests',
    'benefit_requests',
    'solicitacoes_exclusao',
  ]
  if (!colecoesValidas.includes(colecao as ImpressaoColecao)) return null

  return {
    colecao: colecao as ImpressaoColecao,
    registro_id: registroId,
    ficha_pdf: typeof dados.ficha_pdf === 'string' ? dados.ficha_pdf : undefined,
  }
}

/**
 * URL do snapshot PDF arquivado, usando o helper de arquivo do módulo de origem.
 */
function getFichaPdfUrl(colecao: ImpressaoColecao, record: unknown, filename: string): string {
  switch (colecao) {
    case 'adhesion_requests':
      return getAdhesionFileUrl(record as AdhesionRequest, filename)
    case 'benefit_requests':
      return getBenefitRequestFileUrl(record as BenefitRequest, filename, false)
    case 'solicitacoes_exclusao':
      return getSolicitacaoExclusaoFileUrl(record as SolicitacaoExclusao, filename)
    default:
      return ''
  }
}

/**
 * Abre o PDF arquivado (campo ficha_pdf) na tela de impressão, via iframe isolado
 * (mesma técnica do printHelper — sem @media print em modais), com fallback para
 * janela popup. Lança erro claro se o pedido ainda não tem ficha_pdf arquivada.
 */
export async function imprimirFichaArquivo(item: PendingItem): Promise<void> {
  const dados = parseImpressaoDados(item)
  if (!dados) {
    throw new Error('Notificação não é uma ação de impressão para arquivo.')
  }

  const record = (await pb.collection(dados.colecao).getOne(dados.registro_id)) as Record<
    string,
    unknown
  >

  const fichaPdf = dados.ficha_pdf || (typeof record.ficha_pdf === 'string' ? record.ficha_pdf : '')
  if (!fichaPdf) {
    throw new Error('Formulário ainda não arquivado em PDF.')
  }

  const fileUrl = getFichaPdfUrl(dados.colecao, record, fichaPdf)
  if (!fileUrl) {
    throw new Error('Formulário ainda não arquivado em PDF.')
  }

  // Garante URL absoluta da origem real do backend (abrível fora da SPA)
  const url = toPublicBackendUrl(fileUrl)

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Falha ao baixar o PDF arquivado (HTTP ${response.status}).`)
  }
  const blob = await response.blob()
  const blobUrl = URL.createObjectURL(blob)

  // 1ª tentativa: iframe oculto isolado (mesma abordagem do printHelper)
  try {
    await printBlobViaIframe(blobUrl)
  } catch (err) {
    // Fallback: janela popup com o blob
    const win = window.open(blobUrl, '_blank')
    if (!win) {
      URL.revokeObjectURL(blobUrl)
      throw err instanceof Error ? err : new Error('Falha ao abrir o PDF para impressão.')
    }
    // Object URL revogado depois de um tempo seguro (janela própria do usuário)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120000)
    return
  }

  // Revoga o object URL após tempo seguro para o diálogo de impressão carregar
  setTimeout(() => URL.revokeObjectURL(blobUrl), 120000)
}

/**
 * Impressão do blob (application/pdf) em iframe oculto dedicado.
 * Se o navegador bloquear a impressão via iframe (conteúdo cross-origin de plugin),
 * rejeita para o caller aplicar o fallback de janela.
 */
function printBlobViaIframe(blobUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.top = '-9999px'
    iframe.style.left = '-9999px'
    iframe.style.width = '210mm'
    iframe.style.height = '297mm'
    iframe.style.border = 'none'
    iframe.style.opacity = '0'
    iframe.style.pointerEvents = 'none'

    const cleanup = () => {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe)
      }
    }

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow
        if (!win) {
          cleanup()
          reject(new Error('Não foi possível preparar a impressão do PDF.'))
          return
        }
        win.focus()
        win.print()
        // Remove o iframe depois de um tempo (não há evento de fim do diálogo)
        setTimeout(cleanup, 60000)
        resolve()
      } catch (err) {
        cleanup()
        reject(err instanceof Error ? err : new Error('Falha ao imprimir o PDF.'))
      }
    }

    iframe.onerror = () => {
      cleanup()
      reject(new Error('Falha ao carregar o PDF arquivado para impressão.'))
    }

    document.body.appendChild(iframe)
    iframe.src = blobUrl
  })
}

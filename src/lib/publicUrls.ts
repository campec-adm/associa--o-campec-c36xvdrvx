/**
 * Utilitário central para construção de URLs PÚBLICAS de arquivos do backend (PocketBase).
 *
 * Contexto (histórico):
 * - O PocketBase SDK gera URLs de arquivos baseadas no VITE_POCKETBASE_URL
 *   (ex.: https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev). Esse host é
 *   acessível para fetch/XHR de dentro da infraestrutura, mas abas novas abertas pelo
 *   usuário (window.open / <a target="_blank">) não alcançam esse domínio interno.
 *
 * Correção v0.0.117 (erro 404 ao abrir ficha de recadastramento):
 * - A versão anterior convertia a URL por substituição de string do domínio interno para
 *   "https://<app>.goskip.app/backend" e depois recortava "/backend". Porém, em
 *   goskip.app NÃO existe proxy para o backend — um GET em /backend/... no site estático
 *   devolve o index.html da SPA (que renderiza a página 404) ou 405. Ou seja, a URL
 *   convertida continuava inalcançável e o 404 era renderizado pela própria SPA.
 * - A URL pública correta de um arquivo é a PRÓPRIA ORIGEM DO BACKEND
 *   (VITE_POCKETBASE_URL — ex.: https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev),
 *   que é publicamente acessível via navegador (o CDN/interno do Skip Cloud aceita
 *   requisições diretas de qualquer origem; CORS liberado). Este host é gerenciado pela
 *   Skip Cloud e é exatamente o mesmo usado pelo cliente pb para todas as chamadas de API
 *   que já funcionam no navegador.
 * - Portanto: reconstruímos a URL a partir da origem REAL do backend (pb baseURL),
 *   garantindo esquema https, sem path duplicado e sem depender de replaces frágeis.
 */

import pb from '@/lib/pocketbase/client'

/**
 * Origem real do backend (PocketBase), derivada da baseURL do cliente pb
 * (VITE_POCKETBASE_URL, gerenciado pela Skip Cloud — nunca sobrescrever).
 * Ex.: "https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev".
 */
export function getPublicBackendOrigin(): string {
  const rawBase = pb.buildURL('')
  try {
    return new URL(rawBase).origin
  } catch {
    // Fallback defensivo: extrai origem por regex se a baseURL não for parseável
    const match = rawBase.match(/^https?:\/\/[^/]+/i)
    return match ? match[0] : rawBase.replace(/\/+$/, '')
  }
}

/**
 * Normaliza qualquer URL de arquivo do backend em uma URL ABSOLUTA, válida e abrível
 * (window.open, <a target="_blank">, <img src>, fetch), mantendo exatamente o path e a
 * query originais gerados pelo SDK (ex.: /api/files/<collectionId>/<recordId>/<filename>?token=...).
 *
 * - Se a URL já for absoluta, apenas garante que aponta para a origem real do backend
 *   (corrige resíduos de conversões antigas, ex.: origem do site estático com "/backend").
 * - Se for relativa (ex.: "/api/files/..."), prefixa com a origem do backend.
 * - Nunca devolve caminho relativo: relativo seria interpretado pelo roteador/host da SPA
 *   como rota interna (a causa do 404 renderizado pela própria aplicação).
 */
export function toPublicBackendUrl(url: string | null | undefined): string {
  if (!url) return ''

  const origin = getPublicBackendOrigin()

  // Remove prefixos residuais de conversões antigas (ex.: "https://app.goskip.app/backend")
  // que apontariam para o site estático, onde não há proxy para o PocketBase.
  let normalized = url.replace(/\/backend(?=\/api\/|\/v1\/)/i, '')

  try {
    const parsed = new URL(normalized, origin)
    return parsed.toString()
  } catch {
    // URL absolutamente inválida: não devolvemos lixo para window.open (evita cair na SPA)
    return ''
  }
}

/**
 * Verifica se a URL é absoluta http(s) — única forma segura de abrir em nova aba
 * sem cair no roteador da SPA (que renderizaria a página 404).
 */
export function isAbsoluteHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Abre uma URL de arquivo do backend em nova aba de forma SEGURA.
 *
 * - Se a URL é absoluta http(s), abre diretamente no visualizador nativo do navegador.
 * - Se por qualquer regressão a URL chegar relativa/inválida, NUNCA devolve caminho à SPA:
 *   baixa o arquivo como Blob (com token de autenticação do pb) e abre via object URL.
 *
 * Retorna false quando não foi possível abrir (para o chamador poder avisar o usuário).
 */
export async function openBackendFileUrl(url: string): Promise<boolean> {
  if (!url) return false

  if (isAbsoluteHttpUrl(url)) {
    return !!window.open(url, '_blank', 'noopener,noreferrer')
  }

  // Fallback de segurança (não deve acontecer com toPublicBackendUrl corrigido):
  // converte em blob local em vez de navegar por caminho relativo na SPA.
  try {
    const headers: Record<string, string> = {}
    if (pb.authStore.token) {
      headers['Authorization'] = pb.authStore.token
    }
    const response = await fetch(url, { headers })
    if (!response.ok) return false
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)
    return !!window.open(blobUrl, '_blank', 'noopener,noreferrer')
  } catch {
    return false
  }
}

/**
 * Utilitário para conversão de URLs internas do backend em URLs públicas acessíveis pelo navegador.
 *
 * O PocketBase SDK gera URLs de arquivos baseadas no VITE_POCKETBASE_URL
 * (ex.: https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev),
 * que é acessível para chamadas fetch/XHR de dentro da infraestrutura,
 * mas inalcançável publicamente via window.open ou links <a href="..." target="_blank">.
 */

const INTERNAL_HOST_PATTERN = /https?:\/\/[a-zA-Z0-9_-]+\.shrd[0-9]+\.internal\.goskip\.dev/i
const SPECIFIC_INTERNAL_HOST = 'https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev'

const PUBLIC_PREVIEW_ORIGIN = 'https://gestao-de-associacao-423e7--preview.goskip.app'
const PUBLIC_PRODUCTION_ORIGIN = 'https://gestao-de-associacao-423e7.goskip.app'

/**
 * Retorna a origem pública do backend correspondente ao ambiente atual de execução.
 * Se a aplicação estiver rodando em ambiente preview (ex.: hostname contendo "--preview"),
 * utiliza a URL do preview. Caso contrário, utiliza a URL de produção pública.
 */
export function getPublicBackendOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    if (window.location.hostname.includes('--preview')) {
      return PUBLIC_PREVIEW_ORIGIN
    }
  }
  return PUBLIC_PRODUCTION_ORIGIN
}

/**
 * Sanitiza qualquer URL gerada pelo PocketBase para visualização, download ou abertura em nova aba,
 * substituindo o domínio interno pelo domínio público alcançável.
 */
export function toPublicBackendUrl(url: string | null | undefined): string {
  if (!url) return ''

  const publicOrigin = getPublicBackendOrigin()

  // Substituição direta da URL interna específica
  if (url.includes(SPECIFIC_INTERNAL_HOST)) {
    return url.replaceAll(SPECIFIC_INTERNAL_HOST, publicOrigin)
  }

  // Substituição genérica para qualquer shard interno .internal.goskip.dev
  if (INTERNAL_HOST_PATTERN.test(url)) {
    return url.replace(INTERNAL_HOST_PATTERN, publicOrigin)
  }

  return url
}

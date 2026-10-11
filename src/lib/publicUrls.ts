/**
 * Utilitário central para abertura de arquivos do backend (PocketBase).
 *
 * Contexto (histórico desta saga):
 * - v0.0.116: URLs convertidas para https://<app>.goskip.app/backend/... — porém goskip.app é
 *   site estático SEM proxy /backend: qualquer path caía no index.html da SPA e o roteador
 *   renderizava 404.
 * - v0.0.117: getPublicBackendOrigin() passou a derivar a origem do backend de pb.buildURL('')
 *   (VITE_POCKETBASE_URL = https://<app>.shrd00.internal.goskip.dev) e os pontos de abertura
 *   passaram a navegar diretamente para essa origem (window.open / <a target="_blank">).
 *   Esse host funciona para fetch/XHR de dentro do app (é assim que tudo carrega hoje), mas
 *   NAVEGAÇÃO DE TOPO (nova aba) para o domínio interno é BLOQUEADA pelo navegador do usuário
 *   ("...shrd00.internal.goskip.dev está bloqueado") — confirmado em teste pelo usuário.
 *
 * Regra v0.0.118 (definitiva):
 * - NUNCA mais navegar (window.open / <a target="_blank">) diretamente para URL do backend.
 * - Caminho PRINCIPAL para abrir qualquer documento do backend: baixar o arquivo via fetch
 *   autenticado dentro do app (mesmo caminho que já funciona para tudo hoje) e abrir em nova
 *   aba via blob local (URL.createObjectURL). "blob:" é uma URL local do próprio navegador,
 *   sempre abrível em nova aba, nunca bloqueada.
 * - Enquanto baixa, uma ABA RESERVADA mostra indicador de progresso (os PDFs grandes podem
 *   levar vários segundos para serem servidos pelo backend); se falhar, a aba reservada mostra
 *   mensagem de erro com opções "Tentar novamente" e "Baixar o arquivo".
 * - O modal de pré-visualização (DocumentPreviewModal) também baixa internamente e segue
 *   disponível como prévia na própria página.
 */

import pb from '@/lib/pocketbase/client'

/**
 * Origem real do backend (PocketBase), derivada da baseURL do cliente pb
 * (VITE_POCKETBASE_URL, gerenciado pela Skip Cloud — nunca sobrescrever).
 * Ex.: "https://gestao-de-associacao-423e7.shrd00.internal.goskip.dev".
 *
 * ATENÇÃO: esta origem serve para fetch/XHR de dentro do app. NÃO deve ser usada para
 * navegação de topo (window.open / target="_blank") — o navegador do usuário bloqueia
 * o domínio interno. Para abrir em nova aba, use openBackendFileUrl() (blob).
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
 * Normaliza qualquer URL de arquivo do backend em uma URL ABSOLUTA, válida e utilizável
 * para fetch/XHR de dentro do app (incluindo <img src>), mantendo exatamente o path e a
 * query originais gerados pelo SDK (ex.: /api/files/<collectionId>/<recordId>/<filename>?token=...).
 *
 * - Se a URL já for absoluta, apenas garante que aponta para a origem real do backend
 *   (corrige resíduos de conversões antigas, ex.: origem do site estático com "/backend").
 * - Se for relativa (ex.: "/api/files/..."), prefixa com a origem do backend.
 * - Nunca devolve caminho relativo: relativo seria interpretado pelo roteador/host da SPA
 *   como rota interna (a causa do 404 renderizado pela própria aplicação).
 *
 * NÃO usar o resultado para navegação de topo (window.open / target="_blank"): o domínio
 * interno do backend é bloqueado pelo navegador. Para abrir em nova aba, use
 * openBackendFileUrl().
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
    // URL inválida: devolvemos vazio para o chamador tratar (evita cair na SPA)
    return ''
  }
}

/**
 * Verifica se a URL é absoluta http(s).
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
 * Baixa um arquivo do backend via fetch autenticado (dentro do app — o mesmo caminho que
 * já funciona para todo o carregamento do sistema) e devolve o Blob local.
 * PDFs grandes podem levar vários segundos: use onProgress para indicador.
 */
export async function fetchBackendFileBlob(
  url: string,
  onProgress?: (received: number, total: number | null) => void,
): Promise<Blob> {
  const headers: Record<string, string> = {}
  if (pb.authStore.token) {
    headers['Authorization'] = pb.authStore.token
  }

  const response = await fetch(url, { headers })
  if (!response.ok) {
    throw new Error(`O backend respondeu ${response.status} (${response.statusText || 'erro'}).`)
  }

  if (!onProgress || !response.body) {
    return await response.blob()
  }

  const contentLengthHeader = response.headers.get('content-length')
  const total = contentLengthHeader ? parseInt(contentLengthHeader, 10) : null
  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  let received = 0

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value as unknown as BlobPart)
      received += value.length
      onProgress(received, total)
    }
  }

  const contentType = response.headers.get('content-type') || 'application/octet-stream'
  return new Blob(chunks, { type: contentType })
}

/** Sugere nome de arquivo a partir da URL do backend (path /api/files/.../filename). */
function suggestFilenameFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = segments[segments.length - 1] || ''
    return decodeURIComponent(last) || 'arquivo'
  } catch {
    return 'arquivo'
  }
}

interface OpenInTabProgress {
  /** 0..100 quando o total é conhecido; indefinido quando só há bytes recebidos. */
  percent?: number
  received: number
  total: number | null
}

/**
 * HTML da aba reservada: estado inicial "preparando", progresso e estado de erro
 * com botões "Tentar novamente" e "Baixar o arquivo".
 */
function buildProgressTabHtml(title: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
    background: #f1f5f9; color: #1a2b3c;
  }
  .card {
    width: min(440px, calc(100vw - 48px));
    background: #fff; border: 1px solid #e2e8f0; border-radius: 16px;
    box-shadow: 0 10px 30px rgba(15, 58, 77, 0.10); padding: 32px; text-align: center;
  }
  .logo { width: 44px; height: 44px; border-radius: 12px; background: #0f3a4d; color: #fff;
    display: inline-flex; align-items: center; justify-content: center; font-size: 20px; margin-bottom: 14px; }
  h1 { font-size: 17px; margin: 0 0 6px; }
  p.desc { font-size: 13px; color: #64748b; margin: 0 0 18px; line-height: 1.5; }
  .bar { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
  .bar > i {
    display: block; height: 100%; width: 0%;
    background: linear-gradient(90deg, #2e9e6b, #0f3a4d);
    border-radius: 999px; transition: width 0.25s ease;
  }
  .bar.indeterminate > i { width: 40% !important; animation: slide 1.1s ease-in-out infinite; }
  @keyframes slide { 0% { margin-left: -40%; } 100% { margin-left: 100%; } }
  .stats { font-size: 12px; color: #475569; margin-top: 10px; font-variant-numeric: tabular-nums; }
  .error-box { display: none; }
  .error-box .icon { font-size: 34px; margin-bottom: 8px; }
  .error-msg {
    font-size: 12px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca;
    border-radius: 10px; padding: 10px 12px; margin: 0 0 16px; word-break: break-word;
  }
  .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
  button {
    font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
    border-radius: 10px; padding: 9px 16px; border: 1px solid transparent;
  }
  .btn-primary { background: #0f3a4d; color: #fff; }
  .btn-primary:hover { background: #0c2f3d; }
  .btn-secondary { background: #fff; color: #0f3a4d; border-color: #cbd5e1; }
  .btn-secondary:hover { background: #f8fafc; }
</style>
</head>
<body>
  <div class="card">
    <div id="loading">
      <div class="logo">&#128196;</div>
      <h1>Preparando o documento&hellip;</h1>
      <p class="desc">Baixando o arquivo com seguran&ccedil;a dentro do sistema. PDFs grandes podem levar alguns segundos.</p>
      <div class="bar" id="bar"><i id="barFill"></i></div>
      <div class="stats" id="stats">Conectando ao servidor de arquivos&hellip;</div>
    </div>
    <div class="error-box" id="error">
      <div class="icon">&#9888;&#65039;</div>
      <h1>N&atilde;o foi poss&iacute;vel abrir o documento</h1>
      <p class="desc">Ocorreu uma falha ao baixar o arquivo do servidor.</p>
      <div class="error-msg" id="errorMsg">Erro desconhecido.</div>
      <div class="actions">
        <button type="button" class="btn-primary" id="btnRetry">Tentar novamente</button>
        <button type="button" class="btn-secondary" id="btnDownload">Baixar o arquivo</button>
      </div>
    </div>
  </div>
</body>
</html>`
}

/**
 * Escreve o estado da aba reservada via BroadcastChannel (a aba reserva escuta neste canal).
 */
function postTabState(channel: BroadcastChannel | null, message: Record<string, unknown>): void {
  if (!channel) return
  try {
    channel.postMessage(message)
  } catch {
    // canal indisponível: a aba reservada permanece em "preparando"
  }
}

/**
 * Dispara o download do blob no clique do botão "Baixar o arquivo" da aba de erro.
 */
function wireDownloadButton(
  doc: Document,
  blobUrl: string | null,
  filename: string,
  fetchAgain: () => Promise<Blob>,
): void {
  const btn = doc.getElementById('btnDownload')
  btn?.addEventListener('click', () => {
    const trigger = (url: string, revokeAfter = true) => {
      const a = doc.createElement('a')
      a.href = url
      a.download = filename
      doc.body.appendChild(a)
      a.click()
      a.remove()
      if (revokeAfter) {
        setTimeout(() => URL.revokeObjectURL(url), 60000)
      }
    }
    if (blobUrl) {
      trigger(blobUrl, false)
      return
    }
    void fetchAgain()
      .then((b) => trigger(URL.createObjectURL(b)))
      .catch(() => {
        /* sem conexão: o usuário pode usar "Tentar novamente" depois */
      })
  })
}

/**
 * Caminho PRINCIPAL para abrir qualquer arquivo do backend em nova aba.
 *
 * 1. Abre imediatamente uma aba reservada (sincronamente, dentro do gesto do usuário —
 *    nunca bloqueada pelo bloqueador de pop-ups) com barra de progresso real.
 * 2. Baixa o arquivo via fetch autenticado dentro do app.
 * 3. Navega a aba reservada para a URL de blob local (URL.createObjectURL) — o documento
 *    abre no visualizador nativo do navegador, sem tocar no domínio interno do backend.
 * 4. Se o download falhar, a aba reservada mostra o erro com "Tentar novamente" e
 *    "Baixar o arquivo".
 *
 * Retorna true quando o fluxo foi iniciado com sucesso (aba aberta e blob carregado).
 */
export async function openBackendFileUrl(
  url: string,
  options?: { filename?: string; onProgress?: (p: OpenInTabProgress) => void },
): Promise<boolean> {
  if (!url) return false

  // A aba reservada DEVE ser aberta sincronamente no gesto do usuário; o fetch vem depois.
  const tab = window.open('', '_blank')
  if (!tab) {
    // Bloqueador de pop-ups: cai no download direto pelo navegador (fetch + <a download>).
    try {
      const blob = await fetchBackendFileBlob(url)
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = options?.filename || suggestFilenameFromUrl(url)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
      return true
    } catch {
      return false
    }
  }

  const safeTitle = (options?.filename || 'Documento').replace(/[<>]/g, '')
  let channel: BroadcastChannel | null = null
  try {
    tab.document.write(buildProgressTabHtml(safeTitle))
    tab.document.close()
    channel = new BroadcastChannel('backend-file-tab')
  } catch {
    channel = null
  }

  const attempt = async (): Promise<boolean> => {
    try {
      postTabState(channel, { type: 'reset' })
      const blob = await fetchBackendFileBlob(url, (received, total) => {
        postTabState(channel, {
          type: 'progress',
          received,
          total,
          percent: total ? Math.min(99, Math.round((received / total) * 100)) : undefined,
        })
        options?.onProgress?.({
          received,
          total,
          percent: total ? Math.round((received / total) * 100) : undefined,
        })
      })

      let blobUrl: string
      try {
        blobUrl = URL.createObjectURL(blob)
      } catch {
        // Ambientes sem URL.createObjectURL (raro): abre direto numa nova aba em branco.
        const win = window.open('', '_blank')
        if (!win) return false
        win.document.write(
          `<p style="font-family:sans-serif">Arquivo baixado, mas este navegador não permite exibi-lo em aba. Use a opção de baixar.</p>`,
        )
        win.document.close()
        return true
      }

      postTabState(channel, { type: 'done' })
      try {
        tab.location.replace(blobUrl)
      } catch {
        tab.location.href = blobUrl
      }
      // Libera o blob depois de dar tempo de o visualizador carregar o documento inteiro.
      setTimeout(() => URL.revokeObjectURL(blobUrl), 120000)
      return true
    } catch (err) {
      postTabState(channel, {
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha inesperada ao baixar o arquivo.',
      })
      return false
    }
  }

  // Repetir clique em "Tentar novamente" roda novo fetch na mesma aba reservada.
  const retryHandler = () => {
    void (async () => {
      try {
        postTabState(channel, { type: 'reset' })
        const ok = await attempt()
        if (!ok) return
      } catch {
        postTabState(channel, { type: 'error', message: 'Falha inesperada ao tentar novamente.' })
      }
    })()
  }

  try {
    const errorDoc = tab.document
    const btnRetry = errorDoc.getElementById('btnRetry')
    if (btnRetry) {
      btnRetry.addEventListener('click', retryHandler)
    }
    wireDownloadButton(errorDoc, null, options?.filename || suggestFilenameFromUrl(url), async () =>
      fetchBackendFileBlob(url),
    )
  } catch {
    // Se não conseguir wire os botões, o fluxo principal ainda funciona.
  }

  return attempt()
}

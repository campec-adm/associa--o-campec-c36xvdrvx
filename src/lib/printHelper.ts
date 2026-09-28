/**
 * Helper utilitário para impressão em janela/iframe isolado dedicado.
 * Elimina completamente conflitos de CSS com modais, position: fixed,
 * overlays do Radix UI, problemas de zoom e truncamento no Chrome.
 */

export interface DedicatedPrintOptions {
  /** Título da página/janela de impressão (usado como nome padrão pelo navegador ao salvar em PDF) */
  title?: string
  /** Orientação da folha: 'portrait' (padrão) ou 'landscape' */
  orientation?: 'portrait' | 'landscape'
  /** Margens de impressão CSS (ex: '8mm 10mm' ou '10mm 12mm') */
  pageMargins?: string
  /** Estilos adicionais customizados injetados no <head> da janela de impressão */
  extraStyles?: string
  /** Se deve garantir 1 única página A4 (impede quebras e dimensiona proporções) */
  singlePageA4?: boolean
}

/**
 * Espera todas as imagens dentro de um elemento/documento carregarem (ou falharem)
 * antes de disparar a impressão, garantindo que o logo e fotos nunca saiam em branco.
 */
function waitForImages(targetDoc: Document): Promise<void> {
  const images = Array.from(targetDoc.images)
  if (images.length === 0) {
    return Promise.resolve()
  }

  const promises = images.map((img) => {
    if (img.complete && img.naturalHeight !== 0) {
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      const finish = () => {
        img.removeEventListener('load', finish)
        img.removeEventListener('error', finish)
        resolve()
      }
      img.addEventListener('load', finish)
      img.addEventListener('error', finish)
      // Fallback em caso de timeout na imagem
      setTimeout(finish, 2500)
    })
  })

  return Promise.all(promises).then(() => undefined)
}

/**
 * CSS padrão institucional e robusto para impressão A4 sem dependência de Tailwind externo.
 */
function getBasePrintStyles(options: DedicatedPrintOptions = {}): string {
  const orientation = options.orientation || 'portrait'
  const pageMargins = options.pageMargins || (options.singlePageA4 ? '6mm 10mm' : '8mm 10mm')

  return `
    @page {
      size: A4 ${orientation};
      margin: ${pageMargins};
    }

    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #0f172a;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: ${options.singlePageA4 ? '9.5pt' : '10pt'};
      line-height: 1.35;
      -webkit-font-smoothing: antialiased;
    }

    /* Utilitários comuns de alinhamento e layout */
    .print-container {
      width: 100%;
      max-width: 100%;
      margin: 0 auto;
    }

    ${
      options.singlePageA4
        ? `
    /* Regras estritas para Ficha Individual em 1 Página A4 */
    html, body {
      height: 100%;
      overflow: hidden !important;
    }
    .print-container {
      height: 100%;
      max-height: 275mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-inside: avoid !important;
      break-inside: avoid-page !important;
    }
    `
        : `
    .print-container {
      min-height: auto;
    }
    `
    }

    /* Cabeçalho Institucional */
    .inst-header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .inst-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .inst-logo {
      height: 48px;
      width: auto;
      max-width: 110px;
      object-fit: contain;
      display: block;
    }

    .inst-titles h1 {
      margin: 0;
      font-size: 13pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: -0.01em;
      color: #0f3a4d;
      line-height: 1.2;
    }

    .inst-titles p {
      margin: 2px 0 0 0;
      font-size: 7.5pt;
      color: #475569;
    }

    .inst-titles h2 {
      margin: 3px 0 0 0;
      font-size: 8.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #065f46;
    }

    .inst-meta {
      text-align: right;
      font-size: 8pt;
      color: #475569;
      line-height: 1.3;
      flex-shrink: 0;
    }

    .inst-meta strong {
      color: #0f172a;
    }

    /* Seções e Blocos */
    .print-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 8px;
      background: #fafafa;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .print-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      margin-bottom: 6px;
    }

    .print-card-title {
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #0f3a4d;
      margin: 0;
    }

    .badge-pill {
      font-size: 7.5pt;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 4px;
      display: inline-block;
      border: 1px solid #cbd5e1;
      background: #f1f5f9;
      color: #0f172a;
    }

    .badge-pill-success {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #065f46;
    }

    /* Grid de dados da ficha */
    .data-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      row-gap: 6px;
      column-gap: 12px;
      font-size: 8pt;
    }

    .data-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      row-gap: 6px;
      column-gap: 12px;
      font-size: 8pt;
    }

    .data-item {
      min-width: 0;
    }

    .data-label {
      font-size: 7pt;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: 1px;
      display: block;
      letter-spacing: 0.02em;
    }

    .data-value {
      font-size: 8.5pt;
      font-weight: 600;
      color: #0f172a;
      word-break: break-word;
    }

    .data-value.mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-weight: 700;
    }

    .col-span-2 {
      grid-column: span 2;
    }

    .col-span-3 {
      grid-column: span 3;
    }

    .col-span-4 {
      grid-column: span 4;
    }

    /* Bloco de Assinaturas */
    .signatures-block {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid #cbd5e1;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .signatures-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      text-align: center;
      margin-top: 14px;
    }

    .signature-line {
      border-top: 1px solid #334155;
      padding-top: 4px;
      width: 80%;
      margin: 0 auto;
      font-size: 8.5pt;
      font-weight: 700;
      color: #0f172a;
    }

    .signature-role {
      font-size: 7pt;
      color: #64748b;
      margin-top: 1px;
      text-transform: uppercase;
    }

    .doc-footer-note {
      text-align: center;
      font-size: 6.8pt;
      color: #94a3b8;
      margin-top: 10px;
    }

    /* Estilos de Tabelas Relatório Geral (Imprimir Todos) */
    table.report-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 8pt;
      margin-top: 6px;
    }

    table.report-table thead {
      display: table-header-group;
    }

    table.report-table tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    table.report-table th {
      background-color: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      text-align: left;
      padding: 5px 6px;
      border-bottom: 2px solid #0f172a;
      font-size: 7.5pt;
      white-space: nowrap;
    }

    table.report-table td {
      padding: 4.5px 6px;
      border-bottom: 1px solid #e2e8f0;
      color: #1e293b;
      vertical-align: middle;
    }

    table.report-table tr:nth-child(even) td {
      background-color: #f8fafc;
    }

    .text-center { text-align: center !important; }
    .text-right { text-align: right !important; }
    .whitespace-nowrap { white-space: nowrap !important; }
    .font-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .font-bold { font-weight: 700; }
    .font-semibold { font-weight: 600; }

    /* Utilitários de Quebra de Página */
    .page-break-avoid {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }

    .page-break-always {
      page-break-after: always !important;
      break-after: page !important;
    }

    ${options.extraStyles || ''}
  `
}

/**
 * Dispara impressão em janela dedicada isolada (com fallback elegante para iframe oculto
 * caso bloqueador de popups impeça a janela).
 */
export async function printDedicatedHtml(
  htmlContent: string,
  options: DedicatedPrintOptions = {},
): Promise<void> {
  const fullHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${options.title || 'Impressão'}</title>
  <style>
    ${getBasePrintStyles(options)}
  </style>
</head>
<body>
  ${htmlContent}
</body>
</html>`

  // Tenta abrir em nova janela dedicada
  let printWindow: Window | null = null
  try {
    printWindow = window.open(
      '',
      '_blank',
      'width=900,height=800,menubar=no,toolbar=no,location=no,status=no',
    )
  } catch {
    printWindow = null
  }

  if (printWindow && printWindow.document) {
    try {
      printWindow.document.open()
      printWindow.document.write(fullHtml)
      printWindow.document.close()

      await waitForImages(printWindow.document)

      // Aguarda reflow final
      await new Promise((r) => setTimeout(r, 100))

      printWindow.focus()
      printWindow.print()

      // Fecha a janela após disparo da impressão ou cancelamento
      // Em alguns navegadores, onafterprint garante o fechamento limpo
      printWindow.onafterprint = () => {
        try {
          printWindow?.close()
        } catch {
          // ignore
        }
      }

      return
    } catch (err) {
      console.warn('Erro na janela popup de impressão, fallback para iframe:', err)
      try {
        printWindow.close()
      } catch {
        // ignore
      }
    }
  }

  // Fallback seguro: Iframe oculto
  await printViaIframe(fullHtml)
}

/**
 * Fallback de impressão via iframe isolado no DOM.
 */
function printViaIframe(fullHtml: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.top = '-9999px'
    iframe.style.left = '-9999px'
    iframe.style.width = '210mm'
    iframe.style.height = '297mm'
    iframe.style.border = 'none'
    iframe.style.opacity = '0'
    iframe.style.pointerEvents = 'none'

    document.body.appendChild(iframe)

    const iframeDoc = iframe.contentWindow?.document || iframe.contentDocument
    if (!iframeDoc || !iframe.contentWindow) {
      document.body.removeChild(iframe)
      resolve()
      return
    }

    iframeDoc.open()
    iframeDoc.write(fullHtml)
    iframeDoc.close()

    waitForImages(iframeDoc).then(() => {
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus()
          iframe.contentWindow?.print()
        } catch (err) {
          console.error('Falha ao imprimir no iframe:', err)
        } finally {
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe)
            }
            resolve()
          }, 1000)
        }
      }, 150)
    })
  })
}

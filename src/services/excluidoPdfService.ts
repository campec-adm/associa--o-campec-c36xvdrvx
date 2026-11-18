import { Excluido, SolicitacaoExclusao } from '@/types/association'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { fetchBackendFileBlob, toPublicBackendUrl } from '@/lib/publicUrls'
import pb from '@/lib/pocketbase/client'

/**
 * Ficha de Pedido de Exclusão em PDF (padrão adhesionPdfService):
 * formulário institucional A4 gerado client-side (html2canvas + jsPDF) com os anexos
 * (assinatura / documento) EMBUTIDOS no próprio PDF — não arquivos separados.
 *
 * Arquivamento: coleção `excluidos` (campo file `ficha_pdf`) — a coleção `documents`
 * é ligada a members e não alcança excluídos. Idempotente: gerar 2× NÃO duplica —
 * o PDF é gravado por UPDATE no mesmo registro, com marcador [REGERADA v0.0.326]
 * na descrição arquivada.
 */

export const EXCLUIDO_FICHA_MARKER = '[REGERADA v0.0.326]'
const ATTACHMENT_RETRY_ATTEMPTS = 3
const ATTACHMENT_RETRY_DELAY_MS = 500

// ---------------------------------------------------------------------------
// Download autenticado dos anexos (padrão fetchAttachmentWithRetry das adesões)
// ---------------------------------------------------------------------------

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

/** Data-URL autenticada do anexo (assinatura | documento) do excluído; '' quando vazio/indisponível. */
async function fetchExcluidoAttachmentDataUrl(
  excluido: Excluido,
  field: 'assinatura' | 'documento',
): Promise<string> {
  const filename = excluido[field]
  if (!filename) return ''
  for (let attempt = 1; attempt <= ATTACHMENT_RETRY_ATTEMPTS; attempt++) {
    try {
      const url = getExcluidoAnexoUrl(excluido, field)
      if (!url) return ''
      const blob = await fetchBackendFileBlob(url)
      if (blob.size <= 0) throw new Error('Arquivo vazio retornado pelo backend')
      const dataUrl = await blobToDataUrl(blob)
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        throw new Error('Conteúdo baixado não é um arquivo válido')
      }
      return dataUrl
    } catch (err) {
      console.warn(
        `[excluidoPdfService] Tentativa ${attempt}/${ATTACHMENT_RETRY_ATTEMPTS} falhou para ${field}:`,
        err,
      )
      if (attempt < ATTACHMENT_RETRY_ATTEMPTS) await sleep(ATTACHMENT_RETRY_DELAY_MS * attempt)
    }
  }
  console.error(`[excluidoPdfService] Anexo ${field} (${filename}) não carregou.`)
  return ''
}

/** URL autenticada do anexo arquivado na ficha do excluído (mesma regra de getExcluidoFileUrl). */
export function getExcluidoAnexoUrl(excluido: Excluido, field: 'assinatura' | 'documento'): string {
  const filename = excluido[field]
  if (!filename) return ''
  return toPublicBackendUrl(
    pb.files.getURL(excluido as unknown as Record<string, unknown>, filename),
  )
}

// ---------------------------------------------------------------------------
// Formulário institucional A4 (HTML -> html2canvas)
// ---------------------------------------------------------------------------

function escapeHtml(s?: string | null): string {
  if (!s) return '—'
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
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

function fmtData(valor?: string | null): string {
  const d = parsePbDate(valor)
  if (!d) return valor ? String(valor) : '—'
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export interface ExcluidoFichaDados {
  excluido: Excluido
  solicitacao?: SolicitacaoExclusao | null
  /** Status exibido no formulário (ex.: 'Efetivada pela retaguarda' p/ exclusões sem pedido) */
  statusTexto: string
  motivo: string
  solicitadoEm: string
  efetivadoEm: string
  operador: string
  observacao: string
  protocolo: string
}

export interface ExcluidoDataUrls {
  assinaturaDataUrl?: string
  documentoDataUrl?: string
}

function blocoCampo(label: string, valor: string, mono = false): string {
  return `
    <div>
      <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">${escapeHtml(label)}:</span>
      <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;${mono ? ' font-family: monospace;' : ''}">${escapeHtml(valor)}</span>
    </div>
  `
}

/** HTML institucional A4 da Ficha de Pedido de Exclusão (largura fixa 794px). */
export function getExcluidoFichaHtml(
  dados: ExcluidoFichaDados,
  dataUrls?: ExcluidoDataUrls,
): string {
  const { excluido: exc, solicitacao: sol } = dados
  const enderecoParts: string[] = []
  if (exc.endereco) {
    enderecoParts.push(exc.numero ? `${exc.endereco}, ${exc.numero}` : exc.endereco)
    if (exc.compl) enderecoParts.push(exc.compl)
    if (exc.bairro) enderecoParts.push(exc.bairro)
  }
  const cidadeUf = [exc.cidade, exc.estado].filter(Boolean).join('/')
  if (cidadeUf) enderecoParts.push(cidadeUf)
  if (exc.cep) enderecoParts.push(`CEP ${exc.cep}`)
  const endereco = enderecoParts.length > 0 ? enderecoParts.join(', ') : 'Não informado'

  const assinaturaSrc = dataUrls?.assinaturaDataUrl || ''
  const documentoSrc = dataUrls?.documentoDataUrl || ''

  const campoLinha = (label: string, valor: string) => `
    <div style="display: flex; gap: 6px; font-size: 8pt; padding: 3px 0;">
      <span style="font-size: 7.2pt; text-transform: uppercase; color: #64748b; min-width: 118px;">${escapeHtml(label)}</span>
      <span style="font-weight: 600; color: #0f172a;">${escapeHtml(valor)}</span>
    </div>
  `

  return `
    <div style="width: 794px; min-height: 1120px; box-sizing: border-box; padding: 24px 28px; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background-color: #ffffff; line-height: 1.35;">
      <!-- Cabeçalho Institucional -->
      <div style="border-bottom: 2px solid #0f3a4d; padding-bottom: 8px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 16px;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <img src="/logo-campec.png" alt="Logo CAMPEC" style="height: 48px; width: auto; max-width: 110px; object-fit: contain;" />
          <div>
            <h1 style="margin: 0; font-size: 13pt; font-weight: 800; text-transform: uppercase; color: #0f3a4d; line-height: 1.2;">CAMPEC &bull; Associação dos Policiais Militares</h1>
            <p style="margin: 2px 0 0 0; font-size: 7.5pt; color: #475569;">Sistema Integrado de Gestão &bull; Ficha Oficial de Cadastro</p>
            <h2 style="margin: 3px 0 0 0; font-size: 9pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #9f1239;">FICHA DE PEDIDO DE EXCLUSÃO</h2>
          </div>
        </div>
        <div style="text-align: right; font-size: 8pt; color: #475569; line-height: 1.3;">
          <div>Protocolo: <strong style="font-family: monospace; color: #0f172a;">${escapeHtml(dados.protocolo)}</strong></div>
          <div>Status: <strong style="color: #0f172a;">${escapeHtml(dados.statusTexto)}</strong></div>
          <div>Exclusão: <strong style="color: #0f172a;">${escapeHtml(fmtData(dados.efetivadoEm))}</strong></div>
        </div>
      </div>

      <!-- Bloco 1: Dados do Associado -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">1. Dados do Associado</h3>
          <span style="font-size: 7.5pt; font-weight: 600; padding: 2px 6px; border-radius: 4px; border: 1px solid #a7f3d0; background: #ecfdf5; color: #065f46;">${escapeHtml(
            getCategoriaLabel(Number(exc.categoria), true),
          )}</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); row-gap: 6px; column-gap: 12px; font-size: 8pt;">
          ${blocoCampo('Nome Completo', exc.nome || '—')}
          ${blocoCampo('CPF', exc.cpf ? formatCpf(exc.cpf) : '—', true)}
          ${blocoCampo('Controle', exc.controle ? String(exc.controle) : '—', true)}
          ${blocoCampo('Telefone', exc.telefone || '—', true)}
          ${blocoCampo('E-mail', exc.email || '—')}
          ${blocoCampo(
            'Data de Nascimento',
            (() => {
              const dNasc = parsePbDate(exc.dtanasc)
              return dNasc
                ? dNasc.toLocaleDateString('pt-BR')
                : exc.dtanasc
                  ? String(exc.dtanasc)
                  : '—'
            })(),
          )}
          <div style="grid-column: span 3;">
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Endereço Residencial:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(endereco)}</span>
          </div>
        </div>
      </div>

      <!-- Bloco 2: Dados da Exclusão -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">2. Dados da Exclusão</h3>
          <span style="font-size: 7.5pt; font-weight: 600; padding: 2px 6px; border-radius: 4px; border: 1px solid #fecaca; background: #fef2f2; color: #9f1239;">${escapeHtml(dados.statusTexto)}</span>
        </div>
        ${campoLinha('Motivo', dados.motivo || '—')}
        ${campoLinha('Data da Solicitação', fmtData(dados.solicitadoEm))}
        ${campoLinha('Efetivação / Atendimento', fmtData(dados.efetivadoEm))}
        ${campoLinha('Responsável pela Exclusão', dados.operador || '—')}
        ${sol?.revisado_por ? campoLinha(`Revisão`, `${sol.revisado_por}${sol.data_revisao ? ` — ${fmtData(sol.data_revisao)}` : ''}`) : ''}
        ${sol?.aprovacao1_por ? campoLinha(`1ª Aprovação`, `${sol.aprovacao1_por}${sol.aprovacao1_data ? ` — ${fmtData(sol.aprovacao1_data)}` : ''}`) : ''}
        ${sol?.aprovacao2_por ? campoLinha(`2ª Aprovação`, `${sol.aprovacao2_por}${sol.aprovacao2_data ? ` — ${fmtData(sol.aprovacao2_data)}` : ''}`) : ''}
        ${!sol?.revisado_por && !sol?.aprovacao1_por && !sol?.aprovacao2_por ? campoLinha('Revisão / Aprovações', dados.statusTexto === 'Efetivada pela retaguarda' ? 'Exclusão efetivada diretamente pela retaguarda (sem revisão/aprovações registradas)' : 'Não registradas') : ''}
        ${dados.observacao ? campoLinha('Observação', dados.observacao) : ''}
        ${exc.verificacoes_exclusao ? campoLinha('Pendências na Verificação', exc.verificacoes_exclusao) : ''}
      </div>

      <!-- Bloco 3: Documentos Apresentados -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">3. Documentos Apresentados</h3>
          <span style="font-size: 7pt; color: #065f46; font-weight: 600;">Anexos embutidos na ficha</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; text-align: center;">
          <div style="background: #ffffff; border: 1px ${assinaturaSrc ? 'solid #e2e8f0' : 'dashed #cbd5e1'}; border-radius: 4px; padding: 6px;">
            <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Assinatura Virtual</div>
            ${
              assinaturaSrc
                ? `<img src="${assinaturaSrc}" alt="Assinatura Virtual" style="max-height: 90px; max-width: 100%; object-fit: contain; display: inline-block;" />`
                : `<div style="border: 1px dashed #cbd5e1; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 600; color: #94a3b8;">Não anexado</div>`
            }
            <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Assinatura registrada no pedido de exclusão</div>
          </div>
          <div style="background: #ffffff; border: 1px ${documentoSrc ? 'solid #e2e8f0' : 'dashed #cbd5e1'}; border-radius: 4px; padding: 6px;">
            <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Documento Oficial</div>
            ${
              documentoSrc
                ? `<img src="${documentoSrc}" alt="Documento Oficial" style="max-height: 200px; max-width: 100%; object-fit: contain; border-radius: 3px; display: inline-block;" />`
                : `<div style="border: 1px dashed #cbd5e1; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 600; color: #94a3b8;">Não anexado</div>`
            }
            <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Documento de identificação apresentado</div>
          </div>
        </div>
      </div>

      <!-- Bloco 4: Assinaturas / Aprovação -->
      <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid #cbd5e1;">
        <div style="font-size: 7.5pt; color: #334155; margin-bottom: 14px;">
          <div>✓ Associado ciente de que a exclusão implica o desligamento da associação e de todos os benefícios vinculados.</div>
          <div>✓ Pendências financeiras/jurídicas verificadas previamente — nenhuma pendência bloqueia a exclusão (decisão da Diretoria).</div>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px; text-align: center; margin-top: 14px;">
          <div>
            <div style="border-top: 1px solid #334155; padding-top: 4px; width: 85%; margin: 0 auto; font-size: 8.5pt; font-weight: 700; color: #0f172a;">
              ${escapeHtml(exc.nome || '—')}
            </div>
            <div style="font-size: 7pt; color: #64748b; margin-top: 1px; text-transform: uppercase;">Associado Excluído</div>
          </div>
          <div>
            <div style="border-top: 1px solid #334155; padding-top: 4px; width: 85%; margin: 0 auto; font-size: 8.5pt; font-weight: 700; color: #0f172a;">
              ${escapeHtml(dados.operador || 'CAMPEC')}
            </div>
            <div style="font-size: 7pt; color: #64748b; margin-top: 1px; text-transform: uppercase;">Responsável pela Exclusão (CAMPEC)</div>
          </div>
        </div>

        <div style="text-align: center; font-size: 7pt; color: #94a3b8; margin-top: 14px;">
          Documento oficial gerado e arquivado eletronicamente &bull; Protocolo: <strong>${escapeHtml(dados.protocolo)}</strong> &bull; Exclusão: <strong>${escapeHtml(fmtData(dados.efetivadoEm))}</strong>
        </div>
      </div>
    </div>
  `
}

// ---------------------------------------------------------------------------
// Geração do PDF (html2canvas + jsPDF, padrão adhesionPdfService)
// ---------------------------------------------------------------------------

/** Monta os dados consolidados da ficha a partir do excluído (+ pedido quando houver). */
export function buildExcluidoFichaDados(
  excluido: Excluido,
  solicitacao: SolicitacaoExclusao | null,
): ExcluidoFichaDados {
  const temPedido = !!solicitacao
  const statusTexto = temPedido ? 'Efetivada / Atendida' : 'Efetivada pela retaguarda'
  const motivo = (solicitacao?.motivo || excluido.motivo || '').trim() || 'SOLICITOU CANCELAMENTO'
  const solicitadoEm =
    solicitacao?.solicitado_em || solicitacao?.created || excluido.data_exclusao || ''
  const efetivadoEm = solicitacao?.atendido_em || excluido.data_exclusao || excluido.created || ''
  const operador =
    solicitacao?.atendido_por || excluido.operador || excluido.usuario_alteracao || ''
  const observacao = temPedido
    ? solicitacao?.observacoes || ''
    : `Motivo informado na efetivação pela retaguarda: ${
        (excluido.motivo || '').trim() || 'SOLICITOU CANCELAMENTO'
      }`
  const protocolo = solicitacao?.id || excluido.id

  return {
    excluido,
    solicitacao,
    statusTexto,
    motivo,
    solicitadoEm,
    efetivadoEm,
    operador,
    observacao,
    protocolo,
  }
}

/**
 * Gera o PDF da Ficha de Pedido de Exclusão (com anexos baixados autenticamente e
 * embutidos). Fallback vetorial com jsPDF puro quando o html2canvas falhar.
 */
export async function generateExcluidoFichaPdfBlob(
  excluido: Excluido,
  solicitacao: SolicitacaoExclusao | null,
): Promise<Blob> {
  const dados = buildExcluidoFichaDados(excluido, solicitacao)
  const [assinaturaDataUrl, documentoDataUrl] = await Promise.all([
    fetchExcluidoAttachmentDataUrl(excluido, 'assinatura'),
    fetchExcluidoAttachmentDataUrl(excluido, 'documento'),
  ])
  const dataUrls: ExcluidoDataUrls = { assinaturaDataUrl, documentoDataUrl }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const html2canvas = (await import('html2canvas')).default
      const { jsPDF } = await import('jspdf')

      const html = getExcluidoFichaHtml(dados, dataUrls)
      const container = document.createElement('div')
      container.style.position = 'fixed'
      container.style.left = '-9999px'
      container.style.top = '0'
      container.style.width = '794px'
      container.style.backgroundColor = '#ffffff'
      container.style.zIndex = '-9999'
      container.style.opacity = '1'
      container.innerHTML = html
      document.body.appendChild(container)

      try {
        const images = Array.from(container.querySelectorAll('img'))
        await Promise.all(
          images.map((img) => {
            if (img.complete) return Promise.resolve()
            return new Promise<void>((resolve) => {
              img.onload = () => resolve()
              img.onerror = () => resolve()
            })
          }),
        )

        await new Promise((r) => setTimeout(r, 80))

        const canvas = await html2canvas(container, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          windowWidth: 794,
        })

        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: 'a4',
          compress: true,
        })
        const pdfWidth = pdf.internal.pageSize.getWidth()
        const pdfHeight = pdf.internal.pageSize.getHeight()
        const imgData = canvas.toDataURL('image/jpeg', 0.95)
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST')
        return pdf.output('blob')
      } finally {
        if (document.body.contains(container)) {
          document.body.removeChild(container)
        }
      }
    } catch (browserCanvasErr) {
      console.warn('[excluidoPdfService] Fallback para jsPDF puro:', browserCanvasErr)
    }
  }

  // Fallback vetorial
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  doc.setFillColor(15, 58, 77)
  doc.rect(0, 0, 210, 22, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(14)
  doc.text('CAMPEC - ASSOCIAÇÃO DOS POLICIAIS MILITARES', 14, 11)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text('SISTEMA INTEGRADO DE GESTÃO • FICHA DE PEDIDO DE EXCLUSÃO', 14, 17)
  doc.setTextColor(30, 41, 59)
  let y = 32
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('1. DADOS DO ASSOCIADO', 14, y)
  y += 6
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nome: ${dados.excluido.nome}`, 14, y)
  y += 5
  doc.text(
    `CPF: ${dados.excluido.cpf ? formatCpf(dados.excluido.cpf) : '—'}  |  Controle: ${dados.excluido.controle || '—'}`,
    14,
    y,
  )
  y += 5
  doc.text(`Categoria: ${getCategoriaLabel(Number(dados.excluido.categoria), true)}`, 14, y)
  y += 5
  doc.text(
    `Telefone: ${dados.excluido.telefone || '—'}  |  E-mail: ${dados.excluido.email || '—'}`,
    14,
    y,
  )
  y += 10
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('2. DADOS DA EXCLUSÃO', 14, y)
  y += 6
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(`Status: ${dados.statusTexto}`, 14, y)
  y += 5
  doc.text(`Motivo: ${dados.motivo}`, 14, y)
  y += 5
  doc.text(`Data da Solicitação: ${fmtData(dados.solicitadoEm)}`, 14, y)
  y += 5
  doc.text(`Efetivação: ${fmtData(dados.efetivadoEm)}`, 14, y)
  y += 5
  doc.text(`Responsável: ${dados.operador || '—'}`, 14, y)
  y += 5
  if (dados.solicitacao?.revisado_por) {
    doc.text(`Revisão: ${dados.solicitacao.revisado_por}`, 14, y)
    y += 5
  }
  if (dados.solicitacao?.aprovacao1_por) {
    doc.text(`1ª Aprovação: ${dados.solicitacao.aprovacao1_por}`, 14, y)
    y += 5
  }
  if (dados.solicitacao?.aprovacao2_por) {
    doc.text(`2ª Aprovação: ${dados.solicitacao.aprovacao2_por}`, 14, y)
    y += 5
  }
  if (dados.observacao) {
    doc.text(`Observação: ${dados.observacao}`, 14, y)
    y += 5
  }
  y += 5
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('3. DOCUMENTOS APRESENTADOS', 14, y)
  y += 6
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(
    `Assinatura Virtual: ${dataUrls.assinaturaDataUrl ? 'embutida no PDF gerado (html2canvas)' : 'Não anexado'}`,
    14,
    y,
  )
  y += 5
  doc.text(
    `Documento Oficial: ${dataUrls.documentoDataUrl ? 'embutido no PDF gerado (html2canvas)' : 'Não anexado'}`,
    14,
    y,
  )
  y += 10
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('4. ASSINATURAS', 14, y)
  y += 8
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.line(14, y + 12, 90, y + 12)
  doc.text(dados.excluido.nome || '—', 14, y + 16)
  doc.setFontSize(7.5)
  doc.text('ASSOCIADO EXCLUÍDO', 14, y + 20)
  doc.setFontSize(9)
  doc.line(120, y + 12, 196, y + 12)
  doc.text(dados.operador || '—', 120, y + 16)
  doc.setFontSize(7.5)
  doc.text('RESPONSÁVEL PELA EXCLUSÃO (CAMPEC)', 120, y + 20)
  y += 28
  doc.setFontSize(7)
  doc.setTextColor(148, 163, 184)
  doc.text(`Documento oficial gerado eletronicamente • Protocolo: ${dados.protocolo}`, 14, y)
  return doc.output('blob')
}

/** Nome de arquivo do PDF arquivado. */
export function getExcluidoFichaFileName(excluido: Excluido): string {
  const cleanCpf = normalizeCpf(excluido.cpf) || excluido.id
  return `ficha_exclusao_${excluido.controle || 'sem_controle'}_${cleanCpf}.pdf`
}

// ---------------------------------------------------------------------------
// Arquivamento idempotente no campo `ficha_pdf` da própria ficha do excluído
// ---------------------------------------------------------------------------

export interface ExcluidoFichaArquivoResult {
  ok: boolean
  fichaPdfId?: string
  created?: boolean
  message: string
}

/**
 * Gera o PDF da ficha e ARQUIVA (update idempotente) no campo file `ficha_pdf`
 * da própria ficha do excluído — gerar 2× NÃO duplica: o mesmo registro é
 * atualizado, com marcador [REGERADA v0.0.326] na descrição arquivada.
 */
export async function archiveExcluidoFichaPdf(
  excluido: Excluido,
  solicitacao: SolicitacaoExclusao | null,
  excluidoId?: string,
): Promise<ExcluidoFichaArquivoResult> {
  const targetId = excluidoId || excluido.id
  if (!targetId) {
    return { ok: false, message: 'ID do excluído não informado.' }
  }

  const pdfBlob = await generateExcluidoFichaPdfBlob(excluido, solicitacao)
  const pdfFile = new File([pdfBlob], getExcluidoFichaFileName(excluido), {
    type: 'application/pdf',
  })

  const dados = buildExcluidoFichaDados(excluido, solicitacao)
  // Datas do PocketBase vêm com espaço ('2026-11-18 00:00:00.000Z') — split('T')
  // produzia "Invalid Date" na descrição arquivada. Usar parsePbDate.
  const dEfet = parsePbDate(dados.efetivadoEm) || new Date()
  const descricaoBase = `Ficha de Pedido de Exclusão — ${dados.statusTexto} em ${dEfet.toLocaleDateString(
    'pt-BR',
  )} (Protocolo: ${dados.protocolo})`

  const formData = new FormData()
  formData.append('ficha_pdf', pdfFile)
  formData.append('ficha_pdf_descricao', `${descricaoBase} ${EXCLUIDO_FICHA_MARKER}`.trim())
  formData.append('ficha_pdf_gerada_em', new Date().toISOString())
  formData.append('ficha_pdf_gerada', 'true')

  try {
    const updated = await pb.collection('excluidos').update<Excluido>(targetId, formData)
    return {
      ok: true,
      fichaPdfId: updated.id,
      created: false,
      message: 'Ficha em PDF gerada e arquivada na ficha do excluído (idempotente).',
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, message: `Falha ao arquivar ficha em PDF: ${msg}` }
  }
}

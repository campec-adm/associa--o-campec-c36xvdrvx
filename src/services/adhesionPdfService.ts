import {
  AdhesionRequest,
  AdhesionDependentItem,
  AssociationDocument,
  Member,
} from '@/types/association'
import { formatCpf, normalizeCpf, normalizeNameComparable } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { getGrauParentescoLabel, getSituacaoLabel } from '@/lib/constants/dependents'
import { getAdhesionFileUrl } from '@/services/adhesions'
import { fetchBackendFileBlob } from '@/lib/publicUrls'
import pb from '@/lib/pocketbase/client'

/**
 * Converte um Blob para data-URL (base64)
 */
async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * Baixa um anexo do pedido autenticadamente via fetchBackendFileBlob
 * e converte para data-URL base64. Devolve string vazia em caso de falha ou ausência.
 */
export const ADHESION_PDF_RETRY_ATTEMPTS = 3
const ATTACHMENT_RETRY_DELAY_MS = 500

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface AdhesionAttachmentFetch {
  dataUrl: string
  /** true quando o arquivo EXISTE no pedido mas o download falhou mesmo após retentativas */
  failed: boolean
}

/**
 * Baixa um anexo do pedido autenticadamente (fetchBackendFileBlob) COM RETENTATIVAS:
 * na aprovação o PDF é montado no mesmo segundo em que os arquivos (assinatura,
 * documento, selfie) são anexados ao registro, e o download pode falhar nesse intervalo.
 * Devolve { dataUrl, failed } — failed=true somente quando o arquivo existia e o
 * download falhou; ausência de anexo (filename vazio) não é falha.
 */
async function fetchAttachmentWithRetry(
  request: AdhesionRequest,
  filename?: string,
): Promise<AdhesionAttachmentFetch> {
  if (!filename) return { dataUrl: '', failed: false }
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= ADHESION_PDF_RETRY_ATTEMPTS; attempt++) {
    try {
      const fileUrl = getAdhesionFileUrl(request, filename)
      if (!fileUrl) return { dataUrl: '', failed: false }
      const blob = await fetchBackendFileBlob(fileUrl)
      if (blob.size <= 0) throw new Error('Arquivo vazio retornado pelo backend')
      const dataUrl = await blobToDataUrl(blob)
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        throw new Error('Conteúdo baixado não é um arquivo válido')
      }
      return { dataUrl, failed: false }
    } catch (err) {
      lastErr = err
      console.warn(
        `[adhesionPdfService] Tentativa ${attempt}/${ADHESION_PDF_RETRY_ATTEMPTS} falhou para ${filename}:`,
        err,
      )
      if (attempt < ADHESION_PDF_RETRY_ATTEMPTS) await sleep(ATTACHMENT_RETRY_DELAY_MS * attempt)
    }
  }
  console.error(
    `[adhesionPdfService] Anexo ${filename} não carregou após ${ADHESION_PDF_RETRY_ATTEMPTS} tentativas.`,
    lastErr,
  )
  return { dataUrl: '', failed: true }
}

export async function fetchAdhesionAttachmentDataUrl(
  request: AdhesionRequest,
  filename?: string,
): Promise<string> {
  return (await fetchAttachmentWithRetry(request, filename)).dataUrl
}

export interface AdhesionDataUrls {
  assinaturaDataUrl?: string
  documentoFotoDataUrl?: string
  selfieDocumentoDataUrl?: string
  /** Avisos visíveis: o arquivo existe no pedido mas não pôde ser baixado para embutir */
  assinaturaIndisponivel?: boolean
  documentoFotoIndisponivel?: boolean
  selfieDocumentoIndisponivel?: boolean
}

/**
 * Escapa strings para inserção segura em HTML
 */
function escapeHtml(s?: string | null): string {
  if (!s) return '—'
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Gera o HTML institucional da Ficha de Adesão ou Recadastramento para renderização em A4
 */
export function getAdhesionFormHtml(request: AdhesionRequest, dataUrls?: AdhesionDataUrls): string {
  const isAdesao = request.modo === 'adesao'
  const tipoTitulo = isAdesao ? 'FICHA DE ADESÃO' : 'FICHA DE ATUALIZAÇÃO CADASTRAL'
  const modoBadge = isAdesao ? 'NOVA ADESÃO' : 'ATUALIZAÇÃO CADASTRAL'

  const dataDecisaoStr = request.data_decisao
    ? new Date(request.data_decisao).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })

  // Endereço completo: logradouro, número, complemento, bairro, cidade/UF e CEP,
  // omitindo com elegância os campos vazios (sem vírgulas/pontuação sobrando).
  const enderecoParts: string[] = []
  if (request.endereco) {
    enderecoParts.push(request.numero ? `${request.endereco}, ${request.numero}` : request.endereco)
    if (request.compl) enderecoParts.push(request.compl)
    if (request.bairro) enderecoParts.push(request.bairro)
  }
  const cidadeUf = [request.cidade, request.estado].filter(Boolean).join('/')
  if (cidadeUf) enderecoParts.push(cidadeUf)
  if (request.cep) enderecoParts.push(`CEP ${request.cep}`)
  const endereco = enderecoParts.length > 0 ? enderecoParts.join(', ') : 'Não informado'

  const rawDependentes: AdhesionDependentItem[] = request.dependentes_json || []

  // Deduplicação defensiva na geração da ficha impressa / HTML
  const seenCpf = new Set<string>()
  const seenName = new Set<string>()
  const dependentes: AdhesionDependentItem[] = []
  for (const dep of rawDependentes) {
    if (!dep.nome || !dep.nome.trim()) continue
    const cleanDepCpf = dep.cpf_dep ? normalizeCpf(dep.cpf_dep) : ''
    const nameComp = normalizeNameComparable(dep.nome)
    if (cleanDepCpf && cleanDepCpf.length === 11) {
      if (seenCpf.has(cleanDepCpf)) continue
      seenCpf.add(cleanDepCpf)
    } else if (nameComp) {
      if (seenName.has(nameComp)) continue
      seenName.add(nameComp)
    }
    dependentes.push(dep)
  }

  const dependentesRows =
    dependentes.length === 0
      ? '<p style="font-size: 8pt; color: #64748b; font-style: italic; margin: 4px 0;">Nenhum dependente cadastrado.</p>'
      : dependentes
          .map(
            (dep) => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 8px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; margin-bottom: 4px; font-size: 7.8pt;">
          <div>
            <strong style="color: #0f172a;">${escapeHtml(dep.nome)}</strong>
            ${dep.cpf_dep ? `<span style="color: #64748b; font-family: monospace; margin-left: 8px;">CPF: ${escapeHtml(formatCpf(dep.cpf_dep))}</span>` : ''}
            ${
              dep.dtanasc || dep.data_nascimento
                ? `<span style="color: #64748b; margin-left: 8px;">Nasc: ${escapeHtml(
                    new Date(dep.dtanasc || dep.data_nascimento || '').toLocaleDateString('pt-BR'),
                  )}</span>`
                : ''
            }
          </div>
          <div style="display: flex; gap: 4px;">
            <span style="font-size: 7pt; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: #f1f5f9; border: 1px solid #cbd5e1; color: #0f172a;">Grau: ${escapeHtml(
              getGrauParentescoLabel(dep.grau_parentesco),
            )}</span>
            <span style="font-size: 7pt; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46;">${escapeHtml(
              getSituacaoLabel(dep.situacao),
            )}</span>
          </div>
        </div>
      `,
          )
          .join('')

  // Assinatura: data-URL autenticada preferencial, fallback para URL pública
  const assinaturaSrc =
    dataUrls?.assinaturaDataUrl ||
    (request.assinatura_arquivo ? getAdhesionFileUrl(request, request.assinatura_arquivo) : '')

  const documentoFotoSrc =
    dataUrls?.documentoFotoDataUrl ||
    (request.documento_foto ? getAdhesionFileUrl(request, request.documento_foto) : '')

  const selfieDocumentoSrc =
    dataUrls?.selfieDocumentoDataUrl ||
    (request.selfie_documento ? getAdhesionFileUrl(request, request.selfie_documento) : '')

  // Avisos VISÍVEIS no PDF: o arquivo existe no pedido mas não pôde ser baixado para
  // embutir (em vez de sair em silêncio em branco). Regenere a ficha para tentar de novo.
  const assinaturaIndisponivel = !!dataUrls?.assinaturaIndisponivel
  const documentoFotoIndisponivel = !!dataUrls?.documentoFotoIndisponivel
  const selfieDocumentoIndisponivel = !!dataUrls?.selfieDocumentoIndisponivel
  const avisoIndisponivel = 'Arquivo não disponível — regenere a ficha'

  // O bloco "Documentos Apresentados" é sempre exibido na ficha impressa:
  // quando não há imagem anexada (ou o download falha), imprime "Não anexado"
  // no lugar da imagem, em vez de omitir a seção.
  const hasDocImages = true

  return `
    <div style="width: 794px; min-height: 1120px; box-sizing: border-box; padding: 24px 28px; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background-color: #ffffff; line-height: 1.35;">
      <!-- Cabeçalho Institucional -->
      <div style="border-bottom: 2px solid #0f3a4d; padding-bottom: 8px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 16px;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <img src="/logo-campec.png" alt="Logo CAMPEC" style="height: 48px; width: auto; max-width: 110px; object-fit: contain;" />
          <div>
            <h1 style="margin: 0; font-size: 13pt; font-weight: 800; text-transform: uppercase; color: #0f3a4d; line-height: 1.2;">CAMPEC &bull; Associação dos Policiais Militares</h1>
            <p style="margin: 2px 0 0 0; font-size: 7.5pt; color: #475569;">Sistema Integrado de Gestão &bull; Ficha Oficial de Cadastro</p>
            <h2 style="margin: 3px 0 0 0; font-size: 9pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #065f46;">${tipoTitulo}</h2>
          </div>
        </div>

        <div style="text-align: right; font-size: 8pt; color: #475569; line-height: 1.3;">
          <div>Protocolo: <strong style="font-family: monospace; color: #0f172a;">${escapeHtml(request.id)}</strong></div>
          <div>Modalidade: <strong style="color: #0f172a;">${modoBadge}</strong></div>
          <div>Status: <strong style="color: #065f46;">APROVADA</strong></div>
          <div>Aprovação: <strong style="color: #0f172a;">${escapeHtml(dataDecisaoStr)}</strong></div>
        </div>
      </div>

      <!-- Bloco 1: Dados Pessoais do Titular -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">1. Dados Pessoais do Titular</h3>
          <span style="font-size: 7.5pt; font-weight: 600; padding: 2px 6px; border-radius: 4px; border: 1px solid #a7f3d0; background: #ecfdf5; color: #065f46;">${escapeHtml(
            getCategoriaLabel(request.categoria, true),
          )}</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); row-gap: 6px; column-gap: 12px; font-size: 8pt;">
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Nome Completo:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(request.nome)}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">CPF:</span>
            <span style="font-size: 8.5pt; font-weight: 700; color: #0f172a; font-family: monospace;">${escapeHtml(formatCpf(request.cpf))}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Data de Nascimento:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(
              request.dtanasc ? new Date(request.dtanasc).toLocaleDateString('pt-BR') : '—',
            )}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Telefone / WhatsApp:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(request.telefone || '—')}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">E-mail:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(request.email || '—')}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Direito ao Seguro:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: ${
              request.direito_seguro === 'N' ? '#be123c' : '#065f46'
            };">${request.direito_seguro === 'N' ? 'Não (Sem direito)' : 'Sim (Habilitado)'}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Forma de Pagamento:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(
              getFormaDescontoLabel(request.formadesconto, true),
            )}</span>
          </div>
          ${
            request.formadesconto === 2
              ? `
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Banco / Agência:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(request.banco || '—')} / ${escapeHtml(request.agencia || '—')}${request.dgagen ? `-${escapeHtml(request.dgagen)}` : ''}</span>
          </div>
          <div>
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Conta Corrente:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(request.conta || '—')}${request.dgconta ? `-${escapeHtml(request.dgconta)}` : ''}</span>
          </div>
          `
              : ''
          }
          <div style="grid-column: span 3;">
            <span style="font-size: 7pt; text-transform: uppercase; color: #64748b; margin-bottom: 1px; display: block;">Endereço Residencial:</span>
            <span style="font-size: 8.5pt; font-weight: 600; color: #0f172a;">${escapeHtml(endereco)}</span>
          </div>
        </div>
      </div>

      <!-- Bloco 2: Dependentes e Beneficiários -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">2. Dependentes e Beneficiários (${dependentes.length})</h3>
        </div>
        ${dependentesRows}
      </div>

      <!-- Bloco 3: Declarações e Assinatura -->
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">3. Declarações e Assinatura Virtual</h3>
        </div>
        <div style="font-size: 7.5pt; color: #334155; margin-bottom: 8px;">
          ${isAdesao ? '<div>✓ Ciente da regra de seguro para maiores de 70 anos.</div>' : ''}
          <div>✓ Declara ter conhecimento do Estatuto Social e Regimento Interno, acatando todos os termos.</div>
        </div>
        ${
          assinaturaIndisponivel
            ? `
          <div style="text-align: center; margin-top: 6px;">
            <div style="display: inline-block; border: 1.5px dashed #dc2626; background: #fef2f2; color: #b91c1c; font-size: 8pt; font-weight: 700; padding: 14px 18px; border-radius: 4px;">
              ${escapeHtml(avisoIndisponivel)}
            </div>
            <div style="border-top: 1px solid #64748b; width: 220px; margin: 8px auto 0; font-size: 7.5pt; font-weight: bold; color: #0f172a;">
              ${escapeHtml(request.nome)}
            </div>
          </div>
        `
            : assinaturaSrc
              ? `
          <div style="text-align: center; margin-top: 6px;">
            <img src="${assinaturaSrc}" alt="Assinatura Virtual" style="max-height: 48px; max-width: 180px; object-fit: contain; display: inline-block;" />
            <div style="border-top: 1px solid #64748b; width: 220px; margin: 2px auto 0; font-size: 7.5pt; font-weight: bold; color: #0f172a;">
              ${escapeHtml(request.nome)}
            </div>
            <div style="font-size: 6.8pt; color: #64748b;">Assinatura Virtual Registrada no Formulário</div>
          </div>
        `
              : `
          <div style="text-align: center; margin-top: 6px;">
            <div style="border-top: 1px solid #64748b; width: 220px; margin: 20px auto 0; font-size: 7.5pt; font-weight: bold; color: #0f172a;">
              ${escapeHtml(request.nome)}
            </div>
            <div style="font-size: 6.8pt; color: #64748b;">Assinatura Virtual Registrada no Formulário</div>
          </div>
        `
        }
      </div>

      <!-- Bloco: Documentos Apresentados (Foto do Documento e Selfie) -->
      ${
        hasDocImages
          ? `
      <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; background: #fafafa;">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">
          <h3 style="font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f3a4d; margin: 0;">Documentos Apresentados</h3>
          <span style="font-size: 7pt; color: #065f46; font-weight: 600;">Validação Biométrica e Cadastral</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; text-align: center;">
          ${
            documentoFotoIndisponivel
              ? `
            <div style="background: #ffffff; border: 1px dashed #dc2626; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Foto do Documento Oficial</div>
              <div style="border: 1px dashed #dc2626; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 700; color: #b91c1c; background: #fef2f2;">
                ${escapeHtml(avisoIndisponivel)}
              </div>
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Documento de Identificação apresentado</div>
            </div>
          `
              : documentoFotoSrc
                ? `
            <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Foto do Documento Oficial</div>
              <img src="${documentoFotoSrc}" alt="Documento Oficial" style="max-height: 140px; max-width: 100%; object-fit: contain; border-radius: 3px; display: inline-block;" />
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Documento de Identificação apresentado</div>
            </div>
          `
                : `
            <div style="background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Foto do Documento Oficial</div>
              <div style="border: 1px dashed #cbd5e1; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 600; color: #94a3b8;">
                Não anexado
              </div>
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Documento de Identificação apresentado</div>
            </div>
          `
          }
          ${
            selfieDocumentoIndisponivel
              ? `
            <div style="background: #ffffff; border: 1px dashed #dc2626; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Selfie Segurando Documento</div>
              <div style="border: 1px dashed #dc2626; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 700; color: #b91c1c; background: #fef2f2;">
                ${escapeHtml(avisoIndisponivel)}
              </div>
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Validação biométrica com marca d'água</div>
            </div>
          `
              : selfieDocumentoSrc
                ? `
            <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Selfie Segurando Documento</div>
              <img src="${selfieDocumentoSrc}" alt="Selfie com Documento" style="max-height: 140px; max-width: 100%; object-fit: contain; border-radius: 3px; display: inline-block;" />
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Validação biométrica com marca d'água</div>
            </div>
          `
                : `
            <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 6px;">
              <div style="font-size: 7.2pt; font-weight: 700; color: #0f3a4d; text-transform: uppercase; margin-bottom: 4px;">Selfie Segurando Documento</div>
              <div style="border: 1px dashed #cbd5e1; border-radius: 3px; padding: 56px 12px; font-size: 8pt; font-weight: 600; color: #94a3b8;">
                Não anexado
              </div>
              <div style="font-size: 6.5pt; color: #64748b; margin-top: 3px;">Validação biométrica com marca d'água</div>
            </div>
          `
          }
        </div>
      </div>
      `
          : ''
      }

      <!-- Bloco 4: Dados da Aprovação e Assinaturas -->
      <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid #cbd5e1;">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px; text-align: center; margin-top: 14px;">
          <div>
            <div style="border-top: 1px solid #334155; padding-top: 4px; width: 85%; margin: 0 auto; font-size: 8.5pt; font-weight: 700; color: #0f172a;">
              ${escapeHtml(request.nome)}
            </div>
            <div style="font-size: 7pt; color: #64748b; margin-top: 1px; text-transform: uppercase;">Assinatura do Associado</div>
          </div>
          <div>
            <div style="border-top: 1px solid #334155; padding-top: 4px; width: 85%; margin: 0 auto; font-size: 8.5pt; font-weight: 700; color: #0f172a;">
              ${escapeHtml(request.decidido_por || 'Diretoria / Secretaria')}
            </div>
            <div style="font-size: 7pt; color: #64748b; margin-top: 1px; text-transform: uppercase;">Aprovador Responsável (CAMPEC)</div>
          </div>
        </div>

        <div style="text-align: center; font-size: 7pt; color: #94a3b8; margin-top: 14px;">
          Documento oficial gerado e arquivado eletronicamente &bull; Protocolo: <strong>${escapeHtml(
            request.id,
          )}</strong> &bull; Data de Aprovação: <strong>${escapeHtml(dataDecisaoStr)}</strong>
        </div>
      </div>
    </div>
  `
}

/**
 * Converte um DataURL (base64) ou Blob em File
 */
function dataUrlToFile(dataUrl: string, filename: string): File {
  const arr = dataUrl.split(',')
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png'
  const bstr = atob(arr[1])
  let n = bstr.length
  const u8arr = new Uint8Array(n)
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n)
  }
  return new File([u8arr], filename, { type: mime })
}

/**
 * Gera um arquivo PDF da Ficha de Adesão ou Recadastramento.
 * Pode ser executado no Browser via html2canvas + jsPDF ou de forma vetorial.
 */
export async function generateAdhesionFormPdfBlob(request: AdhesionRequest): Promise<Blob> {
  const isAdesao = request.modo === 'adesao'
  const tipoTitulo = isAdesao ? 'FICHA DE ADESÃO' : 'FICHA DE ATUALIZAÇÃO CADASTRAL'

  // Baixar os anexos do pedido como data-URLs autenticadas antes da renderização
  // Baixar os anexos do pedido como data-URLs autenticadas, COM retentativas —
  // o PDF pode ser montado no mesmo segundo em que os arquivos foram anexados.
  const [assinatura, documentoFoto, selfieDocumento] = await Promise.all([
    fetchAttachmentWithRetry(request, request.assinatura_arquivo),
    fetchAttachmentWithRetry(request, request.documento_foto),
    fetchAttachmentWithRetry(request, request.selfie_documento),
  ])
  const dataUrls: AdhesionDataUrls = {
    assinaturaDataUrl: assinatura.dataUrl,
    documentoFotoDataUrl: documentoFoto.dataUrl,
    selfieDocumentoDataUrl: selfieDocumento.dataUrl,
    assinaturaIndisponivel: assinatura.failed,
    documentoFotoIndisponivel: documentoFoto.failed,
    selfieDocumentoIndisponivel: selfieDocumento.failed,
  }
  if (assinatura.failed || documentoFoto.failed || selfieDocumento.failed) {
    console.warn(
      '[adhesionPdfService] Anexos não carregados após retentativas (aviso visível será impresso):',
      {
        assinatura: assinatura.failed,
        documento: documentoFoto.failed,
        selfie: selfieDocumento.failed,
      },
    )
  }

  // Verificar se estamos no browser com DOM disponível
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const html2canvas = (await import('html2canvas')).default
      const { jsPDF } = await import('jspdf')

      const html = getAdhesionFormHtml(request, dataUrls)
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
      console.warn('Fallback para jsPDF puro devido a erro no html2canvas:', browserCanvasErr)
    }
  }

  // Fallback vetorial direto com jsPDF (funciona em qualquer ambiente)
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
  doc.text(`SISTEMA INTEGRADO DE GESTÃO • ${tipoTitulo.toUpperCase()}`, 14, 17)

  doc.setTextColor(30, 41, 59)
  let y = 32

  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('1. DADOS CADASTRAIS DO TITULAR', 14, y)
  y += 6

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nome: ${request.nome}`, 14, y)
  y += 5
  doc.text(`CPF: ${formatCpf(request.cpf)}`, 14, y)
  y += 5
  doc.text(
    `Nascimento: ${request.dtanasc ? new Date(request.dtanasc).toLocaleDateString('pt-BR') : '—'}`,
    14,
    y,
  )
  y += 5
  doc.text(`Telefone: ${request.telefone || '—'}   |   E-mail: ${request.email || '—'}`, 14, y)
  y += 5
  doc.text(`Categoria: ${getCategoriaLabel(request.categoria, true)}`, 14, y)
  y += 5
  const enderecoPdfParts: string[] = []
  if (request.endereco) {
    enderecoPdfParts.push(
      request.numero ? `${request.endereco}, ${request.numero}` : request.endereco,
    )
    if (request.compl) enderecoPdfParts.push(request.compl)
    if (request.bairro) enderecoPdfParts.push(request.bairro)
  }
  const cidadeUfPdf = [request.cidade, request.estado].filter(Boolean).join('/')
  if (cidadeUfPdf) enderecoPdfParts.push(cidadeUfPdf)
  if (request.cep) enderecoPdfParts.push(`CEP ${request.cep}`)
  doc.text(`Endereço: ${enderecoPdfParts.join(', ') || 'Não informado'}`, 14, y)
  y += 10

  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  const rawDeps: AdhesionDependentItem[] = request.dependentes_json || []
  const seenCpfPdf = new Set<string>()
  const seenNamePdf = new Set<string>()
  const dependentes: AdhesionDependentItem[] = []
  for (const dep of rawDeps) {
    if (!dep.nome || !dep.nome.trim()) continue
    const cleanDepCpf = dep.cpf_dep ? normalizeCpf(dep.cpf_dep) : ''
    const nameComp = normalizeNameComparable(dep.nome)
    if (cleanDepCpf && cleanDepCpf.length === 11) {
      if (seenCpfPdf.has(cleanDepCpf)) continue
      seenCpfPdf.add(cleanDepCpf)
    } else if (nameComp) {
      if (seenNamePdf.has(nameComp)) continue
      seenNamePdf.add(nameComp)
    }
    dependentes.push(dep)
  }
  doc.text(`2. DEPENDENTES E BENEFICIÁRIOS (${dependentes.length})`, 14, y)
  y += 6

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  if (dependentes.length === 0) {
    doc.text('Nenhum dependente cadastrado.', 14, y)
    y += 6
  } else {
    for (const dep of dependentes) {
      doc.text(
        `• ${dep.nome} - Grau: ${getGrauParentescoLabel(dep.grau_parentesco)} - Situação: ${getSituacaoLabel(dep.situacao)} ${dep.cpf_dep ? `(CPF: ${formatCpf(dep.cpf_dep)})` : ''}`,
        14,
        y,
      )
      y += 5
    }
  }

  y += 8
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('3. DADOS DE APROVAÇÃO', 14, y)
  y += 6

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(`Status: APROVADA`, 14, y)
  y += 5
  doc.text(`Aprovado por: ${request.decidido_por || 'Administrador do Sistema'}`, 14, y)
  y += 5
  doc.text(
    `Data da Aprovação: ${request.data_decisao ? new Date(request.data_decisao).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}`,
    14,
    y,
  )
  y += 5
  doc.text(`Protocolo do Pedido: ${request.id}`, 14, y)

  return doc.output('blob')
}

export interface ArchiveAdhesionResult {
  fichaDocId?: string
  archivedCount: number
  alreadyArchived: boolean
  errors: string[]
}

/**
 * Arquiva a ficha gerada em PDF e os anexos (documento, selfie, assinatura) na pasta 'documents' do associado.
 * Idempotente: se já existir documento do tipo 'Ficha de Adesão' / 'Ficha de Recadastramento'
 * contendo o ID do pedido na descrição para aquele CPF, não duplica.
 */
export async function archiveAdhesionDocuments(
  request: AdhesionRequest,
  memberId?: string,
  approvedByName?: string,
): Promise<ArchiveAdhesionResult> {
  const cleanCpf = normalizeCpf(request.cpf)
  const isAdesao = request.modo === 'adesao'
  const tipoDoc: 'Ficha de Adesão' | 'Ficha de Recadastramento' = isAdesao
    ? 'Ficha de Adesão'
    : 'Ficha de Recadastramento'

  const approver = approvedByName || request.decidido_por || 'Administrador do Sistema'
  const decisaoData = request.data_decisao
    ? request.data_decisao.split('T')[0]
    : new Date().toISOString().split('T')[0]

  const errors: string[] = []
  let archivedCount = 0
  let fichaDocId: string | undefined

  // 1. Resolver associado vinculado se memberId não foi informado
  let resolvedMemberId = memberId
  if (!resolvedMemberId && cleanCpf) {
    try {
      const memberRec = await pb
        .collection('members')
        .getFirstListItem<Member>(`cpf = '${cleanCpf}' || cpf ~ '${cleanCpf}'`)
      resolvedMemberId = memberRec.id
    } catch (_) {
      // Pode não existir ainda
    }
  }

  // 2. Checar se já existe a Ficha para este pedido
  let fichaAlreadyExists = false
  try {
    const existingFicha = await pb.collection('documents').getList<AssociationDocument>(1, 1, {
      filter: `cpf_titular = '${cleanCpf}' && tipo = '${tipoDoc}' && descricao ~ '${request.id}'`,
    })
    if (existingFicha.totalItems > 0) {
      fichaAlreadyExists = true
      fichaDocId = existingFicha.items[0].id
    }
  } catch (errCheck) {
    console.warn('Erro ao verificar ficha existente:', errCheck)
  }

  // 3. Gerar PDF da Ficha e arquivar se ainda não existir
  if (!fichaAlreadyExists) {
    try {
      const pdfBlob = await generateAdhesionFormPdfBlob(request)
      const pdfFileName = `${tipoDoc === 'Ficha de Adesão' ? 'ficha_adesao' : 'ficha_recadastramento'}_${cleanCpf}_${request.id}.pdf`
      const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' })

      const fichaFormData = new FormData()
      if (resolvedMemberId) fichaFormData.append('member', resolvedMemberId)
      fichaFormData.append('cpf_titular', cleanCpf)
      fichaFormData.append('tipo', tipoDoc)
      fichaFormData.append('arquivo', pdfFile)
      fichaFormData.append(
        'descricao',
        `${tipoDoc} aprovada em ${new Date(decisaoData + 'T00:00:00').toLocaleDateString('pt-BR')} por ${approver} (Pedido: ${request.id})`,
      )
      fichaFormData.append('data_documento', decisaoData)
      fichaFormData.append('registrado_por', approver)

      const createdFicha = await pb
        .collection('documents')
        .create<AssociationDocument>(fichaFormData)
      fichaDocId = createdFicha.id
      archivedCount++
    } catch (pdfErr: any) {
      console.error('Falha ao gerar e arquivar PDF da ficha:', pdfErr)
      errors.push(`Ficha PDF: ${pdfErr?.message || 'Erro ao gerar PDF'}`)
    }
  }

  // Regra: Na pasta de documentos do associado, arquiva-se APENAS a ficha em PDF.
  // Os anexos do pedido (documento_foto, selfie_documento, assinatura_arquivo)
  // devem permanecer APENAS no registro do pedido em /adesoes (adhesion_requests) — nunca criar documentos avulsos deles.

  return {
    fichaDocId,
    archivedCount,
    alreadyArchived: fichaAlreadyExists && archivedCount === 0,
    errors,
  }
}

export interface RetroactiveBatchItemResult {
  requestId: string
  cpf: string
  nome: string
  status: 'arquivado' | 'ja_arquivado' | 'falha'
  archivedCount: number
  detalhe?: string
}

export interface RetroactiveBatchResult {
  totalProcessed: number
  archivedRequests: number
  alreadyArchivedRequests: number
  failedRequests: number
  details: RetroactiveBatchItemResult[]
}

/**
 * Rotina retroativa idempotente para arquivar pedidos já aprovados que ficaram sem documentos.
 * Pode ser executada para todos os aprovados ou filtrada por CPF.
 */
export async function runRetroactiveArchival(targetCpf?: string): Promise<RetroactiveBatchResult> {
  const filter = targetCpf
    ? `status = 'aprovada' && cpf = '${normalizeCpf(targetCpf)}'`
    : `status = 'aprovada'`

  const requests = await pb.collection('adhesion_requests').getFullList<AdhesionRequest>({
    filter,
    sort: '-created',
  })

  const results: RetroactiveBatchItemResult[] = []
  let archivedRequests = 0
  let alreadyArchivedRequests = 0
  let failedRequests = 0

  for (const req of requests) {
    try {
      const res = await archiveAdhesionDocuments(req)
      if (res.alreadyArchived) {
        alreadyArchivedRequests++
        results.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'ja_arquivado',
          archivedCount: 0,
          detalhe: 'Documentos deste pedido já estavam arquivados na pasta do associado.',
        })
      } else if (res.errors.length > 0 && res.archivedCount === 0) {
        failedRequests++
        results.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'falha',
          archivedCount: 0,
          detalhe: res.errors.join('; '),
        })
      } else {
        archivedRequests++
        results.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'arquivado',
          archivedCount: res.archivedCount,
          detalhe: `${res.archivedCount} documento(s) arquivado(s) com sucesso.`,
        })
      }
    } catch (err: any) {
      failedRequests++
      results.push({
        requestId: req.id,
        cpf: req.cpf,
        nome: req.nome,
        status: 'falha',
        archivedCount: 0,
        detalhe: err?.message || 'Erro inesperado',
      })
    }
  }

  return {
    totalProcessed: requests.length,
    archivedRequests,
    alreadyArchivedRequests,
    failedRequests,
    details: results,
  }
}

const FICHA_REGERADA_MARKER = '[REGERADA v0.0.323]'

export interface RegenerateFichaResult {
  ok: boolean
  fichaDocId?: string
  created?: boolean
  message: string
}

/**
 * Regera a ficha em PDF de um pedido APROVADO e SUBSTITUI o documento arquivado
 * existente (sem duplicar: localizado pela descrição contendo o id do pedido +
 * CPF + tipo). Se ainda não houver ficha arquivada, cria uma nova.
 */
export async function regenerateAdhesionFichaPdf(
  request: AdhesionRequest,
  memberId?: string,
): Promise<RegenerateFichaResult> {
  const cleanCpf = normalizeCpf(request.cpf)
  const isAdesao = request.modo === 'adesao'
  const tipoDoc: 'Ficha de Adesão' | 'Ficha de Recadastramento' = isAdesao
    ? 'Ficha de Adesão'
    : 'Ficha de Recadastramento'

  // 1. Localizar a ficha arquivada deste pedido (mesma regra de idempotência do arquivamento)
  let existing: AssociationDocument | null = null
  try {
    const res = await pb.collection('documents').getList<AssociationDocument>(1, 1, {
      filter: `cpf_titular = '${cleanCpf}' && tipo = '${tipoDoc}' && descricao ~ '${request.id}'`,
      sort: '-created',
    })
    existing = res.items[0] || null
  } catch (errFind) {
    console.warn('[adhesionPdfService] Erro ao localizar ficha arquivada:', errFind)
  }

  // 2. Gerar o PDF novo (com retentativas de download dos anexos e avisos visíveis)
  const pdfBlob = await generateAdhesionFormPdfBlob(request)
  const pdfFileName = `${isAdesao ? 'ficha_adesao' : 'ficha_recadastramento'}_${cleanCpf}_${request.id}.pdf`
  const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' })

  // 3. Resolver o associado vinculado
  let resolvedMemberId = memberId || existing?.expand?.member?.id
  if (!resolvedMemberId && cleanCpf) {
    try {
      const memberRec = await pb
        .collection('members')
        .getFirstListItem<Member>(`cpf = '${cleanCpf}' || cpf ~ '${cleanCpf}'`)
      resolvedMemberId = memberRec.id
    } catch (_) {
      // Pode não existir ainda
    }
  }

  const approver = request.decidido_por || 'Administrador do Sistema'
  const decisaoData = request.data_decisao
    ? request.data_decisao.split('T')[0]
    : new Date().toISOString().split('T')[0]
  const descricaoBase = `${tipoDoc} aprovada em ${new Date(decisaoData + 'T00:00:00').toLocaleDateString('pt-BR')} por ${approver} (Pedido: ${request.id})`

  const formData = new FormData()
  if (resolvedMemberId) formData.append('member', resolvedMemberId)
  formData.append('cpf_titular', cleanCpf)
  formData.append('tipo', tipoDoc)
  formData.append('arquivo', pdfFile)
  formData.append('descricao', `${descricaoBase} ${FICHA_REGERADA_MARKER}`.trim())
  formData.append('data_documento', decisaoData)
  formData.append('registrado_por', approver)

  if (existing) {
    // Substitui o arquivo do documento existente — mesmo registro, sem duplicar
    const updated = await pb
      .collection('documents')
      .update<AssociationDocument>(existing.id, formData)
    return {
      ok: true,
      fichaDocId: updated.id,
      created: false,
      message: 'Ficha regerada e substituída no documento arquivado.',
    }
  }

  const created = await pb.collection('documents').create<AssociationDocument>(formData)
  return {
    ok: true,
    fichaDocId: created.id,
    created: true,
    message: 'Ficha gerada e arquivada (não havia ficha anterior).',
  }
}

export interface RetroactivePdfItemResult {
  requestId: string
  cpf: string
  nome: string
  status: 'regerada' | 'ja_atualizada' | 'sem_ficha' | 'falha'
  detalhe?: string
}

export interface RetroactivePdfResult {
  totalProcessed: number
  regeneradas: number
  jaAtualizadas: number
  semFicha: number
  falhas: number
  details: RetroactivePdfItemResult[]
}

/**
 * Rotina retroativa idempotente: regera os PDFs das fichas de adesões / recadastramentos
 * APROVADAS que possuem imagens anexadas no pedido, substituindo o documento arquivado
 * que ficou sem assinatura/selfie. Pedidos já regerados são pulados (marcador na
 * descrição do documento arquivado). Pedidos sem ficha arquivada são reportados
 * (podem ser arquivados com runRetroactiveArchival).
 */
export async function runRetroactivePdfRegeneration(limit = 300): Promise<RetroactivePdfResult> {
  const requests = await pb.collection('adhesion_requests').getFullList<AdhesionRequest>({
    filter: `status = 'aprovada'`,
    sort: '-created',
  })

  const details: RetroactivePdfItemResult[] = []
  let regeneradas = 0
  let jaAtualizadas = 0
  let semFicha = 0
  let falhas = 0
  let processed = 0

  for (const req of requests) {
    if (processed >= limit) break
    const hasAttachments = !!(req.assinatura_arquivo || req.documento_foto || req.selfie_documento)
    if (!hasAttachments) continue
    processed++

    const cleanCpf = normalizeCpf(req.cpf)
    const tipoDoc: 'Ficha de Adesão' | 'Ficha de Recadastramento' =
      req.modo === 'adesao' ? 'Ficha de Adesão' : 'Ficha de Recadastramento'
    try {
      const res = await pb.collection('documents').getList<AssociationDocument>(1, 1, {
        filter: `cpf_titular = '${cleanCpf}' && tipo = '${tipoDoc}' && descricao ~ '${req.id}'`,
        sort: '-created',
      })
      const existing = res.items[0] || null
      if (existing && existing.descricao?.includes(FICHA_REGERADA_MARKER)) {
        jaAtualizadas++
        details.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'ja_atualizada',
          detalhe: 'Ficha já regerada anteriormente (marcador presente).',
        })
        continue
      }
      if (!existing) {
        semFicha++
        details.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'sem_ficha',
          detalhe: 'Não há ficha arquivada para este pedido (usar arquivamento retroativo).',
        })
        continue
      }
      const regen = await regenerateAdhesionFichaPdf(req, existing.expand?.member?.id)
      if (regen.ok) {
        regeneradas++
        details.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'regerada',
          detalhe: regen.message,
        })
      } else {
        falhas++
        details.push({
          requestId: req.id,
          cpf: req.cpf,
          nome: req.nome,
          status: 'falha',
          detalhe: regen.message,
        })
      }
    } catch (err: any) {
      falhas++
      details.push({
        requestId: req.id,
        cpf: req.cpf,
        nome: req.nome,
        status: 'falha',
        detalhe: err?.message || 'Erro inesperado',
      })
    }
  }

  return { totalProcessed: processed, regeneradas, jaAtualizadas, semFicha, falhas, details }
}

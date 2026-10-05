/**
 * Utilitário para aplicação de marca d'água permanente (queimada client-side via HTML5 Canvas)
 * em fotos de documentos e solicitantes do formulário de adesão/atualização da SACCAMPEC.
 *
 * Requisitos:
 * 1. Texto padrão: "Uso exclusivo SACCAMPEC · Cadastro de associados · [dd/mm/aaaa]"
 * 2. Processamento client-side em canvas antes do upload para o backend.
 * 3. Repetição diagonal translúcida cobrindo toda a imagem (inclusive rosto e dados).
 * 4. Preservação de arquivos não-imagem (PDF) sem alteração.
 */

export interface WatermarkOptions {
  /**
   * Data no formato dd/mm/aaaa (opcional - usa a data do dia por padrão)
   */
  dateString?: string
  /**
   * Texto customizado se necessário; padrão: "Uso exclusivo SACCAMPEC · Cadastro de associados · [data]"
   */
  customText?: string
  /**
   * Qualidade de compressão JPEG de 0.1 a 1.0 (padrão 0.88)
   */
  quality?: number
}

/**
 * Retorna a data atual no formato brasileiro dd/mm/aaaa
 */
export function getWatermarkDateFormatted(date: Date = new Date()): string {
  const dia = String(date.getDate()).padStart(2, '0')
  const mes = String(date.getMonth() + 1).padStart(2, '0')
  const ano = date.getFullYear()
  return `${dia}/${mes}/${ano}`
}

/**
 * Monta o texto padrão da marca d'água da SACCAMPEC
 */
export function getDefaultWatermarkText(
  dateStr?: string,
  context = 'Cadastro de associados',
): string {
  const data = dateStr || getWatermarkDateFormatted()
  return `Uso exclusivo SACCAMPEC · ${context} · ${data}`
}

/**
 * Monta o texto oficial de marca d'água para o Requerimento de Benefícios
 * Regra: "Uso exclusivo SACCAMPEC · Requerimento de Benefícios · [data]"
 */
export function getBenefitWatermarkText(dateStr?: string): string {
  return getDefaultWatermarkText(dateStr, 'Requerimento de Benefícios')
}

/**
 * Carrega um objeto Image a partir de uma fonte (Blob, File ou dataURL)
 */
function loadImage(source: Blob | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    let objectUrl: string | null = null

    img.onload = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
      resolve(img)
    }

    img.onerror = (err) => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
      reject(new Error(`Falha ao carregar imagem para marca d'água: ${err}`))
    }

    if (typeof source === 'string') {
      img.src = source
    } else {
      objectUrl = URL.createObjectURL(source)
      img.src = objectUrl
    }
  })
}

/**
 * Aplica a marca d'água repetida diagonalmente sobre um elemento Canvas já existente
 * ou desenhado com a imagem original.
 */
export function drawDiagonalWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string,
): void {
  ctx.save()

  // Calcula escala de fonte proporcional à resolução da foto
  // Uma foto de 1920x1080 precisa de fonte legível mas que não tampe 100% da opacidade
  const diagonal = Math.sqrt(width * width + height * height)
  // Tamanho de fonte ajustável proporcional ao tamanho da imagem (entre 14px e 40px)
  const fontSize = Math.max(14, Math.min(36, Math.round(diagonal / 45)))
  const lineHeight = fontSize * 3.5

  ctx.font = `bold ${fontSize}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Rotaciona cerca de -28 graus (diagonal comum de marcas d'água de proteção)
  const angle = -28 * (Math.PI / 180)
  ctx.translate(width / 2, height / 2)
  ctx.rotate(angle)

  // Espaçamento do grid rotacionado para cobrir toda a área extendida da diagonal
  const textMetrics = ctx.measureText(text)
  const textWidth = Math.max(textMetrics.width, 200)
  const spacingX = textWidth + fontSize * 3
  const spacingY = lineHeight

  const extend = diagonal * 1.2
  const minX = -extend
  const maxX = extend
  const minY = -extend
  const maxY = extend

  let rowIndex = 0
  for (let y = minY; y <= maxY; y += spacingY) {
    // Alterna o deslocamento horizontal a cada linha (efeito tijolo) para cobertura homogênea
    const offsetX = rowIndex % 2 === 0 ? 0 : spacingX / 2
    rowIndex++

    for (let x = minX + offsetX; x <= maxX; x += spacingX) {
      // 1ª camada: sombra/contorno escuro semi-transparente para contraste em fundo claro
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)' // slate-900 28%
      ctx.fillText(text, x + 1.2, y + 1.2)

      // 2ª camada: texto principal em tom claro/branco semi-transparente para contraste em fotos escuras
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.fillText(text, x, y)
    }
  }

  ctx.restore()
}

/**
 * Queima a marca d'água permanente em um File ou Blob de imagem.
 * Se o arquivo for PDF ou outro tipo não-imagem, retorna o próprio arquivo intacto.
 */
export async function applyWatermarkToImageFile(
  file: File,
  options?: WatermarkOptions,
): Promise<File> {
  // Se for PDF ou outro arquivo não-imagem, não aplica marca d'água
  if (!file.type.startsWith('image/')) {
    return file
  }

  const text = options?.customText || getDefaultWatermarkText(options?.dateString)
  const quality = options?.quality ?? 0.88

  const img = await loadImage(file)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error("Falha ao obter contexto 2D do Canvas para marca d'água.")
  }

  // Desenha a imagem original
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  // Aplica a marca d'água diagonal repetida
  drawDiagonalWatermark(ctx, canvas.width, canvas.height, text)

  // Determina o formato de saída (mantém PNG se o original for PNG e for pequeno, ou converte para JPEG para fotos)
  const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg'

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b)
        else reject(new Error("Falha ao exportar imagem com marca d'água."))
      },
      outputMime,
      quality,
    )
  })

  // Preserva o nome do arquivo original ou ajusta extensão se convertida
  let newFileName = file.name
  if (outputMime === 'image/jpeg' && !/\.(jpe?g)$/i.test(newFileName)) {
    newFileName = newFileName.replace(/\.[^/.]+$/, '') + '.jpg'
  }

  return new File([blob], newFileName, {
    type: outputMime,
    lastModified: Date.now(),
  })
}

/**
 * Aplica a marca d'água sobre um dataURL de imagem e retorna o novo dataURL com ela gravada.
 */
export async function applyWatermarkToDataUrl(
  dataUrl: string,
  options?: WatermarkOptions,
): Promise<string> {
  const text = options?.customText || getDefaultWatermarkText(options?.dateString)
  const quality = options?.quality ?? 0.88

  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Falha ao obter contexto 2D do Canvas.')
  }

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  drawDiagonalWatermark(ctx, canvas.width, canvas.height, text)

  return canvas.toDataURL('image/jpeg', quality)
}

import pb from '@/lib/pocketbase/client'
import { AssociationDocument, DocumentTipo, Member } from '@/types/association'
import { normalizeCpf } from '@/services/dependents'
import { toPublicBackendUrl } from '@/lib/publicUrls'

export interface GetDocumentsParams {
  page?: number
  perPage?: number
  search?: string
  tipo?: string
  memberId?: string
  cpf?: string
  sort?: string
}

/**
 * Obtém a URL pública/autenticada para visualização ou download de um arquivo do PocketBase.
 */
export function getDocumentFileUrl(
  doc: AssociationDocument | { id: string; arquivo: string },
  download = false,
): string {
  if (!doc.arquivo) return ''
  const rawUrl = pb.files.getURL(doc as Record<string, unknown>, doc.arquivo, {
    download: download ? true : undefined,
  })
  // Deve retornar SEMPRE uma URL absoluta da origem real do backend (abrível em nova aba).
  // Se algo sair relativo, o roteador da SPA interpretaria como rota interna (erro 404).
  return toPublicBackendUrl(rawUrl)
}

/**
 * Busca o arquivo de um documento como Blob usando fetch autenticado com as credenciais do PocketBase.
 * Isso permite contornar restrições de cross-origin/X-Frame-Options no iframe de pré-visualização.
 */
export interface FetchDocumentBlobOptions {
  signal?: AbortSignal
  onProgress?: (loaded: number, total: number | null) => void
}

/**
 * Busca o arquivo de um documento como Blob usando fetch autenticado com as credenciais do PocketBase,
 * com suporte a rastreamento de progresso de download e timeout/abort signal.
 */
export async function fetchDocumentBlob(
  doc: AssociationDocument | { id: string; arquivo: string },
  optionsOrSignal?: AbortSignal | FetchDocumentBlobOptions,
): Promise<Blob> {
  const url = getDocumentFileUrl(doc, false)
  if (!url) {
    throw new Error('URL do documento inválida')
  }

  const options: FetchDocumentBlobOptions =
    optionsOrSignal instanceof AbortSignal ? { signal: optionsOrSignal } : optionsOrSignal || {}

  const headers: Record<string, string> = {}
  if (pb.authStore.token) {
    headers['Authorization'] = pb.authStore.token
  }

  const response = await fetch(url, {
    headers,
    signal: options.signal,
  })

  if (!response.ok) {
    throw new Error(`Falha ao carregar o arquivo (${response.status}: ${response.statusText})`)
  }

  // Se não foi solicitado progresso ou se não há ReadableStream, usa .blob() diretamente
  if (!options.onProgress || !response.body) {
    return await response.blob()
  }

  const contentLengthHeader = response.headers.get('content-length')
  const total = contentLengthHeader ? parseInt(contentLengthHeader, 10) : null
  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  let loaded = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value as unknown as BlobPart)
      loaded += value.length
      options.onProgress(loaded, total)
    }
  }

  const contentType = response.headers.get('content-type') || 'application/pdf'
  return new Blob(chunks, { type: contentType })
}

/**
 * Inferência de tipo documental por palavras-chave presentes no nome do arquivo.
 */
export function inferDocumentType(fileName: string): DocumentTipo {
  const lower = fileName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos para matching robusto

  if (lower.includes('adesao') || lower.includes('adesion') || lower.includes('fichadesao')) {
    return 'Ficha de Adesão'
  }
  if (lower.includes('recadastr') || lower.includes('recad') || lower.includes('atualizacao')) {
    return 'Ficha de Recadastramento'
  }
  if (
    lower.includes('beneficio') ||
    lower.includes('pedido') ||
    lower.includes('requerimento') ||
    lower.includes('solicitacao')
  ) {
    return 'Pedido de Benefício'
  }
  return 'Outro'
}

/**
 * Extrai CPF do nome do arquivo (ex: "12345678900_ficha.pdf" ou "123.456.789-00 recadastramento.pdf").
 * Retorna string de 11 dígitos se encontrado, senão null.
 */
export function extractCpfFromFilename(fileName: string): string | null {
  // 1. Tenta CPF formatado: 000.000.000-00 ou similar
  const formattedMatch = fileName.match(/(\d{3})[.\s_-]?(\d{3})[.\s_-]?(\d{3})[.\s_-]?(\d{2})/)
  if (formattedMatch) {
    const raw = `${formattedMatch[1]}${formattedMatch[2]}${formattedMatch[3]}${formattedMatch[4]}`
    if (raw.length === 11) return raw
  }

  // 2. Tenta sequência de 11 dígitos isolada ou no início
  const digitsMatch = fileName.match(/(?:^|\D)(\d{11})(?:\D|$)/)
  if (digitsMatch) {
    return digitsMatch[1]
  }

  return null
}

/**
 * Busca documentos paginados com filtros.
 */
export async function getDocuments({
  page = 1,
  perPage = 25,
  search = '',
  tipo = 'todos',
  memberId,
  cpf,
  sort = '-created',
}: GetDocumentsParams = {}) {
  const filters: string[] = []

  if (memberId) {
    filters.push(`member = '${memberId}'`)
  } else if (cpf) {
    const norm = normalizeCpf(cpf)
    if (norm) {
      filters.push(`(cpf_titular ~ '${norm}' || cpf_titular = '${cpf}')`)
    }
  }

  if (tipo && tipo !== 'todos') {
    filters.push(`tipo = '${tipo.replace(/'/g, "\\'")}'`)
  }

  if (search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    const sOnlyDigits = s.replace(/\D/g, '')
    if (sOnlyDigits.length >= 3) {
      filters.push(
        `(descricao ~ '${s}' || tipo ~ '${s}' || cpf_titular ~ '${sOnlyDigits}' || registrado_por ~ '${s}' || arquivo ~ '${s}')`,
      )
    } else {
      filters.push(
        `(descricao ~ '${s}' || tipo ~ '${s}' || registrado_por ~ '${s}' || arquivo ~ '${s}')`,
      )
    }
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('documents').getList<AssociationDocument>(page, perPage, {
    filter,
    sort,
    expand: 'member',
  })
}

/**
 * Busca todos os documentos vinculados a um associado específico (por ID do membro ou CPF).
 */
export async function getMemberDocuments(
  memberId: string,
  memberCpf?: string,
): Promise<AssociationDocument[]> {
  try {
    const filters: string[] = [`member = '${memberId}'`]
    if (memberCpf) {
      const norm = normalizeCpf(memberCpf)
      if (norm) {
        filters.push(`cpf_titular ~ '${norm}'`)
      }
    }

    const filter = filters.join(' || ')
    return await pb.collection('documents').getFullList<AssociationDocument>({
      filter,
      sort: '-created',
      expand: 'member',
    })
  } catch (err) {
    console.error('Erro ao buscar documentos do associado:', err)
    return []
  }
}

/**
 * Criação de documento com arquivo binário via FormData.
 */
export interface CreateDocumentInput {
  memberId?: string
  cpf_titular?: string
  tipo: DocumentTipo
  arquivo: File
  descricao?: string
  data_documento?: string
  registrado_por?: string
}

export async function createDocument(input: CreateDocumentInput): Promise<AssociationDocument> {
  const formData = new FormData()

  if (input.memberId) formData.append('member', input.memberId)
  if (input.cpf_titular) formData.append('cpf_titular', normalizeCpf(input.cpf_titular))
  formData.append('tipo', input.tipo)
  formData.append('arquivo', input.arquivo)
  if (input.descricao) formData.append('descricao', input.descricao)
  if (input.data_documento) formData.append('data_documento', input.data_documento)
  if (input.registrado_por) formData.append('registrado_por', input.registrado_por)

  return await pb.collection('documents').create<AssociationDocument>(formData, {
    expand: 'member',
  })
}

/**
 * Atualização de documento (metadados e opcionalmente substituição de arquivo).
 */
export interface UpdateDocumentInput {
  id: string
  tipo?: DocumentTipo
  arquivo?: File
  descricao?: string
  data_documento?: string
  registrado_por?: string
  memberId?: string
  cpf_titular?: string
}

export async function updateDocument(input: UpdateDocumentInput): Promise<AssociationDocument> {
  const formData = new FormData()

  if (input.tipo !== undefined) formData.append('tipo', input.tipo)
  if (input.arquivo) formData.append('arquivo', input.arquivo)
  if (input.descricao !== undefined) formData.append('descricao', input.descricao)
  if (input.data_documento !== undefined) formData.append('data_documento', input.data_documento)
  if (input.registrado_por !== undefined) formData.append('registrado_por', input.registrado_por)
  if (input.memberId !== undefined) formData.append('member', input.memberId)
  if (input.cpf_titular !== undefined) {
    formData.append('cpf_titular', normalizeCpf(input.cpf_titular))
  }

  return await pb.collection('documents').update<AssociationDocument>(input.id, formData, {
    expand: 'member',
  })
}

/**
 * Exclusão de documento.
 */
export async function deleteDocument(id: string): Promise<boolean> {
  return await pb.collection('documents').delete(id)
}

/**
 * Lookup em massa de associados por uma lista de CPFs normalizados.
 * Retorna mapa de CPF (11 dígitos) -> Member.
 */
export async function lookupMembersByCpfs(cpfs: string[]): Promise<Record<string, Member>> {
  const uniqueCpfs = Array.from(new Set(cpfs.map(normalizeCpf).filter(Boolean)))
  if (uniqueCpfs.length === 0) return {}

  const map: Record<string, Member> = {}

  // Busca em lotes de até 50 para evitar limites de URL/filtro
  const batchSize = 40
  for (let i = 0; i < uniqueCpfs.length; i += batchSize) {
    const chunk = uniqueCpfs.slice(i, i + batchSize)
    const filter = chunk.map((c) => `cpf ~ '${c}'`).join(' || ')
    try {
      const records = await pb.collection('members').getFullList<Member>({
        filter,
        fields: 'id,nome,cpf,controle,categoria,vinculo',
      })
      for (const m of records) {
        const norm = normalizeCpf(m.cpf)
        if (norm) map[norm] = m
      }
    } catch (err) {
      console.warn('Erro ao consultar lote de associados por CPF:', err)
    }
  }

  return map
}

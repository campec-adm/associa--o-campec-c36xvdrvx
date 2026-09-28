import pb from '@/lib/pocketbase/client'
import { ExclusionReason } from '@/types/association'

export interface GetExclusionReasonsParams {
  page?: number
  perPage?: number
  search?: string
}

export async function getExclusionReasons(params?: GetExclusionReasonsParams) {
  const page = params?.page || 1
  const perPage = params?.perPage || 100
  const search = params?.search?.trim() || ''

  const filters: string[] = []
  if (search) {
    const s = search.replace(/'/g, "\\'")
    filters.push(`(codigo ~ '${s}' || descricao ~ '${s}')`)
  }

  return await pb.collection('exclusion_reasons').getList<ExclusionReason>(page, perPage, {
    filter: filters.join(' && '),
    sort: 'codigo',
  })
}

export async function getAllExclusionReasons(): Promise<ExclusionReason[]> {
  try {
    return await pb.collection('exclusion_reasons').getFullList<ExclusionReason>({
      sort: 'codigo',
    })
  } catch (err) {
    console.error('Erro ao buscar motivos de exclusão:', err)
    return []
  }
}

export async function createExclusionReason(
  data: Partial<Omit<ExclusionReason, 'id' | 'created' | 'updated'>>,
): Promise<ExclusionReason> {
  const payload = {
    controle:
      data.controle !== undefined && data.controle !== null && !isNaN(Number(data.controle))
        ? Number(data.controle)
        : undefined,
    codigo: String(data.codigo || '')
      .trim()
      .toUpperCase(),
    descricao: String(data.descricao || '')
      .trim()
      .toUpperCase(),
  }
  return await pb.collection('exclusion_reasons').create<ExclusionReason>(payload)
}

export async function updateExclusionReason(
  id: string,
  data: Partial<Omit<ExclusionReason, 'id' | 'created' | 'updated'>>,
): Promise<ExclusionReason> {
  const payload: Record<string, unknown> = {}
  if (data.controle !== undefined) {
    payload.controle =
      data.controle !== null && !isNaN(Number(data.controle)) ? Number(data.controle) : undefined
  }
  if (data.codigo !== undefined) {
    payload.codigo = String(data.codigo).trim().toUpperCase()
  }
  if (data.descricao !== undefined) {
    payload.descricao = String(data.descricao).trim().toUpperCase()
  }
  return await pb.collection('exclusion_reasons').update<ExclusionReason>(id, payload)
}

export async function deleteExclusionReason(id: string): Promise<boolean> {
  return await pb.collection('exclusion_reasons').delete(id)
}

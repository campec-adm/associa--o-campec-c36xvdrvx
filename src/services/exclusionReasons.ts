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

/**
 * Conta quantos membros (excluídos) utilizam o motivo de exclusão informado.
 * O vínculo pode ocorrer tanto pelo código quanto pela descrição gravada em member.motivo_exclusao.
 */
export async function countMembersByExclusionReason(
  reason: Pick<ExclusionReason, 'codigo' | 'descricao'>,
): Promise<number> {
  try {
    const code = String(reason.codigo || '').trim()
    const desc = String(reason.descricao || '').trim()

    const filters: string[] = []
    if (code) {
      filters.push(`motivo_exclusao = '${code.replace(/'/g, "\\'")}'`)
    }
    if (desc && desc.toUpperCase() !== code.toUpperCase()) {
      filters.push(`motivo_exclusao = '${desc.replace(/'/g, "\\'")}'`)
    }

    if (filters.length === 0) return 0

    const result = await pb.collection('members').getList(1, 1, {
      filter: filters.join(' || '),
      fields: 'id',
    })
    return result.totalItems
  } catch (err) {
    console.error('Erro ao contar membros por motivo de exclusão:', err)
    return 0
  }
}

/**
 * Retorna um mapa de contagem { [codigo]: number } para uma lista de motivos,
 * otimizando consultas individuais em paralelo.
 */
export async function getExclusionReasonsUsageCounts(
  reasons: ExclusionReason[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  if (!reasons.length) return counts

  await Promise.all(
    reasons.map(async (r) => {
      counts[r.id] = await countMembersByExclusionReason(r)
    }),
  )
  return counts
}

/**
 * Verifica se já existe um motivo com o mesmo código (case-insensitive),
 * excluindo o próprio ID no caso de edição.
 */
export async function checkDuplicateCode(codigo: string, excludeId?: string): Promise<boolean> {
  try {
    const clean = codigo.trim().toUpperCase().replace(/'/g, "\\'")
    if (!clean) return false

    const list = await pb.collection('exclusion_reasons').getFullList<ExclusionReason>({
      filter: `codigo ~ '${clean}'`,
    })
    return list.some((item) => item.id !== excludeId && item.codigo.trim().toUpperCase() === clean)
  } catch (err) {
    console.error('Erro ao verificar duplicidade de código:', err)
    return false
  }
}

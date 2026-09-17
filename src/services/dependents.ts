import pb from '@/lib/pocketbase/client'
import { Dependent, Member } from '@/types/association'

export interface GetDependentsParams {
  page?: number
  perPage?: number
  search?: string
  situacao?: string
  grauParentesco?: string
  sort?: string
}

/**
 * Normaliza CPF removendo caracteres não numéricos.
 */
export function normalizeCpf(cpf?: string | null): string {
  if (!cpf) return ''
  return cpf.replace(/\D/g, '')
}

/**
 * Formata CPF para exibição (000.000.000-00) quando tem 11 dígitos, senão retorna o valor original limpo.
 */
export function formatCpf(cpf?: string | null): string {
  if (!cpf) return ''
  const digits = cpf.replace(/\D/g, '')
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
  }
  return cpf
}

/**
 * Busca dependentes paginados com filtros de busca, situação e parentesco.
 * Realiza lookup de associados titulares para complementar o nome do associado vinculado.
 */
export async function getDependents({
  page = 1,
  perPage = 25,
  search = '',
  situacao = 'todas',
  grauParentesco = 'todos',
  sort = 'nome',
}: GetDependentsParams = {}) {
  const filters: string[] = []

  if (search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    const sOnlyDigits = s.replace(/\D/g, '')
    if (sOnlyDigits.length >= 3) {
      filters.push(
        `(nome ~ '${s}' || cpf_titular ~ '${sOnlyDigits}' || cpf_titular ~ '${s}' || cpf_dep ~ '${sOnlyDigits}' || cpf_dep ~ '${s}' || email ~ '${s}')`,
      )
    } else {
      filters.push(`(nome ~ '${s}' || email ~ '${s}')`)
    }
  }

  if (situacao && situacao !== 'todas') {
    filters.push(`situacao = '${situacao}'`)
  }

  if (grauParentesco && grauParentesco !== 'todos') {
    filters.push(`grau_parentesco = '${grauParentesco}'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  const res = await pb.collection('dependents').getList<Dependent>(page, perPage, {
    filter,
    sort,
  })

  // Lookup de membros titulares pelo cpf_titular
  const cpfsTitulares = Array.from(
    new Set(
      res.items.map((item) => normalizeCpf(item.cpf_titular)).filter((cpf) => cpf.length > 0),
    ),
  )

  let membersMap: Record<string, Member> = {}
  if (cpfsTitulares.length > 0) {
    try {
      // PocketBase filter com or dos CPFs
      const cpfFilter = cpfsTitulares.map((c) => `cpf ~ '${c}'`).join(' || ')
      const members = await pb.collection('members').getFullList<Member>({
        filter: cpfFilter,
        fields: 'id,nome,cpf,controle,categoria,vinculo',
      })
      membersMap = members.reduce(
        (acc, m) => {
          const norm = normalizeCpf(m.cpf)
          if (norm) acc[norm] = m
          return acc
        },
        {} as Record<string, Member>,
      )
    } catch (err) {
      console.warn('Falha ao carregar titulares vinculados:', err)
    }
  }

  const enrichedItems: Dependent[] = res.items.map((item) => {
    const norm = normalizeCpf(item.cpf_titular)
    return {
      ...item,
      titular: norm ? membersMap[norm] : undefined,
    }
  })

  return {
    ...res,
    items: enrichedItems,
  }
}

/**
 * Busca dependentes vinculados a um associado pelo seu CPF.
 */
export async function getDependentsByMemberCpf(memberCpf: string): Promise<Dependent[]> {
  const normCpf = normalizeCpf(memberCpf)
  if (!normCpf) return []

  try {
    const res = await pb.collection('dependents').getFullList<Dependent>({
      filter: `cpf_titular ~ '${normCpf}' || cpf_titular = '${memberCpf}'`,
      sort: 'nome',
    })
    return res
  } catch (err) {
    console.error('Erro ao buscar dependentes do associado:', err)
    return []
  }
}

/**
 * Busca um dependente pelo ID.
 */
export async function getDependentById(id: string): Promise<Dependent> {
  const record = await pb.collection('dependents').getOne<Dependent>(id)
  const norm = normalizeCpf(record.cpf_titular)
  if (norm) {
    try {
      const titular = await pb.collection('members').getFirstListItem<Member>(`cpf ~ '${norm}'`)
      record.titular = titular
    } catch {
      /* intentionally ignored */
    }
  }
  return record
}

/**
 * Cria um novo dependente.
 */
export async function createDependent(data: Partial<Dependent>): Promise<Dependent> {
  // Limpa CPF titular e de dependente
  const payload: Partial<Dependent> = {
    ...data,
    cpf_titular: normalizeCpf(data.cpf_titular) || data.cpf_titular,
    cpf_dep: data.cpf_dep ? normalizeCpf(data.cpf_dep) || data.cpf_dep : '',
    nome: data.nome ? data.nome.trim().toUpperCase() : '',
  }
  return await pb.collection('dependents').create<Dependent>(payload)
}

/**
 * Atualiza um dependente existente.
 */
export async function updateDependent(id: string, data: Partial<Dependent>): Promise<Dependent> {
  const payload: Partial<Dependent> = {
    ...data,
  }
  if (data.cpf_titular !== undefined) {
    payload.cpf_titular = normalizeCpf(data.cpf_titular) || data.cpf_titular
  }
  if (data.cpf_dep !== undefined) {
    payload.cpf_dep = data.cpf_dep ? normalizeCpf(data.cpf_dep) || data.cpf_dep : ''
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  return await pb.collection('dependents').update<Dependent>(id, payload)
}

/**
 * Exclui um dependente pelo ID.
 */
export async function deleteDependent(id: string): Promise<boolean> {
  return await pb.collection('dependents').delete(id)
}

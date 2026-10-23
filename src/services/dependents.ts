import pb from '@/lib/pocketbase/client'
import { Dependent, Member } from '@/types/association'
import {
  normalizeCpf,
  formatCpf,
  normalizeName,
  normalizeNameComparable,
  normalizeControle,
} from '@/lib/cpf'

export { normalizeCpf, formatCpf, normalizeName, normalizeNameComparable, normalizeControle }

export interface GetDependentsParams {
  page?: number
  perPage?: number
  search?: string
  situacao?: string
  grauParentesco?: string
  sort?: string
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
    cpf_dep: data.cpf_dep ? normalizeCpf(data.cpf_dep) || '' : '',
    nome: data.nome ? data.nome.trim().toUpperCase() : '',
    controle: normalizeControle(data.controle),
    data_nascimento: data.data_nascimento || undefined,
  }
  return await pb.collection('dependents').create<Dependent>(payload)
}

export interface UpsertDependentInput {
  cpf_titular: string
  nome: string
  cpf_dep?: string
  data_nascimento?: string
  grau_parentesco?: Dependent['grau_parentesco']
  situacao?: Dependent['situacao']
  email?: string
  telefone?: string
  controle?: number | string
}

export interface UpsertDependentResult {
  action: 'created' | 'updated'
  dependent: Dependent
}

/**
 * Upsert de dependente vinculado ao mesmo titular:
 * 1. Se tiver CPF de dependente informado (11 dígitos): busca registro existente com mesmo cpf_titular e mesmo cpf_dep.
 * 2. Se NÃO tiver CPF de dependente informado: busca por nome no mesmo titular (comparação sem acentos, sem diferenciar maiúsculas/minúsculas e ignorando espaços extras).
 * 3. Não encontrou -> cadastra novo registro (createDependent).
 * 4. Encontrou -> ATUALIZA os campos do registro existente (updateDependent), sem criar outro.
 */
export async function upsertDependentForMember(
  input: UpsertDependentInput,
  existingListForTitular?: Dependent[],
): Promise<UpsertDependentResult> {
  const normTitularCpf = normalizeCpf(input.cpf_titular)
  if (!normTitularCpf) {
    throw new Error('CPF do titular vinculado é obrigatório para upsert de dependente.')
  }

  const cleanDepCpf = input.cpf_dep ? normalizeCpf(input.cpf_dep) : ''
  const normInputNameComparable = normalizeNameComparable(input.nome)

  // Obter lista atual de dependentes do associado se não tiver sido passada
  const currentDeps = existingListForTitular || (await getDependentsByMemberCpf(normTitularCpf))

  // Localizar correspondente existente
  let matched: Dependent | undefined

  if (cleanDepCpf && cleanDepCpf.length === 11) {
    matched = currentDeps.find((d) => {
      const dCpf = normalizeCpf(d.cpf_dep)
      return dCpf && dCpf === cleanDepCpf
    })
  }

  if (!matched && normInputNameComparable) {
    matched = currentDeps.find((d) => {
      const dNameComp = normalizeNameComparable(d.nome)
      return dNameComp === normInputNameComparable
    })
  }

  const payload: Partial<Dependent> = {
    cpf_titular: normTitularCpf,
    cpf_dep: cleanDepCpf,
    nome: input.nome.trim().toUpperCase(),
    grau_parentesco: input.grau_parentesco || 'O',
    situacao: input.situacao || 'D',
    email: input.email ? input.email.trim() : '',
    telefone: input.telefone ? input.telefone.trim() : '',
  }

  if (input.data_nascimento) {
    payload.data_nascimento = input.data_nascimento
  }
  if (input.controle !== undefined) {
    payload.controle = normalizeControle(input.controle)
  }

  if (matched) {
    // Atualiza registro existente
    const updated = await updateDependent(matched.id, payload)
    return { action: 'updated', dependent: updated }
  } else {
    // Cria novo registro
    const created = await createDependent(payload)
    return { action: 'created', dependent: created }
  }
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
    payload.cpf_dep = data.cpf_dep ? normalizeCpf(data.cpf_dep) || '' : ''
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  if (data.controle !== undefined) {
    payload.controle = normalizeControle(data.controle)
  }
  if (data.data_nascimento !== undefined) {
    payload.data_nascimento = data.data_nascimento || undefined
  }
  return await pb.collection('dependents').update<Dependent>(id, payload)
}

/**
 * Exclui um dependente pelo ID.
 */
export async function deleteDependent(id: string): Promise<boolean> {
  return await pb.collection('dependents').delete(id)
}

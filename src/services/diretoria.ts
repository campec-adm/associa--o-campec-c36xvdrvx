import pb from '@/lib/pocketbase/client'
import { CargoDiretoria, DiretoriaMember, Member } from '@/types/association'
import { normalizeCpf, formatCpf, normalizeName } from '@/lib/cpf'

export { normalizeCpf, formatCpf, normalizeName }

export interface CargoDefinition {
  cargo: CargoDiretoria
  label: string
  descricao: string
  ordem: number
}

export const CARGOS_DIRETORIA: CargoDefinition[] = [
  {
    cargo: 'presidente',
    label: 'Presidente',
    descricao: 'Direção geral e representação da entidade',
    ordem: 1,
  },
  {
    cargo: 'vice-presidente',
    label: 'Vice-Presidente',
    descricao: 'Apoio à presidência e substituição legal',
    ordem: 2,
  },
  {
    cargo: 'secretario',
    label: 'Secretário',
    descricao: 'Atas, expedientes e documentação oficial',
    ordem: 3,
  },
  {
    cargo: 'tesoureiro',
    label: 'Tesoureiro',
    descricao: 'Gestão financeira, receitas e despesas',
    ordem: 4,
  },
  {
    cargo: 'conselho-deliberativo',
    label: 'Conselho Deliberativo',
    descricao: 'Deliberação estratégica, diretrizes e governança',
    ordem: 5,
  },
  {
    cargo: 'conselho-fiscal',
    label: 'Conselho Fiscal',
    descricao: 'Fiscalização contábil, financeira e prestação de contas',
    ordem: 6,
  },
]

export const CARGO_HIERARQUIA: Record<CargoDiretoria, number> = {
  presidente: 1,
  'vice-presidente': 2,
  secretario: 3,
  tesoureiro: 4,
  'conselho-deliberativo': 5,
  'conselho-fiscal': 6,
}

export function compareCargos(
  aCargo?: CargoDiretoria | string,
  bCargo?: CargoDiretoria | string,
): number {
  const ordemA = aCargo ? (CARGO_HIERARQUIA[aCargo as CargoDiretoria] ?? 99) : 99
  const ordemB = bCargo ? (CARGO_HIERARQUIA[bCargo as CargoDiretoria] ?? 99) : 99
  return ordemA - ordemB
}

export const CARGOS_MAP: Record<CargoDiretoria, string> = {
  presidente: 'Presidente',
  'vice-presidente': 'Vice-Presidente',
  secretario: 'Secretário',
  tesoureiro: 'Tesoureiro',
  'conselho-deliberativo': 'Conselho Deliberativo',
  'conselho-fiscal': 'Conselho Fiscal',
}

export function getCargoLabel(cargo?: CargoDiretoria | string): string {
  if (!cargo) return 'Não definido'
  return CARGOS_MAP[cargo as CargoDiretoria] || cargo
}

export function getCargoBadgeColor(cargo?: CargoDiretoria | string): string {
  switch (cargo) {
    case 'presidente':
      return 'bg-purple-100 text-purple-800 border-purple-200'
    case 'vice-presidente':
      return 'bg-blue-100 text-blue-800 border-blue-200'
    case 'secretario':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200'
    case 'tesoureiro':
      return 'bg-amber-100 text-amber-800 border-amber-200'
    case 'conselho-deliberativo':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200'
    case 'conselho-fiscal':
      return 'bg-teal-100 text-teal-800 border-teal-200'
    default:
      return 'bg-slate-100 text-slate-800 border-slate-200'
  }
}

export interface GetDiretoriaParams {
  page?: number
  perPage?: number
  search?: string
  cargo?: string
  statusMandato?: 'todos' | 'em_exercicio' | 'encerrados'
  sort?: string
}

/**
 * Busca membros da diretoria paginados, com enriquecimento pelo CPF em members
 */
export async function getDiretoria({
  page = 1,
  perPage = 25,
  search = '',
  cargo = 'todos',
  statusMandato = 'todos',
  sort = '-created',
}: GetDiretoriaParams = {}) {
  const filters: string[] = []

  // Filtro de cargo
  if (cargo && cargo !== 'todos') {
    filters.push(`cargo = '${cargo}'`)
  }

  // Filtro de status do mandato (data_fim vazio = em exercício)
  if (statusMandato === 'em_exercicio') {
    filters.push(`(data_fim = '' || data_fim = null)`)
  } else if (statusMandato === 'encerrados') {
    filters.push(`data_fim != '' && data_fim != null`)
  }

  // Filtro direto no diretoria caso search seja CPF numérico
  const sTrim = search.trim()
  const sOnlyDigits = sTrim.replace(/\D/g, '')

  let prefilteredCpfs: string[] | null = null

  // Se a busca tem texto e não é puramente dígitos de CPF, vamos procurar associados correspondentes no members
  if (sTrim) {
    if (sOnlyDigits.length >= 3) {
      filters.push(`(cpf ~ '${sOnlyDigits}' || cpf ~ '${sTrim}')`)
    } else {
      // Busca por nome do associado: primeiro consulta members para pegar os CPFs
      try {
        const matchingMembers = await pb.collection('members').getList<Member>(1, 100, {
          filter: `nome ~ '${sTrim.replace(/'/g, "\\'")}'`,
          fields: 'cpf',
        })
        const cpfs = matchingMembers.items
          .map((m) => normalizeCpf(m.cpf))
          .filter((c): c is string => Boolean(c))

        if (cpfs.length > 0) {
          prefilteredCpfs = cpfs
          const orList = cpfs.map((c) => `cpf = '${c}'`).join(' || ')
          filters.push(`(${orList})`)
        } else {
          // Nenhum associado tem esse nome, retornar resultado vazio imediatamente
          return {
            page,
            perPage,
            totalItems: 0,
            totalPages: 0,
            items: [],
          }
        }
      } catch (err) {
        console.warn('Erro ao pesquisar associados para diretoria:', err)
      }
    }
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  const res = await pb.collection('diretoria').getList<DiretoriaMember>(page, perPage, {
    filter,
    sort,
  })

  // Enriquecer com dados de associados pelo CPF
  const cpfsToLookup = Array.from(
    new Set(res.items.map((item) => normalizeCpf(item.cpf)).filter(Boolean)),
  )

  let membersMap: Record<string, Member> = {}
  if (cpfsToLookup.length > 0) {
    try {
      const orFilter = cpfsToLookup.map((c) => `cpf ~ '${c}'`).join(' || ')
      const members = await pb.collection('members').getFullList<Member>({
        filter: orFilter,
        fields:
          'id,controle,categoria,cpf,nome,dtanasc,endereco,numero,bairro,compl,cidade,estado,cep,telefone,email,formadesconto,banco,agencia,conta,valormensal,vinculo',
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
      console.warn('Falha ao enriquecer diretoria com membros:', err)
    }
  }

  const enrichedItems: DiretoriaMember[] = res.items.map((item) => {
    const norm = normalizeCpf(item.cpf)
    return {
      ...item,
      associado: norm ? membersMap[norm] : undefined,
    }
  })

  return {
    ...res,
    items: enrichedItems,
  }
}

/**
 * Verifica se o CPF já possui um cargo ativo (sem data_fim) na diretoria.
 * Retorna o registro conflitante se houver, ou null se estiver livre.
 */
export async function checkActiveCargo(
  cpf: string,
  excludeRecordId?: string,
): Promise<DiretoriaMember | null> {
  const normCpf = normalizeCpf(cpf)
  if (!normCpf) return null

  try {
    const list = await pb.collection('diretoria').getFullList<DiretoriaMember>({
      filter: `cpf ~ '${normCpf}' || cpf = '${normCpf}'`,
    })

    const active = list.find((item) => {
      if (excludeRecordId && item.id === excludeRecordId) return false
      // Sem data_fim ou data_fim vazia = mandato atual/ativo
      return !item.data_fim || item.data_fim.trim() === ''
    })

    return active || null
  } catch (err) {
    console.error('Erro ao verificar cargo ativo do CPF:', err)
    return null
  }
}

/**
 * Busca associado pelo CPF exato (com ou sem máscara)
 */
export async function findMemberByCpf(cpf: string): Promise<Member | null> {
  const normCpf = normalizeCpf(cpf)
  if (!normCpf) return null
  try {
    const record = await pb
      .collection('members')
      .getFirstListItem<Member>(`cpf ~ '${normCpf}' || cpf = '${cpf}'`)
    return record
  } catch {
    return null
  }
}

/**
 * Busca sugestões de associados para o autocomplete por nome ou CPF
 */
export async function searchMembersAutocomplete(query: string): Promise<Member[]> {
  const q = query.trim()
  if (!q || q.length < 2) return []

  const digits = q.replace(/\D/g, '')
  const safeQ = q.replace(/'/g, "\\'")

  let filter = `nome ~ '${safeQ}'`
  if (digits.length >= 3) {
    filter = `(nome ~ '${safeQ}' || cpf ~ '${digits}' || cpf ~ '${safeQ}')`
  }

  try {
    const res = await pb.collection('members').getList<Member>(1, 15, {
      filter,
      sort: 'nome',
      fields:
        'id,controle,categoria,cpf,nome,endereco,numero,bairro,compl,cidade,estado,cep,telefone,email,formadesconto,vinculo,valormensal',
    })
    return res.items
  } catch (err) {
    console.error('Erro ao buscar sugestões de associados:', err)
    return []
  }
}

/**
 * Cria um registro de membro da diretoria.
 * Pode opcionalmente atualizar o vínculo do associado para 'diretoria'.
 */
export async function createDiretoriaMember(
  data: {
    cpf: string
    cargo: CargoDiretoria
    data_inicio?: string
    data_fim?: string
    registrado_por?: string
  },
  options?: {
    atualizarVinculoAssociado?: boolean
  },
): Promise<DiretoriaMember> {
  const normCpf = normalizeCpf(data.cpf)
  if (!normCpf) {
    throw new Error('CPF inválido ou não informado.')
  }

  // Validação: não permitir dois cargos simultâneos (data_fim vazia)
  const activeRecord = await checkActiveCargo(normCpf)
  if (activeRecord && (!data.data_fim || data.data_fim.trim() === '')) {
    const cargoNome = getCargoLabel(activeRecord.cargo)
    throw new Error(
      `Este associado (CPF ${formatCpf(normCpf)}) já ocupa o cargo de ${cargoNome} em mandato vigente. Encerre o mandato anterior informando a Data Fim antes de cadastrar novo cargo.`,
    )
  }

  const payload = {
    cpf: normCpf,
    cargo: data.cargo,
    data_inicio: data.data_inicio || null,
    data_fim: data.data_fim || null,
    registrado_por: data.registrado_por || '',
  }

  const created = await pb.collection('diretoria').create<DiretoriaMember>(payload)

  // Atualiza vínculo do associado para diretoria caso solicitado
  if (options?.atualizarVinculoAssociado) {
    try {
      const member = await findMemberByCpf(normCpf)
      if (member && member.vinculo !== 'diretoria') {
        await pb.collection('members').update(member.id, {
          vinculo: 'diretoria',
          usuario_alteracao: data.registrado_por || 'Sistema',
          data_alteracao: new Date().toISOString(),
        })
      }
    } catch (err) {
      console.warn('Não foi possível atualizar o vínculo do associado:', err)
    }
  }

  return created
}

/**
 * Atualiza um registro de membro da diretoria
 */
export async function updateDiretoriaMember(
  id: string,
  data: {
    cpf?: string
    cargo?: CargoDiretoria
    data_inicio?: string
    data_fim?: string
    registrado_por?: string
  },
): Promise<DiretoriaMember> {
  const payload: Record<string, unknown> = {}

  if (data.cargo !== undefined) payload.cargo = data.cargo
  if (data.data_inicio !== undefined) payload.data_inicio = data.data_inicio || null
  if (data.data_fim !== undefined) payload.data_fim = data.data_fim || null
  if (data.registrado_por !== undefined) payload.registrado_por = data.registrado_por

  if (data.cpf !== undefined) {
    const normCpf = normalizeCpf(data.cpf)
    if (!normCpf) throw new Error('CPF inválido')
    payload.cpf = normCpf

    // Se estiver sem data_fim, verifica se o CPF já tem outro cargo ativo
    if (!data.data_fim || data.data_fim.trim() === '') {
      const activeRecord = await checkActiveCargo(normCpf, id)
      if (activeRecord) {
        const cargoNome = getCargoLabel(activeRecord.cargo)
        throw new Error(
          `Este associado já ocupa o cargo de ${cargoNome} em mandato vigente. Encerre o mandato anterior antes de continuar.`,
        )
      }
    }
  }

  return await pb.collection('diretoria').update<DiretoriaMember>(id, payload)
}

/**
 * Exclui um registro da diretoria.
 * Pode opcionalmente reverter o vínculo do associado de 'diretoria' para 'associado'.
 */
export async function deleteDiretoriaMember(
  id: string,
  options?: {
    reverterVinculoAssociado?: boolean
    cpf?: string
  },
): Promise<boolean> {
  const result = await pb.collection('diretoria').delete(id)

  if (options?.reverterVinculoAssociado && options.cpf) {
    try {
      const member = await findMemberByCpf(options.cpf)
      // Só reverte se o vínculo for exatamente 'diretoria' (não reverter 'funcionario')
      if (member && member.vinculo === 'diretoria') {
        // Verificar se ele ainda tem algum outro cargo ativo na diretoria
        const remaining = await checkActiveCargo(options.cpf, id)
        if (!remaining) {
          await pb.collection('members').update(member.id, {
            vinculo: 'associado',
            data_alteracao: new Date().toISOString(),
          })
        }
      }
    } catch (err) {
      console.warn('Erro ao reverter vínculo do associado:', err)
    }
  }

  return result
}

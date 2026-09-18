import pb from '@/lib/pocketbase/client'
import { Employee, Member, SituacaoEmployee } from '@/types/association'
import { normalizeCpf, formatCpf, normalizeName } from '@/lib/cpf'
import { checkActiveCargo, getCargoLabel } from '@/services/diretoria'

export { normalizeCpf, formatCpf, normalizeName }

export interface GetEmployeesParams {
  page?: number
  perPage?: number
  search?: string
  situacao?: 'todos' | SituacaoEmployee
  sort?: string
}

export function formatSalario(valor?: number | null): string {
  if (valor === undefined || valor === null || isNaN(valor)) {
    return '-'
  }
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

/**
 * Busca funcionários paginados, com enriquecimento pelo CPF em members
 */
export async function getEmployees({
  page = 1,
  perPage = 25,
  search = '',
  situacao = 'todos',
  sort = '-created',
}: GetEmployeesParams = {}) {
  const filters: string[] = []

  // Filtro de situação
  if (situacao && situacao !== 'todos') {
    filters.push(`situacao = '${situacao}'`)
  }

  const sTrim = search.trim()
  const sOnlyDigits = sTrim.replace(/\D/g, '')

  if (sTrim) {
    if (sOnlyDigits.length >= 3) {
      filters.push(
        `(member_cpf ~ '${sOnlyDigits}' || member_cpf ~ '${sTrim}' || matricula ~ '${sTrim}')`,
      )
    } else {
      // Busca pode ser matrícula ou cargo direto em employees, ou nome do associado em members
      try {
        const matchingMembers = await pb.collection('members').getList<Member>(1, 100, {
          filter: `nome ~ '${sTrim.replace(/'/g, "\\'")}'`,
          fields: 'cpf',
        })
        const cpfs = matchingMembers.items
          .map((m) => normalizeCpf(m.cpf))
          .filter((c): c is string => Boolean(c))

        const searchEscaped = sTrim.replace(/'/g, "\\'")
        const orEmployeesDirect = `matricula ~ '${searchEscaped}' || cargo ~ '${searchEscaped}'`

        if (cpfs.length > 0) {
          const orCpfs = cpfs.map((c) => `member_cpf = '${c}'`).join(' || ')
          filters.push(`(${orCpfs} || ${orEmployeesDirect})`)
        } else {
          // Apenas busca por matricula ou cargo
          filters.push(`(${orEmployeesDirect})`)
        }
      } catch (err) {
        console.warn('Erro ao pesquisar associados para funcionários:', err)
        filters.push(
          `(matricula ~ '${sTrim.replace(/'/g, "\\'")}' || cargo ~ '${sTrim.replace(/'/g, "\\'")}')`,
        )
      }
    }
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  const res = await pb.collection('employees').getList<Employee>(page, perPage, {
    filter,
    sort,
  })

  // Enriquecer com dados de associados pelo CPF
  const cpfsToLookup = Array.from(
    new Set(res.items.map((item) => normalizeCpf(item.member_cpf)).filter(Boolean)),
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
      console.warn('Falha ao enriquecer funcionários com membros:', err)
    }
  }

  const enrichedItems: Employee[] = res.items.map((item) => {
    const norm = normalizeCpf(item.member_cpf)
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
 * Verifica se o CPF já está cadastrado como funcionário ativo
 */
export async function checkActiveEmployee(
  cpf: string,
  excludeRecordId?: string,
): Promise<Employee | null> {
  const normCpf = normalizeCpf(cpf)
  if (!normCpf) return null

  try {
    const list = await pb.collection('employees').getFullList<Employee>({
      filter: `member_cpf ~ '${normCpf}' || member_cpf = '${normCpf}'`,
    })

    const active = list.find((item) => {
      if (excludeRecordId && item.id === excludeRecordId) return false
      return item.situacao === 'ativo'
    })

    return active || null
  } catch (err) {
    console.error('Erro ao verificar funcionário ativo por CPF:', err)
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

export interface CreateEmployeeInput {
  member_cpf: string
  matricula?: string
  cargo?: string
  salario?: number
  data_admissao?: string
  situacao?: SituacaoEmployee
  observacoes?: string
}

export interface UpdateEmployeeInput {
  member_cpf?: string
  matricula?: string
  cargo?: string
  salario?: number | null
  data_admissao?: string | null
  situacao?: SituacaoEmployee
  observacoes?: string
}

/**
 * Cria registro de funcionário vinculado a associado.
 * Oferece opção de atualizar vínculo do associado para 'funcionario' (isenção automática).
 */
export async function createEmployee(
  data: CreateEmployeeInput,
  options?: {
    atualizarVinculoAssociado?: boolean
    registradoPor?: string
  },
): Promise<Employee> {
  const normCpf = normalizeCpf(data.member_cpf)
  if (!normCpf) {
    throw new Error('CPF inválido ou não informado.')
  }

  // Validação: não permitir duplicar funcionário ativo
  const existingActive = await checkActiveEmployee(normCpf)
  if (existingActive) {
    throw new Error(
      `Este associado (CPF ${formatCpf(normCpf)}) já está cadastrado como funcionário ativo no sistema.`,
    )
  }

  const payload = {
    member_cpf: normCpf,
    matricula: data.matricula?.trim() || '',
    cargo: data.cargo?.trim() || '',
    salario: typeof data.salario === 'number' && !isNaN(data.salario) ? data.salario : null,
    data_admissao: data.data_admissao || null,
    situacao: data.situacao || 'ativo',
    observacoes: data.observacoes?.trim() || '',
  }

  const created = await pb.collection('employees').create<Employee>(payload)

  // Atualiza vínculo do associado para 'funcionario' se solicitado
  if (options?.atualizarVinculoAssociado) {
    try {
      const member = await findMemberByCpf(normCpf)
      if (member && member.vinculo !== 'funcionario') {
        await pb.collection('members').update(member.id, {
          vinculo: 'funcionario',
          usuario_alteracao: options.registradoPor || 'Sistema',
          data_alteracao: new Date().toISOString(),
        })
      }
    } catch (err) {
      console.warn('Não foi possível atualizar o vínculo do associado para funcionario:', err)
    }
  }

  return created
}

/**
 * Atualiza um registro de funcionário
 */
export async function updateEmployee(
  id: string,
  data: UpdateEmployeeInput,
  options?: {
    atualizarVinculoAssociado?: boolean
    registradoPor?: string
  },
): Promise<Employee> {
  const payload: Record<string, unknown> = {}

  if (data.matricula !== undefined) payload.matricula = data.matricula.trim()
  if (data.cargo !== undefined) payload.cargo = data.cargo.trim()
  if (data.salario !== undefined) {
    payload.salario = typeof data.salario === 'number' && !isNaN(data.salario) ? data.salario : null
  }
  if (data.data_admissao !== undefined) payload.data_admissao = data.data_admissao || null
  if (data.situacao !== undefined) payload.situacao = data.situacao
  if (data.observacoes !== undefined) payload.observacoes = data.observacoes.trim()

  if (data.member_cpf !== undefined) {
    const normCpf = normalizeCpf(data.member_cpf)
    if (!normCpf) throw new Error('CPF inválido')
    payload.member_cpf = normCpf

    // Se a situação for ativa, valida duplicidade em outro registro
    const targetSituacao = data.situacao || 'ativo'
    if (targetSituacao === 'ativo') {
      const existing = await checkActiveEmployee(normCpf, id)
      if (existing) {
        throw new Error(
          `Este associado (CPF ${formatCpf(normCpf)}) já está cadastrado como funcionário ativo em outro registro.`,
        )
      }
    }
  } else if (data.situacao === 'ativo') {
    // Busca o registro atual para pegar o CPF e validar conflito
    try {
      const current = await pb.collection('employees').getOne<Employee>(id)
      const existing = await checkActiveEmployee(current.member_cpf, id)
      if (existing) {
        throw new Error(
          `Este associado já está cadastrado como funcionário ativo em outro registro.`,
        )
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('outro registro')) throw err
    }
  }

  const updated = await pb.collection('employees').update<Employee>(id, payload)

  if (options?.atualizarVinculoAssociado) {
    try {
      const cpfToFind = (payload.member_cpf as string) || updated.member_cpf
      const member = await findMemberByCpf(cpfToFind)
      if (member && member.vinculo !== 'funcionario') {
        await pb.collection('members').update(member.id, {
          vinculo: 'funcionario',
          usuario_alteracao: options.registradoPor || 'Sistema',
          data_alteracao: new Date().toISOString(),
        })
      }
    } catch (err) {
      console.warn('Não foi possível sincronizar o vínculo do associado:', err)
    }
  }

  return updated
}

/**
 * Exclui um funcionário com opção de reverter o vínculo do associado para 'associado'
 */
export async function deleteEmployee(
  id: string,
  options?: {
    reverterVinculoAssociado?: boolean
    cpf?: string
  },
): Promise<boolean> {
  const result = await pb.collection('employees').delete(id)

  if (options?.reverterVinculoAssociado && options.cpf) {
    try {
      const member = await findMemberByCpf(options.cpf)
      // Só reverte se o vínculo atual for 'funcionario'
      if (member && member.vinculo === 'funcionario') {
        // Verificar se resta algum outro registro de funcionário ativo para este CPF
        const remaining = await checkActiveEmployee(options.cpf, id)
        if (!remaining) {
          await pb.collection('members').update(member.id, {
            vinculo: 'associado',
            data_alteracao: new Date().toISOString(),
          })
        }
      }
    } catch (err) {
      console.warn('Erro ao reverter vínculo do associado após exclusão de funcionário:', err)
    }
  }

  return result
}

/**
 * Helper para checar se o associado tem cargo ativo na diretoria
 */
export async function checkDiretoriaCargo(cpf: string) {
  const activeDiretoria = await checkActiveCargo(cpf)
  if (activeDiretoria) {
    return {
      hasCargo: true,
      cargoLabel: getCargoLabel(activeDiretoria.cargo),
      record: activeDiretoria,
    }
  }
  return { hasCargo: false, cargoLabel: '', record: null }
}

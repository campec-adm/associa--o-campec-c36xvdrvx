import pb from '@/lib/pocketbase/client'
import { Employee, Member, SituacaoEmployee, EmployeeListItem } from '@/types/association'
import { normalizeCpf, formatCpf, normalizeName } from '@/lib/cpf'
import { checkActiveCargo, getCargoLabel } from '@/services/diretoria'

export { normalizeCpf, formatCpf, normalizeName }

export interface GetEmployeesParams {
  page?: number
  perPage?: number
  search?: string
  situacao?: 'todos' | SituacaoEmployee | 'sem_complemento'
  sort?: string
}

export interface GetEmployeesResult {
  page: number
  perPage: number
  totalItems: number
  totalPages: number
  items: EmployeeListItem[]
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
 * Busca o Quadro de Funcionários derivado da tabela de Associados (`members` com vinculo = 'funcionario' e ativos),
 * enriquecido com os dados complementares de `employees`.
 */
export async function getEmployees({
  page = 1,
  perPage = 25,
  search = '',
  situacao = 'todos',
  sort = 'nome',
}: GetEmployeesParams = {}): Promise<GetEmployeesResult> {
  // 1. Busca todos os registros de `employees` para complementar e identificar CPFs já cadastrados
  let employeesRecords: Employee[] = []
  try {
    employeesRecords = await pb.collection('employees').getFullList<Employee>({
      sort: '-created',
    })
  } catch (err) {
    console.warn('Aviso: falha ao buscar registros complementares de employees:', err)
  }

  // 2. Busca todos os associados que são funcionários:
  // - Podem ter vinculo = 'funcionario'
  // - OU categoria = 10 (FUNC CAMPEC)
  // - OU constarem na coleção `employees`
  // Filtrando apenas membros em atividade (sem exclusão)
  const activeExclusionFilter = `(data_exclusao = '' || data_exclusao = null) && (motivo_exclusao = '' || motivo_exclusao = null)`
  const memberFilter = `(vinculo = 'funcionario' || categoria = 10 || categoria = '10') && ${activeExclusionFilter}`

  let members: Member[] = []
  try {
    members = await pb.collection('members').getFullList<Member>({
      filter: memberFilter,
      sort: 'nome',
    })
  } catch (err) {
    console.warn(
      'Erro ao buscar associados funcionários pelo filtro completo, tentando fallback por categoria e vínculo:',
      err,
    )
    try {
      const fallbackList = await pb.collection('members').getFullList<Member>({
        filter: `vinculo = 'funcionario' || categoria = 10 || categoria = '10'`,
        sort: 'nome',
      })
      members = fallbackList.filter((m) => !m.data_exclusao && !m.motivo_exclusao)
    } catch (err2) {
      console.warn('Fallback parcial falhou, buscando members sem filtro de categoria:', err2)
    }
  }

  // Também verificar se há CPFs na coleção employees que não vieram pela busca de categoria 10 ou vinculo
  const loadedCpfs = new Set(members.map((m) => normalizeCpf(m.cpf)).filter(Boolean))
  const missingCpfs = employeesRecords
    .map((e) => normalizeCpf(e.member_cpf))
    .filter((cpf): cpf is string => Boolean(cpf) && !loadedCpfs.has(cpf))

  if (missingCpfs.length > 0) {
    try {
      // Buscar associados correspondentes aos CPFs faltantes
      const orFilter = missingCpfs.map((c) => `cpf ~ '${c}' || cpf = '${c}'`).join(' || ')
      const extraMembers = await pb.collection('members').getFullList<Member>({
        filter: `(${orFilter}) && ${activeExclusionFilter}`,
      })
      for (const em of extraMembers) {
        const norm = normalizeCpf(em.cpf)
        if (norm && !loadedCpfs.has(norm) && !em.data_exclusao && !em.motivo_exclusao) {
          members.push(em)
          loadedCpfs.add(norm)
        }
      }
    } catch (errExtra) {
      console.warn(
        'Aviso: falha ao buscar associados complementares de employees por CPF:',
        errExtra,
      )
    }
  }

  // Mapeia os registros de employees pelo CPF normalizado (pode haver mais de um; preferir ativo ou mais recente)
  const empMap = new Map<string, Employee>()
  for (const emp of employeesRecords) {
    const norm = normalizeCpf(emp.member_cpf)
    if (!norm) continue
    const existing = empMap.get(norm)
    if (!existing) {
      empMap.set(norm, emp)
    } else {
      // Priorizar registro ativo
      if (existing.situacao !== 'ativo' && emp.situacao === 'ativo') {
        empMap.set(norm, emp)
      }
    }
  }

  // 3. Montar a lista unificada de EmployeeListItem
  const allItems: EmployeeListItem[] = members.map((m) => {
    const normCpf = normalizeCpf(m.cpf) || ''
    const emp = normCpf ? empMap.get(normCpf) : undefined

    return {
      id: m.id,
      memberId: m.id,
      cpf: normCpf,
      nome: m.nome,
      controle: m.controle,
      endereco: m.endereco,
      numero: m.numero,
      compl: m.compl,
      bairro: m.bairro,
      cidade: m.cidade,
      estado: m.estado,
      cep: m.cep,
      telefone: m.telefone,
      email: m.email,
      formadesconto: m.formadesconto,
      valormensal: m.valormensal,
      vinculo: m.vinculo || 'funcionario',
      isento: true, // todo vinculo funcionario é isento
      data_exclusao: m.data_exclusao,
      motivo_exclusao: m.motivo_exclusao,
      data_inclusao: m.data_inclusao,
      created: m.created,
      updated: m.updated,

      // Complementos de employees
      employeeId: emp?.id,
      matricula: emp?.matricula || '',
      cargo: emp?.cargo || '',
      salario: emp?.salario !== undefined ? emp.salario : null,
      data_admissao: emp?.data_admissao || '',
      situacao: emp ? emp.situacao : 'ativo', // default ativo se já é funcionário no member
      observacoes: emp?.observacoes || '',
      hasEmployeeRecord: Boolean(emp),

      member: m,
      employee: emp,
    }
  })

  // 4. Aplicar filtros em memória: busca textual e situação
  let filtered = allItems

  const sTrim = search.trim().toLowerCase()
  const sDigits = sTrim.replace(/\D/g, '')
  const sNorm = normalizeName(sTrim)

  if (sTrim) {
    filtered = filtered.filter((item) => {
      const itemNomeNorm = normalizeName(item.nome || '').toLowerCase()
      const itemNomeRaw = (item.nome || '').toLowerCase()
      const matchNome =
        itemNomeNorm.includes(sNorm) ||
        itemNomeRaw.includes(sTrim) ||
        sTrim.split(/\s+/).every((part) => itemNomeNorm.includes(normalizeName(part)))

      const itemCargoNorm = normalizeName(item.cargo || '').toLowerCase()
      const matchCargo =
        itemCargoNorm.includes(sNorm) || (item.cargo || '').toLowerCase().includes(sTrim)

      const matchMatricula = item.matricula ? item.matricula.toLowerCase().includes(sTrim) : false

      const itemCpfRaw = item.cpf || ''
      const itemCpfDigits = itemCpfRaw.replace(/\D/g, '')
      const matchCpf =
        (sDigits.length > 0 && itemCpfDigits.includes(sDigits)) ||
        itemCpfRaw.includes(sTrim) ||
        formatCpf(itemCpfDigits).includes(sTrim)

      const matchControle = item.controle ? String(item.controle).includes(sTrim) : false
      const matchCidade = item.cidade
        ? normalizeName(item.cidade).toLowerCase().includes(sNorm)
        : false
      const matchEmail = item.email ? item.email.toLowerCase().includes(sTrim) : false

      return (
        matchNome ||
        matchCargo ||
        matchMatricula ||
        matchCpf ||
        matchControle ||
        matchCidade ||
        matchEmail
      )
    })
  }

  if (situacao && situacao !== 'todos') {
    if (situacao === 'sem_complemento') {
      filtered = filtered.filter((item) => !item.hasEmployeeRecord)
    } else {
      filtered = filtered.filter((item) => {
        // Se tem registro em employees, compara item.situacao
        // Se não tem registro complementar, é considerado 'ativo' pelo vínculo no associado
        const currentSit = item.hasEmployeeRecord ? item.situacao : 'ativo'
        return currentSit === situacao
      })
    }
  }

  // 5. Ordenação
  filtered.sort((a, b) => {
    let order = 0
    const cleanSort = sort.startsWith('-') ? sort.slice(1) : sort
    const isDesc = sort.startsWith('-')

    switch (cleanSort) {
      case 'nome': {
        order = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })
        break
      }
      case 'matricula': {
        const matA = a.matricula || ''
        const matB = b.matricula || ''
        order = matA.localeCompare(matB, 'pt-BR', { sensitivity: 'base' })
        break
      }
      case 'cargo': {
        const carA = a.cargo || ''
        const carB = b.cargo || ''
        order = carA.localeCompare(carB, 'pt-BR', { sensitivity: 'base' })
        break
      }
      case 'salario': {
        const salA = a.salario || 0
        const salB = b.salario || 0
        order = salA - salB
        break
      }
      case 'data_admissao': {
        const dtA = a.data_admissao || ''
        const dtB = b.data_admissao || ''
        order = dtA.localeCompare(dtB)
        break
      }
      case 'situacao': {
        const sitA = a.situacao || ''
        const sitB = b.situacao || ''
        order = sitA.localeCompare(sitB)
        break
      }
      case 'controle': {
        const cA = a.controle || 0
        const cB = b.controle || 0
        order = cA - cB
        break
      }
      case 'created':
      default: {
        order = (a.created || '').localeCompare(b.created || '')
        break
      }
    }

    return isDesc ? -order : order
  })

  // 6. Paginação
  const totalItems = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const startIndex = (safePage - 1) * perPage
  const paginatedItems = filtered.slice(startIndex, startIndex + perPage)

  return {
    page: safePage,
    perPage,
    totalItems,
    totalPages,
    items: paginatedItems,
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
 * Cria ou complementa registro de funcionário vinculado a associado.
 * Garante que o vínculo do associado seja 'funcionario' (isenção automática).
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

  // Validação: não permitir duplicar funcionário ativo na tabela employees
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

  // Sempre sincroniza o vínculo do associado para 'funcionario' caso ainda não seja
  try {
    const member = await findMemberByCpf(normCpf)
    if (member && member.vinculo !== 'funcionario') {
      await pb.collection('members').update(member.id, {
        vinculo: 'funcionario',
        usuario_alteracao: options?.registradoPor || 'Sistema',
        data_alteracao: new Date().toISOString(),
      })
    }
  } catch (err) {
    console.warn('Não foi possível atualizar o vínculo do associado para funcionario:', err)
  }

  return created
}

/**
 * Atualiza ou cria o complemento de um funcionário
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
 * Remove o vínculo de funcionário do associado (revertendo para 'associado')
 * e exclui o registro complementar em `employees` (se existir).
 */
export async function removeEmployeeRole(
  memberId: string,
  options?: {
    employeeId?: string
    cpf?: string
    reverterVinculo?: boolean
    registradoPor?: string
  },
): Promise<boolean> {
  // 1. Reverter o vínculo do member para 'associado' se solicitado
  if (options?.reverterVinculo !== false) {
    try {
      await pb.collection('members').update(memberId, {
        vinculo: 'associado',
        usuario_alteracao: options?.registradoPor || 'Sistema',
        data_alteracao: new Date().toISOString(),
      })
    } catch (err) {
      console.error('Erro ao reverter vínculo em members:', err)
      throw err
    }
  }

  // 2. Se houver registro em employees, deletar
  if (options?.employeeId) {
    try {
      await pb.collection('employees').delete(options.employeeId)
    } catch (err) {
      console.warn('Aviso: falha ao remover registro de employees:', err)
    }
  } else if (options?.cpf) {
    const norm = normalizeCpf(options.cpf)
    if (norm) {
      try {
        const matches = await pb.collection('employees').getFullList<Employee>({
          filter: `member_cpf = '${norm}' || member_cpf ~ '${norm}'`,
        })
        for (const m of matches) {
          await pb.collection('employees').delete(m.id)
        }
      } catch (err) {
        console.warn('Aviso: falha ao limpar registros de employees por CPF:', err)
      }
    }
  }

  return true
}

/**
 * Exclui um funcionário com opção de reverter o vínculo do associado para 'associado'
 * (Mantido para compatibilidade com chamadas existentes)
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

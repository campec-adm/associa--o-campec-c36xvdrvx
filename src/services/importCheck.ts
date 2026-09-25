import pb from '@/lib/pocketbase/client'
import { Member, Dependent } from '@/types/association'
import { normalizeCpf, isValidCpf, normalizeName, normalizeControle } from '@/lib/cpf'

export type DuplicateStatus = 'new' | 'file_duplicate' | 'db_duplicate'

export interface RowPrecheckMember {
  rowIndex: number // 1-based (conforme visualização do usuário na planilha, linha 2 em diante ou 1..N)
  status: DuplicateStatus
  conflictReason?: string
  conflictingRowIndex?: number
  conflictingDbMember?: Member
  normalizedCpf: string
  normalizedControle?: number
  name: string
}

export interface RowPrecheckDependent {
  rowIndex: number
  status: DuplicateStatus
  conflictReason?: string
  conflictingRowIndex?: number
  conflictingDbDependent?: Dependent
  normalizedTitularCpf: string
  normalizedDepCpf: string
  normalizedName: string
  name: string
  allowHomonym?: boolean
}

/**
 * Consulta membros no PocketBase a partir de listas de CPFs e Controles em lotes
 */
export async function lookupExistingMembers(
  cpfs: string[],
  controles: number[],
): Promise<{
  byCpf: Map<string, Member>
  byControle: Map<number, Member>
}> {
  const byCpf = new Map<string, Member>()
  const byControle = new Map<number, Member>()

  const uniqueCpfs = Array.from(new Set(cpfs.filter(Boolean)))
  const uniqueControles = Array.from(new Set(controles.filter((c) => !!c)))

  // PocketBase suporta filtros com '||'. Para não estourar a URL, particionamos em blocos de 40.
  const CHUNK_SIZE = 40

  for (let i = 0; i < uniqueCpfs.length; i += CHUNK_SIZE) {
    const chunk = uniqueCpfs.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((c) => `cpf = '${c}'`).join(' || ')
    if (!filter) continue
    try {
      const records = await pb.collection('members').getFullList<Member>({ filter })
      records.forEach((m) => {
        const norm = normalizeCpf(m.cpf)
        if (norm) byCpf.set(norm, m)
      })
    } catch (err) {
      console.warn('Erro ao consultar CPFs em lote:', err)
    }
  }

  for (let i = 0; i < uniqueControles.length; i += CHUNK_SIZE) {
    const chunk = uniqueControles.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((c) => `controle = ${c}`).join(' || ')
    if (!filter) continue
    try {
      const records = await pb.collection('members').getFullList<Member>({ filter })
      records.forEach((m) => {
        const ctrl = normalizeControle(m.controle)
        if (ctrl) byControle.set(ctrl, m)
      })
    } catch (err) {
      console.warn('Erro ao consultar Controles em lote:', err)
    }
  }

  return { byCpf, byControle }
}

/**
 * Consulta dependentes no PocketBase vinculados aos CPFs de titulares presentes no arquivo
 */
export async function lookupExistingDependents(
  titularCpfs: string[],
): Promise<Map<string, Dependent[]>> {
  const result = new Map<string, Dependent[]>()
  const uniqueCpfs = Array.from(new Set(titularCpfs.filter(Boolean)))
  const CHUNK_SIZE = 40

  for (let i = 0; i < uniqueCpfs.length; i += CHUNK_SIZE) {
    const chunk = uniqueCpfs.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((c) => `cpf_titular = '${c}'`).join(' || ')
    if (!filter) continue
    try {
      const records = await pb.collection('dependents').getFullList<Dependent>({ filter })
      records.forEach((dep) => {
        const normTitular = normalizeCpf(dep.cpf_titular)
        if (!normTitular) return
        const list = result.get(normTitular) || []
        list.push(dep)
        result.set(normTitular, list)
      })
    } catch (err) {
      console.warn('Erro ao consultar dependentes em lote:', err)
    }
  }

  return result
}

/**
 * Realiza pré-checagem completa de linhas de associados do CSV
 */
export async function precheckMembersCsv(
  rows: Record<string, string>[],
  mappings: Record<string, string>,
): Promise<RowPrecheckMember[]> {
  const cpfCol = mappings['cpf']
  const controleCol = mappings['controle']
  const nomeCol = mappings['nome']

  const rawExtracted = rows.map((row, idx) => {
    const rawCpf = cpfCol ? row[cpfCol] : ''
    const rawControle = controleCol ? row[controleCol] : ''
    const rawNome = nomeCol ? row[nomeCol] : ''

    const cleanCpf = normalizeCpf(rawCpf)
    const cleanCtrl = normalizeControle(rawControle)

    return {
      rowIndex: idx + 1,
      name: (rawNome || '').trim(),
      normalizedCpf: cleanCpf,
      normalizedControle: cleanCtrl,
    }
  })

  // Consulta no banco PocketBase
  const allCpfs = rawExtracted.map((r) => r.normalizedCpf).filter(Boolean)
  const allControles = rawExtracted
    .map((r) => r.normalizedControle)
    .filter((c): c is number => c !== undefined)

  const { byCpf, byControle } = await lookupExistingMembers(allCpfs, allControles)

  // Rastreamento no arquivo para duplicatas internas
  const seenCpfRow = new Map<string, number>()
  const seenControleRow = new Map<number, number>()

  const results: RowPrecheckMember[] = []

  for (const item of rawExtracted) {
    let status: DuplicateStatus = 'new'
    let conflictReason: string | undefined
    let conflictingRowIndex: number | undefined
    let conflictingDbMember: Member | undefined

    // 1. Verifica duplicidade interna no arquivo CSV
    if (item.normalizedCpf && seenCpfRow.has(item.normalizedCpf)) {
      status = 'file_duplicate'
      conflictingRowIndex = seenCpfRow.get(item.normalizedCpf)
      conflictReason = `Mesmo CPF repetido na linha ${conflictingRowIndex}`
    } else if (item.normalizedControle && seenControleRow.has(item.normalizedControle)) {
      status = 'file_duplicate'
      conflictingRowIndex = seenControleRow.get(item.normalizedControle)
      conflictReason = `Mesmo controle repetido na linha ${conflictingRowIndex}`
    }

    if (item.normalizedCpf && !seenCpfRow.has(item.normalizedCpf)) {
      seenCpfRow.set(item.normalizedCpf, item.rowIndex)
    }
    if (item.normalizedControle && !seenControleRow.has(item.normalizedControle)) {
      seenControleRow.set(item.normalizedControle, item.rowIndex)
    }

    // 2. Validação de CPF válido
    if (status === 'new') {
      if (!item.normalizedCpf) {
        status = 'file_duplicate' // ou marcado como conflito
        conflictReason = 'CPF ausente ou vazio'
      } else if (!isValidCpf(item.normalizedCpf)) {
        conflictReason = 'CPF inválido (dígitos verificadores incorretos)'
      }
    }

    // 3. Se não é duplicata interna, verifica se já existe no banco de dados (members)
    if (status === 'new') {
      if (item.normalizedCpf && byCpf.has(item.normalizedCpf)) {
        status = 'db_duplicate'
        conflictingDbMember = byCpf.get(item.normalizedCpf)
        conflictReason = `CPF já cadastrado: ${conflictingDbMember?.nome || 'Associado'}`
      } else if (item.normalizedControle && byControle.has(item.normalizedControle)) {
        status = 'db_duplicate'
        conflictingDbMember = byControle.get(item.normalizedControle)
        conflictReason = `Controle ${item.normalizedControle} já pertence a: ${conflictingDbMember?.nome || 'Associado'}`
      }
    }

    results.push({
      rowIndex: item.rowIndex,
      status,
      conflictReason,
      conflictingRowIndex,
      conflictingDbMember,
      normalizedCpf: item.normalizedCpf,
      normalizedControle: item.normalizedControle,
      name: item.name,
    })
  }

  return results
}

/**
 * Realiza pré-checagem completa de linhas de dependentes do CSV
 */
export async function precheckDependentsCsv(
  rows: Record<string, string>[],
  mappings: Record<string, string>,
): Promise<RowPrecheckDependent[]> {
  const titularCol = mappings['cpf_titular']
  const depCpfCol = mappings['cpf_dep']
  const nomeCol = mappings['nome']

  const rawExtracted = rows.map((row, idx) => {
    const rawTitular = titularCol ? row[titularCol] : ''
    const rawDepCpf = depCpfCol ? row[depCpfCol] : ''
    const rawNome = nomeCol ? row[nomeCol] : ''

    const cleanTitular = normalizeCpf(rawTitular)
    const cleanDepCpf = normalizeCpf(rawDepCpf)
    const normNome = normalizeName(rawNome)

    return {
      rowIndex: idx + 1,
      name: (rawNome || '').trim(),
      normalizedName: normNome,
      normalizedTitularCpf: cleanTitular,
      normalizedDepCpf: cleanDepCpf,
    }
  })

  // Consulta dependentes existentes no banco
  const titularCpfs = rawExtracted.map((r) => r.normalizedTitularCpf).filter(Boolean)
  const existingDepsMap = await lookupExistingDependents(titularCpfs)

  // Rastreamento no arquivo para duplicidade interna
  // chave: titularCpf + '::' + normNome (e titularCpf + '::cpf::' + depCpf)
  const seenDepsInFile = new Map<string, number>()
  const results: RowPrecheckDependent[] = []

  for (const item of rawExtracted) {
    let status: DuplicateStatus = 'new'
    let conflictReason: string | undefined
    let conflictingRowIndex: number | undefined
    let conflictingDbDependent: Dependent | undefined

    const fileKeyByName = `${item.normalizedTitularCpf}::${item.normalizedName}`
    const fileKeyByCpf = item.normalizedDepCpf
      ? `${item.normalizedTitularCpf}::cpf::${item.normalizedDepCpf}`
      : null

    // 1. Duplicidade interna no arquivo
    if (fileKeyByCpf && seenDepsInFile.has(fileKeyByCpf)) {
      status = 'file_duplicate'
      conflictingRowIndex = seenDepsInFile.get(fileKeyByCpf)
      conflictReason = `Mesmo dependente (CPF) repetido na linha ${conflictingRowIndex}`
    } else if (item.normalizedName && seenDepsInFile.has(fileKeyByName)) {
      status = 'file_duplicate'
      conflictingRowIndex = seenDepsInFile.get(fileKeyByName)
      conflictReason = `Mesmo titular + dependente homônimo na linha ${conflictingRowIndex}`
    }

    if (fileKeyByCpf && !seenDepsInFile.has(fileKeyByCpf)) {
      seenDepsInFile.set(fileKeyByCpf, item.rowIndex)
    }
    if (item.normalizedName && !seenDepsInFile.has(fileKeyByName)) {
      seenDepsInFile.set(fileKeyByName, item.rowIndex)
    }

    // 2. Validação de CPFs
    if (status === 'new') {
      if (!item.normalizedTitularCpf || !isValidCpf(item.normalizedTitularCpf)) {
        conflictReason = 'CPF do titular inválido'
      } else if (item.normalizedDepCpf && !isValidCpf(item.normalizedDepCpf)) {
        conflictReason = 'CPF do dependente inválido'
      }
    }

    // 3. Duplicidade com registros já existentes no banco
    if (status === 'new' && item.normalizedTitularCpf) {
      const existingForTitular = existingDepsMap.get(item.normalizedTitularCpf) || []

      const matchedDb = existingForTitular.find((dbDep) => {
        const dbDepCpfNorm = normalizeCpf(dbDep.cpf_dep)
        const dbNameNorm = normalizeName(dbDep.nome)

        // Se ambos têm CPF do dependente cadastrado
        if (item.normalizedDepCpf && dbDepCpfNorm) {
          if (item.normalizedDepCpf === dbDepCpfNorm) return true
        }

        // Se nome é igual
        if (item.normalizedName && dbNameNorm === item.normalizedName) {
          // Se não houver divergência explícita de CPF de dependente
          if (!item.normalizedDepCpf || !dbDepCpfNorm || item.normalizedDepCpf === dbDepCpfNorm) {
            return true
          }
        }
        return false
      })

      if (matchedDb) {
        status = 'db_duplicate'
        conflictingDbDependent = matchedDb
        conflictReason = `Já cadastrado para este titular: ${matchedDb.nome}`
      }
    }

    results.push({
      rowIndex: item.rowIndex,
      status,
      conflictReason,
      conflictingRowIndex,
      conflictingDbDependent,
      normalizedTitularCpf: item.normalizedTitularCpf,
      normalizedDepCpf: item.normalizedDepCpf,
      normalizedName: item.normalizedName,
      name: item.name,
    })
  }

  return results
}

import pb from '@/lib/pocketbase/client'
import { Member, MemberAuditLog } from '@/types/association'
import { normalizeCpf, normalizeControle } from '@/lib/cpf'

export async function getMembers(
  page = 1,
  perPage = 25,
  search = '',
  categoria?: string,
  vinculo?: string,
  sort = 'nome',
  situacao: 'ativos' | 'excluidos' | 'todos' = 'todos',
) {
  const filters: string[] = []

  if (search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    filters.push(`(nome ~ '${s}' || cpf ~ '${s}' || email ~ '${s}')`)
  }

  if (categoria && categoria !== 'todas') {
    filters.push(`categoria = ${Number(categoria)}`)
  }

  if (vinculo && vinculo !== 'todos') {
    filters.push(`vinculo = '${vinculo}'`)
  }

  if (situacao === 'ativos') {
    filters.push(
      "(motivo_exclusao = '' || motivo_exclusao = null) && (data_exclusao = '' || data_exclusao = null)",
    )
  } else if (situacao === 'excluidos') {
    filters.push(
      "(motivo_exclusao != '' && motivo_exclusao != null) || (data_exclusao != '' && data_exclusao != null)",
    )
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('members').getList<Member>(page, perPage, {
    filter,
    sort,
  })
}

export async function getAllMembersSimple() {
  return await pb.collection('members').getFullList<Member>({
    sort: 'nome',
    fields: 'id,nome,cpf,vinculo,valormensal,categoria',
  })
}

export async function getMemberById(id: string) {
  return await pb.collection('members').getOne<Member>(id)
}

export async function createMember(data: Partial<Member>) {
  const payload = { ...data }
  if (data.cpf !== undefined) {
    payload.cpf = normalizeCpf(data.cpf)
  }
  if (data.controle !== undefined) {
    payload.controle = normalizeControle(data.controle)
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  return await pb.collection('members').create<Member>(payload)
}

export async function updateMember(id: string, data: Partial<Member>) {
  const payload = { ...data }
  if (data.cpf !== undefined) {
    payload.cpf = normalizeCpf(data.cpf)
  }
  if (data.controle !== undefined) {
    payload.controle = normalizeControle(data.controle)
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  return await pb.collection('members').update<Member>(id, payload)
}

export async function deleteMember(id: string) {
  return await pb.collection('members').delete(id)
}

export async function getMemberAuditLogs(memberId: string) {
  return await pb.collection('member_audit_log').getList<MemberAuditLog>(1, 100, {
    filter: `member = '${memberId}'`,
    sort: '-created',
  })
}

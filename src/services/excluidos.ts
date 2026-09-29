import pb from '@/lib/pocketbase/client'
import { Excluido, Member } from '@/types/association'
import { normalizeCpf, normalizeControle } from '@/lib/cpf'

export interface GetExcluidosParams {
  page?: number
  perPage?: number
  search?: string
  sort?: string
}

/**
 * Lista registros da coleção `excluidos` com suporte a paginação e busca.
 */
export async function getExcluidos(page = 1, perPage = 25, search = '', sort = '-data_exclusao') {
  const filters: string[] = []

  if (search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    filters.push(`(nome ~ '${s}' || cpf ~ '${s}' || email ~ '${s}' || motivo ~ '${s}')`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('excluidos').getList<Excluido>(page, perPage, {
    filter,
    sort,
  })
}

/**
 * Busca registro de excluído por ID.
 */
export async function getExcluidoById(id: string): Promise<Excluido> {
  return await pb.collection('excluidos').getOne<Excluido>(id)
}

/**
 * Busca registro em `excluidos` por CPF exato ou normalizado.
 */
export async function findExcluidoByCpf(cpf: string): Promise<Excluido | null> {
  const cleanCpf = normalizeCpf(cpf)
  if (!cleanCpf) return null
  try {
    return await pb.collection('excluidos').getFirstListItem<Excluido>(`cpf = '${cleanCpf}'`)
  } catch {
    // Tenta busca flexível
    try {
      const list = await pb.collection('excluidos').getList<Excluido>(1, 1, {
        filter: `cpf ~ '${cleanCpf}'`,
        sort: '-created',
      })
      return list.items[0] || null
    } catch {
      return null
    }
  }
}

/**
 * Busca registro em `excluidos` por código de controle.
 */
export async function findExcluidoByControle(controle: number): Promise<Excluido | null> {
  if (!controle) return null
  try {
    return await pb.collection('excluidos').getFirstListItem<Excluido>(`controle = ${controle}`)
  } catch {
    return null
  }
}

/**
 * Busca híbrida em `excluidos` por termo de pesquisa (CPF, nome ou e-mail).
 * Retorna os primeiros registros correspondentes para fallback na busca de associados.
 */
export async function searchExcluidos(query: string, limit = 5): Promise<Excluido[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const cleanCpf = normalizeCpf(trimmed)
  const filters: string[] = []

  if (cleanCpf && cleanCpf.length >= 8) {
    filters.push(`cpf ~ '${cleanCpf}'`)
  }

  const s = trimmed.replace(/'/g, "\\'")
  filters.push(`nome ~ '${s}'`)

  const num = Number(trimmed)
  if (!isNaN(num) && num > 0) {
    filters.push(`controle = ${num}`)
  }

  try {
    const res = await pb.collection('excluidos').getList<Excluido>(1, limit, {
      filter: filters.join(' || '),
      sort: '-data_exclusao',
    })
    return res.items
  } catch (err) {
    console.warn('Erro ao pesquisar excluídos:', err)
    return []
  }
}

/**
 * Cria diretamente um registro em `excluidos` (utilizado pelo importador CSV).
 */
export async function createExcluido(data: Partial<Excluido>): Promise<Excluido> {
  const payload: Record<string, unknown> = { ...data }
  if (data.cpf !== undefined) {
    payload.cpf = normalizeCpf(data.cpf)
  }
  if (data.controle !== undefined) {
    payload.controle = normalizeControle(data.controle)
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  if (data.motivo !== undefined) {
    payload.motivo = data.motivo.trim().toUpperCase()
  }
  return await pb.collection('excluidos').create<Excluido>(payload)
}

/**
 * Transferência atômica de associado para a coleção de excluídos:
 * 1. Tenta chamar o endpoint de backend transacional `/backend/v1/members/excluir`.
 * 2. Se o endpoint retornar erro de rota ou não estiver disponível, realiza a sequência
 *    create-then-delete segura: cria em `excluidos` e SOMENTE APÓS sucesso remove de `members`.
 *    Se o create falhar, NÃO remove de members e lança o erro.
 */
export async function transferMemberToExcluidos(params: {
  member: Member
  motivo: string
  dataExclusao: string
  operador: string
}): Promise<{ excluidoId: string }> {
  const { member, motivo, dataExclusao, operador } = params

  if (!member || !member.id) {
    throw new Error('Associado inválido para exclusão.')
  }
  if (!motivo.trim()) {
    throw new Error('O motivo da exclusão é obrigatório.')
  }

  // Tenta endpoint atômico do backend
  try {
    const res = await pb.send<{ success: boolean; excluidoId: string; error?: string }>(
      '/backend/v1/members/excluir',
      {
        method: 'POST',
        body: {
          memberId: member.id,
          motivo: motivo.trim(),
          data_exclusao: dataExclusao,
        },
      },
    )
    if (res && res.success) {
      return { excluidoId: res.excluidoId }
    }
    if (res && res.error) {
      throw new Error(res.error)
    }
  } catch (backendErr: unknown) {
    // Se o backend retornou mensagem de validação (ex: associado não encontrado), propaga
    const errMsg = backendErr instanceof Error ? backendErr.message : String(backendErr)
    if (errMsg.includes('Associado não encontrado') || errMsg.includes('não autorizado')) {
      throw backendErr
    }
    console.warn(
      '[transferMemberToExcluidos] Endpoint dedicado falhou ou não respondeu, usando fallback create-then-delete:',
      backendErr,
    )
  }

  // Fallback seguro create-then-delete
  const cleanCpf = member.cpf ? normalizeCpf(member.cpf) : ''
  const cleanControle = normalizeControle(member.controle)

  let formattedDate = dataExclusao.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(formattedDate)) {
    formattedDate = `${formattedDate} 00:00:00.000Z`
  } else if (!formattedDate) {
    formattedDate = new Date().toISOString()
  }

  const excluidoPayload: Partial<Excluido> = {
    controle: cleanControle,
    categoria: member.categoria,
    cpf: cleanCpf,
    nome: member.nome?.trim().toUpperCase() || '',
    dtanasc: member.dtanasc,
    endereco: member.endereco,
    numero: member.numero,
    bairro: member.bairro,
    compl: member.compl,
    cidade: member.cidade,
    estado: member.estado,
    cep: member.cep,
    telefone: member.telefone,
    email: member.email,
    formadesconto: member.formadesconto,
    banco: member.banco,
    agencia: member.agencia,
    dgagen: member.dgagen,
    conta: member.conta,
    dgconta: member.dgconta,
    valormensal: member.valormensal,
    adesao: member.adesao,
    motivo: motivo.trim(),
    data_exclusao: formattedDate,
    operador: operador || 'Sistema',
    data_inclusao: member.data_inclusao,
    usuario_inclusao: member.usuario_inclusao,
    usuario_alteracao: member.usuario_alteracao,
    data_alteracao: member.data_alteracao,
    direito_seguro: member.direito_seguro,
    NUAvebcSCC: member.NUAvebcSCC,
    NumCtrlConsigrio: member.NumCtrlConsigrio,
    captacao: member.captacao,
    vinculo: member.vinculo,
    usuario_sistema: member.usuario_sistema,
    perfil: member.perfil,
  }

  // ETAPA 1: Criar na coleção excluidos
  const createdRecord = await pb.collection('excluidos').create<Excluido>(excluidoPayload)

  // ETAPA 2: SOMENTE APÓS SUCESSO DO CREATE, remover da coleção members
  try {
    await pb.collection('members').delete(member.id)
  } catch (deleteErr) {
    console.error('Falha ao remover associado de members após salvar em excluidos:', deleteErr)
    throw new Error(
      'O registro foi copiado para a base de excluídos, mas ocorreu um erro ao remover da base ativa. Verifique no sistema.',
    )
  }

  return { excluidoId: createdRecord.id }
}

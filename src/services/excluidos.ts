import pb from '@/lib/pocketbase/client'
import { Excluido, Member, SolicitacaoExclusao } from '@/types/association'
import { normalizeCpf, normalizeControle } from '@/lib/cpf'
import { toPublicBackendUrl } from '@/lib/publicUrls'

export interface GetExcluidosParams {
  page?: number
  perPage?: number
  search?: string
  motivo?: string
  dataInicio?: string
  dataFim?: string
  sort?: string
}

export interface ExcluidosSummary {
  total: number
  mesAtual: number
  anoAtual: number
  motivoCounts: { motivo: string; count: number; pct: number }[]
}

/**
 * Lista registros da coleção `excluidos` com suporte a paginação, busca e filtros avançados.
 */
export async function getExcluidos(
  page = 1,
  perPage = 25,
  search = '',
  sort = '-data_exclusao',
  motivo = '',
  dataInicio = '',
  dataFim = '',
) {
  const filters: string[] = []

  if (search && search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    filters.push(
      `(nome ~ '${s}' || cpf ~ '${s}' || email ~ '${s}' || operador ~ '${s}' || motivo ~ '${s}')`,
    )
  }

  if (motivo && motivo.trim() && motivo !== 'todos') {
    const m = motivo.trim().replace(/'/g, "\\'")
    filters.push(`motivo ~ '${m}'`)
  }

  if (dataInicio && dataInicio.trim()) {
    filters.push(`data_exclusao >= '${dataInicio.trim()} 00:00:00.000Z'`)
  }

  if (dataFim && dataFim.trim()) {
    filters.push(`data_exclusao <= '${dataFim.trim()} 23:59:59.999Z'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('excluidos').getList<Excluido>(page, perPage, {
    filter,
    sort,
  })
}

/**
 * Computa resumo estatístico da base de excluídos:
 * total geral, exclusões no mês atual, exclusões no ano atual e distribuição por motivo oficial.
 */
export async function getExcluidosSummary(): Promise<ExcluidosSummary> {
  const allExcluidos = await pb.collection('excluidos').getFullList<Excluido>({
    sort: '-data_exclusao',
    fields: 'id,motivo,data_exclusao',
  })

  const now = new Date()
  const currentYear = now.getUTCFullYear()
  const currentMonth = now.getUTCMonth()

  let mesAtual = 0
  let anoAtual = 0
  const motivoRawMap = new Map<string, number>()

  allExcluidos.forEach((exc) => {
    // Cálculo por data
    if (exc.data_exclusao) {
      let d: Date | null = null
      const raw = String(exc.data_exclusao).trim()
      if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
        d = new Date(
          raw.includes('T') || raw.includes(' ') ? raw.replace(' ', 'T') : `${raw}T00:00:00.000Z`,
        )
      } else if (/^\d{8}$/.test(raw)) {
        const y = raw.substring(0, 4)
        const mo = raw.substring(4, 6)
        const dy = raw.substring(6, 8)
        d = new Date(`${y}-${mo}-${dy}T00:00:00.000Z`)
      } else {
        const parsed = new Date(raw)
        if (!isNaN(parsed.getTime())) d = parsed
      }

      if (d && !isNaN(d.getTime())) {
        if (d.getUTCFullYear() === currentYear) {
          anoAtual++
          if (d.getUTCMonth() === currentMonth) {
            mesAtual++
          }
        }
      }
    }

    // Contagem de motivo
    const rawMotivo = (exc.motivo || '').trim()
    const chave = rawMotivo || 'NÃO INFORMADO'
    motivoRawMap.set(chave, (motivoRawMap.get(chave) || 0) + 1)
  })

  const total = allExcluidos.length
  const motivoCounts = Array.from(motivoRawMap.entries())
    .map(([motivo, count]) => ({
      motivo,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  return {
    total,
    mesAtual,
    anoAtual,
    motivoCounts,
  }
}

/**
 * Busca registro de excluído por ID.
 */
export async function getExcluidoById(id: string): Promise<Excluido> {
  return await pb.collection('excluidos').getOne<Excluido>(id)
}

/**
 * URL pública (backend) do arquivo de assinatura ou documento arquivado na ficha do excluído
 * (copiado do pedido de exclusão do portal na efetivação).
 */
export function getExcluidoFileUrl(record: Excluido, field: 'assinatura' | 'documento'): string {
  const filename = record[field]
  if (!filename) return ''
  return toPublicBackendUrl(pb.files.getURL(record as unknown as Record<string, unknown>, filename))
}

/**
 * Carrega o pedido de exclusão original arquivado (solicitacoes_exclusao) de um excluído,
 * a partir do solicitacao_id gravado na efetivação. Retorna null quando não há pedido vínculado.
 */
export async function getSolicitacaoDoExcluido(
  solicitacaoId: string,
): Promise<SolicitacaoExclusao | null> {
  if (!solicitacaoId) return null
  try {
    return await pb.collection('solicitacoes_exclusao').getOne<SolicitacaoExclusao>(solicitacaoId)
  } catch (err) {
    console.warn('[getSolicitacaoDoExcluido] Pedido não encontrado:', solicitacaoId, err)
    return null
  }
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
 * Transferência de associado para a coleção de excluídos:
 * 1. Tenta chamar o endpoint de backend transacional `/backend/v1/members/excluir`.
 * 2. Se o endpoint retornar erro de rota ou não estiver disponível, realiza a sequência
 *    create-then-delete segura: cria em `excluidos` e SOMENTE APÓS sucesso remove de `members`.
 *    Se o create falhar, NÃO remove de members e lança o erro.
 *    Se o DELETE de members falhar, a cópia criada em `excluidos` é APAGADA antes de
 *    propagar o erro (evita duplicado quando o operador tenta de novo).
 * 3. ANTES de criar a cópia no fallback, checa se já existe excluído com o mesmo
 *    controle/CPF+nome (ex.: tentativa anterior que criou a cópia) — se existir, NÃO
 *    cria duplicado: apenas tenta remover o member e reaproveita o registro existente.
 * Os arquivos assinatura/documento do pedido de exclusão são copiados no backend
 * (endpoint /backend/v1/members/excluir) — ver pocketbase/hooks/excluir_associado.js.
 */
export async function transferMemberToExcluidos(params: {
  member: Member
  motivo: string
  dataExclusao: string
  operador: string
  verificacoesExclusao?: string
  solicitacaoId?: string
}): Promise<{ excluidoId: string }> {
  const { member, motivo, dataExclusao, operador, verificacoesExclusao, solicitacaoId } = params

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
          verificacoes_exclusao: verificacoesExclusao || '',
          solicitacao_id: solicitacaoId || '',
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
  const nomeUpper = member.nome?.trim().toUpperCase() || ''

  // GUARD anti-duplicado: se já existe excluído com mesmo controle OU mesmo CPF+nome
  // (tentativa anterior criou a cópia mas o delete de members falhou), NÃO criar
  // outro — reaproveita o registro existente e apenas tenta remover o member.
  let registroExistente: Excluido | null = null
  try {
    if (cleanControle) {
      registroExistente = await findExcluidoByControle(cleanControle)
    }
    if (!registroExistente && cleanCpf) {
      const porCpf = await pb.collection('excluidos').getList<Excluido>(1, 5, {
        filter: `cpf = '${cleanCpf}'`,
        sort: '-created',
      })
      registroExistente =
        porCpf.items.find((c) => (c.nome || '').trim().toUpperCase() === nomeUpper) || null
    }
    if (registroExistente) {
      console.warn(
        '[transferMemberToExcluidos] Excluído já existia (id=' +
          registroExistente.id +
          ') — reutilizando, não criar duplicado.',
      )
    }
  } catch (dupCheckErr) {
    console.warn('[transferMemberToExcluidos] Falha ao checar excluído existente:', dupCheckErr)
  }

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
    verificacoes_exclusao: verificacoesExclusao || '',
    solicitacao_id: solicitacaoId || '',
  }

  // ETAPA 1: Criar na coleção excluidos (ou reaproveitar registro existente)
  const createdRecord = registroExistente
    ? await pb.collection('excluidos').update<Excluido>(registroExistente.id, {
        motivo: motivo.trim(),
        data_exclusao: formattedDate,
        operador: operador || 'Sistema',
        verificacoes_exclusao: verificacoesExclusao || '',
        solicitacao_id: solicitacaoId || '',
      })
    : await pb.collection('excluidos').create<Excluido>(excluidoPayload)

  // Se houver solicitacaoId, marcar como atendida no fallback
  if (solicitacaoId) {
    try {
      await pb.collection('solicitacoes_exclusao').update(solicitacaoId, {
        status: 'atendida',
        atendido_por: operador || 'Sistema',
        atendido_em: new Date().toISOString(),
        excluido_id: createdRecord.id,
      })
    } catch (solicErr) {
      console.warn(
        '[transferMemberToExcluidos] Falha ao marcar solicitacao como atendida:',
        solicErr,
      )
    }
  }

  // ETAPA 2: SOMENTE APÓS SUCESSO DO CREATE, remover da coleção members.
  // Se o delete falhar, APAGAR a cópia criada para não deixar duplicado —
  // o operador pode tentar de novo sem gerar segundo registro.
  try {
    await pb.collection('members').delete(member.id)
  } catch (deleteErr) {
    const msgReal =
      deleteErr instanceof Error
        ? deleteErr.message
        : JSON.stringify(deleteErr) || String(deleteErr)
    console.error(
      'Falha ao remover associado de members após salvar em excluidos (erro real:',
      msgReal + ')',
    )
    if (!registroExistente && createdRecord?.id) {
      try {
        await pb.collection('excluidos').delete(createdRecord.id)
        console.warn(
          '[transferMemberToExcluidos] Cópia em excluidos (id=' +
            createdRecord.id +
            ') APAGADA porque o delete de members falhou — sem duplicado.',
        )
      } catch (rollbackErr) {
        console.error(
          '[transferMemberToExcluidos] Falha ao apagar cópia em excluidos após delete falho:',
          rollbackErr,
        )
      }
    }
    throw new Error(
      'Não foi possível remover o associado da base ativa (members). Nenhum registro foi criado em excluídos. Erro: ' +
        msgReal,
    )
  }

  return { excluidoId: createdRecord.id }
}

/**
 * Reversão atômica de exclusão (readmissão do associado):
 * 1. Tenta chamar o endpoint de backend transacional `/backend/v1/excluidos/reverter`.
 * 2. Se o endpoint retornar erro de rede/rota, executa fallback transacional create-then-delete:
 *    copia de volta para `members` e, SOMENTE APÓS sucesso, remove de `excluidos`.
 */
export async function revertExclusao(params: {
  excluidoId: string
  operadorNome?: string
}): Promise<{ memberId: string }> {
  const { excluidoId, operadorNome } = params

  if (!excluidoId) {
    throw new Error('ID do registro de excluído é obrigatório.')
  }

  // 1. Tentar endpoint dedicado atômico no backend
  try {
    const res = await pb.send<{ success: boolean; memberId: string; error?: string }>(
      '/backend/v1/excluidos/reverter',
      {
        method: 'POST',
        body: {
          excluidoId,
        },
      },
    )
    if (res && res.success) {
      return { memberId: res.memberId }
    }
    if (res && res.error) {
      throw new Error(res.error)
    }
  } catch (backendErr: unknown) {
    const errMsg = backendErr instanceof Error ? backendErr.message : String(backendErr)
    // Se o backend retornou mensagem de conflito ou regra de negócio, propaga imediatamente
    if (
      errMsg.includes('Já existe um associado') ||
      errMsg.includes('não autorizado') ||
      errMsg.includes('não encontrado')
    ) {
      throw backendErr
    }
    console.warn(
      '[revertExclusao] Endpoint dedicado falhou ou não respondeu, usando fallback create-then-delete:',
      backendErr,
    )
  }

  // 2. Fallback create-then-delete no cliente
  const exc = await pb.collection('excluidos').getOne<Excluido>(excluidoId)
  if (!exc) {
    throw new Error('Registro de excluído não localizado.')
  }

  // Verificar se já existe associado ativo com o mesmo CPF
  if (exc.cpf) {
    const cleanCpf = normalizeCpf(exc.cpf)
    try {
      const existing = await pb.collection('members').getFirstListItem(`cpf = '${cleanCpf}'`)
      if (existing) {
        throw new Error(`Já existe associado ativo com este CPF (${cleanCpf}).`)
      }
    } catch (checkErr: unknown) {
      const msg = checkErr instanceof Error ? checkErr.message : String(checkErr)
      if (msg.includes('Já existe')) throw checkErr
    }
  }

  const nowIso = new Date().toISOString()
  const operador = operadorNome || 'Sistema'

  const memberPayload: Partial<Member> = {
    controle: exc.controle,
    categoria: exc.categoria,
    cpf: exc.cpf,
    nome: exc.nome,
    dtanasc: exc.dtanasc,
    endereco: exc.endereco,
    numero: exc.numero,
    bairro: exc.bairro,
    compl: exc.compl,
    cidade: exc.cidade,
    estado: exc.estado,
    cep: exc.cep,
    telefone: exc.telefone,
    email: exc.email,
    formadesconto: exc.formadesconto,
    banco: exc.banco,
    agencia: exc.agencia,
    dgagen: exc.dgagen,
    conta: exc.conta,
    dgconta: exc.dgconta,
    valormensal: exc.valormensal,
    adesao: exc.adesao,
    motivo_exclusao: '',
    data_exclusao: '',
    data_inclusao: exc.data_inclusao || nowIso,
    usuario_inclusao: exc.usuario_inclusao || operador,
    usuario_alteracao: `${operador} (Reversão de Exclusão)`,
    data_alteracao: nowIso,
    direito_seguro: exc.direito_seguro,
    NUAvebcSCC: exc.NUAvebcSCC,
    NumCtrlConsigrio: exc.NumCtrlConsigrio,
    captacao: exc.captacao,
    vinculo: exc.vinculo || 'associado',
    usuario_sistema: exc.usuario_sistema,
    perfil: exc.perfil,
  }

  // ETAPA 1: Recriar em members
  const restoredMember = await pb.collection('members').create<Member>(memberPayload)

  // ETAPA 2: SOMENTE APÓS SUCESSO, remover de excluidos
  try {
    await pb.collection('excluidos').delete(exc.id)
  } catch (delErr) {
    console.error('Falha ao remover de excluidos após restauração em members:', delErr)
    throw new Error(
      'Associado foi reintegrado ao quadro ativo, mas ocorreu falha ao remover o registro histórico da base de excluídos.',
    )
  }

  return { memberId: restoredMember.id }
}

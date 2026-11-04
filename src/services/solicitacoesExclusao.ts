import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'
import { SolicitacaoExclusao, SolicitacaoExclusaoStatus } from '@/types/association'
import { createSystemNotification } from '@/services/notifications'
import { VerificacaoExclusaoResult } from '@/services/exclusionVerification'

export interface CreateSolicitacaoExclusaoInput {
  memberId?: string
  memberCpf: string
  memberNome: string
  memberControle?: number
  motivo: string
  observacoes?: string
  verificacoes: VerificacaoExclusaoResult
}

/**
 * Cria uma solicitação de exclusão no portal do associado.
 * NÃO efetiva a exclusão — apenas registra na fila para a retaguarda conferir e efetivar.
 */
export async function createSolicitacaoExclusao(
  input: CreateSolicitacaoExclusaoInput,
): Promise<SolicitacaoExclusao> {
  const cleanCpf = normalizeCpf(input.memberCpf)
  if (!cleanCpf) {
    throw new Error('CPF do associado é obrigatório.')
  }
  if (!input.motivo || !input.motivo.trim()) {
    throw new Error('O motivo da solicitação é obrigatório.')
  }

  const payload: Record<string, unknown> = {
    member: input.memberId || null,
    member_cpf: cleanCpf,
    member_nome: input.memberNome.trim().toUpperCase(),
    member_controle: input.memberControle || null,
    motivo: input.motivo.trim(),
    observacoes: input.observacoes?.trim() || '',
    status: 'pendente',
    verificacoes_resumo: input.verificacoes.resumoTexto,
    verificacoes_json: {
      mensalidadesPendentes: input.verificacoes.mensalidadesPendentes,
      casosJuridicos: input.verificacoes.casosJuridicos,
      temPendenciaMensalidade: input.verificacoes.temPendenciaMensalidade,
      temPendenciaJuridico: input.verificacoes.temPendenciaJuridico,
      dataVerificacao: input.verificacoes.dataVerificacao,
    },
    solicitado_em: new Date().toISOString(),
  }

  const record = await pb.collection('solicitacoes_exclusao').create<SolicitacaoExclusao>(payload)

  // Notificar a retaguarda via system_notifications
  try {
    await createSystemNotification({
      tipo: 'system',
      titulo: 'Nova Solicitação de Exclusão no Portal',
      mensagem: `${input.memberNome.trim().toUpperCase()} solicitou exclusão pelo Portal do Associado. Motivo: ${input.motivo.trim()}.`,
      detalhe: input.verificacoes.resumoTexto,
      link: '/excluidos?tab=fila',
      destinatario_perfil: 'admin',
      dados_json: {
        solicitacaoId: record.id,
        memberId: input.memberId,
        memberCpf: cleanCpf,
        temPendenciaMensalidade: input.verificacoes.temPendenciaMensalidade,
        temPendenciaJuridico: input.verificacoes.temPendenciaJuridico,
      },
    })
  } catch (notifErr) {
    console.warn('[createSolicitacaoExclusao] Erro ao criar notificação:', notifErr)
  }

  return record
}

/**
 * Consulta solicitações de exclusão para a retaguarda com filtros de status e busca.
 */
export async function getSolicitacoesExclusao(params?: {
  status?: SolicitacaoExclusaoStatus | 'todos'
  page?: number
  perPage?: number
  search?: string
}): Promise<{
  items: SolicitacaoExclusao[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}> {
  const status = params?.status || 'pendente'
  const page = params?.page || 1
  const perPage = params?.perPage || 20
  const search = params?.search?.trim() || ''

  const filters: string[] = []
  if (status && status !== 'todos') {
    filters.push(`status = '${status}'`)
  }
  if (search) {
    const cleanCpf = normalizeCpf(search)
    if (cleanCpf) {
      filters.push(`member_cpf ~ '${cleanCpf}'`)
    } else {
      filters.push(`(member_nome ~ '${search}' || motivo ~ '${search}')`)
    }
  }

  const filterStr = filters.join(' && ')

  const res = await pb
    .collection('solicitacoes_exclusao')
    .getList<SolicitacaoExclusao>(page, perPage, {
      filter: filterStr,
      sort: '-created',
      expand: 'member',
    })

  return {
    items: res.items,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

/**
 * Conta quantas solicitações de exclusão estão pendentes na fila.
 */
export async function countSolicitacoesExclusaoPendentes(): Promise<number> {
  try {
    const res = await pb.collection('solicitacoes_exclusao').getList(1, 1, {
      filter: "status = 'pendente'",
      fields: 'id',
    })
    return res.totalItems
  } catch (err) {
    console.warn('[countSolicitacoesExclusaoPendentes] Erro ao contar:', err)
    return 0
  }
}

/**
 * Recusar solicitação de exclusão (com justificativa).
 */
export async function recusarSolicitacaoExclusao(params: {
  id: string
  motivoRecusa: string
  operadorNome: string
}): Promise<SolicitacaoExclusao> {
  return await pb.collection('solicitacoes_exclusao').update<SolicitacaoExclusao>(params.id, {
    status: 'recusada',
    motivo_recusa: params.motivoRecusa.trim(),
    atendido_por: params.operadorNome,
    atendido_em: new Date().toISOString(),
  })
}

/**
 * Atualizar status genérico de solicitação de exclusão (ex.: atendida ou recusada).
 */
export async function atualizarStatusSolicitacao(params: {
  id: string
  status: SolicitacaoExclusaoStatus
  operadorAtendimento?: string
  justificativaRecusa?: string
  excluidoId?: string
}): Promise<SolicitacaoExclusao> {
  const data: Record<string, unknown> = {
    status: params.status,
    atendido_por: params.operadorAtendimento || 'Operador',
    atendido_em: new Date().toISOString(),
  }
  if (params.justificativaRecusa) {
    data.motivo_recusa = params.justificativaRecusa.trim()
  }
  if (params.excluidoId) {
    data.excluido_id = params.excluidoId
  }
  return await pb.collection('solicitacoes_exclusao').update<SolicitacaoExclusao>(params.id, data)
}

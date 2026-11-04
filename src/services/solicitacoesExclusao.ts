import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'
import { SolicitacaoExclusao, SolicitacaoExclusaoStatus } from '@/types/association'
import { createSystemNotification } from '@/services/notifications'
import { VerificacaoExclusaoResult } from '@/services/exclusionVerification'
import { toPublicBackendUrl } from '@/lib/publicUrls'

export const MOTIVO_EXCLUSAO_PORTAL = 'SOLICITOU CANCELAMENTO'

export interface CreateSolicitacaoExclusaoInput {
  memberId?: string
  memberCpf: string
  memberNome: string
  memberControle?: number
  motivo?: string
  observacoes?: string
  verificacoes: VerificacaoExclusaoResult
  assinaturaBlob?: Blob | File | null
  documentoFile?: File | Blob | null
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

  // Motivo do solicitante é sempre fixado em "SOLICITOU CANCELAMENTO"
  const motivoFinal = MOTIVO_EXCLUSAO_PORTAL

  // Validação estrita: assinatura e documento são obrigatórios para legalizar o pedido
  if (!input.assinaturaBlob) {
    throw new Error('A assinatura do solicitante é obrigatória para legalizar o pedido.')
  }
  if (!input.documentoFile) {
    throw new Error('A cópia do documento de identificação com foto é obrigatória.')
  }

  const formData = new FormData()
  if (input.memberId) {
    formData.append('member', input.memberId)
  }
  formData.append('member_cpf', cleanCpf)
  formData.append('member_nome', input.memberNome.trim().toUpperCase())
  if (input.memberControle) {
    formData.append('member_controle', String(input.memberControle))
  }
  formData.append('motivo', motivoFinal)
  if (input.observacoes?.trim()) {
    formData.append('observacoes', input.observacoes.trim())
  }
  formData.append('status', 'pendente')
  formData.append('verificacoes_resumo', input.verificacoes.resumoTexto)
  formData.append(
    'verificacoes_json',
    JSON.stringify({
      mensalidadesPendentes: input.verificacoes.mensalidadesPendentes,
      casosJuridicos: input.verificacoes.casosJuridicos,
      temPendenciaMensalidade: input.verificacoes.temPendenciaMensalidade,
      temPendenciaJuridico: input.verificacoes.temPendenciaJuridico,
      dataVerificacao: input.verificacoes.dataVerificacao,
    }),
  )
  formData.append('solicitado_em', new Date().toISOString())

  // Anexar assinatura (Blob -> File)
  if (input.assinaturaBlob instanceof File) {
    formData.append('assinatura', input.assinaturaBlob)
  } else {
    const assinaturaFile = new File([input.assinaturaBlob], `assinatura_${cleanCpf}.png`, {
      type: 'image/png',
    })
    formData.append('assinatura', assinaturaFile)
  }

  // Anexar cópia do documento
  if (input.documentoFile instanceof File) {
    formData.append('documento', input.documentoFile)
  } else {
    const docFile = new File([input.documentoFile], `documento_${cleanCpf}.jpg`, {
      type: 'image/jpeg',
    })
    formData.append('documento', docFile)
  }

  const record = await pb.collection('solicitacoes_exclusao').create<SolicitacaoExclusao>(formData)

  // Notificar a retaguarda via system_notifications
  try {
    await createSystemNotification({
      tipo: 'system',
      titulo: 'Nova Solicitação de Exclusão no Portal',
      mensagem: `${input.memberNome.trim().toUpperCase()} solicitou exclusão pelo Portal do Associado. Motivo: ${motivoFinal}.`,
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

/**
 * Retorna a URL pública/backend do arquivo de assinatura ou documento de uma solicitação de exclusão.
 */
export function getSolicitacaoExclusaoFileUrl(
  record: SolicitacaoExclusao,
  filename: string | undefined,
): string {
  if (!filename) return ''
  return toPublicBackendUrl(pb.files.getURL(record as unknown as Record<string, unknown>, filename))
}

/**
 * Atalho para obter a URL do arquivo de um campo específico da solicitação ('assinatura' ou 'documento')
 */
export function getSolicitacaoFileUrl(
  record: SolicitacaoExclusao,
  field: 'assinatura' | 'documento',
): string {
  const filename = record[field]
  if (!filename) return ''
  return getSolicitacaoExclusaoFileUrl(record, filename)
}

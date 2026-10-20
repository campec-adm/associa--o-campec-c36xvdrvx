import pb from '@/lib/pocketbase/client'
import { BenefitPayment, BenefitPaymentStatus } from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'
import { toPublicBackendUrl } from '@/lib/publicUrls'

export interface GetBenefitPaymentsParams {
  page?: number
  perPage?: number
  status?: BenefitPaymentStatus | 'todos'
  search?: string
  sort?: string
}

/**
 * Consulta a lista de pagamentos de benefícios aprovados
 */
export async function getBenefitPayments({
  page = 1,
  perPage = 30,
  status = 'todos',
  search = '',
  sort = '-created',
}: GetBenefitPaymentsParams = {}) {
  const filters: string[] = []

  if (status && status !== 'todos') {
    filters.push(`status = '${status}'`)
  }

  const sTrim = search.trim()
  if (sTrim) {
    const sDigits = sTrim.replace(/\D/g, '')
    const safeS = sTrim.replace(/'/g, "\\'")
    if (sDigits.length >= 3) {
      filters.push(
        `(member_cpf ~ '${sDigits}' || member_nome ~ '${safeS}' || chave_pix ~ '${sDigits}')`,
      )
    } else {
      filters.push(`(member_nome ~ '${safeS}' || banco ~ '${safeS}')`)
    }
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('benefit_payments').getList<BenefitPayment>(page, perPage, {
    filter,
    sort,
    expand: 'benefit_request,member',
  })
}

/**
 * Registra a efetivação de um pagamento pelo tesoureiro (ou admin).
 * Grava data do pagamento, quem pagou, observação e comprovante opcional.
 */
export async function registerBenefitPayment(
  paymentId: string,
  data: {
    pago_em?: string
    pago_por: string
    observacao_pagamento?: string
    comprovante?: File
  },
): Promise<BenefitPayment> {
  const formData = new FormData()
  formData.append('status', 'pago')
  formData.append('pago_em', data.pago_em || new Date().toISOString())
  formData.append('pago_por', data.pago_por)

  if (data.observacao_pagamento) {
    formData.append('observacao_pagamento', data.observacao_pagamento)
  }

  if (data.comprovante) {
    formData.append('comprovante', data.comprovante)
  }

  return await pb.collection('benefit_payments').update<BenefitPayment>(paymentId, formData)
}

/**
 * Obtém a URL do arquivo de comprovante do pagamento
 */
export function getBenefitPaymentFileUrl(
  payment: BenefitPayment,
  filename?: string,
  download = false,
): string {
  const file = filename || payment.comprovante
  if (!file) return ''
  const rawUrl = pb.files.getURL(payment as unknown as Record<string, unknown>, file, {
    download: download ? true : undefined,
  })
  // Deve retornar SEMPRE uma URL absoluta da origem real do backend (abrível em nova aba).
  // Se algo sair relativo, o roteador da SPA interpretaria como rota interna (erro 404).
  return toPublicBackendUrl(rawUrl)
}

/**
 * Verifica se um usuário (ou seu CPF vinculado) é tesoureiro ou membro da diretoria
 */
export interface ActiveDiretorInfo {
  id: string
  cpf: string
  nome: string
  cargo: string
  data_inicio?: string
}

/**
 * Obtém todos os membros ativos da diretoria (sem data_fim),
 * enriquecendo com o nome correspondente em members.
 */
export async function getActiveDiretoriaList(): Promise<ActiveDiretorInfo[]> {
  try {
    const records = await pb.collection('diretoria').getFullList({
      filter: `data_fim = '' || data_fim = null`,
      sort: 'cargo',
    })

    const cpfs = Array.from(new Set(records.map((r) => normalizeCpf(r.cpf)).filter(Boolean)))
    let membersMap: Record<string, string> = {}
    if (cpfs.length > 0) {
      try {
        const orFilter = cpfs.map((c) => `cpf ~ '${c}' || cpf = '${c}'`).join(' || ')
        const members = await pb.collection('members').getFullList({
          filter: orFilter,
          fields: 'cpf,nome',
        })
        membersMap = members.reduce(
          (acc, m) => {
            const norm = normalizeCpf(m.cpf)
            if (norm) acc[norm] = m.nome
            return acc
          },
          {} as Record<string, string>,
        )
      } catch (memErr) {
        console.warn('Erro ao buscar nomes dos diretores:', memErr)
      }
    }

    return records.map((r) => {
      const norm = normalizeCpf(r.cpf)
      return {
        id: r.id,
        cpf: norm,
        nome: membersMap[norm] || `Diretor (${norm})`,
        cargo: String(r.cargo || 'Diretor'),
        data_inicio: r.data_inicio,
      }
    })
  } catch (err) {
    console.error('Erro ao listar membros ativos da diretoria:', err)
    return []
  }
}

/**
 * Verifica se um usuário (ou seu CPF vinculado) é tesoureiro ou membro da diretoria
 */
export async function checkUserDiretoriaRole(userCpf?: string): Promise<{
  isDiretoria: boolean
  isTesoureiro: boolean
  cargo?: string
  diretor?: ActiveDiretorInfo
}> {
  const normCpf = userCpf ? normalizeCpf(userCpf) : ''
  if (!normCpf) {
    return { isDiretoria: false, isTesoureiro: false }
  }

  try {
    const records = await pb.collection('diretoria').getFullList({
      filter: `cpf ~ '${normCpf}' || cpf = '${normCpf}'`,
    })

    const active = records.find((item) => !item.data_fim || String(item.data_fim).trim() === '')
    if (active) {
      const cargo = String(active.cargo || '')
      return {
        isDiretoria: true,
        isTesoureiro: cargo === 'tesoureiro',
        cargo,
        diretor: {
          id: active.id,
          cpf: normCpf,
          nome: '',
          cargo,
          data_inicio: active.data_inicio,
        },
      }
    }
  } catch (err) {
    console.warn('Erro ao consultar diretoria para usuário:', err)
  }

  return { isDiretoria: false, isTesoureiro: false }
}

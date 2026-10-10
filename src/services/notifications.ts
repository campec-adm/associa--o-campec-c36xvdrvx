import pb from '@/lib/pocketbase/client'
import { AdhesionRequest, BenefitRequest, BenefitPayment } from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'

export type PendingItemType = 'adhesion' | 'benefit' | 'payment'

export interface PendingItem {
  id: string
  type: PendingItemType
  title: string
  description: string
  detail: string
  date: string
  link: string
  badgeLabel: string
  badgeVariant?: 'default' | 'secondary' | 'outline' | 'destructive'
  data?: AdhesionRequest | BenefitRequest | BenefitPayment
}

export interface PendingCounts {
  total: number
  adhesions: number
  benefits: number
  payments: number
  items: PendingItem[]
}

const BENEFIT_LABELS: Record<string, string> = {
  funeral_conjuge: 'Auxílio Funeral Cônjuge',
  natalidade: 'Auxílio Natalidade',
  solidariedade: 'Auxílio Solidariedade',
  funeral_titular: 'Auxílio Funeral Titular',
}

/**
 * Consulta se um usuário logado tem vínculo ativo na diretoria (qualquer cargo) ou é admin
 */
export async function isUserDiretoriaOrAdmin(
  userCpf?: string,
  userPerfil?: string,
): Promise<boolean> {
  if (userPerfil === 'admin') return true

  const norm = userCpf ? normalizeCpf(userCpf) : ''
  if (!norm) return false

  try {
    const list = await pb.collection('diretoria').getFullList({
      filter: `cpf ~ '${norm}' || cpf = '${norm}'`,
    })
    const active = list.find((d) => !d.data_fim || String(d.data_fim).trim() === '')
    return Boolean(active)
  } catch (err) {
    console.warn('Erro ao consultar se usuário é da diretoria:', err)
    return false
  }
}

/**
 * Consulta todas as pendências reais do sistema:
 * 1. Fichas de adesão / recadastramento com status 'pendente' (visíveis para atendente/analista/admin)
 * 2. Requerimentos de benefícios com status 'pendente' (visíveis para analista/admin)
 * 3. Pagamentos de benefícios com status 'aguardando' (visíveis para toda a diretoria e admin)
 */
export async function getPendingNotifications(options?: {
  userCpf?: string
  userPerfil?: string
  isDiretoria?: boolean
}): Promise<PendingCounts> {
  const items: PendingItem[] = []
  let adhesionsCount = 0
  let benefitsCount = 0
  let paymentsCount = 0

  // 1. Buscar fichas de adesão / recadastramento pendentes
  try {
    const adhesionRes = await pb.collection('adhesion_requests').getList<AdhesionRequest>(1, 15, {
      filter: "status = 'pendente'",
      sort: '-created',
    })
    adhesionsCount = adhesionRes.totalItems

    for (const req of adhesionRes.items) {
      const modeText = req.modo === 'adesao' ? 'Adesão Cadastral' : 'Atualização Cadastral'
      const formattedDate = req.created
        ? new Date(req.created).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
          })
        : ''

      items.push({
        id: `adhesion_${req.id}`,
        type: 'adhesion',
        title: `${modeText} — ${req.nome}`,
        description: `Ficha de ${req.modo === 'adesao' ? 'adesão' : 'recadastramento'} pendente de aprovação`,
        detail: formattedDate ? `Enviada em ${formattedDate}` : '',
        date: req.created,
        link: '/adesoes',
        badgeLabel: req.modo === 'adesao' ? 'Adesão' : 'Atualização',
        data: req,
      })
    }
  } catch (err) {
    console.error('Erro ao consultar adesões pendentes para notificações:', err)
  }

  // 2. Buscar solicitações de benefícios pendentes de aprovação
  try {
    const benefitRes = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 15, {
      filter: "status = 'pendente' && tipo != 'funeral_titular'",
      sort: '-created',
    })
    benefitsCount = benefitRes.totalItems

    for (const req of benefitRes.items) {
      const tipoNome = BENEFIT_LABELS[req.tipo] || 'Requerimento de Benefício'
      const formattedDate = req.created
        ? new Date(req.created).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
          })
        : ''

      items.push({
        id: `benefit_${req.id}`,
        type: 'benefit',
        title: `${tipoNome} — ${req.member_nome}`,
        description: `Requerimento estatutário aguardando homologação`,
        detail: formattedDate ? `Solicitado em ${formattedDate}` : '',
        date: req.created,
        link: '/beneficios',
        badgeLabel: 'Benefício',
        data: req,
      })
    }
  } catch (err) {
    console.error('Erro ao consultar benefícios pendentes para notificações:', err)
  }

  // 3. Buscar pagamentos de benefícios aguardando pagamento
  // Visível para TODA a diretoria (qualquer cargo) e admin
  const canSeePayments =
    options?.isDiretoria ||
    options?.userPerfil === 'admin' ||
    (options?.userCpf && (await isUserDiretoriaOrAdmin(options.userCpf, options.userPerfil)))

  if (canSeePayments) {
    try {
      const payRes = await pb.collection('benefit_payments').getList<BenefitPayment>(1, 15, {
        filter: "status = 'aguardando'",
        sort: '-created',
      })
      paymentsCount = payRes.totalItems

      for (const pay of payRes.items) {
        const tipoNome = BENEFIT_LABELS[pay.benefit_type] || 'Benefício'
        const valorFormatado = pay.valor
          ? pay.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
          : 'A calcular'
        const formattedDate = pay.created
          ? new Date(pay.created).toLocaleDateString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
            })
          : ''

        items.push({
          id: `payment_${pay.id}`,
          type: 'payment',
          title: `Pagamento a realizar — ${tipoNome} — ${pay.member_nome} — ${valorFormatado}`,
          description: `Benefício aprovado aguardando quitação pelo Tesoureiro (${pay.chave_pix ? `Pix: ${pay.chave_pix}` : pay.banco ? `Banco: ${pay.banco}` : 'Dados bancários na solicitação'})`,
          detail: formattedDate ? `Aprovado em ${formattedDate}` : '',
          date: pay.created,
          link: '/beneficios?aba=pagamentos',
          badgeLabel: 'Tesouraria',
          data: pay,
        })
      }
    } catch (err) {
      console.error('Erro ao consultar pagamentos pendentes para notificações:', err)
    }
  }

  // Ordenar itens por data de criação decrescente (mais recente primeiro)
  items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const total = adhesionsCount + benefitsCount + paymentsCount

  return {
    total,
    adhesions: adhesionsCount,
    benefits: benefitsCount,
    payments: paymentsCount,
    items,
  }
}

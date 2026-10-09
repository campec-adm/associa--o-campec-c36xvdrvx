import pb from '@/lib/pocketbase/client'
import { AdhesionRequest, BenefitRequest } from '@/types/association'

export type PendingItemType = 'adhesion' | 'benefit'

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
  data?: AdhesionRequest | BenefitRequest
}

export interface PendingCounts {
  total: number
  adhesions: number
  benefits: number
  items: PendingItem[]
}

const BENEFIT_LABELS: Record<string, string> = {
  funeral_conjuge: 'Auxílio Funeral Cônjuge',
  natalidade: 'Auxílio Natalidade',
  solidariedade: 'Auxílio Solidariedade',
  funeral_titular: 'Auxílio Funeral Titular',
}

/**
 * Consulta todas as pendências reais do sistema:
 * - Fichas de adesão / recadastramento com status 'pendente'
 * - Solicitações de benefícios com status 'pendente'
 */
export async function getPendingNotifications(): Promise<PendingCounts> {
  const items: PendingItem[] = []
  let adhesionsCount = 0
  let benefitsCount = 0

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

  // 2. Buscar solicitações de benefícios pendentes (excluindo funeral_titular se não for requerimento)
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

  // Ordenar itens por data de criação decrescente (mais recente primeiro)
  items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const total = adhesionsCount + benefitsCount

  return {
    total,
    adhesions: adhesionsCount,
    benefits: benefitsCount,
    items,
  }
}

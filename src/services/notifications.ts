import pb from '@/lib/pocketbase/client'
import { AdhesionRequest, BenefitRequest, BenefitPayment } from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'

export type PendingItemType = 'adhesion' | 'benefit' | 'payment' | 'triagem' | 'system'

export interface SystemNotificationRecord {
  id: string
  tipo: string
  titulo: string
  mensagem: string
  detalhe?: string
  link?: string
  lida?: boolean
  destinatario_perfil?: string
  dados_json?: Record<string, unknown> | string
  created: string
  updated: string
}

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
  data?: AdhesionRequest | BenefitRequest | BenefitPayment | SystemNotificationRecord
  triagemStatus?: 'aprovada' | 'reprovada'
}

export interface PendingCounts {
  total: number
  adhesions: number
  benefits: number
  payments: number
  triagens: number
  systems: number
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
 * Consulta todas as pendências e notificações ativas do sistema:
 * 1. Fichas de adesão / recadastramento com status 'pendente'
 * 2. Requerimentos de benefícios com status 'pendente' (visíveis para analista/admin/diretoria)
 * 3. Pagamentos de benefícios com status 'aguardando' (visíveis para toda a diretoria e admin)
 * 4. Triagens de Benefícios (aprovada ou reprovada):
 *    - Notifica a Atendente responsável e todos os Diretores (e Admin).
 *    - "Triagem aprovada — pronto para aprovação": notifica Atendente e Diretores para aprovação.
 *    - "Triagem reprovada": notifica Atendente e Diretores com a lista das pendências.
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
  let triagensCount = 0

  const userPerfil = options?.userPerfil || ''
  const isDiretor =
    options?.isDiretoria ||
    userPerfil === 'admin' ||
    userPerfil === 'analista' ||
    (options?.userCpf && (await isUserDiretoriaOrAdmin(options.userCpf, userPerfil)))
  const isAtendente = userPerfil === 'atendente' || userPerfil === 'admin'

  // 1. Buscar fichas de adesão / recadastramento pendentes nos 3 estágios:
  // - pendente: Aguardando revisão documental (Atendente / Analista / Admin)
  // - revisada: Aguardando 1ª aprovação técnica (Analista / Admin)
  // - aprovada_1: Aguardando homologação definitiva (Admin)
  try {
    const adhesionFilter = "status = 'pendente' || status = 'revisada' || status = 'aprovada_1'"
    const adhesionRes = await pb.collection('adhesion_requests').getList<AdhesionRequest>(1, 20, {
      filter: adhesionFilter,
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

      let stageDesc = 'Aguardando revisão documental (Atendente)'
      let badgeLabel = 'Revisão'
      let badgeVariant: 'default' | 'secondary' | 'outline' | 'destructive' = 'outline'

      if (req.status === 'revisada') {
        stageDesc = `Revisado por ${req.revisado_por || 'Atendente'}. Aguardando 1ª Aprovação (Analista/Admin)`
        badgeLabel = '1ª Aprov.'
        badgeVariant = 'secondary'
      } else if (req.status === 'aprovada_1') {
        stageDesc = `1ª Aprovação por ${req.aprovacao1_por || 'Analista'}. Aguardando Homologação (Admin)`
        badgeLabel = 'Homologação'
        badgeVariant = 'default'
      }

      items.push({
        id: `adhesion_${req.id}`,
        type: 'adhesion',
        title: `${modeText} — ${req.nome}`,
        description: stageDesc,
        detail: formattedDate ? `Enviada em ${formattedDate}` : '',
        date: req.created,
        link: `/adesoes?ficha=${req.id}`,
        badgeLabel,
        badgeVariant,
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

      const triagemDesc =
        req.triagem_status === 'aprovada'
          ? 'Triagem Aprovada pela Atendente — Pronto para homologação da Diretoria'
          : req.triagem_status === 'reprovada'
            ? 'Triagem Reprovada — Aguardando saneamento de pendências'
            : 'Aguardando triagem pelo perfil Atendente'

      items.push({
        id: `benefit_${req.id}`,
        type: 'benefit',
        title: `${tipoNome} — ${req.member_nome}`,
        description: triagemDesc,
        detail: formattedDate ? `Solicitado em ${formattedDate}` : '',
        date: req.created,
        link: `/beneficios?req=${req.id}`,
        badgeLabel:
          req.triagem_status === 'aprovada'
            ? 'Triagem OK'
            : req.triagem_status === 'reprovada'
              ? 'Pendência'
              : 'Benefício',
        data: req,
      })
    }
  } catch (err) {
    console.error('Erro ao consultar benefícios pendentes para notificações:', err)
  }

  // 3. Notificações de TRIAGEM no SINO para Atendente e Diretores:
  // Notifica quando uma triagem é registrada:
  // - triagem aprovada: avisa Atendente (confirmação) e Diretores (pronto para aprovarem)
  // - triagem reprovada: avisa Atendente e Diretores com a lista de pendências
  // Visível para perfil atendente e diretores/admin
  if (isAtendente || isDiretor) {
    try {
      const triagemRes = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 15, {
        filter:
          "(triagem_status = 'aprovada' || triagem_status = 'reprovada') && tipo != 'funeral_titular'",
        sort: '-triagem_data,-updated',
      })

      for (const req of triagemRes.items) {
        if (!req.triagem_status) continue

        const tipoNome = BENEFIT_LABELS[req.tipo] || 'Requerimento de Benefício'
        const isAprovada = req.triagem_status === 'aprovada'
        const dateStr = req.triagem_data || req.updated || req.created
        const formattedDate = dateStr
          ? new Date(dateStr).toLocaleDateString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : ''

        let description = ''
        if (isAprovada) {
          description = `Triagem aprovada por ${req.triagem_realizada_por || 'Atendente'}. Requerimento pronto para aprovação da Diretoria.`
        } else {
          const pendenciasTexto = req.triagem_pendencias
            ? req.triagem_pendencias.replace(/\n+/g, ' — ')
            : 'Documentos ou dados inconsistentes'
          description = `Triagem reprovada por ${req.triagem_realizada_por || 'Atendente'}. Motivo: ${pendenciasTexto}`
        }

        triagensCount++
        const triagemResultStatus: 'aprovada' | 'reprovada' = isAprovada ? 'aprovada' : 'reprovada'
        items.push({
          id: `triagem_${req.id}_${triagemResultStatus}`,
          type: 'triagem',
          title: isAprovada
            ? `Triagem Aprovada: ${tipoNome} — ${req.member_nome}`
            : `Triagem Reprovada: ${tipoNome} — ${req.member_nome}`,
          description,
          detail: formattedDate ? `Triagem em ${formattedDate}` : '',
          date: dateStr,
          link: `/beneficios?req=${req.id}`,
          badgeLabel: isAprovada ? 'Pronto p/ Diretor' : 'Com Pendências',
          badgeVariant: isAprovada ? 'default' : 'destructive',
          triagemStatus: triagemResultStatus,
          data: req,
        })
      }
    } catch (err) {
      console.error('Erro ao consultar triagens para notificações:', err)
    }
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

  // 4. Buscar notificações de automações do sistema (system_notifications) para perfil admin
  let systemsCount = 0
  const canSeeSystemNotifs = userPerfil === 'admin'

  if (canSeeSystemNotifs) {
    try {
      const sysRes = await pb
        .collection('system_notifications')
        .getList<SystemNotificationRecord>(1, 10, {
          filter: 'lida = false || lida = null',
          sort: '-created',
        })
      systemsCount = sysRes.totalItems

      for (const sys of sysRes.items) {
        const formattedDate = sys.created
          ? new Date(sys.created).toLocaleDateString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : ''

        items.push({
          id: `sys_${sys.id}`,
          type: 'system',
          title: sys.titulo,
          description: sys.mensagem,
          detail: sys.detalhe ? `${sys.detalhe} • ${formattedDate}` : formattedDate,
          date: sys.created,
          link: sys.link || '/mensalidades',
          badgeLabel: 'Automação',
          badgeVariant: 'default',
          data: sys,
        })
      }
    } catch (err) {
      console.error('Erro ao consultar system_notifications para o sino:', err)
    }
  }

  // Ordenar itens por data decrescente (mais recente primeiro)
  items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const total = adhesionsCount + benefitsCount + paymentsCount + triagensCount + systemsCount

  return {
    total,
    adhesions: adhesionsCount,
    benefits: benefitsCount,
    payments: paymentsCount,
    triagens: triagensCount,
    systems: systemsCount,
    items,
  }
}

/**
 * Marca uma notificação de automação do sistema como lida
 */
export async function markSystemNotificationAsRead(id: string): Promise<void> {
  try {
    const cleanId = id.replace(/^sys_/, '')
    await pb.collection('system_notifications').update(cleanId, {
      lida: true,
    })
  } catch (err) {
    console.error('Erro ao marcar notificação como lida:', err)
  }
}

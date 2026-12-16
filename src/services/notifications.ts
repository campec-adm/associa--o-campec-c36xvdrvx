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
  lida_por?: string[]
  dados_json?: Record<string, unknown> | string
  created: string
  updated: string
}

export interface CreateNotificationParams {
  tipo: 'adhesion' | 'benefit' | 'payment' | 'triagem' | 'system'
  titulo: string
  mensagem: string
  detalhe?: string
  link?: string
  destinatario_perfil?: string // 'atendente' | 'analista' | 'diretoria' | 'admin' | 'todos'
  registro_id?: string
  estagio?: string
  dados_json?: Record<string, unknown>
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

const PERFIS_STAFF = ['admin', 'analista', 'atendente', 'diretoria']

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
 * Cria uma notificação explícita em system_notifications para a esteira
 */
export async function createSystemNotification(params: CreateNotificationParams): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      tipo: params.tipo,
      titulo: params.titulo,
      mensagem: params.mensagem,
      detalhe: params.detalhe || '',
      link: params.link || '',
      lida: false,
      destinatario_perfil: params.destinatario_perfil || 'todos',
      dados_json: {
        registro_id: params.registro_id,
        estagio: params.estagio,
        ...(params.dados_json || {}),
      },
    }
    await pb.collection('system_notifications').create(payload)
  } catch (err) {
    console.warn('Falha ao criar notificação em system_notifications:', err)
  }
}

/**
 * Resolve/marca como lidas as notificações de um registro e estágio específicos em system_notifications
 */
export async function resolveSystemNotifications(options: {
  registroId: string
  estagio?: string
  tipo?: string
}): Promise<number> {
  try {
    const filters: string[] = ['(lida = false || lida = null)']
    if (options.tipo) {
      filters.push(`tipo = '${options.tipo}'`)
    }

    const list = await pb.collection('system_notifications').getFullList<SystemNotificationRecord>({
      filter: filters.join(' && '),
    })

    let resolvedCount = 0
    for (const item of list) {
      let dados: Record<string, unknown> | null = null
      if (typeof item.dados_json === 'string') {
        try {
          dados = JSON.parse(item.dados_json)
        } catch {
          dados = null
        }
      } else if (item.dados_json && typeof item.dados_json === 'object') {
        dados = item.dados_json as Record<string, unknown>
      }

      const matchId =
        (dados && dados.registro_id === options.registroId) ||
        (item.link && item.link.includes(options.registroId))

      if (!matchId) continue

      if (options.estagio) {
        if (dados && dados.estagio && dados.estagio !== options.estagio) {
          continue
        }
      }

      // Resolve PARA TODOS os perfis (o estágio avançou — a pendência sai do sino
      // de atendente, analista, diretoria e admin), preservando o histórico (lida=true).
      await pb
        .collection('system_notifications')
        .update(item.id, { lida: true, lida_por: [...PERFIS_STAFF] })
      resolvedCount++
    }
    return resolvedCount
  } catch (err) {
    console.warn('Falha ao resolver system_notifications:', err)
    return 0
  }
}

/**
 * Consulta todas as pendências e notificações ativas do sistema com filtro estrito de audiência por estágio.
 *
 * Regra: cada notificação vive no sino de quem tem a ação a fazer ("a bola está com ele"):
 * - Adesões:
 *   * 'pendente': no sino do ATENDENTE (e Admin). Quando atendente revisa, some do atendente!
 *   * 'revisada': no sino do ANALISTA e ADMIN (1ª Aprovação).
 *   * 'aprovada_1': no sino do ADMIN e do ANALISTA (Homologação / 2ª Aprovação).
 *
 * - Benefícios (0.0.460): o ANALISTA analisa e aprova como a DIRETORIA — ele vê todos os estágios:
 *   * 'pendente' + sem triagem/triagem pendente: no sino do ATENDENTE, ANALISTA e ADMIN.
 *   * 'pendente' + triagem aprovada + sem 1ª aprovação: no sino da DIRETORIA, ANALISTA e ADMIN.
 *   * 'pendente' + 1ª aprovada + sem 2ª aprovação: no sino da DIRETORIA/ADMIN/ANALISTA (homologação).
 *   * Triagem reprovada (pendência): alerta para ATENDENTE/ANALISTA sanear/orientar e DIRETORIA acompanhar.
 *
 * - Pagamentos de benefícios:
 *   * 'aguardando': no sino da DIRETORIA (especialmente Tesoureiro) e ADMIN.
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
  const isDiretoriaMember =
    options?.isDiretoria ||
    (options?.userCpf ? await isUserDiretoriaOrAdmin(options.userCpf, userPerfil) : false)

  const isAdmin = userPerfil === 'admin'
  const isAnalista = userPerfil === 'analista'
  const isAtendente = userPerfil === 'atendente'

  // Perfil que atua como diretoria/aprovador de benefícios
  const canActAsDiretor = isAdmin || isDiretoriaMember

  // 1. Fichas de Adesão / Recadastramento — filtradas pelo perfil do usuário:
  // - 'pendente': Atendente (e Admin)
  // - 'revisada': Analista e Admin
  // - 'aprovada_1': Apenas Admin
  try {
    const adhesionFilterParts: string[] = []

    if (isAdmin) {
      adhesionFilterParts.push(
        "status = 'pendente' || status = 'revisada' || status = 'aprovada_1'",
      )
    } else if (isAnalista) {
      adhesionFilterParts.push("status = 'revisada' || status = 'aprovada_1'")
    } else if (isAtendente) {
      adhesionFilterParts.push("status = 'pendente'")
    }

    if (adhesionFilterParts.length > 0) {
      const adhesionFilter = adhesionFilterParts.join(' || ')
      const adhesionRes = await pb.collection('adhesion_requests').getList<AdhesionRequest>(1, 10, {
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
    }
  } catch (err) {
    console.error('Erro ao consultar adesões pendentes para notificações:', err)
  }

  // 2. Requerimentos de Benefícios pendentes nos 3 estágios:
  // - Estágio 1 (Triagem): status='pendente' && (!triagem_status || triagem_status === 'pendente') -> ATENDENTE e ADMIN
  // - Estágio 2 (1ª Aprovação): status='pendente' && triagem_status === 'aprovada' && (!aprovacao1_status || aprovacao1_status === 'pendente') -> DIRETORIA e ADMIN
  // - Estágio 3 (2ª Aprovação): status='pendente' && aprovacao1_status === 'aprovada' && (!aprovacao2_status || aprovacao2_status === 'pendente') -> DIRETORIA e ADMIN
  try {
    const benefitFilterParts: string[] = []

    if (isAdmin) {
      // Admin acompanha todas as etapas pendentes
      benefitFilterParts.push("status = 'pendente' && tipo != 'funeral_titular'")
    } else if (isAnalista) {
      // Analista analisa e aprova benefícios como a diretoria (0.0.460): vê TODOS os estágios
      // pendentes — aguardando triagem, triagem reprovada (pendência a sanear) e aguardando 1ª/2ª aprovação.
      benefitFilterParts.push("status = 'pendente' && tipo != 'funeral_titular'")
    } else if (canActAsDiretor) {
      // Diretoria vê apenas os requerimentos com triagem já aprovada aguardando 1ª ou 2ª aprovação
      benefitFilterParts.push(
        "status = 'pendente' && tipo != 'funeral_titular' && triagem_status = 'aprovada'",
      )
    } else if (isAtendente) {
      // Atendente vê apenas requerimentos aguardando triagem (assim que tria com sucesso, sai do sino do atendente!)
      benefitFilterParts.push(
        "status = 'pendente' && tipo != 'funeral_titular' && (triagem_status = '' || triagem_status = null || triagem_status = 'pendente')",
      )
    }

    if (benefitFilterParts.length > 0) {
      const benefitFilter = benefitFilterParts.join(' || ')
      const benefitRes = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 15, {
        filter: benefitFilter,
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

        let triagemDesc = 'Aguardando triagem documental pelo Atendente'
        let badgeLabel = 'Triagem'
        let badgeVariant: 'default' | 'secondary' | 'outline' | 'destructive' = 'outline'

        if (req.triagem_status === 'aprovada') {
          if (!req.aprovacao1_status || req.aprovacao1_status === 'pendente') {
            triagemDesc = `Triagem aprovada por ${req.triagem_realizada_por || 'Atendente'}. Aguardando 1ª Aprovação da Diretoria.`
            badgeLabel = '1ª Aprov. Dir.'
            badgeVariant = 'secondary'
          } else if (
            req.aprovacao1_status === 'aprovada' &&
            (!req.aprovacao2_status || req.aprovacao2_status === 'pendente')
          ) {
            triagemDesc = `1ª Aprovação concluída por ${req.aprovacao1_diretor_nome || 'Diretor'}. Aguardando 2ª Aprovação / Homologação.`
            badgeLabel = '2ª Aprov. Dir.'
            badgeVariant = 'default'
          }
        } else if (req.triagem_status === 'reprovada') {
          triagemDesc = `Triagem reprovada: ${req.triagem_pendencias || 'Documentos inconsistentes'}`
          badgeLabel = 'Pendência'
          badgeVariant = 'destructive'
        }

        items.push({
          id: `benefit_${req.id}`,
          type: 'benefit',
          title: `${tipoNome} — ${req.member_nome}`,
          description: triagemDesc,
          detail: formattedDate ? `Solicitado em ${formattedDate}` : '',
          date: req.created,
          link: `/beneficios?req=${req.id}`,
          badgeLabel,
          badgeVariant,
          data: req,
        })
      }
    }
  } catch (err) {
    console.error('Erro ao consultar benefícios pendentes para notificações:', err)
  }

  // 3. Notificações de Pendências de Triagem Reprovada:
  // Se uma triagem foi REPROVADA (com pendências), o atendente (para sanear) e diretoria/admin
  // precisam ser alertados até que seja corrigida ou o requerimento seja encerrado.
  // IMPORTANTE: Triagem APROVADA já flui naturalmente pelo bloco 2 para a Diretoria (1ª aprovação),
  // e sai do atendente — não duplicamos triagem_aprovada aqui para evitar que continue no sino do atendente!
  // 0.0.460: o Analista também é alertado — ele analisa e aprova benefícios como a diretoria.
  if (isAtendente || isAnalista || canActAsDiretor) {
    try {
      const triagemRes = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 10, {
        filter: "status = 'pendente' && triagem_status = 'reprovada' && tipo != 'funeral_titular'",
        sort: '-triagem_data,-updated',
      })

      for (const req of triagemRes.items) {
        const tipoNome = BENEFIT_LABELS[req.tipo] || 'Requerimento de Benefício'
        const dateStr = req.triagem_data || req.updated || req.created
        const formattedDate = dateStr
          ? new Date(dateStr).toLocaleDateString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : ''

        const pendenciasTexto = req.triagem_pendencias
          ? req.triagem_pendencias.replace(/\n+/g, ' — ')
          : 'Documentos ou dados inconsistentes'
        const description = `Triagem com pendências por ${req.triagem_realizada_por || 'Atendente'}. Motivo: ${pendenciasTexto}`

        triagensCount++
        items.push({
          id: `triagem_${req.id}_reprovada`,
          type: 'triagem',
          title: `Triagem com Pendências: ${tipoNome} — ${req.member_nome}`,
          description,
          detail: formattedDate ? `Triagem em ${formattedDate}` : '',
          date: dateStr,
          link: `/beneficios?req=${req.id}`,
          badgeLabel: 'Com Pendências',
          badgeVariant: 'destructive',
          triagemStatus: 'reprovada',
          data: req,
        })
      }
    } catch (err) {
      console.error('Erro ao consultar triagens para notificações:', err)
    }
  }

  // 4. Buscar pagamentos de benefícios aguardando pagamento
  // Visível para TODA a diretoria (qualquer cargo) e admin
  if (canActAsDiretor) {
    try {
      const payRes = await pb.collection('benefit_payments').getList<BenefitPayment>(1, 10, {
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

  // 5. Buscar notificações em system_notifications filtradas pelo perfil do usuário.
  // Leitura POR PERFIL (0.0.458): 'lida' é global e não é mais consumida no filtro do sino —
  // o campo lida_por (select múltiplo, migration 0189) guarda os perfis que já leram.
  // - Perfil NÃO listado em lida_por => não lida para esse perfil (aparece no sino).
  // - Notificações antigas lidas=true sem leitor registrado foram backfilladas (0189)
  //   com todos os perfis em lida_por e não voltam ao sino de ninguém.
  // - Admin vê tudo, mas marcar lida só registra o perfil dele em lida_por (não consome
  //   a leitura de analista/atendente/diretoria).
  let systemsCount = 0
  try {
    const sysFilterParts: string[] = []
    if (canActAsDiretor) {
      sysFilterParts.push(
        "(destinatario_perfil = 'diretoria' || destinatario_perfil = 'admin' || destinatario_perfil = 'todos' || destinatario_perfil = '' || destinatario_perfil = null || destinatario_perfil = 'atendente' || destinatario_perfil = 'analista')",
      )
    } else if (isAnalista) {
      sysFilterParts.push(
        "(destinatario_perfil = 'analista' || destinatario_perfil = 'atendente' || destinatario_perfil = 'todos' || destinatario_perfil = '' || destinatario_perfil = null)",
      )
    } else if (isAtendente) {
      sysFilterParts.push(
        "(destinatario_perfil = 'atendente' || destinatario_perfil = 'todos' || destinatario_perfil = '' || destinatario_perfil = null)",
      )
    } else {
      sysFilterParts.push('id = ""')
    }
    // Não lida = perfil do usuário NÃO está em lida_por. Operador "!~" (não contém)
    // do PocketBase em campo select múltiplo — validado na base (o agrupamento
    // !(lida_por='a' || ...) NÃO funciona: 400; e lida_por != 'x' compara o JSON
    // serializado, ignorando o array).
    if (userPerfil && PERFIS_STAFF.includes(userPerfil)) {
      sysFilterParts.push(`lida_por!~'${userPerfil}'`)
    }

    const sysRes = await pb
      .collection('system_notifications')
      .getList<SystemNotificationRecord>(1, 10, {
        filter: sysFilterParts.join(' && '),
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
        badgeLabel:
          sys.tipo === 'adhesion' ? 'Adesão' : sys.tipo === 'benefit' ? 'Benefício' : 'Aviso',
        badgeVariant: 'default',
        data: sys,
      })
    }
  } catch (err) {
    console.error('Erro ao consultar system_notifications para o sino:', err)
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
 * Marca uma notificação de automação do sistema como lida PARA O PERFIL do usuário.
 *
 * Leitura POR PERFIL (0.0.458): grava o perfil do usuário em lida_por (select múltiplo,
 * migration 0189) — a pendência sai do sino DELE sem tocar o flag global 'lida':
 * admin limpando o próprio sino não apaga o não-lido do analista/atendente/diretoria.
 * Idempotente: perfil já listado em lida_por não é duplicado (select múltiplo do
 * PocketBase já deduplica, mas protegemos o fetch/update contra corrida).
 */
export async function markSystemNotificationAsRead(id: string, userPerfil?: string): Promise<void> {
  try {
    const cleanId = id.replace(/^sys_/, '')
    const perfil = userPerfil && PERFIS_STAFF.includes(userPerfil) ? userPerfil : 'admin'

    // TODOS os perfis (incluindo admin) registram APENAS o próprio perfil em lida_por:
    // admin limpando o sino dele NÃO marca lida=true global nem consome a leitura dos
    // outros perfis (era exatamente o bug: notificação do analista apagada pelo admin).
    const rec = await pb
      .collection('system_notifications')
      .getOne<SystemNotificationRecord>(cleanId)
    const atual: string[] = Array.isArray(rec.lida_por) ? rec.lida_por : []
    const proximos = atual.includes(perfil) ? atual : [...atual, perfil]
    await pb.collection('system_notifications').update(cleanId, {
      lida_por: proximos,
    })
  } catch (err) {
    console.error('Erro ao marcar notificação como lida:', err)
  }
}

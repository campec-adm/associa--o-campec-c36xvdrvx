import pb from '@/lib/pocketbase/client'
import { Member, Payment } from '@/types/association'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { mesNascimento } from '@/lib/dataNascimento'

export interface MeiosPagamentoStats {
  totalElegiveis: number
  isentosCount: number
  isentosPct: number
  holerite: { count: number; pct: number }
  debito: { count: number; pct: number }
  boleto: { count: number; pct: number }
  naoDefinido: { count: number; pct: number }
}

export interface ExclusoesDashboardStats {
  mesAtual: number
  anoAtual: number
  totalGeral: number
  historico12Meses: Array<{
    mesAno: string
    label: string
    total: number
  }>
}

export interface PagasNoMesStats {
  quantidade: number
  valorTotal: number
  competencia: string
  competenciaCobradas: number
  competenciaPagas: number
  pctCompetenciaQuitada: number
}

export function emptyPagasNoMes(): PagasNoMesStats {
  return {
    quantidade: 0,
    valorTotal: 0,
    competencia: '',
    competenciaCobradas: 0,
    competenciaPagas: 0,
    pctCompetenciaQuitada: 0,
  }
}

export interface DashboardStatsData {
  totalAssociados: number
  emDia: number
  pagasNoMes: PagasNoMesStats
  meiosPagamento: MeiosPagamentoStats
  categoriaCounts: Record<string, number>
  aniversariantes: Member[]
  aniversariantesDiretoria: Member[]
  atrasados: Payment[]
  exclusoes: ExclusoesDashboardStats
}

// Cache em memória no cliente para navegação fluida (60s)
let cachedDashboardStats: DashboardStatsData | null = null
let cacheTimestamp = 0
const CLIENT_CACHE_TTL_MS = 60 * 1000 // 60 segundos

/**
 * Invalida o cache local do dashboard (útil após criar associado, registrar pagamento, etc.)
 */
export function invalidateDashboardCache(): void {
  cachedDashboardStats = null
  cacheTimestamp = 0
}

/**
 * Carrega estatísticas agregadas do dashboard com altíssima performance.
 * 1. Usa cache local de 60s se disponível (instantâneo ao navegar entre rotas)
 * 2. Tenta o endpoint de agregação no backend /backend/v1/dashboard-stats (1 requisição, cálculo no servidor)
 * 3. Se falhar ou estiver offline, executa o fallback antigo (consultas no navegador)
 */
export async function getDashboardStats(forceRefresh = false): Promise<DashboardStatsData> {
  const now = Date.now()
  if (!forceRefresh && cachedDashboardStats && now - cacheTimestamp < CLIENT_CACHE_TTL_MS) {
    return cachedDashboardStats
  }

  // Tentativa 1: Endpoint otimizado de agregações no backend (1 requisição)
  try {
    const res = await pb.send<{
      success: boolean
      totalAssociados: number
      emDia: number
      pagasNoMes: PagasNoMesStats
      meiosPagamento: MeiosPagamentoStats
      rawCategoriaCounts: Record<string, number>
      aniversariantes: Member[]
      aniversariantesDiretoria?: Member[]
      atrasados: Payment[]
      exclusoes: ExclusoesDashboardStats
    }>(`/backend/v1/dashboard-stats${forceRefresh ? '?refresh=true' : ''}`, {
      method: 'GET',
    })

    if (res && res.success) {
      // Mapear labels de categoria a partir do rawCategoriaCounts
      const catMap: Record<string, number> = {}
      if (res.rawCategoriaCounts) {
        Object.entries(res.rawCategoriaCounts).forEach(([rawKey, count]) => {
          if (rawKey === 'sem_categoria' || rawKey === '') {
            catMap['Sem Categoria'] = (catMap['Sem Categoria'] || 0) + count
          } else {
            const numKey = Number(rawKey)
            const label = isNaN(numKey)
              ? 'Sem Categoria'
              : getCategoriaLabel(numKey, true) || 'Sem Categoria'
            catMap[label] = (catMap[label] || 0) + count
          }
        })
      }

      const result: DashboardStatsData = {
        totalAssociados: res.totalAssociados ?? 0,
        emDia: res.emDia ?? 0,
        pagasNoMes: res.pagasNoMes ?? emptyPagasNoMes(),
        meiosPagamento: res.meiosPagamento ?? {
          totalElegiveis: 0,
          isentosCount: 0,
          isentosPct: 0,
          holerite: { count: 0, pct: 0 },
          debito: { count: 0, pct: 0 },
          boleto: { count: 0, pct: 0 },
          naoDefinido: { count: 0, pct: 0 },
        },
        categoriaCounts: catMap,
        aniversariantes: res.aniversariantes || [],
        aniversariantesDiretoria: res.aniversariantesDiretoria || [],
        atrasados: res.atrasados || [],
        exclusoes: res.exclusoes || {
          mesAtual: 0,
          anoAtual: 0,
          totalGeral: 0,
          historico12Meses: [],
        },
      }

      cachedDashboardStats = result
      cacheTimestamp = Date.now()
      return result
    }
  } catch (err) {
    console.warn(
      '[DashboardService] Falha no endpoint /backend/v1/dashboard-stats, usando fallback granular:',
      err,
    )
  }

  // Fallback Resiliente: Consultas mínimas em paralelo (Promise.all)
  // Cada consulta traz somente campos estritamente necessários (fields) e limite mínimo
  return await loadDashboardStatsFallback()
}

/**
 * Fallback paralelo resiliente que não quebra se uma consulta falhar e trafega
 * apenas campos estritamente necessários via `fields`.
 */
async function loadDashboardStatsFallback(): Promise<DashboardStatsData> {
  const currentMonth = new Date().getMonth() + 1 // 1..12
  const currentMonthStr = String(currentMonth).padStart(2, '0')

  const nowFallback = new Date()
  const fallbackYear = nowFallback.getFullYear()
  const fallbackMonthIdx = nowFallback.getMonth() // 0..11
  const fallbackMesInicio = `${fallbackYear}-${String(fallbackMonthIdx + 1).padStart(2, '0')}-01 00:00:00.000Z`
  const fallbackProxMes = new Date(fallbackYear, fallbackMonthIdx + 1, 1)
  const fallbackMesFim = `${fallbackProxMes.getFullYear()}-${String(
    fallbackProxMes.getMonth() + 1,
  ).padStart(2, '0')}-01 00:00:00.000Z`
  const fallbackCompetencia = fallbackMesInicio
  // Competência em formato "YYYY-MM" para o filtro ~ (mes_referencia é date, gravado como YYYY-MM-DD...)
  const fallbackCompetenciaPrefix = `${fallbackYear}-${String(fallbackMonthIdx + 1).padStart(2, '0')}`

  // Executa consultas independentes em paralelo com tratamento de erro individual
  const [
    membersStatsResult,
    aniversariantesResult,
    aniversariantesDiretoriaResult,
    emDiaResult,
    atrasadosResult,
    excluidosResult,
    pagasNoMesResult,
    cobradasCompResult,
    pagasCompResult,
  ] = await Promise.allSettled([
    // 1. Busca associados apenas com os campos essenciais para métricas de resumo
    pb.collection('members').getFullList<{
      id: string
      categoria?: number
      formadesconto?: number
      vinculo?: string
      data_exclusao?: string
    }>({
      fields: 'id,categoria,formadesconto,vinculo,data_exclusao',
    }),

    // 2. Aniversariantes do mês atual (filtro por texto '-MM-' para buscar direto no backend)
    pb.collection('members').getList<Member>(1, 100, {
      filter: `dtanasc ~ '-${currentMonthStr}-'`,
      fields: 'id,nome,dtanasc,telefone',
      sort: 'nome',
    }),

    // 2b. Aniversariantes do mês — apenas Diretoria e Funcionários (ativos)
    pb.collection('members').getList<Member>(1, 50, {
      filter: `dtanasc ~ '-${currentMonthStr}-' && (vinculo = 'diretoria' || vinculo = 'funcionario')`,
      fields: 'id,nome,dtanasc,telefone,vinculo',
      sort: 'dtanasc',
    }),

    // 3. Contagem de mensalidades pagas (page 1, perPage 1 para obter totalItems com baixíssimo overhead)
    pb.collection('payments').getList(1, 1, {
      filter: "status = 'pago' && duplicado != true",
      fields: 'id',
    }),

    // 4. Apenas as 5 mensalidades em atraso mais recentes com expand de member
    pb.collection('payments').getList<Payment>(1, 5, {
      filter: "status = 'atrasado' && duplicado != true",
      sort: '-mes_referencia,-created',
      expand: 'member',
      fields:
        'id,valor,desconto,status,forma_cobranca,mes_referencia,expand.member.id,expand.member.nome',
    }),

    // 5. Histórico de exclusões da coleção excluidos (apenas campo data_exclusao)
    pb.collection('excluidos').getFullList<{ id: string; data_exclusao?: string }>({
      fields: 'id,data_exclusao',
    }),

    // 6. Mensalidades pagas no mês corrente (por data_pagamento, mesma regra da tela /mensalidades)
    pb.collection('payments').getFullList<{
      valor?: number
      desconto?: number
      valor_total_pago?: number
    }>({
      filter: `status = 'pago' && duplicado != true && data_pagamento >= '${fallbackMesInicio}' && data_pagamento < '${fallbackMesFim}'`,
      fields: 'id,valor,desconto,valor_total_pago',
    }),

    // 7. Total de mensalidades cobradas na competência corrente (mes_referencia)
    pb.collection('payments').getList(1, 1, {
      filter: `mes_referencia ~ '${fallbackCompetenciaPrefix}' && duplicado != true`,
      fields: 'id',
    }),

    // 8. Pagas dentro da competência corrente
    pb.collection('payments').getList(1, 1, {
      filter: `mes_referencia ~ '${fallbackCompetenciaPrefix}' && status = 'pago' && duplicado != true`,
      fields: 'id',
    }),
  ])

  // 1. Processar membros
  let totalAssociados = 0
  let isentos = 0
  let holeriteCount = 0
  let debitoCount = 0
  let boletoCount = 0
  let naoDefinidoCount = 0
  let totalElegiveis = 0
  const catMap: Record<string, number> = {}

  if (membersStatsResult.status === 'fulfilled') {
    const members = membersStatsResult.value
    totalAssociados = members.length

    members.forEach((m) => {
      // Isentos
      if (m.vinculo === 'funcionario' || m.vinculo === 'diretoria' || m.vinculo === 'isencao_adm') {
        isentos++
      }

      // Meios de pagamento (ativos e não isentos)
      const isAtivo = !m.data_exclusao
      const isIsento =
        m.vinculo === 'funcionario' || m.vinculo === 'diretoria' || m.vinculo === 'isencao_adm'
      if (isAtivo && !isIsento) {
        totalElegiveis++
        const forma = Number(m.formadesconto)
        if (forma === 1) {
          holeriteCount++
        } else if (forma === 2) {
          debitoCount++
        } else if (forma === 3) {
          boletoCount++
        } else {
          naoDefinidoCount++
        }
      }

      // Distribuição por categoria
      const catKey = m.categoria ? getCategoriaLabel(m.categoria, true) : 'Sem Categoria'
      catMap[catKey] = (catMap[catKey] || 0) + 1
    })
  }

  const baseCalculo = totalElegiveis > 0 ? totalElegiveis : 1
  const totalBaseAssociados = totalAssociados > 0 ? totalAssociados : 1

  const meiosPagamento: MeiosPagamentoStats = {
    totalElegiveis,
    isentosCount: isentos,
    isentosPct: Math.round((isentos / totalBaseAssociados) * 100),
    holerite: {
      count: holeriteCount,
      pct: Math.round((holeriteCount / baseCalculo) * 100),
    },
    debito: {
      count: debitoCount,
      pct: Math.round((debitoCount / baseCalculo) * 100),
    },
    boleto: {
      count: boletoCount,
      pct: Math.round((boletoCount / baseCalculo) * 100),
    },
    naoDefinido: {
      count: naoDefinidoCount,
      pct: Math.round((naoDefinidoCount / baseCalculo) * 100),
    },
  }

  // 2. Aniversariantes (mês extraído direto da string ISO — sem Date, evita bug de fuso)
  let aniversariantes: Member[] = []
  if (aniversariantesResult.status === 'fulfilled') {
    aniversariantes = (aniversariantesResult.value.items || []).filter((m) => {
      const mes = mesNascimento(m.dtanasc)
      return mes !== null && mes === currentMonth
    })
  }

  // 2b. Aniversariantes — Diretoria e Funcionários (ativos)
  let aniversariantesDiretoria: Member[] = []
  if (aniversariantesDiretoriaResult.status === 'fulfilled') {
    aniversariantesDiretoria = (aniversariantesDiretoriaResult.value.items || []).filter((m) => {
      const mes = mesNascimento(m.dtanasc)
      return mes !== null && mes === currentMonth
    })
  }

  // 3. Pagamentos em dia
  const emDia = emDiaResult.status === 'fulfilled' ? emDiaResult.value.totalItems || 0 : 0

  // 3b. Pagas no mês corrente (por data_pagamento)
  let pagasNoMesQuantidade = 0
  let pagasNoMesValor = 0
  if (pagasNoMesResult.status === 'fulfilled') {
    const pagas = pagasNoMesResult.value || []
    pagasNoMesQuantidade = pagas.length
    pagas.forEach((p: { valor?: number; desconto?: number; valor_total_pago?: number }) => {
      const base = p.valor_total_pago && p.valor_total_pago > 0 ? p.valor_total_pago : p.valor || 0
      pagasNoMesValor += base - (p.desconto || 0)
    })
  }
  const pagasNoMesCompetenciaCobradas =
    cobradasCompResult.status === 'fulfilled' ? cobradasCompResult.value.totalItems || 0 : 0
  const pagasNoMesCompetenciaPagas =
    pagasCompResult.status === 'fulfilled' ? pagasCompResult.value.totalItems || 0 : 0
  const pagasNoMes: PagasNoMesStats = {
    quantidade: pagasNoMesQuantidade,
    valorTotal: pagasNoMesValor,
    competencia: fallbackCompetencia,
    competenciaCobradas: pagasNoMesCompetenciaCobradas,
    competenciaPagas: pagasNoMesCompetenciaPagas,
    pctCompetenciaQuitada:
      pagasNoMesCompetenciaCobradas > 0
        ? Math.round((pagasNoMesCompetenciaPagas / pagasNoMesCompetenciaCobradas) * 100)
        : 0,
  }

  // 4. Atrasados
  const atrasados: Payment[] =
    atrasadosResult.status === 'fulfilled' ? atrasadosResult.value.items || [] : []

  // 5. Exclusões
  let exclusoesMesAtual = 0
  let exclusoesAnoAtual = 0
  let exclusoesTotalGeral = 0

  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonthIdx = now.getMonth() // 0..11

  const mesesShort = [
    'Jan',
    'Fev',
    'Mar',
    'Abr',
    'Mai',
    'Jun',
    'Jul',
    'Ago',
    'Set',
    'Out',
    'Nov',
    'Dez',
  ]
  const last12Months: Array<{
    key: string
    label: string
    total: number
    year: number
    month: number
  }> = []

  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const y = d.getFullYear()
    const m = d.getMonth()
    const key = `${y}-${String(m + 1).padStart(2, '0')}`
    const label = `${mesesShort[m]}/${String(y).slice(2)}`
    last12Months.push({ key, label, total: 0, year: y, month: m })
  }

  const bucketMap = new Map<string, number>()
  last12Months.forEach((item) => bucketMap.set(item.key, 0))

  if (excluidosResult.status === 'fulfilled') {
    const excluidosList = excluidosResult.value
    exclusoesTotalGeral = excluidosList.length

    excluidosList.forEach((exc) => {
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
          const y = d.getUTCFullYear()
          const mIdx = d.getUTCMonth()
          if (y === currentYear) {
            exclusoesAnoAtual++
            if (mIdx === currentMonthIdx) {
              exclusoesMesAtual++
            }
          }

          const key = `${y}-${String(mIdx + 1).padStart(2, '0')}`
          if (bucketMap.has(key)) {
            bucketMap.set(key, (bucketMap.get(key) || 0) + 1)
          }
        }
      }
    })
  }

  const historico12Meses = last12Months.map((item) => ({
    mesAno: item.key,
    label: item.label,
    total: bucketMap.get(item.key) || 0,
  }))

  const fallbackData: DashboardStatsData = {
    totalAssociados,
    emDia,
    pagasNoMes,
    meiosPagamento,
    categoriaCounts: catMap,
    aniversariantes,
    aniversariantesDiretoria,
    atrasados,
    exclusoes: {
      mesAtual: exclusoesMesAtual,
      anoAtual: exclusoesAnoAtual,
      totalGeral: exclusoesTotalGeral,
      historico12Meses,
    },
  }

  cachedDashboardStats = fallbackData
  cacheTimestamp = Date.now()
  return fallbackData
}

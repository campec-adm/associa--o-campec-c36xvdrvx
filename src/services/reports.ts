import pb from '@/lib/pocketbase/client'
import { parseCompetenciaParts, getCurrentCompetencia } from '@/lib/competencia'
import { mapPaymentCodeToMethod } from '@/services/paymentImport'
import type { Payment, Member } from '@/types/association'

export interface CompetenciaReportItem {
  key: string // "YYYY-MM"
  rawDate: string // ex: "2026-07-01 00:00:00.000Z"
  year: number
  month: number
  hasCarga: boolean // true se houve carga/importação (origem = 02, 06, 11, 88, 99 ou com observação de importação)
  dataUltimaCarga: string | null // data created/updated mais recente dos importados
  operadorUltimaCarga: string | null // operador ou identificador de quem importou
  origensEncontradas: string[] // ex: ["02 - Pago na Sede", "06 - Débito", ...]
  totalLancamentos: number
  totalPagos: number
  totalPendentes: number
  totalAtrasados: number
  valorTotalPago: number
  valorTotalPendente: number
  valorTotalGeral: number
  isCorrente: boolean
  isAnterior: boolean
  alertSemCarga: boolean // true se (corrente ou anterior) e sem carga
}

export interface CompetenciaDetailPayment {
  id: string
  memberId: string
  nome: string
  cpf: string
  controle?: number
  valor: number
  status: 'pago' | 'pendente' | 'atrasado'
  formaCobranca: string
  formaCobrancaLabel: string
  origem: string
  origemLabel: string
  isImportado: boolean
  isExcluido?: boolean
  codigoRaw?: string
  dataPagamento?: string | null
  observacao?: string
  operador?: string
  created: string
  updated: string
}

/**
 * Avalia se um registro de pagamento veio de carga de arquivo/importação.
 * Regras:
 * 1. Origem numérica de arquivo de pagamento: "02", "06", "11", "88", "99" (ou 2, 6, 88...)
 * 2. Origem rotulada: "Pago na Sede", "Débito", "Funcionário", "Holerite", "Boleto", "arquivo", "importacao"
 * 3. Observação que mencione "importação", "baixa via arquivo" ou "status corrigido por importação"
 */
export function isPaymentFromImport(
  p:
    | Record<string, unknown>
    | Payment
    | {
        origem?: string | null
        observacao?: string | null
      },
): boolean {
  const orig = String((p as any).origem || '')
    .trim()
    .toLowerCase()
  const obs = String((p as any).observacao || '')
    .trim()
    .toLowerCase()

  // Códigos oficiais do arquivo mensal de pagamentos
  const codigosOficiais = ['02', '2', '06', '6', '11', '88', '99']
  if (codigosOficiais.includes(orig)) {
    return true
  }

  // Origem textual derivada do arquivo
  if (
    orig.includes('pago na sede') ||
    orig.includes('debito') ||
    orig.includes('débito') ||
    orig.includes('holerite') ||
    orig.includes('arquivo') ||
    orig.includes('import')
  ) {
    // Atenção: se a origem for "lote", "asaas", "stripe", não é carga de arquivo
    if (orig !== 'lote' && orig !== 'asaas' && orig !== 'stripe') {
      return true
    }
  }

  // Observações geradas pelo importador ou migrações de correção de arquivo
  if (
    obs.includes('baixa via arquivo') ||
    obs.includes('status corrigido por importação') ||
    obs.includes('importação') ||
    obs.includes('importacao')
  ) {
    return true
  }

  return false
}

/**
 * Extrai o nome amigável do operador a partir de registro de pagamento.
 */
export function extractOperadorName(
  p:
    | Record<string, unknown>
    | Payment
    | {
        operador?: string | null
        observacao?: string | null
        updated?: string | null
      },
): string | null {
  const opStr = (p as any).operador
  if (opStr && typeof opStr === 'string' && opStr.trim()) {
    return opStr.trim()
  }

  const obs = (p as any).observacao || ''
  const opMatch = obs.match(/operador:\s*([^|–-]+)/i)
  if (opMatch && opMatch[1]) {
    return opMatch[1].trim()
  }

  const porMatch = obs.match(/por\s+([A-Za-zÀ-ÿ\s]+)/i)
  if (porMatch && porMatch[1]) {
    const candidate = porMatch[1].trim()
    if (candidate.length > 2 && candidate.length < 40) {
      return candidate
    }
  }

  return null
}

/**
 * Helper para obter label amigável da origem/forma
 */
export function formatOrigemForma(
  origemRaw?: string | null,
  formaRaw?: string | null,
): {
  label: string
  code?: string
} {
  const orig = String(origemRaw || '').trim()
  const codigos = ['02', '06', '11', '88', '99', '2', '6']
  if (codigos.includes(orig)) {
    const mapped = mapPaymentCodeToMethod(orig)
    return { label: `COD ${mapped.codeNorm} - ${mapped.label}`, code: mapped.codeNorm }
  }

  if (orig === 'lote') return { label: 'Geração em Lote' }
  if (orig === 'asaas') return { label: 'Asaas (Online)' }
  if (orig === 'stripe') return { label: 'Stripe (Cartão)' }

  if (orig) return { label: orig }
  if (formaRaw) {
    const formaMap: Record<string, string> = {
      holerite: 'Holerite (Folha)',
      debito: 'Débito em Conta',
      boleto: 'Boleto Bancário',
      cartao: 'Cartão de Crédito',
    }
    return { label: formaMap[formaRaw] || formaRaw }
  }

  return { label: 'Não informada' }
}

/**
 * Carrega e agrega todas as mensalidades agrupadas por competência (mes_referencia).
 * Retorna as competências em ordem DECRESCENTE (mais recente primeiro).
 */
export async function getCargaMensalidadesReport(): Promise<CompetenciaReportItem[]> {
  // Buscar todas as mensalidades da base PocketBase em lotes para performance
  const pageSize = 500
  let page = 1
  let allPayments: Array<
    Pick<
      Payment,
      | 'id'
      | 'mes_referencia'
      | 'valor'
      | 'desconto'
      | 'status'
      | 'forma_cobranca'
      | 'origem'
      | 'operador'
      | 'observacao'
      | 'created'
      | 'updated'
    >
  > = []

  while (true) {
    const res = await pb.collection('payments').getList(page, pageSize, {
      filter: 'duplicado != true',
      fields:
        'id,mes_referencia,valor,desconto,status,forma_cobranca,origem,operador,observacao,created,updated',
      sort: '-mes_referencia',
      requestKey: null,
    })

    allPayments = allPayments.concat(res.items as any)
    if (page >= res.totalPages || res.items.length === 0) {
      break
    }
    page++
  }

  const currentComp = getCurrentCompetencia()
  // Competência anterior ao mês corrente
  const prevYear = currentComp.month === 1 ? currentComp.year - 1 : currentComp.year
  const prevMonth = currentComp.month === 1 ? 12 : currentComp.month - 1
  const prevKey = `${prevYear}-${String(prevMonth).padStart(2, '0')}`

  // Agrupamento por key "YYYY-MM"
  const groups = new Map<
    string,
    {
      key: string
      rawDate: string
      year: number
      month: number
      importedItems: typeof allPayments
      allCurrentItems: typeof allPayments
    }
  >()

  for (const p of allPayments) {
    const parsed = parseCompetenciaParts(p.mes_referencia)
    if (!parsed) continue

    const k = parsed.yearMonth
    if (!groups.has(k)) {
      groups.set(k, {
        key: k,
        rawDate: p.mes_referencia,
        year: parsed.year,
        month: parsed.month,
        importedItems: [],
        allCurrentItems: [],
      })
    }

    const g = groups.get(k)!
    g.allCurrentItems.push(p)
    if (isPaymentFromImport(p)) {
      g.importedItems.push(p)
    }
  }

  // Garantir que ao menos a competência corrente esteja presente mesmo que sem pagamentos gerados
  if (!groups.has(currentComp.yearMonth)) {
    groups.set(currentComp.yearMonth, {
      key: currentComp.yearMonth,
      rawDate: `${currentComp.yearMonth}-01 00:00:00.000Z`,
      year: currentComp.year,
      month: currentComp.month,
      importedItems: [],
      allCurrentItems: [],
    })
  }

  // Transformar em lista consolidada de relatórios
  const reportItems: CompetenciaReportItem[] = []

  groups.forEach((g) => {
    const isCorrente = g.key === currentComp.yearMonth
    const isAnterior = g.key === prevKey

    const hasCarga = g.importedItems.length > 0

    // Data da última carga: mais recente entre created e updated das mensalidades importadas
    let maxDateIso: string | null = null
    let operadorEncontrado: string | null = null
    const origensSet = new Set<string>()

    if (hasCarga) {
      for (const item of g.importedItems) {
        const itemDate = item.updated || item.created
        if (itemDate) {
          if (!maxDateIso || itemDate > maxDateIso) {
            maxDateIso = itemDate
          }
        }

        if (!operadorEncontrado) {
          const op = extractOperadorName(item)
          if (op) operadorEncontrado = op
        }

        const origInfo = formatOrigemForma(item.origem, item.forma_cobranca)
        origensSet.add(origInfo.label)
      }
    }

    // Se não achou operador específico nas linhas importadas, verifica se há operador registrado no sistema
    if (hasCarga && !operadorEncontrado) {
      operadorEncontrado = 'Importador / Sistema'
    }

    let totalPagos = 0
    let totalPendentes = 0
    let totalAtrasados = 0
    let valorTotalPago = 0
    let valorTotalPendente = 0
    let valorTotalGeral = 0

    for (const item of g.allCurrentItems) {
      const v = Number(item.valor) || 0
      valorTotalGeral += v

      if (item.status === 'pago') {
        totalPagos++
        valorTotalPago += v
      } else if (item.status === 'atrasado') {
        totalAtrasados++
        valorTotalPendente += v
      } else {
        totalPendentes++
        valorTotalPendente += v
      }
    }

    const alertSemCarga = (isCorrente || isAnterior) && !hasCarga

    reportItems.push({
      key: g.key,
      rawDate: g.rawDate,
      year: g.year,
      month: g.month,
      hasCarga,
      dataUltimaCarga: maxDateIso,
      operadorUltimaCarga: operadorEncontrado,
      origensEncontradas: Array.from(origensSet),
      totalLancamentos: g.allCurrentItems.length,
      totalPagos,
      totalPendentes: totalPendentes + totalAtrasados,
      totalAtrasados,
      valorTotalPago: Math.round(valorTotalPago * 100) / 100,
      valorTotalPendente: Math.round(valorTotalPendente * 100) / 100,
      valorTotalGeral: Math.round(valorTotalGeral * 100) / 100,
      isCorrente,
      isAnterior,
      alertSemCarga,
    })
  })

  // Ordenar decrescente por yearMonth (ex: "2026-10", "2026-09", "2026-08", ...)
  reportItems.sort((a, b) => b.key.localeCompare(a.key))

  return reportItems
}

/**
 * Drill-down: Carrega a lista completa de mensalidades de uma competência específica (ex: "2026-10" ou "2026-07")
 * expandindo o cadastro do associado (nome, CPF, controle).
 */
export async function getCompetenciaPaymentsDetail(
  yearMonth: string,
): Promise<CompetenciaDetailPayment[]> {
  const parsed = parseCompetenciaParts(yearMonth)
  if (!parsed) return []

  const y = parsed.year
  const m = String(parsed.month).padStart(2, '0')
  const filter = `mes_referencia >= '${y}-${m}-01' && mes_referencia <= '${y}-${m}-31 23:59:59' && duplicado != true`

  const records = await pb.collection('payments').getFullList({
    filter,
    sort: 'status,created',
    expand: 'member',
    requestKey: null,
  })

  return records.map((rec) => {
    const member = (rec.expand?.member || {}) as Partial<Member>
    const isImportado = isPaymentFromImport(rec)
    const origInfo = formatOrigemForma(rec.origem, rec.forma_cobranca)
    const operador = extractOperadorName(rec)

    const formaMap: Record<string, string> = {
      holerite: 'Holerite (Folha)',
      debito: 'Débito em Conta',
      boleto: 'Boleto Bancário',
      cartao: 'Cartão de Crédito',
    }

    const obsLower = String(rec.observacao || '').toLowerCase()
    const isExcluido =
      !rec.member ||
      obsLower.includes('associado excluído') ||
      obsLower.includes('associado excluido')

    const nomeFinal =
      rec.nome || member.nome || (isExcluido ? 'Associado Excluído' : 'Associado não identificado')
    const cpfFinal = rec.cpf || member.cpf || ''

    return {
      id: rec.id,
      memberId: rec.member || '',
      nome: nomeFinal,
      cpf: cpfFinal,
      controle: member.controle,
      valor: Number(rec.valor) || 0,
      status: (rec.status as 'pago' | 'pendente' | 'atrasado') || 'pendente',
      formaCobranca: rec.forma_cobranca || 'holerite',
      formaCobrancaLabel: formaMap[rec.forma_cobranca] || rec.forma_cobranca || '-',
      origem: rec.origem || '',
      origemLabel: origInfo.label,
      isImportado,
      isExcluido,
      codigoRaw: origInfo.code,
      dataPagamento: rec.data_pagamento || null,
      observacao: rec.observacao || '',
      operador: operador || rec.operador || undefined,
      created: rec.created,
      updated: rec.updated,
    }
  })
}

import pb from '@/lib/pocketbase/client'
import type { FinanceRecurringExpense, FinanceTransaction, Account } from '@/types/association'

export interface CreateRecurringExpenseInput {
  descricao: string
  favorecido?: string
  tipo_valor: 'fixo' | 'variavel'
  valor_base: number
  conta: string
  categoria_rel?: string
  subcategoria_rel?: string
  dia_vencimento: number
  periodicidade?: 'mensal'
  data_inicio: string
  data_fim?: string
  ativa?: boolean
  observacao?: string
}

export interface UpdateRecurringExpenseInput extends Partial<CreateRecurringExpenseInput> {
  ultimo_valor_efetivado?: number
}

export interface GerarRecorrentesResponse {
  success: boolean
  resultado: {
    competencia: string
    totalRecorrentes: number
    criados: number
    ignorados: number
    puladosPorData: number
    detalhes: Array<{
      recorrenteId: string
      descricao: string
      competencia: string
      status: 'criado' | 'ja_existente'
      txId: string
      valor: number
      status_pagamento: string
    }>
  }
}

export interface BaixarRecorrenteInput {
  transactionId: string
  dataPagamento?: string
  valor?: number
}

export interface BaixarRecorrenteResponse {
  success: boolean
  transactionId: string
  status: 'pago'
  valor: number
  dataPagamento: string
}

export interface ProjecaoMesItem {
  competencia: string // 'YYYY-MM'
  label: string // 'Mar/2026'
  recorrenteId: string
  descricao: string
  favorecido?: string
  contaId: string
  contaNome: string
  tipoValor: 'fixo' | 'variavel'
  valorProjetado: number
  temProjecaoValida: boolean // falso se variável sem lançamento histórico (valor_base=0 e ultimo_valor=0)
  origemProjecao: 'fixo' | 'ultimo_valor' | 'sem_historico'
  diaVencimento: number
  statusMesCorrente?: 'pendente' | 'pago' | 'nao_gerado'
  txId?: string
}

export interface ProjecaoConsolidadaMes {
  competencia: string
  label: string
  totalFixo: number
  totalVariavelProjetado: number
  totalGeral: number
  porConta: Record<string, { contaNome: string; total: number }>
  itens: ProjecaoMesItem[]
}

/**
 * Lista todas as despesas recorrentes
 */
export async function getRecurringExpenses(filter?: string): Promise<FinanceRecurringExpense[]> {
  return await pb.collection('finance_recurring_expenses').getFullList<FinanceRecurringExpense>({
    filter: filter || '',
    sort: 'dia_vencimento,descricao',
    expand: 'conta,categoria_rel,subcategoria_rel',
  })
}

/**
 * Obtém uma despesa recorrente por ID
 */
export async function getRecurringExpenseById(id: string): Promise<FinanceRecurringExpense> {
  return await pb.collection('finance_recurring_expenses').getOne<FinanceRecurringExpense>(id, {
    expand: 'conta,categoria_rel,subcategoria_rel',
  })
}

/**
 * Cria uma nova despesa recorrente
 */
export async function createRecurringExpense(
  data: CreateRecurringExpenseInput,
): Promise<FinanceRecurringExpense> {
  return await pb.collection('finance_recurring_expenses').create<FinanceRecurringExpense>(
    {
      ...data,
      periodicidade: data.periodicidade || 'mensal',
      ativa: data.ativa !== undefined ? data.ativa : true,
      ultimo_valor_efetivado: 0,
    },
    {
      expand: 'conta,categoria_rel,subcategoria_rel',
    },
  )
}

/**
 * Atualiza uma despesa recorrente existente
 */
export async function updateRecurringExpense(
  id: string,
  data: UpdateRecurringExpenseInput,
): Promise<FinanceRecurringExpense> {
  return await pb
    .collection('finance_recurring_expenses')
    .update<FinanceRecurringExpense>(id, data, {
      expand: 'conta,categoria_rel,subcategoria_rel',
    })
}

/**
 * Exclui uma despesa recorrente
 */
export async function deleteRecurringExpense(id: string): Promise<boolean> {
  return await pb.collection('finance_recurring_expenses').delete(id)
}

/**
 * Dispara geração de lançamentos da competência (idempotente)
 */
export async function gerarLancamentosRecorrentes(
  competencia?: string,
  recorrenteId?: string,
): Promise<GerarRecorrentesResponse> {
  return await pb.send<GerarRecorrentesResponse>('/backend/v1/financeiro/recorrentes/gerar', {
    method: 'POST',
    body: {
      competencia,
      recorrenteId,
    },
  })
}

/**
 * Dá baixa manual em um lançamento recorrente (marcar como paga)
 */
export async function baixarLancamentoRecorrente(
  input: BaixarRecorrenteInput,
): Promise<BaixarRecorrenteResponse> {
  return await pb.send<BaixarRecorrenteResponse>('/backend/v1/financeiro/recorrentes/baixar', {
    method: 'POST',
    body: input,
  })
}

/**
 * Busca histórico de transações geradas para uma ou todas as recorrentes
 */
export async function getRecurringTransactions(
  recorrenteId?: string,
  competencia?: string,
): Promise<FinanceTransaction[]> {
  const parts: string[] = ['recorrente != ""']
  if (recorrenteId) {
    parts.push(`recorrente = "${recorrenteId}"`)
  }
  if (competencia) {
    parts.push(`competencia = "${competencia}"`)
  }

  return await pb.collection('finance_transactions').getFullList<FinanceTransaction>({
    filter: parts.join(' && '),
    sort: '-competencia,-data',
    expand: 'conta,categoria_rel,subcategoria_rel,recorrente',
  })
}

/**
 * Calcula a projeção dos próximos N meses (padrão 3 a 6 meses)
 * Regra acordada:
 * - Fixo: usa valor_base
 * - Variável: usa último_valor_efetivado se > 0 (ou valor_base se > 0); se nunca teve lançamento nem valor base, NÃO projeta (0, sem projeção válida)
 */
export function calcularProjecoesRecorrentes(
  recorrentes: FinanceRecurringExpense[],
  contas: Account[],
  transacoesExistentes: FinanceTransaction[],
  mesesAdiantados: number = 6,
): ProjecaoConsolidadaMes[] {
  const agora = new Date()
  const contasMap: Record<string, string> = {}
  contas.forEach((c) => {
    contasMap[c.id] = c.apelido || c.banco || 'Conta'
  })

  // Indexar transações por recorrenteId + competencia
  const txIndex: Record<string, FinanceTransaction> = {}
  transacoesExistentes.forEach((t) => {
    if (t.recorrente && t.competencia) {
      txIndex[`${t.recorrente}_${t.competencia}`] = t
    }
  })

  const mesesNomes = [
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

  const resultado: ProjecaoConsolidadaMes[] = []

  for (let m = 0; m < mesesAdiantados; m++) {
    const d = new Date(agora.getFullYear(), agora.getMonth() + m, 1)
    const yyyy = d.getFullYear()
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const compStr = `${yyyy}-${mm}`
    const label = `${mesesNomes[d.getMonth()]}/${yyyy}`

    const itensMes: ProjecaoMesItem[] = []
    let totalFixo = 0
    let totalVariavel = 0
    const porConta: Record<string, { contaNome: string; total: number }> = {}

    for (const rec of recorrentes) {
      if (!rec.ativa) continue

      // Validar vigência da recorrente
      if (rec.data_inicio && rec.data_inicio.substring(0, 7) > compStr) continue
      if (rec.data_fim && rec.data_fim.substring(0, 7) < compStr) continue

      const contaNome = contasMap[rec.conta] || rec.expand?.conta?.apelido || 'Conta'
      const keyTx = `${rec.id}_${compStr}`
      const txReal = txIndex[keyTx]

      let valorProjetado = 0
      let temProjecaoValida = false
      let origem: 'fixo' | 'ultimo_valor' | 'sem_historico' = 'sem_historico'

      if (rec.tipo_valor === 'fixo') {
        valorProjetado = txReal ? txReal.valor : rec.valor_base
        temProjecaoValida = valorProjetado > 0
        origem = 'fixo'
      } else {
        // Variável: se já tem transação gerada para o mês, usa ela; senão usa último valor efetivado
        if (txReal && txReal.valor > 0) {
          valorProjetado = txReal.valor
          temProjecaoValida = true
          origem = 'ultimo_valor'
        } else if (rec.ultimo_valor_efetivado > 0) {
          valorProjetado = rec.ultimo_valor_efetivado
          temProjecaoValida = true
          origem = 'ultimo_valor'
        } else if (rec.valor_base > 0) {
          valorProjetado = rec.valor_base
          temProjecaoValida = true
          origem = 'ultimo_valor'
        } else {
          valorProjetado = 0
          temProjecaoValida = false
          origem = 'sem_historico'
        }
      }

      if (temProjecaoValida) {
        if (rec.tipo_valor === 'fixo') {
          totalFixo += valorProjetado
        } else {
          totalVariavel += valorProjetado
        }

        if (!porConta[rec.conta]) {
          porConta[rec.conta] = { contaNome, total: 0 }
        }
        porConta[rec.conta].total += valorProjetado
      }

      let statusMesCorrente: 'pendente' | 'pago' | 'nao_gerado' = 'nao_gerado'
      if (txReal) {
        statusMesCorrente = txReal.status_pagamento === 'pago' ? 'pago' : 'pendente'
      }

      itensMes.push({
        competencia: compStr,
        label,
        recorrenteId: rec.id,
        descricao: rec.descricao,
        favorecido: rec.favorecido,
        contaId: rec.conta,
        contaNome,
        tipoValor: rec.tipo_valor,
        valorProjetado,
        temProjecaoValida,
        origemProjecao: origem,
        diaVencimento: rec.dia_vencimento,
        statusMesCorrente,
        txId: txReal?.id,
      })
    }

    resultado.push({
      competencia: compStr,
      label,
      totalFixo,
      totalVariavelProjetado: totalVariavel,
      totalGeral: totalFixo + totalVariavel,
      porConta,
      itens: itensMes,
    })
  }

  return resultado
}

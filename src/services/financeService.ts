import { pb } from '@/lib/pocketbase/client'
import { Bank, Account, FinanceTransaction, AccountTipo } from '@/types/association'

// ==========================================
// BANCOS
// ==========================================

export async function getBanks(): Promise<Bank[]> {
  try {
    const records = await pb.collection('banks').getFullList<Bank>({
      sort: 'codigo',
    })
    return records
  } catch (err) {
    console.error('Erro ao buscar bancos:', err)
    return []
  }
}

export async function createBank(data: { nome: string; codigo: string }): Promise<Bank> {
  const cleanNome = data.nome.trim()
  const cleanCodigo = data.codigo.trim()
  if (!cleanNome || !cleanCodigo) {
    throw new Error('Nome e código do banco são obrigatórios.')
  }
  return await pb.collection('banks').create<Bank>({
    nome: cleanNome,
    codigo: cleanCodigo,
  })
}

export async function updateBank(
  id: string,
  data: { nome: string; codigo: string },
): Promise<Bank> {
  const cleanNome = data.nome.trim()
  const cleanCodigo = data.codigo.trim()
  if (!cleanNome || !cleanCodigo) {
    throw new Error('Nome e código do banco são obrigatórios.')
  }
  return await pb.collection('banks').update<Bank>(id, {
    nome: cleanNome,
    codigo: cleanCodigo,
  })
}

export async function deleteBank(id: string): Promise<void> {
  // Verificar se existem contas vinculadas
  const linkedAccounts = await pb.collection('accounts').getList(1, 1, {
    filter: `banco = "${id}"`,
  })
  if (linkedAccounts.totalItems > 0) {
    throw new Error('Não é possível excluir este banco pois há conta(s) vinculada(s) a ele.')
  }
  await pb.collection('banks').delete(id)
}

// ==========================================
// CONTAS
// ==========================================

export async function getAccounts(options?: { somenteAtivas?: boolean }): Promise<Account[]> {
  try {
    const filter = options?.somenteAtivas ? 'ativa = true' : ''
    const records = await pb.collection('accounts').getFullList<Account>({
      sort: 'apelido',
      expand: 'banco',
      filter: filter || undefined,
    })
    return records
  } catch (err) {
    console.error('Erro ao buscar contas:', err)
    return []
  }
}

export async function getAccountById(id: string): Promise<Account | null> {
  try {
    return await pb.collection('accounts').getOne<Account>(id, {
      expand: 'banco',
    })
  } catch (err) {
    console.error('Erro ao buscar conta por ID:', err)
    return null
  }
}

export interface CreateAccountInput {
  apelido: string
  banco?: string | null
  tipo: AccountTipo
  saldo_inicial?: number
  data_referencia?: string
  ativa?: boolean
}

export async function createAccount(data: CreateAccountInput): Promise<Account> {
  const cleanApelido = data.apelido.trim()
  if (!cleanApelido) {
    throw new Error('O apelido da conta é obrigatório.')
  }
  return await pb.collection('accounts').create<Account>({
    apelido: cleanApelido,
    banco: data.banco || null,
    tipo: data.tipo,
    saldo_inicial: Number(data.saldo_inicial || 0),
    data_referencia: data.data_referencia || new Date().toISOString().substring(0, 10),
    ativa: data.ativa !== false,
  })
}

export async function updateAccount(
  id: string,
  data: Partial<CreateAccountInput>,
): Promise<Account> {
  const payload: Record<string, unknown> = {}
  if (data.apelido !== undefined) payload.apelido = data.apelido.trim()
  if (data.banco !== undefined) payload.banco = data.banco || null
  if (data.tipo !== undefined) payload.tipo = data.tipo
  if (data.saldo_inicial !== undefined) payload.saldo_inicial = Number(data.saldo_inicial)
  if (data.data_referencia !== undefined) payload.data_referencia = data.data_referencia
  if (data.ativa !== undefined) payload.ativa = Boolean(data.ativa)

  return await pb.collection('accounts').update<Account>(id, payload)
}

export async function deleteAccount(id: string): Promise<void> {
  // Verificar se tem transações
  const linkedTx = await pb.collection('finance_transactions').getList(1, 1, {
    filter: `conta = "${id}"`,
  })
  if (linkedTx.totalItems > 0) {
    throw new Error(
      'Não é possível excluir esta conta pois existem movimentações registradas nela. Em vez disso, marque-a como Inativa.',
    )
  }
  await pb.collection('accounts').delete(id)
}

// ==========================================
// TRANSAÇÕES E EXTRATO
// ==========================================

export interface GetTransactionsFilter {
  contaId?: string
  dataInicio?: string
  dataFim?: string
  tipo?: 'entrada' | 'saida'
  origem?: 'mensalidade' | 'transferencia' | 'manual'
}

export async function getFinanceTransactions(
  filterParams?: GetTransactionsFilter,
): Promise<FinanceTransaction[]> {
  try {
    const filters: string[] = []
    if (filterParams?.contaId && filterParams.contaId !== 'todas') {
      filters.push(`conta = "${filterParams.contaId}"`)
    }
    if (filterParams?.dataInicio) {
      filters.push(`data >= "${filterParams.dataInicio} 00:00:00"`)
    }
    if (filterParams?.dataFim) {
      filters.push(`data <= "${filterParams.dataFim} 23:59:59"`)
    }
    if (filterParams?.tipo) {
      filters.push(`tipo = "${filterParams.tipo}"`)
    }
    if (filterParams?.origem) {
      filters.push(`origem = "${filterParams.origem}"`)
    }

    const filterString = filters.join(' && ')

    const records = await pb.collection('finance_transactions').getFullList<FinanceTransaction>({
      sort: '-data,-created',
      expand: 'conta,conta.banco,mensalidade',
      filter: filterString || undefined,
    })
    return records
  } catch (err) {
    console.error('Erro ao buscar transações financeiras:', err)
    return []
  }
}

// ==========================================
// TRANSFERÊNCIA ENTRE CONTAS
// ==========================================

export interface TransferenciaInput {
  contaOrigemId: string
  contaDestinoId: string
  valor: number
  data: string
  observacao?: string
}

export async function executarTransferenciaEntreContas(input: TransferenciaInput): Promise<{
  saida: FinanceTransaction
  entrada: FinanceTransaction
}> {
  if (!input.contaOrigemId || !input.contaDestinoId) {
    throw new Error('Conta de origem e conta de destino são obrigatórias.')
  }
  if (input.contaOrigemId === input.contaDestinoId) {
    throw new Error('A conta de origem e destino não podem ser a mesma.')
  }
  if (isNaN(input.valor) || input.valor <= 0) {
    throw new Error('O valor da transferência deve ser maior que zero.')
  }

  const contaOrigem = await pb.collection('accounts').getOne<Account>(input.contaOrigemId)
  const contaDestino = await pb.collection('accounts').getOne<Account>(input.contaDestinoId)

  // Gerar ID de vinculação único compartilhado
  const vinculacaoId = `TRF_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`
  const dataIso = input.data
    ? `${input.data.substring(0, 10)} 12:00:00.000Z`
    : new Date().toISOString()

  const obs = input.observacao ? ` - ${input.observacao.trim()}` : ''

  // 1. Criar Saída na conta de origem
  const descSaida = `Transferência enviada para ${contaDestino.apelido}${obs}`
  const saida = await pb.collection('finance_transactions').create<FinanceTransaction>({
    conta: input.contaOrigemId,
    tipo: 'saida',
    valor: input.valor,
    data: dataIso,
    descricao: descSaida,
    origem: 'transferencia',
    transferencia_vinculada_id: vinculacaoId,
  })

  // 2. Criar Entrada na conta de destino vinculada
  const descEntrada = `Transferência recebida de ${contaOrigem.apelido}${obs}`
  const entrada = await pb.collection('finance_transactions').create<FinanceTransaction>({
    conta: input.contaDestinoId,
    tipo: 'entrada',
    valor: input.valor,
    data: dataIso,
    descricao: descEntrada,
    origem: 'transferencia',
    transferencia_vinculada_id: vinculacaoId,
  })

  return { saida, entrada }
}

// ==========================================
// CÁLCULO DE SALDOS (POR CONTA E CONSOLIDADO)
// ==========================================

export interface ContaSaldoInfo {
  account: Account
  saldoInicial: number
  totalEntradas: number
  totalSaidas: number
  saldoAtual: number
  quantidadeTransacoes: number
}

export interface SaldosConsolidados {
  contas: ContaSaldoInfo[]
  saldoConsolidado: number
  totalEntradasGeral: number
  totalSaidasGeral: number
}

export async function calcularSaldosFinanceiros(): Promise<SaldosConsolidados> {
  const accounts = await getAccounts()
  const allTransactions = await pb
    .collection('finance_transactions')
    .getFullList<FinanceTransaction>()

  // Agrupar transações por conta
  const mapTxByAccount: Record<string, { entradas: number; saidas: number; count: number }> = {}

  for (const acc of accounts) {
    mapTxByAccount[acc.id] = { entradas: 0, saidas: 0, count: 0 }
  }

  for (const tx of allTransactions) {
    if (!mapTxByAccount[tx.conta]) {
      mapTxByAccount[tx.conta] = { entradas: 0, saidas: 0, count: 0 }
    }
    const val = Number(tx.valor || 0)
    if (tx.tipo === 'entrada') {
      mapTxByAccount[tx.conta].entradas += val
    } else if (tx.tipo === 'saida') {
      mapTxByAccount[tx.conta].saidas += val
    }
    mapTxByAccount[tx.conta].count += 1
  }

  let saldoConsolidado = 0
  let totalEntradasGeral = 0
  let totalSaidasGeral = 0

  const contasInfo: ContaSaldoInfo[] = accounts.map((acc) => {
    const stats = mapTxByAccount[acc.id] || { entradas: 0, saidas: 0, count: 0 }
    const saldoInicial = Number(acc.saldo_inicial || 0)
    const saldoAtual = saldoInicial + stats.entradas - stats.saidas

    saldoConsolidado += saldoAtual
    totalEntradasGeral += stats.entradas
    totalSaidasGeral += stats.saidas

    return {
      account: acc,
      saldoInicial,
      totalEntradas: stats.entradas,
      totalSaidas: stats.saidas,
      saldoAtual,
      quantidadeTransacoes: stats.count,
    }
  })

  return {
    contas: contasInfo,
    saldoConsolidado,
    totalEntradasGeral,
    totalSaidasGeral,
  }
}

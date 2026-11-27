import pb from '@/lib/pocketbase/client'
import {
  Bank,
  Account,
  FinanceTransaction,
  AccountTipo,
  FinanceCategory,
  FinanceSubcategory,
  ExtratoRevisaoItem,
} from '@/types/association'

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
  origem?: 'mensalidade' | 'transferencia' | 'manual' | 'extrato' | 'despesa'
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

// ==========================================
// CÁLCULO DE SALDOS POR PERÍODO (MÊS/ANO)
// ==========================================

export interface SaldosPorPeriodo extends SaldosConsolidados {
  /** Competência selecionada, formato AAAA-MM */
  competencia: string
  /** Último dia do período, formato AAAA-MM-DD */
  dataFimPeriodo: string
  /** Texto do período para exibição, ex.: 'posição em 30/11/2026' */
  periodoRotulo: string
  /** true se o mês/ano selecionado está no futuro */
  futuro: boolean
}

/**
 * Saldos por conta numa competência (mês/ano) selecionada:
 * - saldo por conta = SALDO DE FECHAMENTO (saldo inicial + entradas − saídas
 *   das transações até o ÚLTIMO DIA do mês/ano selecionado);
 * - Entradas/Saídas = somente movimentações DENTRO do mês selecionado;
 * - Saldo Consolidado = soma dos fechamentos.
 * Não altera calcularSaldosFinanceiros (usada por outras telas).
 */
export async function calcularSaldosFinanceirosPorPeriodo(
  mes: number,
  ano: number,
): Promise<SaldosPorPeriodo> {
  const base = await calcularSaldosFinanceiros()

  const mesNum = Math.min(12, Math.max(1, Math.floor(mes)))
  const anoNum = Math.floor(ano)
  const ultimoDia = new Date(Date.UTC(anoNum, mesNum, 0)).getUTCDate()
  const dataFimPeriodo = `${anoNum}-${String(mesNum).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`
  const dataInicioPeriodo = `${anoNum}-${String(mesNum).padStart(2, '0')}-01`

  const contasFechamento = base.contas.map((c) => ({
    ...c,
    totalEntradas: 0,
    totalSaidas: 0,
    saldoAtual: c.saldoInicial,
    quantidadeTransacoes: 0,
  }))

  const txs = await pb.collection('finance_transactions').getFullList<FinanceTransaction>({
    filter: `data <= "${dataFimPeriodo} 23:59:59"`,
  })

  for (const tx of txs) {
    const conta = contasFechamento.find((c) => c.account.id === tx.conta)
    if (!conta) continue
    const val = Number(tx.valor || 0)
    const txData = (tx.data || '').substring(0, 10)
    const dentroDoMes = txData >= dataInicioPeriodo && txData <= dataFimPeriodo
    if (tx.tipo === 'entrada') {
      conta.saldoAtual += val
      if (dentroDoMes) conta.totalEntradas += val
    } else if (tx.tipo === 'saida') {
      conta.saldoAtual -= val
      if (dentroDoMes) conta.totalSaidas += val
    }
    if (dentroDoMes) conta.quantidadeTransacoes += 1
  }

  let saldoConsolidado = 0
  let totalEntradasGeral = 0
  let totalSaidasGeral = 0
  for (const c of contasFechamento) {
    saldoConsolidado += c.saldoAtual
    totalEntradasGeral += c.totalEntradas
    totalSaidasGeral += c.totalSaidas
  }

  const competencia = `${anoNum}-${String(mesNum).padStart(2, '0')}`
  const hoje = new Date()
  const competAtual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`
  const futuro = competencia > competAtual

  return {
    contas: contasFechamento,
    saldoConsolidado,
    totalEntradasGeral,
    totalSaidasGeral,
    competencia,
    dataFimPeriodo,
    periodoRotulo: `posição em ${String(ultimoDia).padStart(2, '0')}/${String(mesNum).padStart(2, '0')}/${anoNum}`,
    futuro,
  }
}

// ==========================================
// CATEGORIAS E SUBCATEGORIAS
// ==========================================

export async function getFinanceCategories(): Promise<FinanceCategory[]> {
  return await pb.collection('finance_categories').getFullList<FinanceCategory>({
    sort: 'tipo,nome',
  })
}

export async function createFinanceCategory(
  data: Partial<FinanceCategory>,
): Promise<FinanceCategory> {
  return await pb.collection('finance_categories').create<FinanceCategory>(data)
}

export async function updateFinanceCategory(
  id: string,
  data: Partial<FinanceCategory>,
): Promise<FinanceCategory> {
  return await pb.collection('finance_categories').update<FinanceCategory>(id, data)
}

export async function deleteFinanceCategory(id: string): Promise<boolean> {
  await pb.collection('finance_categories').delete(id)
  return true
}

export async function getFinanceSubcategories(categoriaId?: string): Promise<FinanceSubcategory[]> {
  const filter = categoriaId ? `categoria = "${categoriaId}"` : ''
  return await pb.collection('finance_subcategories').getFullList<FinanceSubcategory>({
    filter,
    sort: 'nome',
    expand: 'categoria',
  })
}

export async function createFinanceSubcategory(
  data: Partial<FinanceSubcategory>,
): Promise<FinanceSubcategory> {
  return await pb.collection('finance_subcategories').create<FinanceSubcategory>(data)
}

export async function updateFinanceSubcategory(
  id: string,
  data: Partial<FinanceSubcategory>,
): Promise<FinanceSubcategory> {
  return await pb.collection('finance_subcategories').update<FinanceSubcategory>(id, data)
}

export async function deleteFinanceSubcategory(id: string): Promise<boolean> {
  await pb.collection('finance_subcategories').delete(id)
  return true
}

// ==========================================
// DESPESAS MANUAIS E LISTAGEM
// ==========================================

export interface CreateExpenseInput {
  conta: string
  valor: number
  data: string
  descricao: string
  fornecedor?: string
  categoria_rel?: string
  subcategoria_rel?: string
  observacao?: string
}

export async function createManualExpense(input: CreateExpenseInput): Promise<FinanceTransaction> {
  let catNome = ''
  if (input.categoria_rel) {
    try {
      const c = await pb
        .collection('finance_categories')
        .getOne<FinanceCategory>(input.categoria_rel)
      catNome = c.nome
      if (input.subcategoria_rel) {
        const s = await pb
          .collection('finance_subcategories')
          .getOne<FinanceSubcategory>(input.subcategoria_rel)
        catNome = `${c.nome} / ${s.nome}`
      }
    } catch {
      /* intentionally ignored */
    }
  }

  return await pb.collection('finance_transactions').create<FinanceTransaction>({
    conta: input.conta,
    tipo: 'saida',
    valor: input.valor,
    data: input.data,
    descricao: input.descricao,
    fornecedor: input.fornecedor || '',
    categoria: catNome || 'Despesas Administrativas',
    categoria_rel: input.categoria_rel || null,
    subcategoria_rel: input.subcategoria_rel || null,
    observacao: input.observacao || '',
    origem: 'manual',
  })
}

// ==========================================
// RECEITAS MANUAIS
// ==========================================

export interface CreateRevenueInput {
  conta: string
  valor: number
  data: string
  descricao: string
  recebedor?: string
  categoria_rel?: string
  subcategoria_rel?: string
  observacao?: string
}

export async function createManualRevenue(input: CreateRevenueInput): Promise<FinanceTransaction> {
  let catNome = ''
  if (input.categoria_rel) {
    try {
      const c = await pb
        .collection('finance_categories')
        .getOne<FinanceCategory>(input.categoria_rel)
      catNome = c.nome
      if (input.subcategoria_rel) {
        const s = await pb
          .collection('finance_subcategories')
          .getOne<FinanceSubcategory>(input.subcategoria_rel)
        catNome = `${c.nome} / ${s.nome}`
      }
    } catch {
      /* intentionally ignored */
    }
  }

  return await pb.collection('finance_transactions').create<FinanceTransaction>({
    conta: input.conta,
    tipo: 'entrada',
    valor: input.valor,
    data: input.data,
    descricao: input.descricao,
    fornecedor: input.recebedor || '',
    categoria: catNome || 'Receitas',
    categoria_rel: input.categoria_rel || null,
    subcategoria_rel: input.subcategoria_rel || null,
    observacao: input.observacao || '',
    origem: 'manual',
  })
}

// ==========================================
// ENDPOINTS DE EXTRATO BANCÁRIO
// ==========================================

export interface ExtratoPreviewItem {
  id: string
  data: string
  descricao: string
  valor: number
  tipo: 'entrada' | 'saida'
  fingerprint: string
  isDuplicada: boolean
  classificacao: 'casada' | 'incerta' | 'nao_identificada' | 'despesa' | 'duplicada' | 'herdada'
  candidatos: Array<{
    id: string
    nome: string
    cpf: string
    valormensal: number
    score: number
    motivo: string
  }>
  candidatoEscolhidoId: string | null
  forcarBaixa?: boolean
  /** 0.0.381 — entrada herda categoria/subcategoria de lançamento anterior com a mesma descrição normalizada. */
  categoriaHerdada?: boolean
}

export interface ExtratoPreviewResponse {
  success: boolean
  conta: {
    id: string
    apelido: string
    tipo: string
  }
  resumo: {
    totalLinhas: number
    totalEntradas: number
    totalSaidas: number
    totalDuplicadas: number
    totalNovas: number
  }
  linhas: ExtratoPreviewItem[]
  error?: string
}

export async function previewExtrato(
  contaId: string,
  linhas: Array<{ data: string; descricao: string; valor: number }>,
): Promise<ExtratoPreviewResponse> {
  return await pb.send<ExtratoPreviewResponse>('/backend/v1/finance/extrato/preview', {
    method: 'POST',
    body: {
      conta_id: contaId,
      linhas,
    },
  })
}

export interface ExtratoConfirmarResponse {
  success: boolean
  message: string
  aplicadasCount: number
  mensalidadesBaixadasCount: number
  despesasPendentesCount: number
  revisoesCriadasCount: number
  /** 0.0.381 — entradas que herdaram categoria de lançamentos anteriores (descrição normalizada). */
  herdadasCount: number
  duplicadasPuladasCount: number
  error?: string
}

export async function confirmarExtrato(
  contaId: string,
  linhas: ExtratoPreviewItem[],
): Promise<ExtratoConfirmarResponse> {
  return await pb.send<ExtratoConfirmarResponse>('/backend/v1/finance/extrato/confirmar', {
    method: 'POST',
    body: {
      conta_id: contaId,
      linhas,
    },
  })
}

export async function getExtratoRevisoes(
  status = 'pendente',
  filtro?: {
    contaId?: string
    motivo?: string
  },
): Promise<ExtratoRevisaoItem[]> {
  let filterStr = `status = "${status}"`
  if (filtro?.contaId) {
    filterStr += ` && conta = "${filtro.contaId}"`
  }
  if (filtro?.motivo) {
    filterStr += ` && motivo_revisao = "${filtro.motivo}"`
  }

  return await pb.collection('finance_extrato_revisao').getFullList<ExtratoRevisaoItem>({
    filter: filterStr,
    sort: '-data',
    expand: 'conta',
  })
}

export const getExtratoRevisaoPendentes = (filtro?: { contaId?: string; motivo?: string }) =>
  getExtratoRevisoes('pendente', filtro)

export interface ResolverRevisaoInput {
  revisao_id: string
  acao:
    | 'baixar_mensalidade'
    | 'classificar_despesa'
    | 'classificar_receita'
    | 'recorrente_nova'
    | 'recorrente_existente'
    | 'descartar'
  member_id?: string
  categoria_id?: string
  subcategoria_id?: string
  fornecedor?: string
  descricao?: string
  observacao?: string
  motivo?: string
  /** 0.0.384 — acao recorrente_nova: dados da nova despesa recorrente a criar. */
  recorrente_descricao?: string
  recorrente_favorecido?: string
  recorrente_dia_vencimento?: number
  recorrente_tipo_valor?: 'fixo' | 'variavel'
  /** 0.0.384 — acao recorrente_existente: id da recorrente já cadastrada. */
  recorrente_id?: string
  /** 0.0.376 — lote: aplica a mesma resolução às demais linhas pendentes idênticas (descrição, valor e tipo). */
  aplicar_todas_iguais?: boolean
}

export interface ResolverRevisaoResponse {
  success: boolean
  message: string
  error?: string
  /** Verdadeiro quando a resolução foi aplicada em lote (checkbox "Aplicar a todas"). */
  lote?: boolean
  /** Total de linhas resolvidas no lote (principal + idênticas). */
  aplicadasCount?: number
  /** Linhas idênticas que não puderam ser processadas no lote. */
  erroCount?: number
}

export async function resolverExtratoRevisao(
  input: ResolverRevisaoInput,
): Promise<ResolverRevisaoResponse> {
  return await pb.send<ResolverRevisaoResponse>('/backend/v1/finance/extrato/revisao/resolver', {
    method: 'POST',
    body: input,
  })
}

// ==========================================
// IMPORTAÇÃO DE BALANCETE DO SISTEMA ANTIGO
// ==========================================

export interface ExecutarBalanceteInput {
  transacoes: Array<{
    index: number
    conta_id: string
    conta_nome?: string
    tipo: 'entrada' | 'saida'
    valor: number
    data: string
    descricao: string
    favorecido?: string
    categoria_original?: string
    subcategoria_original?: string
    categoria_nome?: string
    categoria_rel_id?: string
    subcategoria_rel_id?: string
    mes_prod?: string
    fingerprint?: string
    is_mensalidade?: boolean
  }>
  transfer_pairs: Array<{
    id: string
    data: string
    valor: number
    contaOrigem: string
    contaDestino: string
    favorecidoOrigem: string
    favorecidoDestino: string
    linhaSaidaIndex: number
    linhaEntradaIndex: number
  }>
  data_corte?: string
}

export interface ExecutarBalanceteResponse {
  success: boolean
  message: string
  stats: {
    totalImportadas: number
    totalDuplicadas: number
    totalTransferencias: number
    totalMensalidadesBaixadas: number
    totalMensalidadesSemCompetencia?: number
    totalDespesasClassificadas: number
    totalOutrasReceitas: number
  }
  avisosDataCorte?: string[]
  error?: string
}

export async function executarImportacaoBalancete(
  input: ExecutarBalanceteInput,
): Promise<ExecutarBalanceteResponse> {
  return await pb.send<ExecutarBalanceteResponse>('/backend/v1/finance/balancete/executar', {
    method: 'POST',
    body: input,
  })
}

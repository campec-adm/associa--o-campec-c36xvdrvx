import pb from '@/lib/pocketbase/client'

export type ImportLogTipo = 'members' | 'excluidos' | 'payments' | 'dependents'

export interface ImportLogDetailItem {
  linha?: number
  identificador?: string
  motivo: string
  tipo?: string
  detalhesExtras?: Record<string, unknown>
}

export interface ImportLogRecord {
  id: string
  tipo: ImportLogTipo
  arquivo: string
  operador: string
  data_importacao: string
  linhas_lidas: number
  criados: number
  atualizados: number
  ignorados: number
  erros: number
  excecoes: number
  detalhes: ImportLogDetailItem[] | unknown
  created: string
  updated: string
}

export interface CreateImportLogInput {
  tipo: ImportLogTipo
  arquivo?: string
  operador?: string
  linhas_lidas: number
  criados: number
  atualizados?: number
  ignorados?: number
  erros: number
  excecoes?: number
  detalhes?: ImportLogDetailItem[] | unknown
  data_importacao?: string
}

export interface GetImportLogsFilter {
  tipo?: ImportLogTipo | 'todos'
  dataInicio?: string
  dataFim?: string
  page?: number
  perPage?: number
}

export interface ImportLogsListResponse {
  items: ImportLogRecord[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

/**
 * Registra o histórico persistente de uma importação de dados.
 * A gravação nunca propaga erro para o chamador (try/catch seguro).
 */
export async function createImportLogSafe(
  input: CreateImportLogInput,
): Promise<ImportLogRecord | null> {
  try {
    const payload = {
      tipo: input.tipo,
      arquivo: input.arquivo || 'importacao_manual.csv',
      operador: input.operador || 'Sistema',
      data_importacao: input.data_importacao || new Date().toISOString(),
      linhas_lidas: input.linhas_lidas || 0,
      criados: input.criados || 0,
      atualizados: input.atualizados || 0,
      ignorados: input.ignorados || 0,
      erros: input.erros || 0,
      excecoes: input.excecoes || 0,
      detalhes: input.detalhes || [],
    }

    const record = await pb.collection('import_logs').create<ImportLogRecord>(payload, {
      requestKey: null,
    })
    return record
  } catch (err) {
    console.warn('[importLogs] Falha ao gravar log persistente de importação (não fatal):', err)
    return null
  }
}

/**
 * Consulta a lista paginada e filtrada de logs de importações para o relatório.
 */
export async function getImportLogs(
  filterParams: GetImportLogsFilter = {},
): Promise<ImportLogsListResponse> {
  const { tipo, dataInicio, dataFim, page = 1, perPage = 20 } = filterParams

  const filterParts: string[] = []

  if (tipo && tipo !== 'todos') {
    filterParts.push(`tipo = '${tipo}'`)
  }

  if (dataInicio) {
    // Início do dia em UTC
    const startIso = dataInicio.includes('T') ? dataInicio : `${dataInicio} 00:00:00.000Z`
    filterParts.push(`data_importacao >= '${startIso}'`)
  }

  if (dataFim) {
    // Fim do dia em UTC
    const endIso = dataFim.includes('T') ? dataFim : `${dataFim} 23:59:59.999Z`
    filterParts.push(`data_importacao <= '${endIso}'`)
  }

  const filter = filterParts.join(' && ')

  const res = await pb.collection('import_logs').getList<ImportLogRecord>(page, perPage, {
    filter: filter || undefined,
    sort: '-data_importacao,-created',
    requestKey: null,
  })

  return {
    items: res.items,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

/**
 * Busca todas as importações (respeitando filtros) para exportação CSV completa.
 */
export async function getAllImportLogsForExport(
  filterParams: Omit<GetImportLogsFilter, 'page' | 'perPage'> = {},
): Promise<ImportLogRecord[]> {
  const { tipo, dataInicio, dataFim } = filterParams

  const filterParts: string[] = []

  if (tipo && tipo !== 'todos') {
    filterParts.push(`tipo = '${tipo}'`)
  }

  if (dataInicio) {
    const startIso = dataInicio.includes('T') ? dataInicio : `${dataInicio} 00:00:00.000Z`
    filterParts.push(`data_importacao >= '${startIso}'`)
  }

  if (dataFim) {
    const endIso = dataFim.includes('T') ? dataFim : `${dataFim} 23:59:59.999Z`
    filterParts.push(`data_importacao <= '${endIso}'`)
  }

  const filter = filterParts.join(' && ')

  return await pb.collection('import_logs').getFullList<ImportLogRecord>({
    filter: filter || undefined,
    sort: '-data_importacao,-created',
    requestKey: null,
  })
}

/**
 * Retorna os rótulos legíveis de cada tipo de importação.
 */
export function getImportTipoLabel(tipo: ImportLogTipo): string {
  switch (tipo) {
    case 'members':
      return 'Associados Ativos'
    case 'excluidos':
      return 'Associados Excluídos'
    case 'payments':
      return 'Mensalidades'
    case 'dependents':
      return 'Dependentes'
    default:
      return tipo
  }
}

import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'
import { exportXlsx } from '@/lib/exportXlsx'
import { PaymentMethod } from '@/types/association'

export interface PaymentFileRow {
  lineIndex: number // 1-based no CSV (linha física)
  cpfRaw: string
  cpfClean: string
  mesReferenciaRaw: string
  mesReferenciaIso: string // YYYY-MM-01 00:00:00.000Z
  mesReferenciaCompact: string // YYYYMM (ex: 202609)
  mesReferenciaAnoMes: string // YYYY-MM (ex: 2026-09)
  valorPago: number
  dataPagamentoRaw: string
  dataPagamentoIso: string // YYYY-MM-DD 00:00:00.000Z
  dataPagamentoCompact: string // YYYYMMDD
  codigoRaw: string
  formaCobranca: PaymentMethod
  formaCobrancaLabel: string
  origemUnificada: string // Valor unificado derivado do CODIGO para origem/auditoria
  rawRow: Record<string, string>
}

export type PaymentExceptionType =
  | 'cpf_nao_encontrado'
  | 'sem_mensalidade_pendente'
  | 'valor_divergente'
  | 'cpf_duplicado_arquivo'
  | 'data_fora_referencia'
  | 'formato_invalido'
  | 'registro_duplicado'

/** Texto padrão da observação de registros duplicados (mesma marca da migration 0136/0138). */
export const DUPLICADO_OBS_MARKER = 'REGISTRO DUPLICADO - não contar'

export interface PaymentExceptionDetail {
  lineIndex: number
  tipo: PaymentExceptionType
  tipoLabel: string
  motivo: string
  cpf: string
  nomeAssociado?: string
  memberId?: string
  mesReferencia: string
  valorPago: number
  valorEsperado?: number
  diferencaValor?: number
  toleranciaAplicavel?: boolean
  dataPagamento?: string
  codigo?: string
  origemLabel?: string
  paymentIdPendente?: string
  rawRow: Record<string, string>
}

export interface PaymentMatchCandidate {
  lineIndex: number
  cpf: string
  nomeAssociado: string
  memberId?: string
  isento?: boolean // associado com valormensal = 0: lançamento gravado com valor 0
  /** Fatia 1 (v0.0.314): Asaas/débito → gravar como PENDENTE (o dinheiro real chega via webhook/sync). */
  asaasOuDebito?: boolean
  isExcluido?: boolean
  detalheExclusao?: {
    motivo?: string
    dataExclusao?: string
    operador?: string
  }
  mesReferencia: string
  mesReferenciaIso: string
  paymentId?: string // undefined quando for inserção de novo pagamento de associado excluído
  valorEsperado: number
  valorPago: number
  diferenca: number
  temDiferencaTolerada: boolean
  codigo: string
  formaCobranca: PaymentMethod
  formaCobrancaLabel: string
  origemUnificada: string
  dataPagamentoIso: string
  dataPagamentoCompact: string
  observacaoGerada: string
  rawRow: Record<string, string>
}

export interface PaymentFilePreviewResult {
  fileName: string
  totalLinhas: number
  linhasValidasParaBaixa: PaymentMatchCandidate[]
  excecoes: PaymentExceptionDetail[]
  excecoesPorTipo: Record<PaymentExceptionType, number>
  totalValorPrevistoBaixa: number
  totalValorExcecoes: number
  mesesReferenciaIdentificados: string[]
}

export interface PaymentBatchExecutionOptions {
  fileName: string
  operadorNome: string
  operadorEmail?: string
  baixarComDivergenciaValor: boolean // se true, baixa divergências aceitando como parcial
  onProgress?: (progress: {
    processed: number
    total: number
    percent: number
    sucesso: number
    falha: number
  }) => void
  signal?: AbortSignal
}

export interface PaymentBatchExecutionResult {
  fileName: string
  totalLinhas: number
  baixasAplicadas: number
  baixasComDivergencia: number
  /** Fatia 1 (v0.0.314): competências Asaas/Boleto gravadas como PENDENTE (aguardando sync). */
  pendenciasAsaasGravadas: number
  excecoesNaoBaixadas: PaymentExceptionDetail[]
  excecoesPorTipo: Record<PaymentExceptionType, number>
  totalValorBaixado: number
  operador: string
  dataHoraExecucao: string
  sucesso: boolean
}

/**
 * Mapeamento dos códigos oficiais enviados no arquivo
 * 02=Pago na Sede; 06=Débito; 11=Funcionário; 88=Holerite; 99=Boleto
 * "Forma de Cobrança e Origem são o mesmo": ambos derivam do CODIGO do arquivo.
 *
 * Código 99 (Boleto) = cobrança via Asaas: o arquivo mensal traz o valor de PAPEL,
 * o dinheiro real chega pelo webhook/sync Asaas — a competência vai para PENDENTE.
 */
export function mapPaymentCodeToMethod(code: string | number): {
  method: PaymentMethod
  label: string
  codeNorm: string
} {
  const c = String(code || '')
    .trim()
    .padStart(2, '0')
  switch (c) {
    case '02':
      return { method: 'debito', label: 'Pago na Sede', codeNorm: '02' }
    case '06':
      return { method: 'debito', label: 'Débito', codeNorm: '06' }
    case '11':
      return { method: 'holerite', label: 'Funcionário', codeNorm: '11' }
    case '88':
      return { method: 'holerite', label: 'Holerite', codeNorm: '88' }
    case '99':
      return { method: 'boleto', label: 'Boleto (Asaas)', codeNorm: '99' }
    default:
      return { method: 'holerite', label: `Código ${code || c}`, codeNorm: c || '00' }
  }
}

/**
 * Converte AAAAMM (ex: "202609") ou "2026-09" em { anoMes: "2026-09", iso: "2026-09-01 00:00:00.000Z", compact: "202609" }
 */
export function parseMesReferencia(raw: string): {
  anoMes: string
  iso: string
  compact: string
  ano: number
  mes: number
} | null {
  if (!raw) return null
  const clean = String(raw).replace(/\D/g, '').trim()
  if (clean.length === 6) {
    const ano = parseInt(clean.substring(0, 4), 10)
    const mes = parseInt(clean.substring(4, 6), 10)
    if (ano >= 1990 && ano <= 2100 && mes >= 1 && mes <= 12) {
      const mesStr = String(mes).padStart(2, '0')
      return {
        anoMes: `${ano}-${mesStr}`,
        iso: `${ano}-${mesStr}-01 00:00:00.000Z`,
        compact: clean,
        ano,
        mes,
      }
    }
  }

  // Tenta formato YYYY-MM
  const match = String(raw)
    .trim()
    .match(/^(\d{4})[-/](\d{1,2})/)
  if (match) {
    const ano = parseInt(match[1], 10)
    const mes = parseInt(match[2], 10)
    if (ano >= 1990 && ano <= 2100 && mes >= 1 && mes <= 12) {
      const mesStr = String(mes).padStart(2, '0')
      return {
        anoMes: `${ano}-${mesStr}`,
        iso: `${ano}-${mesStr}-01 00:00:00.000Z`,
        compact: `${ano}${mesStr}`,
        ano,
        mes,
      }
    }
  }
  return null
}

/**
 * Converte AAAAMMDD (ex: "20260905") ou DD/MM/AAAA ou YYYY-MM-DD em { iso, compact, ano, mes, dia }
 */
export function parseDataPagamento(raw: string): {
  iso: string
  compact: string
  ano: number
  mes: number
  dia: number
} | null {
  if (!raw) return null
  const clean = String(raw).replace(/\D/g, '').trim()

  // AAAAMMDD
  if (clean.length === 8) {
    const ano = parseInt(clean.substring(0, 4), 10)
    const mes = parseInt(clean.substring(4, 6), 10)
    const dia = parseInt(clean.substring(6, 8), 10)
    if (ano >= 1990 && ano <= 2100 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31) {
      const mesStr = String(mes).padStart(2, '0')
      const diaStr = String(dia).padStart(2, '0')
      return {
        iso: `${ano}-${mesStr}-${diaStr} 00:00:00.000Z`,
        compact: clean,
        ano,
        mes,
        dia,
      }
    }
  }

  // DD/MM/YYYY
  const brMatch = String(raw)
    .trim()
    .match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (brMatch) {
    const dia = parseInt(brMatch[1], 10)
    const mes = parseInt(brMatch[2], 10)
    const ano = parseInt(brMatch[3], 10)
    const mesStr = String(mes).padStart(2, '0')
    const diaStr = String(dia).padStart(2, '0')
    return {
      iso: `${ano}-${mesStr}-${diaStr} 00:00:00.000Z`,
      compact: `${ano}${mesStr}${diaStr}`,
      ano,
      mes,
      dia,
    }
  }

  return null
}

/**
 * Parser de valor monetário flexível
 */
export function parsePaymentAmount(raw: unknown): number {
  if (raw === undefined || raw === null) return 0
  let s = String(raw)
    .trim()
    .replace(/R\$\s*/gi, '')
    .replace(/\s+/g, '')
  if (!s) return 0

  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (s.includes(',')) {
    s = s.replace(',', '.')
  }

  const num = parseFloat(s)
  return isNaN(num) ? 0 : Math.round(num * 100) / 100
}

/**
 * Tolerância a juros pequenos / arredondamentos (máx R$ 5,00)
 */
export const PAYMENT_INTEREST_TOLERANCE = 5.0

/**
 * Labels amigáveis para os tipos de exceção
 */
export const EXCEPTION_TYPE_LABELS: Record<PaymentExceptionType, string> = {
  cpf_nao_encontrado: 'CPF não encontrado no cadastro',
  sem_mensalidade_pendente: 'Sem mensalidade pendente no mês (já paga ou não gerada)',
  valor_divergente: 'Valor divergente do cadastrado',
  cpf_duplicado_arquivo: 'CPF repetido no arquivo para o mesmo mês',
  data_fora_referencia: 'Data de pagamento fora do mês de referência',
  formato_invalido: 'Linha com campos inválidos ou incompletos',
  registro_duplicado: 'Pagamento já registrado (gravado como DUPLICADO - não conta)',
}

/**
 * Função de mapeamento automático de colunas específicas para o arquivo de baixa de mensalidades
 */
export function autoMapPaymentFileColumns(csvHeaders: string[]): {
  cpfCol?: string
  mesRefCol?: string
  valorCol?: string
  dataPagCol?: string
  codigoCol?: string
} {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')

  let cpfCol: string | undefined
  let mesRefCol: string | undefined
  let valorCol: string | undefined
  let dataPagCol: string | undefined
  let codigoCol: string | undefined

  for (const h of csvHeaders) {
    const n = norm(h)
    if (!cpfCol && (n === 'cpf' || n === 'documento' || n === 'cpfassociado')) {
      cpfCol = h
    } else if (
      !mesRefCol &&
      (n === 'mesreferencia' || n === 'mesref' || n === 'referencia' || n === 'mes')
    ) {
      mesRefCol = h
    } else if (
      !valorCol &&
      (n === 'valormensal' || n === 'valor' || n === 'valorpago' || n === 'vlr')
    ) {
      valorCol = h
    } else if (
      !dataPagCol &&
      (n === 'datapagamento' || n === 'datapag' || n === 'dtpag' || n === 'dtpagamento')
    ) {
      dataPagCol = h
    } else if (
      !codigoCol &&
      (n === 'codigo' || n === 'cod' || n === 'formapagamento' || n === 'codpagamento')
    ) {
      codigoCol = h
    }
  }

  return { cpfCol, mesRefCol, valorCol, dataPagCol, codigoCol }
}

/**
 * Executa a PRÉVIA do arquivo:
 * 1. Sanitiza as linhas do CSV
 * 2. Carrega todos os membros necessários por CPF em lote
 * 3. Carrega as mensalidades do mês dos membros
 * 4. Aplica as regras de negócio sem alterar o banco
 */
export async function previewPaymentFile(params: {
  fileName: string
  rows: Record<string, string>[]
  mappings: {
    cpfCol: string
    mesRefCol: string
    valorCol: string
    dataPagCol: string
    codigoCol: string
  }
}): Promise<PaymentFilePreviewResult> {
  const { fileName, rows, mappings } = params

  const parsedRows: PaymentFileRow[] = []
  const parseErrors: PaymentExceptionDetail[] = []
  const uniqueKeys = new Set<string>()
  const duplicatesInFile = new Set<string>()

  // Chave CPF+competência do arquivo (duplicidade arquivo x banco avaliada na execução)
  const fileKeysByCpfComp = new Map<string, { lineIndex: number; valor: number }>()

  // 1. Parser inicial de cada linha
  rows.forEach((r, idx) => {
    const lineIndex = idx + 2 // Linha 2 em diante no CSV real
    const rawCpf = r[mappings.cpfCol] || ''
    const rawMesRef = r[mappings.mesRefCol] || ''
    const rawValor = r[mappings.valorCol] || ''
    const rawDataPag = r[mappings.dataPagCol] || ''
    const rawCodigo = r[mappings.codigoCol] || ''

    const cleanCpf = normalizeCpf(rawCpf)
    if (!cleanCpf) {
      parseErrors.push({
        lineIndex,
        tipo: 'formato_invalido',
        tipoLabel: EXCEPTION_TYPE_LABELS.formato_invalido,
        motivo: `CPF em branco ou inválido ("${rawCpf}")`,
        cpf: rawCpf,
        mesReferencia: rawMesRef,
        valorPago: parsePaymentAmount(rawValor),
        rawRow: r,
      })
      return
    }

    const parsedRef = parseMesReferencia(rawMesRef)
    if (!parsedRef) {
      parseErrors.push({
        lineIndex,
        tipo: 'formato_invalido',
        tipoLabel: EXCEPTION_TYPE_LABELS.formato_invalido,
        motivo: `Mês de referência inválido ("${rawMesRef}"). Esperado AAAAMM (ex.: 202609)`,
        cpf: cleanCpf,
        mesReferencia: rawMesRef,
        valorPago: parsePaymentAmount(rawValor),
        rawRow: r,
      })
      return
    }

    const parsedDataPag = parseDataPagamento(rawDataPag)
    if (!parsedDataPag) {
      parseErrors.push({
        lineIndex,
        tipo: 'formato_invalido',
        tipoLabel: EXCEPTION_TYPE_LABELS.formato_invalido,
        motivo: `Data de pagamento inválida ("${rawDataPag}"). Esperado AAAAMMDD (ex.: 20260905)`,
        cpf: cleanCpf,
        mesReferencia: parsedRef.anoMes,
        valorPago: parsePaymentAmount(rawValor),
        rawRow: r,
      })
      return
    }

    const valorPago = parsePaymentAmount(rawValor)
    const { method, label: formaLabel, codeNorm } = mapPaymentCodeToMethod(rawCodigo)

    // Detecção de duplicidade dentro do próprio arquivo (mesmo CPF + mesmo mesReferencia)
    const dupKey = `${cleanCpf}__${parsedRef.compact}`
    if (uniqueKeys.has(dupKey)) {
      duplicatesInFile.add(dupKey)
    } else {
      uniqueKeys.add(dupKey)
    }

    // Guarda a primeira ocorrência de CPF+competência (com valor) para a checagem de duplicidade
    if (!fileKeysByCpfComp.has(dupKey)) {
      fileKeysByCpfComp.set(dupKey, { lineIndex, valor: valorPago })
    }

    parsedRows.push({
      lineIndex,
      cpfRaw: rawCpf,
      cpfClean: cleanCpf,
      mesReferenciaRaw: rawMesRef,
      mesReferenciaIso: parsedRef.iso,
      mesReferenciaCompact: parsedRef.compact,
      mesReferenciaAnoMes: parsedRef.anoMes,
      valorPago,
      dataPagamentoRaw: rawDataPag,
      dataPagamentoIso: parsedDataPag.iso,
      dataPagamentoCompact: parsedDataPag.compact,
      codigoRaw: codeNorm,
      formaCobranca: method,
      formaCobrancaLabel: formaLabel,
      origemUnificada: formaLabel,
      rawRow: r,
    })
  })

  // 2. Buscar associados ativos em `members` pelos CPFs limpos
  const cpfsToLookup = Array.from(new Set(parsedRows.map((r) => r.cpfClean)))
  const membersByCpf = new Map<
    string,
    {
      id: string
      cpf: string
      nome: string
      valormensal: number
      vinculo: string
      motivo_exclusao?: string
    }
  >()

  // Paginação em lotes de consulta (filtro OR de 40 CPFs por vez)
  const CHUNK_SIZE = 40
  for (let i = 0; i < cpfsToLookup.length; i += CHUNK_SIZE) {
    const chunk = cpfsToLookup.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((c) => `cpf = '${c}'`).join(' || ')
    try {
      const records = await pb.collection('members').getFullList({
        filter,
        fields: 'id,cpf,nome,valormensal,vinculo,motivo_exclusao',
        requestKey: null,
      })
      records.forEach((rec) => {
        const cClean = normalizeCpf(rec.cpf)
        membersByCpf.set(cClean, {
          id: rec.id,
          cpf: cClean,
          nome: rec.nome || '',
          // valormensal 0 é válido (isento): não cair no fallback de 105
          valormensal:
            rec.valormensal === null || rec.valormensal === undefined || rec.valormensal === ''
              ? 105.0
              : Number(rec.valormensal),
          vinculo: rec.vinculo || 'associado',
          motivo_exclusao: rec.motivo_exclusao || '',
        })
      })
    } catch (err) {
      console.error('[previewPaymentFile] Erro ao buscar membros por CPF:', err)
    }
  }

  // 2.1 Para CPFs NÃO localizados em `members`, buscar na coleção `excluidos`
  const cpfsMissingInMembers = cpfsToLookup.filter((c) => !membersByCpf.has(c))
  const excluidosByCpf = new Map<
    string,
    {
      id: string
      cpf: string
      nome: string
      motivo?: string
      data_exclusao?: string
      operador?: string
      valormensal?: number
    }
  >()

  for (let i = 0; i < cpfsMissingInMembers.length; i += CHUNK_SIZE) {
    const chunk = cpfsMissingInMembers.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((c) => `cpf = '${c}'`).join(' || ')
    try {
      const records = await pb.collection('excluidos').getFullList({
        filter,
        fields: 'id,cpf,nome,motivo,data_exclusao,operador,valormensal',
        requestKey: null,
      })
      records.forEach((rec) => {
        const cClean = normalizeCpf(rec.cpf)
        excluidosByCpf.set(cClean, {
          id: rec.id,
          cpf: cClean,
          nome: rec.nome || '',
          motivo: rec.motivo || '',
          data_exclusao: rec.data_exclusao || '',
          operador: rec.operador || '',
          valormensal: Number(rec.valormensal) || 105.0,
        })
      })
    } catch (err) {
      console.error('[previewPaymentFile] Erro ao buscar excluídos por CPF:', err)
    }
  }

  // 3. Buscar pagamentos correspondentes existentes para os membros encontrados
  const memberIds = Array.from(new Set(Array.from(membersByCpf.values()).map((m) => m.id)))
  const paymentsByMemberAndMonth = new Map<
    string,
    Array<{
      id: string
      member: string
      mes_referencia: string
      status: 'pago' | 'pendente' | 'atrasado'
      valor: number
      desconto: number
      forma_cobranca: string
    }>
  >()

  for (let i = 0; i < memberIds.length; i += CHUNK_SIZE) {
    const chunk = memberIds.slice(i, i + CHUNK_SIZE)
    const filter = chunk.map((mid) => `member = '${mid}'`).join(' || ')
    try {
      const records = await pb.collection('payments').getFullList({
        filter,
        fields: 'id,member,mes_referencia,status,valor,desconto,forma_cobranca',
        requestKey: null,
      })
      records.forEach((rec) => {
        const mid = rec.member
        const list = paymentsByMemberAndMonth.get(mid) || []
        list.push({
          id: rec.id,
          member: mid,
          mes_referencia: rec.mes_referencia || '',
          status: rec.status,
          valor: Number(rec.valor) || 0,
          desconto: Number(rec.desconto) || 0,
          forma_cobranca: rec.forma_cobranca || '',
        })
        paymentsByMemberAndMonth.set(mid, list)
      })
    } catch (err) {
      console.error('[previewPaymentFile] Erro ao buscar pagamentos:', err)
    }
  }

  // 4. Classificação das linhas: Match direto vs Exceção
  const linhasValidasParaBaixa: PaymentMatchCandidate[] = []
  const excecoes: PaymentExceptionDetail[] = [...parseErrors]
  const mesesReferenciaSet = new Set<string>()

  // Acompanhamento de idempotência e de linhas já casadas dentro da mesma rodada
  const matchedPaymentIds = new Set<string>()

  parsedRows.forEach((row) => {
    mesesReferenciaSet.add(row.mesReferenciaAnoMes)
    const dupKey = `${row.cpfClean}__${row.mesReferenciaCompact}`

    // Regra: CPF duplicado no próprio arquivo
    if (duplicatesInFile.has(dupKey)) {
      excecoes.push({
        lineIndex: row.lineIndex,
        tipo: 'cpf_duplicado_arquivo',
        tipoLabel: EXCEPTION_TYPE_LABELS.cpf_duplicado_arquivo,
        motivo: `CPF repetido no arquivo para a mesma competência (${row.mesReferenciaAnoMes}). Apenas a primeira ocorrência poderia ser considerada.`,
        cpf: row.cpfClean,
        mesReferencia: row.mesReferenciaAnoMes,
        valorPago: row.valorPago,
        codigo: row.codigoRaw,
        dataPagamento: row.dataPagamentoRaw,
        rawRow: row.rawRow,
      })
      return
    }

    // Regra 4: Data de pagamento fora do mês de referência
    // Ex: mesReferencia 202609 (setembro), datapagamento deve ter ano e mês compatíveis
    const dataPagAnoMes = row.dataPagamentoIso.substring(0, 7)
    if (dataPagAnoMes !== row.mesReferenciaAnoMes) {
      excecoes.push({
        lineIndex: row.lineIndex,
        tipo: 'data_fora_referencia',
        tipoLabel: EXCEPTION_TYPE_LABELS.data_fora_referencia,
        motivo: `Data de pagamento (${row.dataPagamentoIso.slice(0, 10)}) está fora do mês de referência (${row.mesReferenciaAnoMes}).`,
        cpf: row.cpfClean,
        mesReferencia: row.mesReferenciaAnoMes,
        valorPago: row.valorPago,
        codigo: row.codigoRaw,
        dataPagamento: row.dataPagamentoIso.slice(0, 10),
        rawRow: row.rawRow,
      })
      return
    }

    // Regra 3: Localizar associado pelo CPF (primeiro em members; se não encontrar, em excluidos)
    const member = membersByCpf.get(row.cpfClean)
    const excluido = !member ? excluidosByCpf.get(row.cpfClean) : undefined

    // Se NÃO encontrar em members nem em excluidos: classificar como exceção "CPF não encontrado"
    if (!member && !excluido) {
      const rawNome =
        row.rawRow['nome'] ||
        row.rawRow['NOME'] ||
        row.rawRow['Nome'] ||
        row.rawRow['associado'] ||
        row.rawRow['ASSOCIADO'] ||
        row.rawRow['nomeAssociado'] ||
        row.rawRow['NOME_ASSOCIADO'] ||
        ''
      excecoes.push({
        lineIndex: row.lineIndex,
        tipo: 'cpf_nao_encontrado',
        tipoLabel: EXCEPTION_TYPE_LABELS.cpf_nao_encontrado,
        motivo: `CPF não localizado nem em associados ativos (members) nem em excluídos (excluidos) — Nome: ${rawNome || 'não informado'} | CPF: ${row.cpfClean} | Competência: ${row.mesReferenciaAnoMes} | Valor: R$ ${row.valorPago.toFixed(2)}.`,
        cpf: row.cpfClean,
        nomeAssociado: rawNome,
        mesReferencia: row.mesReferenciaAnoMes,
        valorPago: row.valorPago,
        codigo: row.codigoRaw,
        dataPagamento: row.dataPagamentoIso.slice(0, 10),
        rawRow: row.rawRow,
      })
      return
    }

    // Se ENCONTRAR em excluidos:
    // Registrar o pagamento com status pago, origem da importação e observação padronizada
    // citando a exclusão (ex.: "Associado excluído (motivo/data) — pagamento registrado via arquivo mensal"),
    // gravando também cpf e nome em campos de texto; SEM vincular member (relação fica vazia).
    if (excluido) {
      const dataExclFmt = excluido.data_exclusao
        ? new Date(excluido.data_exclusao).toLocaleDateString('pt-BR')
        : 'data não informada'
      const motivoExcl = excluido.motivo || 'motivo não informado'
      const obsTexto = `Associado excluído (${motivoExcl} em ${dataExclFmt}) — pagamento registrado via arquivo mensal [COD ${row.codigoRaw} - ${row.origemUnificada}] - Arquivo: ${fileName}`

      linhasValidasParaBaixa.push({
        lineIndex: row.lineIndex,
        cpf: row.cpfClean,
        nomeAssociado: excluido.nome,
        memberId: undefined,
        isExcluido: true,
        detalheExclusao: {
          motivo: excluido.motivo,
          dataExclusao: excluido.data_exclusao,
          operador: excluido.operador,
        },
        mesReferencia: row.mesReferenciaAnoMes,
        mesReferenciaIso: row.mesReferenciaIso,
        paymentId: undefined, // Criação de novo pagamento órfão com status pago
        valorEsperado: row.valorPago,
        valorPago: row.valorPago,
        diferenca: 0,
        temDiferencaTolerada: false,
        codigo: row.codigoRaw,
        formaCobranca: row.formaCobranca,
        formaCobrancaLabel: row.formaCobrancaLabel,
        origemUnificada: row.origemUnificada,
        dataPagamentoIso: row.dataPagamentoIso,
        dataPagamentoCompact: row.dataPagamentoCompact,
        observacaoGerada: obsTexto,
        rawRow: row.rawRow,
      })
      return
    }

    // Regra 3 (associado ativo em members): Localizar mensalidade PENDENTE do associado naquele mês de referência
    const memberPayments = paymentsByMemberAndMonth.get(member.id) || []
    const refYearMonth = row.mesReferenciaAnoMes // ex "2026-09"

    // FATIA 1 (v0.0.314): cobrança Asaas (código 99/Boleto) — o dinheiro real
    // chega pelo webhook/sync Asaas; a importação NÃO baixa como pago.
    const isAsaas = isFormaCobrancaAsaas(row.formaCobranca)

    // Busca mensalidade do mês exato
    const exactMonthPayments = memberPayments.filter((p) =>
      p.mes_referencia.startsWith(refYearMonth),
    )

    const pendingPayment = exactMonthPayments.find(
      (p) => (p.status === 'pendente' || p.status === 'atrasado') && !matchedPaymentIds.has(p.id),
    )

    // Isento (valormensal = 0): o lançamento é gravado com valor 0 e status 'pago',
    // mantendo o histórico de "em dia" sem contar valor recebido.
    const isentoMember = member.valormensal === 0
    if (isentoMember && (pendingPayment || exactMonthPayments.length === 0)) {
      if (pendingPayment) matchedPaymentIds.add(pendingPayment.id)
      linhasValidasParaBaixa.push({
        lineIndex: row.lineIndex,
        cpf: row.cpfClean,
        nomeAssociado: member.nome,
        memberId: member.id,
        isento: true,
        mesReferencia: row.mesReferenciaAnoMes,
        mesReferenciaIso: row.mesReferenciaIso,
        paymentId: pendingPayment?.id,
        valorEsperado: 0,
        valorPago: row.valorPago,
        diferenca: 0,
        temDiferencaTolerada: false,
        codigo: row.codigoRaw,
        formaCobranca: row.formaCobranca,
        formaCobrancaLabel: row.formaCobrancaLabel,
        origemUnificada: row.origemUnificada,
        dataPagamentoIso: row.dataPagamentoIso,
        dataPagamentoCompact: row.dataPagamentoCompact,
        observacaoGerada: `Isento (valormensal 0) — lançamento gravado com valor zero [COD ${row.codigoRaw} - ${row.origemUnificada}] - Arquivo: ${fileName}`,
        rawRow: row.rawRow,
      })
      return
    }

    // FATIA 1 (v0.0.314): competência Asaas/débito → grava/atualiza como PENDENTE
    // (aguardando a baixa pelo valor real do webhook/sync Asaas).
    // - Registro já PAGO nessa competência (histórico anterior à correção):
    //   comportamento de hoje é mantido — exceção de idempotência, NÃO duplicar.
    // - Registro pendente existente: é o alvo (permanece pendente até o sync baixar).
    // - Sem registro nenhum: cria pendência nova no MESMO formato que o sync já baixa.
    if (isAsaas) {
      const jaPagaSemPendente =
        !pendingPayment && exactMonthPayments.some((p) => p.status === 'pago')
      if (jaPagaSemPendente) {
        excecoes.push({
          lineIndex: row.lineIndex,
          tipo: 'sem_mensalidade_pendente',
          tipoLabel: EXCEPTION_TYPE_LABELS.sem_mensalidade_pendente,
          motivo: `Asaas/Boleto — competência ${refYearMonth} já está PAGA no sistema (histórico anterior à correção); idempotência preservada, nada gravado.`,
          cpf: row.cpfClean,
          nomeAssociado: member.nome,
          memberId: member.id,
          mesReferencia: row.mesReferenciaAnoMes,
          valorPago: row.valorPago,
          valorEsperado: member.valormensal,
          codigo: row.codigoRaw,
          dataPagamento: row.dataPagamentoIso.slice(0, 10),
          rawRow: row.rawRow,
        })
        return
      }
      if (pendingPayment) {
        matchedPaymentIds.add(pendingPayment.id)
      }
      linhasValidasParaBaixa.push({
        lineIndex: row.lineIndex,
        cpf: row.cpfClean,
        nomeAssociado: member.nome,
        memberId: member.id,
        asaasOuDebito: true,
        mesReferencia: row.mesReferenciaAnoMes,
        mesReferenciaIso: row.mesReferenciaIso,
        paymentId: pendingPayment?.id,
        valorEsperado:
          pendingPayment && pendingPayment.valor > 0
            ? pendingPayment.valor
            : member.valormensal || 105.0,
        valorPago: row.valorPago,
        diferenca: 0,
        temDiferencaTolerada: false,
        codigo: row.codigoRaw,
        formaCobranca: row.formaCobranca,
        formaCobrancaLabel: row.formaCobrancaLabel,
        origemUnificada: row.origemUnificada,
        dataPagamentoIso: row.dataPagamentoIso,
        dataPagamentoCompact: row.dataPagamentoCompact,
        observacaoGerada: `Asaas/Boleto — competência gravada como PENDENTE, aguardando baixa pelo valor real do webhook/sync Asaas [COD ${row.codigoRaw} - ${row.origemUnificada}] - Arquivo: ${fileName}`,
        rawRow: row.rawRow,
      })
      return
    }

    if (!pendingPayment) {
      const alreadyPaid = exactMonthPayments.some((p) => p.status === 'pago')
      const motivo = alreadyPaid
        ? `Mensalidade de ${refYearMonth} já está marcada como PAGA no sistema (idempotência preservada).`
        : `Associado não possui mensalidade pendente cadastrada para a competência ${refYearMonth}.`

      excecoes.push({
        lineIndex: row.lineIndex,
        tipo: 'sem_mensalidade_pendente',
        tipoLabel: EXCEPTION_TYPE_LABELS.sem_mensalidade_pendente,
        motivo,
        cpf: row.cpfClean,
        nomeAssociado: member.nome,
        memberId: member.id,
        mesReferencia: row.mesReferenciaAnoMes,
        valorPago: row.valorPago,
        valorEsperado: member.valormensal,
        codigo: row.codigoRaw,
        dataPagamento: row.dataPagamentoIso.slice(0, 10),
        rawRow: row.rawRow,
      })
      return
    }

    // Regras 5 e 6: Verificação de Valores e Tolerância a juros pequenos
    const valorEsperado =
      pendingPayment.valor > 0 ? pendingPayment.valor : member.valormensal || 105.0
    const diferenca = Math.round((row.valorPago - valorEsperado) * 100) / 100
    const absDiferenca = Math.abs(diferenca)

    // Tolerância de até R$ 5,00 (diferença pequena por juros, multas ou arredondamentos)
    const isExact = absDiferenca < 0.01
    const isWithinTolerance = absDiferenca <= PAYMENT_INTEREST_TOLERANCE

    if (isExact || isWithinTolerance) {
      // Baixa direta elegível
      let obsTexto = `Baixa via arquivo [COD ${row.codigoRaw} - ${row.origemUnificada}] - Arquivo: ${fileName}`
      if (!isExact && isWithinTolerance) {
        const sinal = diferenca > 0 ? '+' : '-'
        obsTexto += ` - Diferença de juros/ajuste tolerada: ${sinal}R$ ${absDiferenca.toFixed(2)}`
      }

      matchedPaymentIds.add(pendingPayment.id)
      linhasValidasParaBaixa.push({
        lineIndex: row.lineIndex,
        cpf: row.cpfClean,
        nomeAssociado: member.nome,
        memberId: member.id,
        mesReferencia: row.mesReferenciaAnoMes,
        mesReferenciaIso: row.mesReferenciaIso,
        paymentId: pendingPayment.id,
        valorEsperado,
        valorPago: row.valorPago,
        diferenca,
        temDiferencaTolerada: !isExact && isWithinTolerance,
        codigo: row.codigoRaw,
        formaCobranca: row.formaCobranca,
        formaCobrancaLabel: row.formaCobrancaLabel,
        origemUnificada: row.origemUnificada,
        dataPagamentoIso: row.dataPagamentoIso,
        dataPagamentoCompact: row.dataPagamentoCompact,
        observacaoGerada: obsTexto,
        rawRow: row.rawRow,
      })
    } else {
      // Valor divergente fora da tolerância (ex: 0,10, 46,45 pagamento parcial na folha, etc.)
      excecoes.push({
        lineIndex: row.lineIndex,
        tipo: 'valor_divergente',
        tipoLabel: EXCEPTION_TYPE_LABELS.valor_divergente,
        motivo: `Valor pago (R$ ${row.valorPago.toFixed(2)}) diverge da mensalidade do associado (R$ ${valorEsperado.toFixed(2)}). Diferença: R$ ${diferenca.toFixed(2)}.`,
        cpf: row.cpfClean,
        nomeAssociado: member.nome,
        memberId: member.id,
        mesReferencia: row.mesReferenciaAnoMes,
        valorPago: row.valorPago,
        valorEsperado,
        diferencaValor: diferenca,
        toleranciaAplicavel: false,
        paymentIdPendente: pendingPayment.id,
        codigo: row.codigoRaw,
        origemLabel: row.origemUnificada,
        dataPagamento: row.dataPagamentoIso.slice(0, 10),
        rawRow: row.rawRow,
      })
    }
  })

  // Contagem agrupada de exceções
  const excecoesPorTipo: Record<PaymentExceptionType, number> = {
    cpf_nao_encontrado: 0,
    sem_mensalidade_pendente: 0,
    valor_divergente: 0,
    cpf_duplicado_arquivo: 0,
    data_fora_referencia: 0,
    formato_invalido: 0,
    registro_duplicado: 0,
  }

  excecoes.forEach((e) => {
    excecoesPorTipo[e.tipo] = (excecoesPorTipo[e.tipo] || 0) + 1
  })

  const totalValorPrevistoBaixa = linhasValidasParaBaixa.reduce((acc, l) => acc + l.valorPago, 0)
  const totalValorExcecoes = excecoes.reduce((acc, e) => acc + e.valorPago, 0)

  return {
    fileName,
    totalLinhas: rows.length,
    linhasValidasParaBaixa,
    excecoes,
    excecoesPorTipo,
    totalValorPrevistoBaixa: Math.round(totalValorPrevistoBaixa * 100) / 100,
    totalValorExcecoes: Math.round(totalValorExcecoes * 100) / 100,
    mesesReferenciaIdentificados: Array.from(mesesReferenciaSet),
  }
}

/**
 * Flag Asaas/débito — FATIA 1 (v0.0.314):
 * Cobrança emitida pelo Asaas (código 99/Boleto): o dinheiro real chega pelo
 * webhook/sync Asaas, não pela importação. Nesses casos a competência NÃO é
 * baixada como 'pago' — é gravada/atualizada como 'pendente' no MESMO formato
 * que o sync_asaas.js já consulta hoje para baixar:
 *   member + mes_referencia + status 'pendente'/'atrasado' + valor + forma_cobranca 'boleto'
 * (mesmo formato do registro que o próprio webhook cria quando não há mensalidade).
 */
export function isFormaCobrancaAsaas(method: PaymentMethod): boolean {
  return method === 'boleto'
}

/*
 * Executa as BAIXAS no PocketBase após a confirmação do operador:
 * - Atualiza cada mensalidade com status='pago', valor pago, data_pagamento, forma_cobranca, observação
 * - Opcionalmente aceita baixar as divergências de valor como parciais
 * - Registra log de auditoria
 */
export async function executePaymentFileBatch(
  preview: PaymentFilePreviewResult,
  options: PaymentBatchExecutionOptions,
): Promise<PaymentBatchExecutionResult> {
  const { fileName, operadorNome, baixarComDivergenciaValor, onProgress, signal } = options

  // ================= PROTEÇÃO CONTRA DUPLICATAS =================
  // Antes de gravar qualquer baixa, verifica no banco (e dentro do próprio
  // arquivo) se já existe payment com mesmo CPF + mesma competência + mesmo
  // valor. Linhas repetidas são gravadas com duplicado=true e a observação
  // "REGISTRO DUPLICADO - não contar" — NUNCA como lançamento normal e
  // NUNCA apagadas.
  const existingDuplicatedKeys = new Set<string>()

  const markDuplicates = (cpf: string, compact: string) => {
    existingDuplicatedKeys.add(`${normalizeCpf(cpf)}__${compact}`)
  }

  // 0.a Duplicatas JÁ gravadas no banco (mesma chave, independente da flag duplicado)
  const cpfsNoArquivo = Array.from(new Set(preview.linhasValidasParaBaixa.map((l) => l.cpf)))
  for (let i = 0; i < cpfsNoArquivo.length; i += 40) {
    const chunk = cpfsNoArquivo.slice(i, i + 40)
    const filtroCpfs = chunk.map((c) => `cpf = '${c}'`).join(' || ')
    try {
      const records = await pb.collection('payments').getFullList({
        filter: filtroCpfs,
        fields: 'id,cpf,mes_referencia,valor',
        requestKey: null,
      })
      records.forEach((rec) => {
        const cpfRec = normalizeCpf(rec.cpf || '')
        if (!cpfRec) return
        // mes_referencia é date (ISO) — compara só AAAA-MM
        const compRec = String(rec.mes_referencia || '').substring(0, 7)
        const valorRec = Math.round(Number(rec.valor) * 100) / 100
        preview.linhasValidasParaBaixa.forEach((linha) => {
          const linhaComp = linha.mesReferenciaIso.substring(0, 7)
          const linhaValor = Math.round(linha.valorPago * 100) / 100
          if (
            cpfRec === linha.cpf &&
            compRec === linhaComp &&
            Math.abs(valorRec - linhaValor) < 0.005
          ) {
            markDuplicates(linha.cpf, linhaComp)
          }
        })
      })
    } catch (err) {
      console.warn('[executePaymentFileBatch] Aviso: falha ao checar duplicatas no banco:', err)
    }
  }

  // 0.b Linhas repetidas DENTRO do mesmo arquivo (mesma CPF+competência+valor)
  const seenInFile = new Map<string, number>()
  preview.linhasValidasParaBaixa.forEach((linha) => {
    const comp = linha.mesReferenciaIso.substring(0, 7)
    const key = `${linha.cpf}__${comp}__${Math.round(linha.valorPago * 100) / 100}`
    if (seenInFile.has(key)) {
      markDuplicates(linha.cpf, comp)
    } else {
      seenInFile.set(key, linha.lineIndex)
    }
  })

  let pendenciasAsaasMantidas = 0 // FATIA 1: pendências Asaas mantidas (não baixadas)

  const itemsToProcess: Array<{
    action: 'create_excluido' | 'update_payment' | 'create_isento'
    paymentId?: string
    memberId?: string
    mesReferenciaIso?: string
    valor: number
    dataPagamento: string
    formaCobranca: PaymentMethod
    origem: string
    observacao: string
    lineIndex: number
    isDivergencia: boolean
    cpf: string
    nome: string
    duplicado?: boolean
    /** Fatia 1 (v0.0.314): linha Asaas/Boleto — gravar/atualizar como PENDENTE, não pago. */
    asaasOuDebito?: boolean
  }> = []

  const duplicadosNoLote: PaymentExceptionDetail[] = []

  const duplicadoExceptionOf = (linha: PaymentMatchCandidate): PaymentExceptionDetail => ({
    lineIndex: linha.lineIndex,
    tipo: 'registro_duplicado',
    tipoLabel: EXCEPTION_TYPE_LABELS.registro_duplicado,
    motivo:
      'Já existe pagamento registrado com o mesmo CPF + competência + valor ' +
      '(no banco ou repetido no próprio arquivo). Gravado como DUPLICADO - não contar.',
    cpf: linha.cpf,
    nomeAssociado: linha.nomeAssociado,
    memberId: linha.memberId,
    mesReferencia: linha.mesReferencia,
    valorPago: linha.valorPago,
    valorEsperado: linha.valorEsperado,
    dataPagamento: linha.dataPagamentoIso.substring(0, 10),
    codigo: linha.codigo,
    origemLabel: linha.formaCobrancaLabel,
    rawRow: linha.rawRow,
  })

  // 1. Linhas válidas diretas (duplicadas → CREATE com duplicado=true, nunca UPDATE)
  preview.linhasValidasParaBaixa.forEach((item) => {
    const obsComOperador = `${item.observacaoGerada} - Operador: ${operadorNome}`
    if (existingDuplicatedKeys.has(`${item.cpf}__${item.mesReferenciaIso.substring(0, 7)}`)) {
      // Lançamento repetido: grava novo registro marcado como duplicado — NÃO
      // baixa mensalidade e NÃO apaga o registro original.
      itemsToProcess.push({
        action: 'create_excluido',
        mesReferenciaIso: item.mesReferenciaIso,
        valor: item.valorPago,
        dataPagamento: item.dataPagamentoIso,
        formaCobranca: item.formaCobranca,
        origem: item.origemUnificada,
        observacao: `${obsComOperador} | ${DUPLICADO_OBS_MARKER}`,
        lineIndex: item.lineIndex,
        isDivergencia: false,
        cpf: item.cpf,
        nome: item.nomeAssociado,
        duplicado: true,
      })
      duplicadosNoLote.push(duplicadoExceptionOf(item))
      return
    }
    if (item.isento) {
      // Isento: valor sempre 0 (status 'pago' mantido para o histórico "em dia")
      itemsToProcess.push({
        action: item.paymentId ? 'update_payment' : 'create_isento',
        paymentId: item.paymentId,
        memberId: item.memberId,
        mesReferenciaIso: item.mesReferenciaIso,
        valor: 0,
        dataPagamento: item.dataPagamentoIso,
        formaCobranca: item.formaCobranca,
        origem: item.origemUnificada,
        observacao: obsComOperador,
        lineIndex: item.lineIndex,
        isDivergencia: false,
        cpf: item.cpf,
        nome: item.nomeAssociado,
      })
      return
    }
    if (item.isExcluido || !item.paymentId) {
      // Associado excluído: criar pagamento novo sem vincular member (relação vazia),
      // gravando cpf e nome em texto, status pago, origem e observação padronizada.
      // FATIA 1 (v0.0.314): linha Asaas/Boleto SEM registro na competência — criar a
      // PENDÊNCIA nova no MESMO formato que o sync_asaas.js já baixa (mesmo formato
      // do registro que o próprio webhook cria quando não há mensalidade):
      // member + mes_referencia + status 'pendente' + valor + forma_cobranca.
      itemsToProcess.push({
        action: 'create_excluido',
        mesReferenciaIso: item.mesReferenciaIso,
        valor: item.valorPago,
        dataPagamento: item.asaasOuDebito ? '' : item.dataPagamentoIso,
        formaCobranca: item.formaCobranca,
        origem: item.asaasOuDebito ? 'asaas' : item.origemUnificada,
        observacao: obsComOperador,
        lineIndex: item.lineIndex,
        isDivergencia: false,
        cpf: item.cpf,
        nome: item.nomeAssociado,
        memberId: item.memberId,
        asaasOuDebito: item.asaasOuDebito === true,
      })
    } else if (item.asaasOuDebito) {
      // FATIA 1 (v0.0.314): Associado ATIVO com pagamento PENDENTE na competência e
      // cobrança Asaas/Boleto — NÃO baixar como pago na importação: a baixa real
      // (valor_total_pago + asaas_payment_id) virá do webhook/sync Asaas pelo fluxo
      // já existente, agora encontrando a pendência. Nada a gravar aqui: a linha é
      // contabilizada como "pendente mantida" e sai da lista de baixas.
      pendenciasAsaasMantidas++
    } else {
      // Associado ativo: atualizar pagamento pendente existente
      itemsToProcess.push({
        action: 'update_payment',
        paymentId: item.paymentId,
        valor: item.valorPago,
        dataPagamento: item.dataPagamentoIso,
        formaCobranca: item.formaCobranca,
        origem: item.origemUnificada,
        observacao: obsComOperador,
        lineIndex: item.lineIndex,
        isDivergencia: false,
        cpf: item.cpf,
        nome: item.nomeAssociado,
      })
    }
  })

  // 2. Se a opção de aceitar divergência estiver marcada, inclui as exceções de valor_divergente que possuem paymentIdPendente
  const divergenciasIncluidas = new Set<number>()
  if (baixarComDivergenciaValor) {
    preview.excecoes.forEach((exc) => {
      if (exc.tipo === 'valor_divergente' && exc.paymentIdPendente && exc.valorPago > 0) {
        const difStr =
          (exc.diferencaValor ?? 0) > 0 ? `+${exc.diferencaValor}` : `${exc.diferencaValor}`
        const {
          method: forma,
          label: origemLabel,
          codeNorm,
        } = mapPaymentCodeToMethod(exc.codigo || '')
        const obs = `Baixa parcial/divergente via arquivo [COD ${codeNorm} - ${origemLabel}] - Arquivo: ${fileName} - Valor original R$ ${exc.valorEsperado?.toFixed(2)}, pago R$ ${exc.valorPago.toFixed(2)} (dif: R$ ${difStr}) - Aceito pelo operador: ${operadorNome}`

        itemsToProcess.push({
          action: 'update_payment',
          paymentId: exc.paymentIdPendente,
          valor: exc.valorPago,
          dataPagamento: exc.dataPagamento
            ? `${exc.dataPagamento} 00:00:00.000Z`
            : new Date().toISOString(),
          formaCobranca: forma,
          origem: origemLabel,
          observacao: obs,
          lineIndex: exc.lineIndex,
          isDivergencia: true,
          cpf: exc.cpf,
          nome: exc.nomeAssociado || '',
        })
        divergenciasIncluidas.add(exc.lineIndex)
      }
    })
  }

  // 3. Executar atualizações em lotes para performance e respeito a rate limits
  const total = itemsToProcess.length
  let baixasAplicadas = 0
  let baixasComDivergencia = 0
  let pendenciasAsaasGravadas = 0
  let totalValorBaixado = 0
  const falhasAoGravar: PaymentExceptionDetail[] = []

  const CHUNK_SIZE = 25
  for (let i = 0; i < total; i += CHUNK_SIZE) {
    if (signal?.aborted) {
      break
    }

    const chunk = itemsToProcess.slice(i, i + CHUNK_SIZE)
    await Promise.all(
      chunk.map(async (item) => {
        try {
          if (item.action === 'create_excluido') {
            // FATIA 1 (v0.0.314): linha Asaas/Boleto sem registro na competência —
            // criar PENDÊNCIA nova no MESMO formato que o sync_asaas.js baixa
            // (member + mes_referencia + status 'pendente' + valor + forma_cobranca
            // 'boleto', origem 'asaas') — idêntico ao registro que o webhook cria.
            if (item.asaasOuDebito) {
              await pb.collection('payments').create(
                {
                  member: item.memberId,
                  status: 'pendente',
                  valor: item.valor,
                  forma_cobranca: item.formaCobranca,
                  origem: item.origem,
                  observacao: item.observacao,
                  mes_referencia: item.mesReferenciaIso || new Date().toISOString(),
                  cpf: item.cpf,
                  nome: item.nome,
                  operador: operadorNome,
                },
                { requestKey: null },
              )
            } else {
              // Pagamento de associado excluído: criar pagamento sem member
              await pb.collection('payments').create(
                {
                  status: 'pago',
                  valor: item.valor,
                  data_pagamento: item.dataPagamento,
                  forma_cobranca: item.formaCobranca,
                  origem: item.origem,
                  observacao: item.observacao,
                  mes_referencia: item.mesReferenciaIso || new Date().toISOString(),
                  cpf: item.cpf,
                  nome: item.nome,
                  operador: operadorNome,
                  duplicado: item.duplicado === true,
                },
                { requestKey: null },
              )
            }
          } else if (item.action === 'create_isento') {
            await pb.collection('payments').create(
              {
                member: item.memberId,
                status: 'pago',
                valor: 0,
                data_pagamento: item.dataPagamento,
                forma_cobranca: item.formaCobranca,
                origem: item.origem,
                observacao: item.observacao,
                mes_referencia: item.mesReferenciaIso || new Date().toISOString(),
                cpf: item.cpf,
                nome: item.nome,
                operador: operadorNome,
              },
              { requestKey: null },
            )
          } else if (item.paymentId) {
            // FATIA 1 (v0.0.314): linha Asaas/Boleto — atualizar a mensalidade
            // existente MANTENDO status 'pendente' (a baixa real vem do sync
            // Asaas, com valor_total_pago e asaas_payment_id). Apenas o valor
            // de papel da competência é atualizado.
            await pb.collection('payments').update(
              item.paymentId,
              item.asaasOuDebito
                ? {
                    valor: item.valor,
                    forma_cobranca: item.formaCobranca,
                    observacao: item.observacao,
                    operador: operadorNome,
                  }
                : {
                    status: 'pago', // Regra 1: Status na importação é SEMPRE "pago" (fixo)
                    valor: item.valor,
                    data_pagamento: item.dataPagamento,
                    forma_cobranca: item.formaCobranca,
                    origem: item.origem, // Regra 2: Forma de Cobrança e Origem unificados do CODIGO
                    observacao: item.observacao,
                    operador: operadorNome,
                  },
              { requestKey: null },
            )
          }

          baixasAplicadas++
          if (item.asaasOuDebito) {
            pendenciasAsaasGravadas++
          }
          if (item.isDivergencia) {
            baixasComDivergencia++
          }
          totalValorBaixado += item.valor
        } catch (err) {
          console.error(
            `[executePaymentFileBatch] Falha ao gravar pagamento (linha ${item.lineIndex}):`,
            err,
          )
          falhasAoGravar.push({
            lineIndex: item.lineIndex,
            tipo: 'formato_invalido',
            tipoLabel: 'Erro ao gravar no banco',
            motivo: err instanceof Error ? err.message : 'Falha na comunicação ao gravar baixa',
            cpf: item.cpf,
            nomeAssociado: item.nome,
            mesReferencia: item.mesReferenciaIso || '',
            valorPago: item.valor,
            rawRow: {},
          })
        }
      }),
    )

    if (onProgress) {
      const processed = Math.min(i + CHUNK_SIZE, total)
      onProgress({
        processed,
        total,
        percent: Math.round((processed / total) * 100),
        sucesso: baixasAplicadas,
        falha: falhasAoGravar.length,
      })
    }
  }

  // 4. Montar lista final de exceções não baixadas
  const excecoesNaoBaixadas = [
    ...preview.excecoes.filter((exc) => !divergenciasIncluidas.has(exc.lineIndex)),
    ...falhasAoGravar,
    // Duplicatas gravadas com flag (informativo: gravadas, mas não contam)
    ...duplicadosNoLote,
  ]

  const excecoesPorTipoFinal: Record<PaymentExceptionType, number> = {
    cpf_nao_encontrado: 0,
    sem_mensalidade_pendente: 0,
    valor_divergente: 0,
    cpf_duplicado_arquivo: 0,
    data_fora_referencia: 0,
    formato_invalido: 0,
    registro_duplicado: 0,
  }

  excecoesNaoBaixadas.forEach((e) => {
    excecoesPorTipoFinal[e.tipo] = (excecoesPorTipoFinal[e.tipo] || 0) + 1
  })

  // 5. Registrar no log de auditoria da operação
  try {
    const auditRecord = {
      member: preview.linhasValidasParaBaixa[0]?.memberId || '',
      campo: 'baixa_arquivo_mensalidades',
      valor_antigo: `Arquivo: ${fileName} | Total linhas: ${preview.totalLinhas}`,
      valor_novo: `Baixas: ${baixasAplicadas} (Divergentes aceitas: ${baixasComDivergencia}) | Exceções: ${excecoesNaoBaixadas.length} | Total pago: R$ ${totalValorBaixado.toFixed(2)} | Tipos: ${JSON.stringify(excecoesPorTipoFinal)}`,
      usuario: `${operadorNome} (${options.operadorEmail || 'operador'})`,
      data: new Date().toISOString(),
    }
    // Tenta salvar no member_audit_log se houver member vinculado, senão registra no console
    if (auditRecord.member) {
      await pb.collection('member_audit_log').create(auditRecord, { requestKey: null })
    }
  } catch (auditErr) {
    console.warn(
      '[executePaymentFileBatch] Aviso: Não foi possível salvar log de auditoria formal:',
      auditErr,
    )
  }

  // 6. PARTE 2: Gravação automática em import_logs para pagamentos (tipo: 'payments')
  // Nunca deve interromper ou falhar a execução do fluxo
  try {
    const criadosCount = itemsToProcess.filter((i) => i.action === 'create_excluido').length
    const atualizadosCount = baixasAplicadas - criadosCount
    const errosCount = falhasAoGravar.length
    // Exceções informativas ou operacionais não baixadas (ex: já pago, não encontrado, etc)
    const excecoesCount = excecoesNaoBaixadas.length

    const detalhesList: Array<{
      linha?: number
      identificador?: string
      motivo: string
      tipo?: string
    }> = []

    excecoesNaoBaixadas.forEach((exc) => {
      detalhesList.push({
        linha: exc.lineIndex,
        identificador: exc.nomeAssociado || exc.cpf || `Linha ${exc.lineIndex}`,
        motivo: `${exc.tipoLabel}: ${exc.motivo}`,
        tipo: exc.tipo,
      })
    })

    await pb.collection('import_logs').create(
      {
        tipo: 'payments',
        arquivo: fileName || 'mensalidades_import.csv',
        operador: operadorNome || 'Sistema',
        data_importacao: new Date().toISOString(),
        linhas_lidas: preview.totalLinhas,
        criados: criadosCount,
        atualizados: atualizadosCount >= 0 ? atualizadosCount : baixasAplicadas,
        ignorados: 0,
        erros: errosCount,
        excecoes: excecoesCount,
        detalhes: detalhesList,
      },
      { requestKey: null },
    )
  } catch (logErr) {
    console.warn(
      '[executePaymentFileBatch] Falha ao gravar log em import_logs para payments (não fatal):',
      logErr,
    )
  }

  console.log(
    `[executePaymentFileBatch] Arquivo ${fileName}: ` +
      `${pendenciasAsaasGravadas} pendência(s) Asaas/Boleto CRIADA(S) (aguardando baixa pelo sync Asaas); ` +
      `${pendenciasAsaasMantidas} pendência(s) Asaas/Boleto MANTIDA(S) (não baixadas na importação); ` +
      `${baixasAplicadas - pendenciasAsaasGravadas} competência(s) baixada(s) como PAGO.`,
  )

  return {
    fileName,
    totalLinhas: preview.totalLinhas,
    baixasAplicadas,
    baixasComDivergencia,
    pendenciasAsaasGravadas,
    excecoesNaoBaixadas,
    excecoesPorTipo: excecoesPorTipoFinal,
    totalValorBaixado: Math.round(totalValorBaixado * 100) / 100,
    operador: operadorNome,
    dataHoraExecucao: new Date().toISOString(),
    sucesso: true,
  }
}

/**
 * Exporta o arquivo CSV com a lista de exceções
 */
export function downloadPaymentExceptionsCsv(
  exceptions: PaymentExceptionDetail[],
  fileName: string,
): void {
  if (exceptions.length === 0) return

  const headers = [
    'Linha',
    'CPF',
    'Nome_Associado',
    'mesReferencia',
    'valorMensal',
    'Valor_Esperado',
    'Diferenca',
    'datapagamento',
    'CODIGO',
    'Origem_Forma',
    'Tipo_Excecao',
    'Motivo_Detalhado',
  ]

  const escapeCol = (val: unknown) => {
    if (val === undefined || val === null) return '""'
    const s = String(val).replace(/"/g, '""')
    return `"${s}"`
  }

  const lines: string[] = ['\uFEFF' + headers.map(escapeCol).join(';')]

  exceptions.forEach((e) => {
    const codeNorm = e.codigo ? mapPaymentCodeToMethod(e.codigo).codeNorm : ''
    const origLabel = e.origemLabel || (e.codigo ? mapPaymentCodeToMethod(e.codigo).label : '')
    lines.push(
      [
        escapeCol(e.lineIndex),
        escapeCol(e.cpf),
        escapeCol(e.nomeAssociado || ''),
        escapeCol(e.mesReferencia),
        escapeCol(e.valorPago ? e.valorPago.toFixed(2) : '0,00'),
        escapeCol(e.valorEsperado !== undefined ? e.valorEsperado.toFixed(2) : ''),
        escapeCol(e.diferencaValor !== undefined ? e.diferencaValor.toFixed(2) : ''),
        escapeCol(e.dataPagamento || ''),
        escapeCol(codeNorm),
        escapeCol(origLabel),
        escapeCol(e.tipoLabel),
        escapeCol(e.motivo),
      ].join(';'),
    )
  })

  const csv = lines.join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const cleanName = fileName.replace(/\.[^/.]+$/, '')
  const dateStr = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `excecoes_baixa_${cleanName}_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function downloadPaymentExceptionsXlsx(
  exceptions: PaymentExceptionDetail[],
  fileName: string,
): void {
  if (exceptions.length === 0) return

  const cleanName = fileName.replace(/\.[^/.]+$/, '')
  const dateStr = new Date().toISOString().slice(0, 10)

  exportXlsx(`excecoes_baixa_${cleanName}_${dateStr}`, [
    {
      name: 'Exceções',
      columns: [
        'Linha',
        'CPF',
        'Nome_Associado',
        'mesReferencia',
        'valorMensal',
        'Valor_Esperado',
        'Diferenca',
        'datapagamento',
        'CODIGO',
        'Origem_Forma',
        'Tipo_Excecao',
        'Motivo_Detalhado',
      ],
      rows: exceptions.map((e) => {
        const codeNorm = e.codigo ? mapPaymentCodeToMethod(e.codigo).codeNorm : ''
        const origLabel = e.origemLabel || (e.codigo ? mapPaymentCodeToMethod(e.codigo).label : '')
        return {
          Linha: e.lineIndex,
          CPF: e.cpf,
          Nome_Associado: e.nomeAssociado || '',
          mesReferencia: e.mesReferencia,
          valorMensal: e.valorPago ? e.valorPago.toFixed(2) : '0,00',
          Valor_Esperado: e.valorEsperado !== undefined ? e.valorEsperado.toFixed(2) : '',
          Diferenca: e.diferencaValor !== undefined ? e.diferencaValor.toFixed(2) : '',
          datapagamento: e.dataPagamento || '',
          CODIGO: codeNorm,
          Origem_Forma: origLabel,
          Tipo_Excecao: e.tipoLabel,
          Motivo_Detalhado: e.motivo,
        }
      }),
    },
  ])
}

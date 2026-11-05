// Parser, normalizador e validador da cadeia de saldos para o Balancete do sistema antigo (CSV)
// Suporta múltiplas contas e múltiplos meses no mesmo arquivo.
// Colunas padrão esperadas:
// MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO

import { parseExtratoAmount, parseExtratoDate } from './extratoParser'

/**
 * Normaliza textos com acentuação corrompida comum em arquivos antigos Windows-1252/ISO-8859-1
 * Ex.: "SËCIO" -> "SÓCIO", "Gest?o" -> "Gestão", "Salário" com ? -> "Salário", etc.
 */
export function normalizeLegacyEncoding(text: string): string {
  if (!text) return ''
  let s = String(text)

  // Mapeamentos comuns de mojibake / caracteres corrompidos
  const replacements: Array<[RegExp, string]> = [
    [/S[Ë?]CIO/gi, 'SÓCIO'],
    [/S[Ë?]cios/gi, 'Sócios'],
    [/Gest[?]o/gi, 'Gestão'],
    [/Administra[?][?]o|Administra[?]o/gi, 'Administração'],
    [/Manuten[?][?]o|Manuten[?]o/gi, 'Manutenção'],
    [/Opera[?][?]o|Opera[?]o/gi, 'Operação'],
    [/Alimenta[?][?]o|Alimenta[?]o/gi, 'Alimentação'],
    [/Benef[?]cios/gi, 'Benefícios'],
    [/Benef[?]cio/gi, 'Benefício'],
    [/Sal[?]rio/gi, 'Salário'],
    [/Sal[?]rios/gi, 'Salários'],
    [/Rescis[?]o/gi, 'Rescisão'],
    [/F[?]rias/gi, 'Férias'],
    [/Gratifica[?][?]o|Gratifica[?]o/gi, 'Gratificação'],
    [/Contribui[?][?]o|Contribui[?]o/gi, 'Contribuição'],
    [/Associa[?][?]o|Associa[?]o/gi, 'Associação'],
    [/Informa[?][?]o|Informa[?]o/gi, 'Informação'],
    [/Doa[?][?]o|Doa[?]o/gi, 'Doação'],
    [/Cr[?]dito/gi, 'Crédito'],
    [/D[?]bito/gi, 'Débito'],
    [/Transfer[?]ncia/gi, 'Transferência'],
    [/Previd[?]ncia/gi, 'Previdência'],
    [/Assist[?]ncia/gi, 'Assistência'],
    [/Servi[?]os/gi, 'Serviços'],
    [/Servi[?]o/gi, 'Serviço'],
    [/Energ[?]a/gi, 'Energia'],
    [/El[?]trica/gi, 'Elétrica'],
    [/Água|[?]gua/gi, 'Água'],
    [/Condom[?]nio/gi, 'Condomínio'],
    [/Banc[?]ria/gi, 'Bancária'],
    [/Banc[?]rias/gi, 'Bancárias'],
    [/Banc[?]rio/gi, 'Bancário'],
    [/Banc[?]rios/gi, 'Bancários'],
    [/Rela[?][?]o|Rela[?]o/gi, 'Relação'],
    [/Elei[?][?]o|Elei[?]o/gi, 'Eleição'],
    [/Pena[?]o/gi, 'Pensão'],
    [/Reten[?][?]o|Reten[?]o/gi, 'Retenção'],
    [/M[?]dico/gi, 'Médico'],
    [/Odontol[?]gico/gi, 'Odontológico'],
    [/Farm[?]cia/gi, 'Farmácia'],
    [/Jur[?]dico/gi, 'Jurídico'],
    [/Contabil[?]stico/gi, 'Contabilístico'],
    [/Cofins|COFINS/gi, 'COFINS'],
    [/Pis|PIS/gi, 'PIS'],
    [/Cssl|CSLL/gi, 'CSLL'],
    [/Irrf|IRRF/gi, 'IRRF'],
    [/Inss|INSS/gi, 'INSS'],
    [/Fgts|FGTS/gi, 'FGTS'],
    [/Rendimento[s]? de Aplica[?][?]o|Rendimento[s]? de Aplica[?]o/gi, 'Rendimentos de Aplicação'],
    [/Suprimento de Caixa/gi, 'Suprimento de Caixa'],
    [/Aplica[?][?]o|Aplica[?]o/gi, 'Aplicação'],
    [/Poupan[?]a/gi, 'Poupança'],
  ]

  for (const [pattern, rep] of replacements) {
    s = s.replace(pattern, rep)
  }

  // Substituições genéricas de caracteres UTF-8 desconfigurados
  s = s
    .replace(/Ã¡/g, 'á')
    .replace(/Ã /g, 'à')
    .replace(/Ã£/g, 'ã')
    .replace(/Ã¢/g, 'â')
    .replace(/Ã©/g, 'é')
    .replace(/Ãª/g, 'ê')
    .replace(/Ã­/g, 'í')
    .replace(/Ã³/g, 'ó')
    .replace(/Ãµ/g, 'õ')
    .replace(/Ã´/g, 'ô')
    .replace(/Ãº/g, 'ú')
    .replace(/Ã§/g, 'ç')
    .replace(/Ã/g, 'Á')
    .replace(/Ã€/g, 'À')
    .replace(/Ãƒ/g, 'Ã')
    .replace(/Ã‚/g, 'Â')
    .replace(/Ã‰/g, 'É')
    .replace(/ÃŠ/g, 'Ê')
    .replace(/Ã/g, 'Í')
    .replace(/Ã"/g, 'Ó')
    .replace(/Ã•/g, 'Õ')
    .replace(/Ã”/g, 'Ô')
    .replace(/Ãš/g, 'Ú')
    .replace(/Ã‡/g, 'Ç')

  // Limpa espaços duplicados
  return s.replace(/\s+/g, ' ').trim()
}

export interface BalanceteRawRow {
  index: number
  mesProd: string
  vencimento: string
  dataPagto: string
  conta: string
  categoria: string
  subcateg: string
  favorecido: string
  pagamento: number // saída
  deposito: number // entrada
  saldo: number
  isSaldoAbertura: boolean
  isSaldoFechamento: boolean
  isSpecialRow: boolean
}

export interface BalanceteMonthBlock {
  mesProd: string
  conta: string
  saldoAberturaInformado?: number
  saldoFechamentoInformado?: number
  saldoCalculado: number
  totalEntradas: number
  totalSaidas: number
  lancamentosCount: number
  linhas: BalanceteRawRow[]
  divergenciaCalculada: boolean
  divergenciaDescricao?: string
}

export interface BalanceteContaSummary {
  contaOriginal: string
  meses: BalanceteMonthBlock[]
  totalLinhas: number
  totalEntradas: number
  totalSaidas: number
  saldoInicialGeral?: number
  saldoFinalGeral?: number
  saldoFinalCalculado: number
  divergenciasCadeia: string[]
}

export interface BalanceteTransferPair {
  id: string // vinculo
  data: string
  valor: number
  contaOrigem: string // quem pagou
  contaDestino: string // quem recebeu
  favorecidoOrigem: string
  favorecidoDestino: string
  linhaSaidaIndex: number
  linhaEntradaIndex: number
}

export interface ParsedBalanceteResult {
  rows: BalanceteRawRow[]
  contas: BalanceteContaSummary[]
  mesesUnicos: string[]
  contasUnicas: string[]
  transferPairs: BalanceteTransferPair[]
  totalTransacoes: number
  avisosCadeia: string[]
  errosCriticos: string[]
}

/**
 * Normaliza nome de conta removendo pontuações desnecessárias para sugestão
 */
export function normalizeAccountNameKey(name: string): string {
  return (name || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '')
}

/**
 * Faz o parse da linha CSV respeitando aspas
 */
export function parseCsvLine(line: string, delimiter: string = ';'): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  result.push(current.trim())
  return result
}

/**
 * Detecta delimitador (, ou ;)
 */
export function detectDelimiter(headerLine: string): string {
  const semicolons = (headerLine.match(/;/g) || []).length
  const commas = (headerLine.match(/,/g) || []).length
  const tabs = (headerLine.match(/\t/g) || []).length
  if (tabs > semicolons && tabs > commas) return '\t'
  if (semicolons >= commas) return ';'
  return ','
}

/**
 * Parse principal do Balancete
 */
export function parseBalanceteCsv(csvText: string): ParsedBalanceteResult {
  if (!csvText || !csvText.trim()) {
    return {
      rows: [],
      contas: [],
      mesesUnicos: [],
      contasUnicas: [],
      transferPairs: [],
      totalTransacoes: 0,
      avisosCadeia: [],
      errosCriticos: ['Arquivo vazio.'],
    }
  }

  const rawLines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (rawLines.length === 0) {
    return {
      rows: [],
      contas: [],
      mesesUnicos: [],
      contasUnicas: [],
      transferPairs: [],
      totalTransacoes: 0,
      avisosCadeia: [],
      errosCriticos: ['Arquivo sem conteúdo legível.'],
    }
  }

  const delimiter = detectDelimiter(rawLines[0])
  const headerCols = parseCsvLine(rawLines[0], delimiter).map((c) =>
    c.toUpperCase().trim().replace(/['"]/g, ''),
  )

  // Mapear posições de coluna
  // Esperadas: MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO
  const findCol = (terms: string[]): number => {
    return headerCols.findIndex((col) => terms.some((term) => col === term || col.includes(term)))
  }

  const colMes = findCol(['MES_PROD', 'MES', 'COMPETENCIA', 'MES_ANO'])
  const colVenc = findCol(['VENCIMENTO', 'DT_VENC', 'DATA_VENC'])
  const colData = findCol(['DATA_PAGTO', 'DATA', 'DT_PAGTO', 'DATA_PAGAMENTO'])
  const colConta = findCol(['CONTA', 'BANCO_CONTA', 'NOME_CONTA'])
  const colCat = findCol(['CATEGORIA', 'PLANO_CONTA', 'CAT'])
  const colSubcat = findCol(['SUBCATEG', 'SUBCATEGORIA', 'SUB_CAT'])
  const colFavorecido = findCol(['FAVORECIDO', 'HISTORICO', 'DESCRICAO', 'FORNECEDOR', 'MEMBRO'])
  const colPagamento = findCol(['PAGAMENTO', 'SAIDA', 'DEBITO', 'VALOR_PAGO'])
  const colDeposito = findCol(['DEPOSITO', 'ENTRADA', 'CREDITO', 'VALOR_RECEBIDO'])
  const colSaldo = findCol(['SALDO', 'SALDO_FINAL', 'SALDO_ATUAL'])

  if (colConta === -1) {
    return {
      rows: [],
      contas: [],
      mesesUnicos: [],
      contasUnicas: [],
      transferPairs: [],
      totalTransacoes: 0,
      avisosCadeia: [],
      errosCriticos: [
        'A coluna CONTA não foi identificada no cabeçalho do arquivo. Colunas encontradas: ' +
          headerCols.join('; '),
      ],
    }
  }

  const parsedRows: BalanceteRawRow[] = []

  for (let i = 1; i < rawLines.length; i++) {
    const rawLine = rawLines[i]
    const cells = parseCsvLine(rawLine, delimiter)
    if (cells.length === 0 || cells.every((c) => !c.trim())) continue

    const getCell = (colIdx: number): string =>
      colIdx >= 0 && colIdx < cells.length ? cells[colIdx] : ''

    const mesProd = normalizeLegacyEncoding(getCell(colMes))
    const vencimento = getCell(colVenc)
    const dataPagto = getCell(colData)
    const conta = normalizeLegacyEncoding(getCell(colConta))
    const categoria = normalizeLegacyEncoding(getCell(colCat))
    const subcateg = normalizeLegacyEncoding(getCell(colSubcat))
    const favorecido = normalizeLegacyEncoding(getCell(colFavorecido))

    const pagamentoRaw = parseExtratoAmount(getCell(colPagamento))
    const depositoRaw = parseExtratoAmount(getCell(colDeposito))
    const saldoRaw = parseExtratoAmount(getCell(colSaldo))

    const upperFav = favorecido.toUpperCase()
    const upperCat = categoria.toUpperCase()
    const upperSub = subcateg.toUpperCase()

    // Identificar linhas de saldo
    const isSaldoAbertura =
      upperFav.includes('SALDO DE ABERTURA') ||
      upperFav.includes('SALDO INICIAL') ||
      upperFav.includes('SALDO ANTERIOR') ||
      upperCat.includes('SALDO DE ABERTURA') ||
      upperCat.includes('SALDO ANTERIOR')

    const isSaldoFechamento =
      (upperFav === 'SALDO' ||
        upperFav.startsWith('SALDO ') ||
        upperFav.endsWith(' SALDO') ||
        upperCat === 'SALDO' ||
        upperCat.includes('SALDO FINAL')) &&
      !isSaldoAbertura

    const isSpecialRow = isSaldoAbertura || isSaldoFechamento

    // Se a linha não tem conta e não tem data nem valor, pular
    if (!conta && !mesProd && !dataPagto && pagamentoRaw === 0 && depositoRaw === 0) {
      continue
    }

    parsedRows.push({
      index: i,
      mesProd: mesProd || 'GERAL',
      vencimento: vencimento ? parseExtratoDate(vencimento) : '',
      dataPagto: dataPagto ? parseExtratoDate(dataPagto) : '',
      conta: conta || 'SEM CONTA',
      categoria: categoria,
      subcateg: subcateg,
      favorecido: favorecido,
      pagamento: Math.abs(pagamentoRaw),
      deposito: Math.abs(depositoRaw),
      saldo: saldoRaw,
      isSaldoAbertura,
      isSaldoFechamento,
      isSpecialRow,
    })
  }

  // Agrupar por conta e por mês
  const contasMap = new Map<string, Map<string, BalanceteRawRow[]>>()
  const mesesSet = new Set<string>()
  const contasSet = new Set<string>()

  for (const row of parsedRows) {
    contasSet.add(row.conta)
    if (row.mesProd && row.mesProd !== 'GERAL') {
      mesesSet.add(row.mesProd)
    }

    if (!contasMap.has(row.conta)) {
      contasMap.set(row.conta, new Map())
    }
    const mesesConta = contasMap.get(row.conta)!
    const mesKey = row.mesProd || 'GERAL'
    if (!mesesConta.has(mesKey)) {
      mesesConta.set(mesKey, [])
    }
    mesesConta.get(mesKey)!.push(row)
  }

  const contasSummary: BalanceteContaSummary[] = []
  const avisosCadeia: string[] = []

  contasMap.forEach((mesesMap, contaNome) => {
    // Ordenar os meses cronologicamente ou pela aparição
    const mesesList = Array.from(mesesMap.keys())
    // Ordenar meses se no formato MM/AAAA ou AAAA/MM ou AAAA-MM
    mesesList.sort((a, b) => {
      const parseMes = (m: string) => {
        const parts = m.split(/[/-]/)
        if (parts.length === 2) {
          if (parts[1].length === 4) return parseInt(parts[1], 10) * 100 + parseInt(parts[0], 10)
          if (parts[0].length === 4) return parseInt(parts[0], 10) * 100 + parseInt(parts[1], 10)
        }
        return 0
      }
      return parseMes(a) - parseMes(b)
    })

    const monthBlocks: BalanceteMonthBlock[] = []
    let contaTotalEntradas = 0
    let contaTotalSaidas = 0
    let contaTotalLinhas = 0
    const divergenciasConta: string[] = []

    let saldoAnteriorFechamento: number | undefined = undefined
    let saldoAnteriorFechamentoCalculado: number | undefined = undefined

    for (let mIdx = 0; mIdx < mesesList.length; mIdx++) {
      const mesKey = mesesList[mIdx]
      const rowsDoMes = mesesMap.get(mesKey)!

      // Extrair linhas de saldo de abertura e fechamento
      const linhaAbertura = rowsDoMes.find((r) => r.isSaldoAbertura)
      const linhaFechamento = rowsDoMes.find((r) => r.isSaldoFechamento)
      const linhasMovimento = rowsDoMes.filter((r) => !r.isSpecialRow)

      let saldoAberturaInf: number | undefined = undefined
      if (linhaAbertura) {
        saldoAberturaInf = linhaAbertura.saldo !== 0 ? linhaAbertura.saldo : linhaAbertura.deposito
      }

      let saldoFechamentoInf: number | undefined = undefined
      if (linhaFechamento) {
        saldoFechamentoInf =
          linhaFechamento.saldo !== 0 ? linhaFechamento.saldo : linhaFechamento.deposito
      }

      let entradasMes = 0
      let saidasMes = 0

      for (const r of linhasMovimento) {
        entradasMes += r.deposito
        saidasMes += r.pagamento
      }

      // Base para o saldo calculado
      const saldoBase =
        saldoAberturaInf !== undefined
          ? saldoAberturaInf
          : saldoAnteriorFechamentoCalculado !== undefined
            ? saldoAnteriorFechamentoCalculado
            : 0

      const saldoCalculado = saldoBase + entradasMes - saidasMes

      let divergenciaCalculada = false
      let divergenciaDescricao = ''

      // 1. Validar se o saldo de fechamento informado bate com o saldo calculado
      if (saldoFechamentoInf !== undefined) {
        const diff = Math.abs(saldoFechamentoInf - saldoCalculado)
        if (diff > 0.05) {
          divergenciaCalculada = true
          divergenciaDescricao = `Saldo fechamento informado (R$ ${saldoFechamentoInf.toFixed(2)}) difere do saldo calculado (R$ ${saldoCalculado.toFixed(2)}, dif R$ ${diff.toFixed(2)}).`
          const aviso = `[${contaNome}] Mês ${mesKey}: ${divergenciaDescricao}`
          divergenciasConta.push(aviso)
          avisosCadeia.push(aviso)
        }
      }

      // 2. Validar cadeia: saldo final do mês N deve bater com saldo de abertura do mês N+1
      if (saldoAnteriorFechamento !== undefined && saldoAberturaInf !== undefined) {
        const diffCadeia = Math.abs(saldoAnteriorFechamento - saldoAberturaInf)
        if (diffCadeia > 0.05) {
          const avisoCadeia = `[${contaNome}] Quebra de cadeia: Fechamento do mês anterior (R$ ${saldoAnteriorFechamento.toFixed(2)}) difere da Abertura do mês ${mesKey} (R$ ${saldoAberturaInf.toFixed(2)}, dif R$ ${diffCadeia.toFixed(2)}).`
          divergenciasConta.push(avisoCadeia)
          avisosCadeia.push(avisoCadeia)
        }
      }

      saldoAnteriorFechamento =
        saldoFechamentoInf !== undefined ? saldoFechamentoInf : saldoCalculado
      saldoAnteriorFechamentoCalculado = saldoCalculado

      contaTotalEntradas += entradasMes
      contaTotalSaidas += saidasMes
      contaTotalLinhas += linhasMovimento.length

      monthBlocks.push({
        mesProd: mesKey,
        conta: contaNome,
        saldoAberturaInformado: saldoAberturaInf,
        saldoFechamentoInformado: saldoFechamentoInf,
        saldoCalculado,
        totalEntradas: entradasMes,
        totalSaidas: saidasMes,
        lancamentosCount: linhasMovimento.length,
        linhas: linhasMovimento,
        divergenciaCalculada,
        divergenciaDescricao,
      })
    }

    const primeiroBloco = monthBlocks[0]
    const ultimoBloco = monthBlocks[monthBlocks.length - 1]

    contasSummary.push({
      contaOriginal: contaNome,
      meses: monthBlocks,
      totalLinhas: contaTotalLinhas,
      totalEntradas: contaTotalEntradas,
      totalSaidas: contaTotalSaidas,
      saldoInicialGeral: primeiroBloco?.saldoAberturaInformado,
      saldoFinalGeral: ultimoBloco?.saldoFechamentoInformado,
      saldoFinalCalculado: ultimoBloco?.saldoCalculado || 0,
      divergenciasCadeia: divergenciasConta,
    })
  })

  // Detectar pares de transferência espelhados entre contas
  // Regra: mesma data, mesmo valor absoluto (saída numa conta e entrada na outra),
  // e descrições indicando transferência/suprimento ou uma das contas no texto.
  const transferPairs = detectTransferPairs(parsedRows)

  const totalTransacoes = parsedRows.filter((r) => !r.isSpecialRow).length

  return {
    rows: parsedRows,
    contas: contasSummary,
    mesesUnicos: Array.from(mesesSet),
    contasUnicas: Array.from(contasSet),
    transferPairs,
    totalTransacoes,
    avisosCadeia,
    errosCriticos: [],
  }
}

/**
 * Identifica pares espelhados de transferências entre contas diferentes na mesma data e valor
 */
export function detectTransferPairs(allRows: BalanceteRawRow[]): BalanceteTransferPair[] {
  const movRows = allRows.filter((r) => !r.isSpecialRow)
  const saidas = movRows.filter((r) => r.pagamento > 0 && r.deposito === 0)
  const entradas = movRows.filter((r) => r.deposito > 0 && r.pagamento === 0)

  const pairs: BalanceteTransferPair[] = []
  const usedEntradaIndices = new Set<number>()
  const usedSaidaIndices = new Set<number>()

  const isTransferDesc = (str: string) => {
    const s = (str || '').toUpperCase()
    return (
      s.includes('TRANSF') ||
      s.includes('SUPRIMENTO') ||
      s.includes('APLICACAO') ||
      s.includes('APLICAÇÃO') ||
      s.includes('RESGATE') ||
      s.includes('DEPOSITO EM CONTA') ||
      s.includes('DEP.') ||
      s.includes('ENTRE CONTAS') ||
      s.includes('CAIXA') ||
      s.includes('BANCO')
    )
  }

  for (const saida of saidas) {
    if (usedSaidaIndices.has(saida.index)) continue

    // Procurar entrada correspondente
    for (const entrada of entradas) {
      if (usedEntradaIndices.has(entrada.index)) continue
      if (saida.conta === entrada.conta) continue // Deve ser entre contas diferentes

      // Mesma data e mesmo valor (tolerância 0.01)
      const mesmaData =
        saida.dataPagto && entrada.dataPagto && saida.dataPagto === entrada.dataPagto
      const mesmoValor = Math.abs(saida.pagamento - entrada.deposito) < 0.01

      if (mesmaData && mesmoValor) {
        // Verificar se descrição ou categoria dá indício de transferência/suprimento
        const temIndicio =
          isTransferDesc(saida.favorecido) ||
          isTransferDesc(entrada.favorecido) ||
          isTransferDesc(saida.categoria) ||
          isTransferDesc(entrada.categoria) ||
          isTransferDesc(saida.subcateg) ||
          isTransferDesc(entrada.subcateg) ||
          saida.favorecido.toUpperCase().includes(entrada.conta.toUpperCase()) ||
          entrada.favorecido.toUpperCase().includes(saida.conta.toUpperCase())

        if (temIndicio) {
          const vinculoId = `balancete_transf_${saida.dataPagto}_${Math.round(saida.pagamento * 100)}_${saida.index}_${entrada.index}`
          pairs.push({
            id: vinculoId,
            data: saida.dataPagto,
            valor: saida.pagamento,
            contaOrigem: saida.conta,
            contaDestino: entrada.conta,
            favorecidoOrigem: saida.favorecido,
            favorecidoDestino: entrada.favorecido,
            linhaSaidaIndex: saida.index,
            linhaEntradaIndex: entrada.index,
          })
          usedSaidaIndices.add(saida.index)
          usedEntradaIndices.add(entrada.index)
          break
        }
      }
    }
  }

  return pairs
}

/**
 * Cria fingerprint única para deduplicação compatível com extrato
 * ${contaId}_${YYYY-MM-DD}_${centavos}_${descNormalizada}
 */
export function buildBalanceteFingerprint(
  contaId: string,
  dataIso: string,
  valor: number,
  descricao: string,
): string {
  const d = (dataIso || '').substring(0, 10)
  const v = Math.round(Math.abs(valor) * 100)
  const descNorm = (descricao || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 40)
  return `${contaId}_${d}_${v}_${descNorm}`
}

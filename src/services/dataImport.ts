import pb from '@/lib/pocketbase/client'
import { isValidCpf, normalizeCpf, normalizeControle } from '@/lib/cpf'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { isRateLimitError, formatImportErrorReason, delay } from '@/services/batchImport'
import { isCompetenciaVencida } from '@/lib/competencia'

export interface ImportTargetField {
  key: string
  label: string
  required?: boolean
  // 'cpf_formato': só formato (5 a 11 dígitos), sem dígitos verificadores; irregular vira aviso
  type?: 'text' | 'number' | 'date' | 'select' | 'bool' | 'cpf' | 'cpf_formato' | 'currency'
  description?: string
}

export interface ImportCollectionDefinition {
  id: string
  collectionName: string
  title: string
  description: string
  isPersonCollection?: boolean // valida CPF estrito se presente
  requiresTitularCpf?: boolean
  fields: ImportTargetField[]
}

export const IMPORTABLE_COLLECTIONS: ImportCollectionDefinition[] = [
  {
    id: 'members',
    collectionName: 'members',
    title: 'Associados Ativos',
    description: 'Quadro ativo de associados com dados cadastrais, bancários e contato.',
    isPersonCollection: true,
    fields: [
      { key: 'controle', label: 'Controle', type: 'number' },
      { key: 'cpf', label: 'CPF', required: true, type: 'cpf' },
      { key: 'nome', label: 'Nome Completo', required: true, type: 'text' },
      { key: 'categoria', label: 'Categoria (1 a 15)', type: 'number' },
      { key: 'dtanasc', label: 'Data de Nascimento', type: 'date' },
      {
        key: 'vinculo',
        label: 'Vínculo (associado/funcionario/diretoria/isencao_adm)',
        type: 'select',
      },
      { key: 'valormensal', label: 'Valor Mensal (R$)', type: 'currency' },
      { key: 'formadesconto', label: 'Forma Desconto (1 a 4)', type: 'number' },
      { key: 'banco', label: 'Banco', type: 'text' },
      { key: 'agencia', label: 'Agência', type: 'text' },
      { key: 'dgagen', label: 'Díg. Agência', type: 'text' },
      { key: 'conta', label: 'Conta', type: 'text' },
      { key: 'dgconta', label: 'Díg. Conta', type: 'text' },
      { key: 'adesao', label: 'Data de Adesão', type: 'date' },
      { key: 'telefone', label: 'Telefone', type: 'text' },
      { key: 'email', label: 'E-mail', type: 'text' },
      { key: 'cep', label: 'CEP', type: 'text' },
      { key: 'endereco', label: 'Endereço', type: 'text' },
      { key: 'numero', label: 'Número', type: 'text' },
      { key: 'compl', label: 'Complemento', type: 'text' },
      { key: 'bairro', label: 'Bairro', type: 'text' },
      { key: 'cidade', label: 'Cidade', type: 'text' },
      { key: 'estado', label: 'UF', type: 'text' },
      { key: 'direito_seguro', label: 'Direito a Seguro', type: 'text' },
      { key: 'captacao', label: 'Captação', type: 'text' },
      { key: 'data_inclusao', label: 'Data Inclusão', type: 'date' },
      { key: 'usuario_inclusao', label: 'Usuário Inclusão', type: 'text' },
      { key: 'data_alteracao', label: 'Data Alteração', type: 'date' },
      { key: 'usuario_alteracao', label: 'Usuário Alteração', type: 'text' },
      { key: 'NUAvebcSCC', label: 'Nº Averb. S.C.C', type: 'text' },
      { key: 'NumCtrlConsigrio', label: 'Nº Ctrl Consignatário', type: 'text' },
    ],
  },
  {
    id: 'excluidos',
    collectionName: 'excluidos',
    title: 'Base de Excluídos',
    description: 'Registros de associados desligados, transferidos ou excluídos com histórico.',
    isPersonCollection: true,
    fields: [
      { key: 'controle', label: 'Controle', type: 'number' },
      { key: 'cpf', label: 'CPF', type: 'cpf' },
      { key: 'nome', label: 'Nome Completo', required: true, type: 'text' },
      { key: 'motivo', label: 'Motivo da Exclusão', required: true, type: 'text' },
      { key: 'data_exclusao', label: 'Data da Exclusão', required: true, type: 'date' },
      { key: 'operador', label: 'Operador que Excluiu', type: 'text' },
      { key: 'categoria', label: 'Categoria', type: 'number' },
      { key: 'dtanasc', label: 'Data de Nascimento', type: 'date' },
      { key: 'valormensal', label: 'Último Valor Mensal (R$)', type: 'currency' },
      { key: 'formadesconto', label: 'Forma Desconto', type: 'number' },
      { key: 'telefone', label: 'Telefone', type: 'text' },
      { key: 'email', label: 'E-mail', type: 'text' },
      { key: 'cidade', label: 'Cidade', type: 'text' },
      { key: 'estado', label: 'UF', type: 'text' },
      { key: 'adesao', label: 'Data Original de Adesão', type: 'date' },
      { key: 'banco', label: 'Banco', type: 'text' },
      { key: 'agencia', label: 'Agência', type: 'text' },
      { key: 'conta', label: 'Conta', type: 'text' },
    ],
  },
  {
    id: 'dependents',
    collectionName: 'dependents',
    title: 'Dependentes',
    description: 'Dependentes e beneficiários vinculados aos associados titulares.',
    isPersonCollection: true,
    requiresTitularCpf: true,
    fields: [
      { key: 'controle', label: 'Controle', type: 'number' },
      { key: 'cpf_titular', label: 'CPF do Titular', required: true, type: 'cpf' },
      { key: 'nome', label: 'Nome do Dependente', required: true, type: 'text' },
      { key: 'cpf_dep', label: 'CPF do Dependente', type: 'cpf' },
      { key: 'grau_parentesco', label: 'Grau de Parentesco (F/P/M/O/T/E/C)', type: 'select' },
      { key: 'situacao', label: 'Situação (D/B/C)', type: 'select' },
      { key: 'telefone', label: 'Telefone', type: 'text' },
      { key: 'email', label: 'E-mail', type: 'text' },
    ],
  },
  {
    id: 'payments',
    collectionName: 'payments',
    title: 'Mensalidades',
    description: 'Lançamentos de cobrança, mensalidades e pagamentos de associados.',
    fields: [
      { key: 'member', label: 'ID ou CPF do Associado', required: true, type: 'text' },
      {
        key: 'mes_referencia',
        label: 'Mês de Referência (YYYY-MM-01 ou AAAAMM)',
        required: true,
        type: 'date',
      },
      { key: 'valor', label: 'Valor (R$)', required: true, type: 'currency' },
      { key: 'desconto', label: 'Desconto (R$)', type: 'currency' },
      { key: 'status', label: 'Status (pago/pendente/atrasado)', required: false, type: 'select' },
      {
        key: 'forma_cobranca',
        label: 'Forma Cobrança (holerite/boleto/debito/cartao)',
        required: false,
        type: 'select',
      },
      { key: 'data_pagamento', label: 'Data Pagamento', type: 'date' },
      { key: 'origem', label: 'Origem', type: 'text' },
      { key: 'asaas_payment_id', label: 'Asaas ID', type: 'text' },
      { key: 'observacao', label: 'Observação', type: 'text' },
    ],
  },
  {
    id: 'member_benefits',
    collectionName: 'member_benefits',
    title: 'Benefícios Vinculados',
    description: 'Vínculo de benefícios concedidos aos associados e seus períodos.',
    fields: [
      { key: 'member', label: 'ID ou CPF do Associado', required: true, type: 'text' },
      { key: 'benefit', label: 'ID do Benefício', required: true, type: 'text' },
      { key: 'data_inicio', label: 'Data Início', type: 'date' },
      { key: 'data_fim', label: 'Data Fim', type: 'date' },
      { key: 'status', label: 'Status (ativo/suspenso/cancelado)', type: 'select' },
    ],
  },
  {
    id: 'appointments',
    collectionName: 'appointments',
    title: 'Agenda de Serviços',
    description: 'Atendimentos de saúde, jurídico, pilates e outros agendamentos.',
    fields: [
      { key: 'service', label: 'ID do Serviço', required: true, type: 'text' },
      { key: 'member', label: 'ID ou CPF do Associado', required: true, type: 'text' },
      { key: 'data_hora', label: 'Data e Hora', required: true, type: 'date' },
      {
        key: 'status',
        label: 'Status (agendado/realizado/cancelado)',
        required: true,
        type: 'select',
      },
      { key: 'observacao', label: 'Observação', type: 'text' },
    ],
  },
  {
    id: 'documents',
    collectionName: 'documents',
    title: 'Documentos Digitalizados',
    description: 'Metadados e referências dos termos e fichas digitalizadas.',
    fields: [
      { key: 'cpf_titular', label: 'CPF do Titular', type: 'cpf' },
      { key: 'tipo', label: 'Tipo de Documento', required: true, type: 'select' },
      { key: 'descricao', label: 'Descrição', type: 'text' },
      { key: 'data_documento', label: 'Data do Documento', type: 'date' },
      { key: 'registrado_por', label: 'Registrado por', type: 'text' },
    ],
  },
  {
    id: 'diretoria',
    collectionName: 'diretoria',
    title: 'Diretoria',
    description: 'Membros da diretoria executiva e conselhos fiscais/deliberativos.',
    isPersonCollection: true,
    fields: [
      { key: 'cpf', label: 'CPF do Membro', required: true, type: 'cpf' },
      {
        key: 'cargo',
        label: 'Cargo (presidente, secretario, tesoureiro...)',
        required: true,
        type: 'select',
      },
      { key: 'data_inicio', label: 'Data Início', type: 'date' },
      { key: 'data_fim', label: 'Data Fim', type: 'date' },
      { key: 'registrado_por', label: 'Registrado por', type: 'text' },
    ],
  },
  {
    id: 'employees',
    collectionName: 'employees',
    title: 'Funcionários',
    description: 'Quadro funcional da associação com matrículas, cargos e remuneração.',
    isPersonCollection: true,
    fields: [
      { key: 'member_cpf', label: 'CPF do Funcionário', required: true, type: 'cpf' },
      { key: 'matricula', label: 'Matrícula', type: 'text' },
      { key: 'cargo', label: 'Cargo', type: 'text' },
      { key: 'salario', label: 'Salário (R$)', type: 'currency' },
      { key: 'data_admissao', label: 'Data Admissão', type: 'date' },
      { key: 'situacao', label: 'Situação (ativo/inativo)', type: 'select' },
      { key: 'observacoes', label: 'Observações', type: 'text' },
    ],
  },
  {
    id: 'services',
    collectionName: 'services',
    title: 'Serviços Cadastrados',
    description: 'Serviços conveniados (advogado, fisioterapia, pilates, massagista, outros).',
    fields: [
      {
        key: 'tipo',
        label: 'Tipo (advogado/pilates/massagista/outros)',
        required: true,
        type: 'select',
      },
      { key: 'prestador', label: 'Prestador / Profissional', required: true, type: 'text' },
      { key: 'descricao', label: 'Descrição', type: 'text' },
      { key: 'dias_semana', label: 'Dias de Atendimento', type: 'text' },
      { key: 'horario', label: 'Horário de Atendimento', type: 'text' },
    ],
  },
  {
    id: 'benefits',
    collectionName: 'benefits',
    title: 'Catálogo de Benefícios',
    description: 'Catálogo de convênios e vantagens disponíveis aos membros.',
    fields: [
      { key: 'nome', label: 'Nome do Benefício', required: true, type: 'text' },
      { key: 'situacao', label: 'Situação (ativo/inativo)', required: true, type: 'select' },
      { key: 'descricao', label: 'Descrição', type: 'text' },
    ],
  },
  {
    id: 'exclusion_reasons',
    collectionName: 'exclusion_reasons',
    title: 'Motivos de Exclusão',
    description: 'Tabela oficial de códigos e motivos de desligamento da associação.',
    fields: [
      { key: 'codigo', label: 'Código do Motivo', required: true, type: 'text' },
      { key: 'descricao', label: 'Descrição do Motivo', required: true, type: 'text' },
      { key: 'controle', label: 'Controle Numérico', type: 'number' },
    ],
  },
  {
    id: 'access_destinations',
    collectionName: 'access_destinations',
    title: 'Controle de Acesso — Código de Destino',
    description: 'Tabela oficial de códigos de destino do prédio (carga única via CSV).',
    fields: [
      { key: 'codigo', label: 'Código do Destino', required: true, type: 'text' },
      { key: 'descricao', label: 'Descrição', required: true, type: 'text' },
      { key: 'agenda', label: 'Agenda (Sim/Não)', type: 'bool' },
      { key: 'operador', label: 'Operador', type: 'text' },
      { key: 'dataCadastro', label: 'Data de Cadastro (AAAAMMDD)', type: 'date' },
    ],
  },
  {
    id: 'access_logs',
    collectionName: 'access_logs',
    title: 'Controle de Acesso — Registros de Entrada/Saída',
    description:
      'Carga única dos registros históricos de acesso (foto anexada depois por CPF, na tela /acesso).',
    fields: [
      { key: 'socio', label: 'Sócio (1=Sócio, 2=Visitante)', type: 'select' },
      { key: 'cpf', label: 'CPF', type: 'cpf_formato' },
      { key: 'nome', label: 'Nome', required: true, type: 'text' },
      { key: 'codigo', label: 'Código do Destino', type: 'text' },
      { key: 'dataEntrada', label: 'Data de Entrada (AAAAMMDD)', type: 'date' },
      { key: 'horaEntrada', label: 'Hora de Entrada', type: 'text' },
      { key: 'dataSaida', label: 'Data de Saída (AAAAMMDD)', type: 'date' },
      { key: 'horaSaida', label: 'Hora de Saída', type: 'text' },
      { key: 'operador', label: 'Operador', type: 'text' },
      { key: 'dataCadastro', label: 'Data de Cadastro (AAAAMMDD)', type: 'date' },
    ],
  },
]

// ==========================================
// PARSERS E NORMALIZADORES ROBUSTOS
// ==========================================

/**
 * Converte data em formatos variados para ISO compatível com PocketBase:
 * Aceita:
 * - DD/MM/AAAA ou DD/MM/AAAA HH:mm(:ss)
 * - YYYY-MM-DD ou YYYY-MM-DDTHH:mm:ss.sssZ
 * - YYYYMMDD (8 dígitos contínuos)
 */
export function parseDateToIso(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined
  const s = String(raw).trim()
  if (!s) return undefined

  // AAAAMM (6 dígitos, ex: 202609 -> 2026-09-01)
  if (/^\d{6}$/.test(s)) {
    const y = s.substring(0, 4)
    const m = s.substring(4, 6)
    const numY = parseInt(y, 10)
    const numM = parseInt(m, 10)
    if (numY >= 1990 && numY <= 2100 && numM >= 1 && numM <= 12) {
      return `${y}-${m}-01 00:00:00.000Z`
    }
  }

  // YYYYMMDD
  if (/^\d{8}$/.test(s)) {
    const y = s.substring(0, 4)
    const m = s.substring(4, 6)
    const d = s.substring(6, 8)
    return `${y}-${m}-${d} 00:00:00.000Z`
  }

  // DD/MM/YYYY com ou sem hora
  const brMatch = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/,
  )
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0')
    const month = brMatch[2].padStart(2, '0')
    const year = brMatch[3]
    const hour = (brMatch[4] || '00').padStart(2, '0')
    const min = (brMatch[5] || '00').padStart(2, '0')
    const sec = (brMatch[6] || '00').padStart(2, '0')
    return `${year}-${month}-${day} ${hour}:${min}:${sec}.000Z`
  }

  // YYYY-MM simples (ex: 2026-09 -> 2026-09-01)
  if (/^\d{4}-\d{2}$/.test(s)) {
    return `${s}-01 00:00:00.000Z`
  }

  // YYYY-MM-DD simples
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `${s} 00:00:00.000Z`
  }

  // Tenta parse via Date
  const parsed = new Date(s)
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString()
  }

  return s
}

/**
 * Normaliza valores monetários e numéricos.
 * Aceita:
 * - "R$ 1.250,50" -> 1250.5
 * - "1250,50" -> 1250.5
 * - "1250.50" -> 1250.5
 * - "10500" (centavos históricos sem vírgula) -> 105.00
 */
export function parseCurrencyToNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined
  let s = String(raw).trim()
  if (!s) return undefined

  s = s.replace(/R\$\s*/gi, '').replace(/\s+/g, '')

  // Formato brasileiro: 1.234,56
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (s.includes(',')) {
    s = s.replace(',', '.')
  }

  const num = parseFloat(s)
  if (isNaN(num)) return undefined

  // Detecção heurística de centavos inteiros (ex: mensalidade histórica 10500 => 105)
  // Proteção: NÃO aplicar a números no padrão de competência AAAAMM (ex: 202609)
  const isAaaamm =
    /^\d{6}$/.test(s) &&
    (() => {
      const ano = parseInt(s.substring(0, 4), 10)
      const mes = parseInt(s.substring(4, 6), 10)
      return ano >= 1990 && ano <= 2100 && mes >= 1 && mes <= 12
    })()

  if (num > 5000 && !s.includes('.') && !isAaaamm) {
    return Math.round((num / 100) * 100) / 100
  }

  return Math.round(num * 100) / 100
}

/**
 * Normaliza categoria de militar (número ou nome por extenso)
 */
export function parseCategoria(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined
  const s = String(raw).trim()
  if (!s) return undefined

  const digits = s.replace(/\D/g, '')
  if (digits && Number(digits) >= 1 && Number(digits) <= 15) {
    return Number(digits)
  }

  const upper = s.toUpperCase()
  const matched = CATEGORIAS_OFICIAIS.find(
    (c) => c.label.toUpperCase() === upper || upper.includes(c.label.toUpperCase()),
  )
  return matched ? matched.numero : undefined
}

/**
 * Normaliza booleano (Sim, Não, True, False, 1, 0)
 */
export function parseBoolean(raw: unknown): boolean {
  if (raw === true || raw === false) return raw
  const s = String(raw || '')
    .trim()
    .toLowerCase()
  return s === 'sim' || s === 'true' || s === '1' || s === 's' || s === 'yes'
}

// ==========================================
// DETECÇÃO AUTOMÁTICA DE SEPARADOR E PARSER CSV
// ==========================================

export interface ParsedCsvResult {
  headers: string[]
  rows: Record<string, string>[]
  totalLines: number
  delimiter: ';' | ',' | '\t'
}

export function parseCsvText(text: string): ParsedCsvResult {
  // Remove BOM se presente
  let cleanText = text
  if (cleanText.charCodeAt(0) === 0xfeff) {
    cleanText = cleanText.slice(1)
  }

  // Detecta quebra de linha
  const rawLines = cleanText.split(/\r?\n/)
  const lines = rawLines.filter((l) => l.trim().length > 0)

  if (lines.length < 2) {
    throw new Error(
      'O arquivo CSV deve conter no mínimo uma linha de cabeçalho e uma linha de dados.',
    )
  }

  // Detecção de delimitador na primeira linha
  const firstLine = lines[0]
  const countSemicolon = (firstLine.match(/;/g) || []).length
  const countComma = (firstLine.match(/,/g) || []).length
  const countTab = (firstLine.match(/\t/g) || []).length

  let delimiter: ';' | ',' | '\t' = ';'
  if (countTab > countSemicolon && countTab > countComma) {
    delimiter = '\t'
  } else if (countComma > countSemicolon) {
    delimiter = ','
  }

  // Split respeitando aspas
  const splitLine = (rawLine: string): string[] => {
    // Normaliza linhas DUPLAMENTE ESCAPADAS: a linha inteira vem embrulhada em
    // aspas com as aspas internas duplicadas, ex.: "1,""DESCRICAO, COM VIRGULA"",1,ADM,20150610"
    // Um parser padrão lê isso como UMA célula só (ou menos colunas). Desfaz o
    // escape externo antes do parse: remove as aspas da ponta e converte "" em ".
    let line = rawLine
    const trimmed = line.trim()
    if (
      trimmed.length >= 2 &&
      trimmed.startsWith('"') &&
      trimmed.endsWith('"') &&
      trimmed.includes('""')
    ) {
      line = trimmed.slice(1, -1).replace(/""/g, '"')
      // Se após o unescape a linha ainda não tiver delimitadores, era só um campo
      // com aspas literais — mantém como está (o split abaixo lida com o caso).
    }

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
        result.push(current.trim().replace(/^["']|["']$/g, ''))
        current = ''
      } else {
        current += char
      }
    }
    result.push(current.trim().replace(/^["']|["']$/g, ''))
    return result
  }

  const headers = splitLine(lines[0])

  const rows: Record<string, string>[] = []
  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i])
    const rowObj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      rowObj[h] = cols[idx] !== undefined ? cols[idx] : ''
    })
    rows.push(rowObj)
  }

  return {
    headers,
    rows,
    totalLines: rows.length,
    delimiter,
  }
}

// ==========================================
// MAPEAMENTO AUTOMÁTICO INTELIGENTE
// ==========================================

export function autoMapColumns(
  collectionDef: ImportCollectionDefinition,
  csvHeaders: string[],
): Record<string, string> {
  const mapping: Record<string, string> = {}

  const normalizeToken = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')

  for (const field of collectionDef.fields) {
    const fieldNorm = normalizeToken(field.key)
    const labelNorm = normalizeToken(field.label)

    // Busca exata ou por alias comum
    const match = csvHeaders.find((header) => {
      const hNorm = normalizeToken(header)
      if (hNorm === fieldNorm || hNorm === labelNorm) return true

      // Aliases comuns de CPF
      if (
        field.key === 'cpf' &&
        (hNorm === 'documento' || hNorm === 'cpfcnpj' || hNorm === 'cpfassociado')
      )
        return true
      if (
        field.key === 'cpf_titular' &&
        (hNorm === 'cpftitular' || hNorm === 'titularcpf' || hNorm === 'cpf')
      )
        return true
      if (field.key === 'cpf_dep' && (hNorm === 'cpfdependente' || hNorm === 'cpfdep')) return true

      // Aliases de Nome
      if (
        field.key === 'nome' &&
        (hNorm === 'nomecompleto' || hNorm === 'associado' || hNorm === 'nomedoassociado')
      )
        return true

      // Aliases de Controle
      if (
        field.key === 'controle' &&
        (hNorm === 'matricula' || hNorm === 'codcontrole' || hNorm === 'codigo')
      )
        return true

      // Aliases de Data
      if (
        field.key === 'dtanasc' &&
        (hNorm === 'nascimento' || hNorm === 'datanascimento' || hNorm === 'dtnasc')
      )
        return true
      if (field.key === 'adesao' && (hNorm === 'dataadesao' || hNorm === 'dtadesao')) return true
      if (field.key === 'data_exclusao' && (hNorm === 'dataexclusao' || hNorm === 'dtexclusao'))
        return true

      // Aliases de Motivo
      if (field.key === 'motivo' && (hNorm === 'motivoexclusao' || hNorm === 'motivodesligamento'))
        return true

      // Aliases de Descrição (Controle de Acesso — Código de Destino)
      if (field.key === 'descricao' && collectionDef.id === 'access_destinations') {
        return (
          hNorm === 'descricaododestino' ||
          hNorm === 'descricaodestino' ||
          hNorm === 'descricaodomotivo' ||
          hNorm === 'descricaomotivo'
        )
      }

      // Aliases de Código do Destino (Controle de Acesso)
      if (field.key === 'codigo' && collectionDef.id === 'access_destinations') {
        return (
          hNorm === 'codigododestino' ||
          hNorm === 'codigodestino' ||
          hNorm === 'coddestino' ||
          hNorm === 'destino'
        )
      }

      // Aliases de Operador (Controle de Acesso)
      if (field.key === 'operador' && collectionDef.id === 'access_destinations') {
        return (
          hNorm === 'operadordodestino' ||
          hNorm === 'operadordestino' ||
          hNorm === 'usuariocadastro' ||
          hNorm === 'usuariodocadastro'
        )
      }

      // Aliases de Agenda (Controle de Acesso)
      if (field.key === 'agenda' && collectionDef.id === 'access_destinations') {
        return hNorm === 'agendadodestino' || hNorm === 'agendadestino'
      }

      // Aliases de Data de Cadastro (Controle de Acesso)
      if (field.key === 'dataCadastro') {
        return hNorm === 'datacadastro' || hNorm === 'dtcadastro' || hNorm === 'datacad'
      }

      // Aliases de Sócio (Controle de Acesso — Registros de Acesso)
      if (field.key === 'socio' && collectionDef.id === 'access_logs') {
        return hNorm === 'sociovistante' || hNorm === 'tiposocio'
      }

      // Aliases de Data/Hora de Entrada/Saída (Controle de Acesso — Registros)
      if (field.key === 'dataEntrada' && collectionDef.id === 'access_logs') {
        return hNorm === 'dataentrada' || hNorm === 'dtentrada'
      }
      if (field.key === 'horaEntrada' && collectionDef.id === 'access_logs') {
        return hNorm === 'horaentrada' || hNorm === 'horentrada'
      }
      if (field.key === 'dataSaida' && collectionDef.id === 'access_logs') {
        return hNorm === 'datasaida' || hNorm === 'dtsaida'
      }
      if (field.key === 'horaSaida' && collectionDef.id === 'access_logs') {
        return hNorm === 'horasaida' || hNorm === 'horsaida'
      }

      // Aliases de Valor
      if (
        field.key === 'valormensal' &&
        (hNorm === 'valor' || hNorm === 'mensalidade' || hNorm === 'valormensalidade')
      )
        return true

      // Aliases de Mês de Referência
      if (
        field.key === 'mes_referencia' &&
        (hNorm === 'mes' ||
          hNorm === 'referencia' ||
          hNorm === 'mesref' ||
          hNorm === 'mesreferencia' ||
          hNorm === 'competencia')
      )
        return true

      // Aliases de Forma de Cobrança
      if (
        field.key === 'forma_cobranca' &&
        (hNorm === 'formacobranca' ||
          hNorm === 'formapagamento' ||
          hNorm === 'meiopagamento' ||
          hNorm === 'forma' ||
          hNorm === 'formadesconto')
      )
        return true

      // Aliases de Status
      if (
        field.key === 'status' &&
        (hNorm === 'status' || hNorm === 'situacao' || hNorm === 'statuspagamento')
      )
        return true

      // Aliases de Data Pagamento
      if (
        field.key === 'data_pagamento' &&
        (hNorm === 'datapagamento' ||
          hNorm === 'datapag' ||
          hNorm === 'dtpag' ||
          hNorm === 'dtpagamento' ||
          hNorm === 'datavencimento')
      )
        return true

      // Aliases de Origem (ex.: CODIGO do arquivo de retorno/mensalidade)
      if (
        field.key === 'origem' &&
        (hNorm === 'origem' ||
          hNorm === 'codigo' ||
          hNorm === 'cod' ||
          hNorm === 'codpagamento' ||
          hNorm === 'codorigem')
      )
        return true

      return false
    })

    if (match) {
      mapping[field.key] = match
    }
  }

  return mapping
}

// ==========================================
// VALIDAÇÃO PRÉVIA DE LINHAS
// ==========================================

export interface RowValidationError {
  lineIndex: number // 1-based (cabeçalho = 1, primeira linha de dados = 2)
  fieldKey: string
  fieldLabel: string
  severity: 'error' | 'warning'
  message: string
  value: string
  rawRow: Record<string, string>
}

export interface ValidationSummary {
  totalRows: number
  validRowsCount: number
  errorRowsCount: number
  warningRowsCount: number
  errors: RowValidationError[]
  /**
   * Estatísticas exclusivas para a coleção payments (Mensalidades)
   */
  paymentsPreview?: {
    novasCriadas: number
    relacionadasAtualizadas: number
    jaPagasNaoDuplicadas: number
    excluidosCriados?: number
    cpfNaoEncontradoCount?: number
    excecoesInfo: {
      lineIndex: number
      cpfOrId: string
      nomeAssociado?: string
      mesReferencia: string
      motivo: string
      tipo: 'ja_paga' | 'pendente_atualizar' | 'nova' | 'excluido' | 'cpf_nao_encontrado'
    }[]
  }
  /**
   * Estatísticas exclusivas para a coleção members (Associados Ativos)
   */
  membersPreview?: {
    novosCriados: number
    jaCadastradosAtualizados: number
    excecoesInfo: {
      lineIndex: number
      cpf: string
      controle?: number
      nomeAssociado: string
      motivo: string
      tipo: 'atualizacao' | 'novo'
    }[]
  }
  /**
   * Estatísticas exclusivas para a coleção dependents (Dependentes)
   */
  dependentsPreview?: {
    novosCriados: number
    jaCadastradosAtualizados: number
    excecoesInfo: {
      lineIndex: number
      cpfDep?: string
      cpfTitular: string
      controle?: number
      nomeDependente: string
      motivo: string
      tipo: 'atualizacao' | 'novo'
    }[]
  }
}

export async function validateImportRows(
  collectionDef: ImportCollectionDefinition,
  rows: Record<string, string>[],
  mappings: Record<string, string>,
): Promise<ValidationSummary> {
  const errors: RowValidationError[] = []
  const errorRowIndices = new Set<number>()
  const warningRowIndices = new Set<number>()

  rows.forEach((row, idx) => {
    const lineIndex = idx + 2 // Linha 1 é cabeçalho

    for (const field of collectionDef.fields) {
      const csvCol = mappings[field.key]
      const rawVal = csvCol ? row[csvCol] : undefined
      const cleanVal = rawVal !== undefined ? String(rawVal).trim() : ''

      // 1. Campo obrigatório faltando
      if (field.required) {
        if (!csvCol) {
          // Coluna não mapeada: erro de configuração do mapeamento, não do dado
          if (lineIndex === 2) {
            errors.push({
              lineIndex,
              fieldKey: field.key,
              fieldLabel: field.label,
              severity: 'error',
              message: `Coluna não mapeada — associe manualmente a coluna do CSV ao campo "${field.label}"`,
              value: '',
              rawRow: row,
            })
          }
          errorRowIndices.add(lineIndex)
          continue
        }
        if (!cleanVal) {
          // Coluna mapeada, mas valor vazio nesta linha
          errors.push({
            lineIndex,
            fieldKey: field.key,
            fieldLabel: field.label,
            severity: 'error',
            message: `Campo obrigatório "${field.label}" está em branco`,
            value: cleanVal,
            rawRow: row,
          })
          errorRowIndices.add(lineIndex)
          continue
        }
      }

      // Se não preenchido e opcional, pula regras de formato
      if (!cleanVal) continue

      // 2a. CPF de registro de acesso: apenas formato (5 a 11 dígitos), sem dígitos verificadores.
      // Irregular não bloqueia: vira aviso e a linha é gravada como está.
      if (field.type === 'cpf_formato') {
        const semMascara = cleanVal.replace(/[.\-/\s]/g, '')
        if (!/^\d{5,11}$/.test(semMascara)) {
          errors.push({
            lineIndex,
            fieldKey: field.key,
            fieldLabel: field.label,
            severity: 'warning',
            message: `CPF inválido — gravado como está, conferir (${cleanVal})`,
            value: cleanVal,
            rawRow: row,
          })
          warningRowIndices.add(lineIndex)
        }
      }

      // 2. Validação estrita de CPF
      if (field.type === 'cpf') {
        const cleanCpf = normalizeCpf(cleanVal)
        if (!isValidCpf(cleanCpf)) {
          // Se for coleção de pessoas e campo required (ex: associado ativo), erro impeditivo
          const isStrict = field.required || collectionDef.isPersonCollection
          errors.push({
            lineIndex,
            fieldKey: field.key,
            fieldLabel: field.label,
            severity: isStrict ? 'error' : 'warning',
            message: `CPF inválido (${cleanVal})`,
            value: cleanVal,
            rawRow: row,
          })
          if (isStrict) {
            errorRowIndices.add(lineIndex)
          } else {
            warningRowIndices.add(lineIndex)
          }
        }
      }

      // 3. Validação de Data
      if (field.type === 'date') {
        const iso = parseDateToIso(cleanVal)
        if (!iso) {
          errors.push({
            lineIndex,
            fieldKey: field.key,
            fieldLabel: field.label,
            severity: field.required ? 'error' : 'warning',
            message: `Data com formato inválido ("${cleanVal}")`,
            value: cleanVal,
            rawRow: row,
          })
          if (field.required) errorRowIndices.add(lineIndex)
          else warningRowIndices.add(lineIndex)
        }
      }

      // 4. Validação de Categoria (se aplicável)
      if (field.key === 'categoria') {
        const catNum = parseCategoria(cleanVal)
        if (catNum === undefined) {
          errors.push({
            lineIndex,
            fieldKey: field.key,
            fieldLabel: field.label,
            severity: 'warning',
            message: `Categoria militar não reconhecida ("${cleanVal}")`,
            value: cleanVal,
            rawRow: row,
          })
          warningRowIndices.add(lineIndex)
        }
      }
    }
  })

  // Se for a coleção payments (Mensalidades), realiza pré-análise de deduplicação
  // Proteção contra mapeamento acidental da mesma coluna para 'valor' e 'mes_referencia'
  if (collectionDef.id === 'payments') {
    const valorCol = mappings['valor']
    const mesRefCol = mappings['mes_referencia']
    if (valorCol && mesRefCol && valorCol === mesRefCol) {
      errors.push({
        lineIndex: 1,
        fieldKey: 'valor',
        fieldLabel: 'Valor / Mês de Referência',
        severity: 'warning',
        message: `Aviso de mapeamento: A mesma coluna "${valorCol}" foi mapeada tanto para "Valor" quanto para "Mês de Referência". Verifique o mapeamento das colunas para evitar gravar competências como valores.`,
        value: valorCol,
        rawRow: rows[0] || {},
      })
      warningRowIndices.add(1)
    }
  }

  let paymentsPreview: ValidationSummary['paymentsPreview'] = undefined

  if (collectionDef.id === 'payments') {
    let novasCriadas = 0
    let relacionadasAtualizadas = 0
    let jaPagasNaoDuplicadas = 0
    const excecoesInfo: NonNullable<ValidationSummary['paymentsPreview']>['excecoesInfo'] = []

    const memberCol = mappings['member']
    const mesRefCol = mappings['mes_referencia']

    // 1. Extrair os identificadores/CPFs dos associados
    const identifiers = new Set<string>()
    rows.forEach((r, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return // Pula se linha tem erro bloqueante
      const val = memberCol ? String(r[memberCol] || '').trim() : ''
      if (!val) return
      identifiers.add(val)
      const cleanCpf = normalizeCpf(val)
      if (cleanCpf) identifiers.add(cleanCpf)
    })

    // 2. Buscar members no banco por ID ou CPF
    const memberMap = new Map<string, { id: string; cpf: string; nome: string }>()
    const idList = Array.from(identifiers)
    const CHUNK_SIZE = 40

    for (let i = 0; i < idList.length; i += CHUNK_SIZE) {
      const chunk = idList.slice(i, i + CHUNK_SIZE)
      const orFilters = chunk
        .map((item) => {
          const clean = normalizeCpf(item)
          if (clean && clean.length === 11) {
            return `cpf = '${clean}' || id = '${item}'`
          }
          return `id = '${item}' || cpf = '${item}'`
        })
        .join(' || ')

      try {
        const found = await pb.collection('members').getFullList({
          filter: orFilters,
          fields: 'id,cpf,nome',
          requestKey: null,
        })
        found.forEach((m) => {
          const mInfo = { id: m.id, cpf: normalizeCpf(m.cpf), nome: m.nome || '' }
          memberMap.set(m.id, mInfo)
          if (mInfo.cpf) memberMap.set(mInfo.cpf, mInfo)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar membros para prévia:', err)
      }
    }

    // 2.1 Buscar identificadores não localizados em members na coleção `excluidos`
    const excluidosMap = new Map<
      string,
      { id: string; cpf: string; nome: string; motivo?: string; data_exclusao?: string }
    >()
    const missingInMembers = idList.filter(
      (item) => !memberMap.has(item) && !memberMap.has(normalizeCpf(item)),
    )

    for (let i = 0; i < missingInMembers.length; i += CHUNK_SIZE) {
      const chunk = missingInMembers.slice(i, i + CHUNK_SIZE)
      const orFilters = chunk
        .map((item) => {
          const clean = normalizeCpf(item)
          if (clean && clean.length === 11) {
            return `cpf = '${clean}' || id = '${item}'`
          }
          return `id = '${item}' || cpf = '${item}'`
        })
        .join(' || ')

      try {
        const found = await pb.collection('excluidos').getFullList({
          filter: orFilters,
          fields: 'id,cpf,nome,motivo,data_exclusao',
          requestKey: null,
        })
        found.forEach((e) => {
          const eInfo = {
            id: e.id,
            cpf: normalizeCpf(e.cpf),
            nome: e.nome || '',
            motivo: e.motivo || '',
            data_exclusao: e.data_exclusao || '',
          }
          excluidosMap.set(e.id, eInfo)
          if (eInfo.cpf) excluidosMap.set(eInfo.cpf, eInfo)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar excluídos para prévia:', err)
      }
    }

    // 3. Buscar mensalidades existentes para os membros encontrados
    const uniqueMemberIds = Array.from(new Set(Array.from(memberMap.values()).map((m) => m.id)))
    const existingPaymentsByMember = new Map<
      string,
      Array<{ id: string; member: string; mes_referencia: string; status: string; valor: number }>
    >()

    for (let i = 0; i < uniqueMemberIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueMemberIds.slice(i, i + CHUNK_SIZE)
      const orFilter = chunk.map((mid) => `member = '${mid}'`).join(' || ')
      try {
        const found = await pb.collection('payments').getFullList({
          filter: orFilter,
          fields: 'id,member,mes_referencia,status,valor',
          requestKey: null,
        })
        found.forEach((p) => {
          const list = existingPaymentsByMember.get(p.member) || []
          list.push({
            id: p.id,
            member: p.member,
            mes_referencia: p.mes_referencia || '',
            status: p.status,
            valor: Number(p.valor) || 0,
          })
          existingPaymentsByMember.set(p.member, list)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar pagamentos para prévia:', err)
      }
    }

    // 4. Classificar cada linha do CSV
    // Acompanha linhas já consumidas nesta própria rodada para manter integridade
    const matchedPaymentIdsInPreview = new Set<string>()
    let excluidosCriados = 0
    let cpfNaoEncontradoCount = 0

    rows.forEach((row, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return

      const rawMemberVal = memberCol ? String(row[memberCol] || '').trim() : ''
      const cleanCpf = normalizeCpf(rawMemberVal)
      const memberInfo =
        memberMap.get(rawMemberVal) || (cleanCpf ? memberMap.get(cleanCpf) : undefined)
      const excluidoInfo = !memberInfo
        ? excluidosMap.get(rawMemberVal) || (cleanCpf ? excluidosMap.get(cleanCpf) : undefined)
        : undefined

      const rawMesRef = mesRefCol ? String(row[mesRefCol] || '').trim() : ''
      const parsedIso = parseDateToIso(rawMesRef)
      const yearMonth = parsedIso ? parsedIso.substring(0, 7) : ''

      // Caso 1: Encontrado em excluidos
      if (excluidoInfo) {
        excluidosCriados++
        const dtFmt = excluidoInfo.data_exclusao
          ? new Date(excluidoInfo.data_exclusao).toLocaleDateString('pt-BR')
          : 'data não informada'
        const motFmt = excluidoInfo.motivo || 'motivo não informado'
        excecoesInfo.push({
          lineIndex,
          cpfOrId: cleanCpf || rawMemberVal,
          nomeAssociado: excluidoInfo.nome,
          mesReferencia: yearMonth || rawMesRef,
          motivo: `Associado excluído (${motFmt} em ${dtFmt}) — será registrado pagamento sem vínculo com status pago`,
          tipo: 'excluido',
        })
        return
      }

      // Caso 2: Não encontrado em members nem em excluidos
      if (!memberInfo) {
        cpfNaoEncontradoCount++
        const rawNome =
          row['nome'] || row['NOME'] || row['Nome'] || row['associado'] || row['ASSOCIADO'] || ''
        excecoesInfo.push({
          lineIndex,
          cpfOrId: cleanCpf || rawMemberVal,
          nomeAssociado: rawNome,
          mesReferencia: yearMonth || rawMesRef,
          motivo:
            'CPF não encontrado nem em associados ativos nem em excluídos — não será criado lançamento',
          tipo: 'cpf_nao_encontrado',
        })
        return
      }

      if (!yearMonth) {
        novasCriadas++
        return
      }

      const memberPayments = existingPaymentsByMember.get(memberInfo.id) || []
      const monthPayments = memberPayments.filter((p) =>
        p.mes_referencia ? p.mes_referencia.startsWith(yearMonth) : false,
      )

      // A) Se existe alguma já paga
      const alreadyPaid = monthPayments.find((p) => p.status === 'pago')
      if (alreadyPaid) {
        jaPagasNaoDuplicadas++
        excecoesInfo.push({
          lineIndex,
          cpfOrId: rawMemberVal,
          nomeAssociado: memberInfo.nome,
          mesReferencia: yearMonth,
          motivo: 'Já paga no sistema — não duplicada',
          tipo: 'ja_paga',
        })
        return
      }

      // B) Se existe e está pendente/atrasada -> relacionar/atualizar
      const pendingPayment = monthPayments.find(
        (p) =>
          (p.status === 'pendente' || p.status === 'atrasado') &&
          !matchedPaymentIdsInPreview.has(p.id),
      )

      if (pendingPayment) {
        matchedPaymentIdsInPreview.add(pendingPayment.id)
        relacionadasAtualizadas++

        // Regra do projeto: CODIGO indica a FORMA de cobrança, não quitação — só data_pagamento presente define status 'pago'
        const dataPagCol = mappings['data_pagamento']
        const hasDataPag = dataPagCol && Boolean(String(row[dataPagCol] || '').trim())

        const willBePaid = Boolean(hasDataPag)
        const motivo = willBePaid
          ? 'Mensalidade pendente localizada — será quitada (pago, data informada)'
          : isCompetenciaVencida(parsedIso || rawMesRef)
            ? 'Mensalidade pendente localizada — será atualizada como atrasado (sem data de pagamento)'
            : 'Mensalidade pendente localizada — será atualizada como pendente (sem data de pagamento)'

        excecoesInfo.push({
          lineIndex,
          cpfOrId: rawMemberVal,
          nomeAssociado: memberInfo.nome,
          mesReferencia: yearMonth,
          motivo,
          tipo: 'pendente_atualizar',
        })
        return
      }

      // C) Não existe nenhuma para este mês -> criar nova
      novasCriadas++
    })

    paymentsPreview = {
      novasCriadas,
      relacionadasAtualizadas,
      jaPagasNaoDuplicadas,
      excluidosCriados,
      cpfNaoEncontradoCount,
      excecoesInfo,
    }
  }

  // Se for a coleção members (Associados Ativos), realiza pré-análise de duplicidade
  // para identificar registros que serão atualizados vs novos que serão criados
  let membersPreview: ValidationSummary['membersPreview'] = undefined

  if (collectionDef.id === 'members') {
    let novosCriados = 0
    let jaCadastradosAtualizados = 0
    const excecoesInfo: NonNullable<ValidationSummary['membersPreview']>['excecoesInfo'] = []

    const cpfCol = mappings['cpf']
    const controleCol = mappings['controle']
    const nomeCol = mappings['nome']

    // 1. Extrair CPFs e Controles válidos das linhas sem erros bloqueantes
    const allCpfs = new Set<string>()
    const allControles = new Set<number>()

    rows.forEach((r, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return

      const rawCpf = cpfCol ? String(r[cpfCol] || '').trim() : ''
      const cleanCpf = normalizeCpf(rawCpf)
      if (cleanCpf && isValidCpf(cleanCpf)) {
        allCpfs.add(cleanCpf)
      }

      const rawControle = controleCol ? String(r[controleCol] || '').trim() : ''
      const cleanCtrl = normalizeControle(rawControle)
      if (cleanCtrl !== undefined && cleanCtrl > 0) {
        allControles.add(cleanCtrl)
      }
    })

    // 2. Buscar members no banco por CPF e por Controle
    const existingByCpf = new Map<
      string,
      { id: string; cpf: string; controle?: number; nome: string }
    >()
    const existingByControle = new Map<
      number,
      { id: string; cpf: string; controle?: number; nome: string }
    >()

    const cpfList = Array.from(allCpfs)
    const controleList = Array.from(allControles)
    const CHUNK_SIZE = 40

    for (let i = 0; i < cpfList.length; i += CHUNK_SIZE) {
      const chunk = cpfList.slice(i, i + CHUNK_SIZE)
      const orFilter = chunk.map((c) => `cpf = '${c}'`).join(' || ')
      try {
        const found = await pb.collection('members').getFullList({
          filter: orFilter,
          fields: 'id,cpf,controle,nome',
          requestKey: null,
        })
        found.forEach((m) => {
          const norm = normalizeCpf(m.cpf)
          const info = {
            id: m.id,
            cpf: norm,
            controle: normalizeControle(m.controle),
            nome: m.nome || '',
          }
          if (norm) existingByCpf.set(norm, info)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar membros por CPF:', err)
      }
    }

    for (let i = 0; i < controleList.length; i += CHUNK_SIZE) {
      const chunk = controleList.slice(i, i + CHUNK_SIZE)
      const orFilter = chunk.map((c) => `controle = ${c}`).join(' || ')
      try {
        const found = await pb.collection('members').getFullList({
          filter: orFilter,
          fields: 'id,cpf,controle,nome',
          requestKey: null,
        })
        found.forEach((m) => {
          const ctrl = normalizeControle(m.controle)
          const norm = normalizeCpf(m.cpf)
          const info = {
            id: m.id,
            cpf: norm,
            controle: ctrl,
            nome: m.nome || '',
          }
          if (ctrl) existingByControle.set(ctrl, info)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar membros por Controle:', err)
      }
    }

    // 3. Classificar cada linha como 'novo' ou 'atualizacao'
    rows.forEach((row, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return

      const rawCpf = cpfCol ? String(row[cpfCol] || '').trim() : ''
      const cleanCpf = normalizeCpf(rawCpf)
      const rawControle = controleCol ? String(row[controleCol] || '').trim() : ''
      const cleanCtrl = normalizeControle(rawControle)
      const rawNome = (nomeCol ? row[nomeCol] : '') || row['nome'] || row['NOME'] || ''

      const existingRecord =
        (cleanCpf ? existingByCpf.get(cleanCpf) : undefined) ||
        (cleanCtrl ? existingByControle.get(cleanCtrl) : undefined)

      if (existingRecord) {
        jaCadastradosAtualizados++
        const matchedByKey =
          cleanCpf && existingByCpf.has(cleanCpf) ? `CPF ${cleanCpf}` : `Controle ${cleanCtrl}`
        excecoesInfo.push({
          lineIndex,
          cpf: cleanCpf || existingRecord.cpf,
          controle: cleanCtrl ?? existingRecord.controle,
          nomeAssociado: existingRecord.nome || rawNome,
          motivo: `Associado já cadastrado (${matchedByKey}) — será atualizado`,
          tipo: 'atualizacao',
        })
      } else {
        novosCriados++
      }
    })

    membersPreview = {
      novosCriados,
      jaCadastradosAtualizados,
      excecoesInfo,
    }
  }

  // Se for a coleção dependents (Dependentes), realiza pré-análise de duplicidade
  // Cascata: 1) cpf_dep + cpf_titular; 2) controle + cpf_titular; 3) nome exato + cpf_titular
  let dependentsPreview: ValidationSummary['dependentsPreview'] = undefined

  if (collectionDef.id === 'dependents') {
    let novosCriados = 0
    let jaCadastradosAtualizados = 0
    const excecoesInfo: NonNullable<ValidationSummary['dependentsPreview']>['excecoesInfo'] = []

    const cpfTitularCol = mappings['cpf_titular']
    const cpfDepCol = mappings['cpf_dep']
    const controleCol = mappings['controle']
    const nomeCol = mappings['nome']

    // 1. Coletar CPFs de titulares para carregar todos os dependentes deles em lote
    const titularCpfs = new Set<string>()

    rows.forEach((r, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return

      const rawTitular = cpfTitularCol ? String(r[cpfTitularCol] || '').trim() : ''
      const cleanTitular = normalizeCpf(rawTitular)
      if (cleanTitular) {
        titularCpfs.add(cleanTitular)
      }
    })

    // 2. Buscar dependentes existentes no banco em lote indexados por cpf_titular
    const titularList = Array.from(titularCpfs)
    const existingDepsByTitular = new Map<
      string,
      Array<{
        id: string
        cpf_titular: string
        cpf_dep?: string
        controle?: number
        nome: string
      }>
    >()

    const CHUNK_SIZE = 40
    for (let i = 0; i < titularList.length; i += CHUNK_SIZE) {
      const chunk = titularList.slice(i, i + CHUNK_SIZE)
      const orFilter = chunk.map((c) => `cpf_titular = '${c}'`).join(' || ')
      try {
        const found = await pb.collection('dependents').getFullList({
          filter: orFilter,
          fields: 'id,cpf_titular,cpf_dep,controle,nome',
          requestKey: null,
        })
        found.forEach((dep) => {
          const normTitular = normalizeCpf(dep.cpf_titular)
          if (!normTitular) return
          const list = existingDepsByTitular.get(normTitular) || []
          list.push({
            id: dep.id,
            cpf_titular: normTitular,
            cpf_dep: dep.cpf_dep ? normalizeCpf(dep.cpf_dep) : undefined,
            controle: normalizeControle(dep.controle),
            nome: dep.nome ? String(dep.nome).trim().toUpperCase() : '',
          })
          existingDepsByTitular.set(normTitular, list)
        })
      } catch (err) {
        console.warn('[validateImportRows] Erro ao buscar dependentes para prévia:', err)
      }
    }

    // 3. Classificar cada linha do CSV pela cascata dentro do titular
    rows.forEach((row, idx) => {
      const lineIndex = idx + 2
      if (errorRowIndices.has(lineIndex)) return

      const rawTitular = cpfTitularCol ? String(row[cpfTitularCol] || '').trim() : ''
      const cleanTitular = normalizeCpf(rawTitular)

      const rawCpfDep = cpfDepCol ? String(row[cpfDepCol] || '').trim() : ''
      const cleanCpfDep = normalizeCpf(rawCpfDep)
      const isCpfDepValid = cleanCpfDep && isValidCpf(cleanCpfDep)

      const rawControle = controleCol ? String(row[controleCol] || '').trim() : ''
      const cleanCtrl = normalizeControle(rawControle)

      const rawNome = (nomeCol ? row[nomeCol] : '') || row['nome'] || row['NOME'] || ''
      const upperNome = String(rawNome).trim().toUpperCase()

      const depsOfTitular = cleanTitular ? existingDepsByTitular.get(cleanTitular) || [] : []

      // Cascata:
      // 1º: cpf_dep preenchido e válido dentro do mesmo cpf_titular
      let match = isCpfDepValid
        ? depsOfTitular.find((d) => d.cpf_dep && d.cpf_dep === cleanCpfDep)
        : undefined

      let matchedBy = match ? `CPF Dependente ${cleanCpfDep}` : ''

      // 2º: controle mapeado e > 0 dentro do mesmo cpf_titular
      if (!match && cleanCtrl !== undefined && cleanCtrl > 0) {
        match = depsOfTitular.find((d) => d.controle !== undefined && d.controle === cleanCtrl)
        if (match) matchedBy = `Controle ${cleanCtrl}`
      }

      // 3º: nome do dependente dentro do mesmo cpf_titular (comparação exata)
      if (!match && upperNome) {
        match = depsOfTitular.find((d) => d.nome && d.nome === upperNome)
        if (match) matchedBy = `Nome "${upperNome}"`
      }

      if (match) {
        jaCadastradosAtualizados++
        excecoesInfo.push({
          lineIndex,
          cpfDep: cleanCpfDep || match.cpf_dep,
          cpfTitular: cleanTitular,
          controle: cleanCtrl ?? match.controle,
          nomeDependente: match.nome || upperNome,
          motivo: `Dependente já cadastrado (${matchedBy}) — será atualizado`,
          tipo: 'atualizacao',
        })
      } else {
        novosCriados++
      }
    })

    dependentsPreview = {
      novosCriados,
      jaCadastradosAtualizados,
      excecoesInfo,
    }
  }

  return {
    totalRows: rows.length,
    validRowsCount: rows.length - errorRowIndices.size,
    errorRowsCount: errorRowIndices.size,
    warningRowsCount: warningRowIndices.size,
    errors,
    paymentsPreview,
    membersPreview,
    dependentsPreview,
  }
}

// ==========================================
// ZERAR COLEÇÃO (TRUNCATE) VIA ENDPOINT BACKEND
// ==========================================

export interface TruncateCollectionResult {
  success: boolean
  deletedCount: number
  message: string
}

/**
 * Zera a coleção chamando o endpoint protegido do backend.
 * Em caso de falha do servidor (403 não-admin, coleção não permitida, etc.),
 * lança um Error carregando a mensagem REAL retornada pelo backend
 * (campo `error` do corpo da resposta), nunca uma mensagem genérica.
 */
export async function truncateCollectionApi(
  collectionName: string,
  confirmationText: string,
): Promise<TruncateCollectionResult> {
  try {
    const res = await pb.send('/backend/v1/admin/collections/truncate', {
      method: 'POST',
      body: {
        collectionName,
        confirmation: confirmationText,
      },
    })

    return res as TruncateCollectionResult
  } catch (err: unknown) {
    // Extração da mensagem real do servidor (corpo da resposta de erro).
    let serverMessage = ''
    if (err && typeof err === 'object') {
      const errAny = err as Record<string, unknown>
      const response = errAny.response as Record<string, unknown> | undefined
      const bodyError =
        (response && typeof response.error === 'string' ? response.error : undefined) ??
        (typeof errAny.error === 'string' ? errAny.error : undefined) ??
        (typeof errAny.message === 'string' ? errAny.message : undefined)
      if (bodyError) serverMessage = bodyError
    } else if (typeof err === 'string') {
      serverMessage = err
    }
    if (!serverMessage) {
      serverMessage =
        err instanceof Error && err.message
          ? err.message
          : 'Falha de comunicação com o servidor ao zerar a coleção.'
    }
    throw new Error(serverMessage)
  }
}

// ==========================================
// EXECUÇÃO EM LOTES DA IMPORTAÇÃO
// ==========================================

export interface ImportExecutionProgress {
  processed: number
  total: number
  inserted: number
  updated?: number
  alreadyPaidSkipped?: number
  failed: number
  ignored: number
  percent: number
  currentBatch: number
  totalBatches: number
  currentBatchSize: number
  speedLinesPerSec?: number
  statusText?: string
  lastProcessedLine?: number
  consecutiveRateLimits?: number
}

export interface ImportExecutionOptions {
  collectionDef: ImportCollectionDefinition
  rows: Record<string, string>[]
  mappings: Record<string, string>
  ignoreErrors: boolean
  batchSize?: number
  onProgress?: (progress: ImportExecutionProgress) => void
  signal?: AbortSignal
  /**
   * Nome ou identificação do operador que está executando a importação (para usuario_alteracao/usuario_inclusao)
   */
  operatorName?: string
  /**
   * Índice inicial baseado em 0 (opcional, para retomar a partir de uma linha específica do CSV)
   */
  startRowIndex?: number
  /**
   * Nome do arquivo CSV importado (para registro persistente em import_logs)
   */
  fileName?: string
}

export interface ImportExecutionResult {
  total: number
  inserted: number
  updated: number
  alreadyPaidSkipped: number
  /**
   * Quantidade de associados já cadastrados que foram atualizados (exclusivo para members)
   */
  membersUpdatedCount?: number
  /**
   * Quantidade de dependentes já cadastrados que foram atualizados (exclusivo para dependents)
   */
  dependentsUpdatedCount?: number
  failed: number
  ignored: number
  failures: {
    lineIndex: number
    nameOrKey: string
    reason: string
    rawRow: Record<string, string>
  }[]
  /**
   * Exceções informativas (associados/dependentes atualizados, pagamentos já quitados, etc.) que não são erros
   */
  informativeExceptions?: {
    lineIndex: number
    nameOrKey: string
    reason: string
    tipo: 'member_updated' | 'dependent_updated' | 'payment_already_paid' | 'payment_updated'
  }[]
  isCancelled: boolean
  /**
   * Linha física do arquivo CSV onde o processamento parou (1-based, incluindo cabeçalho = linha 1)
   */
  lastLineProcessed?: number
  /**
   * Linha física do arquivo CSV recomendada para retomar (1-based, próxima linha a ser gravada)
   */
  resumeFromCsvLine?: number
  /**
   * Se o término ocorreu por esgotamento de tentativas de 429
   */
  abortedByRateLimit?: boolean
  /**
   * Tamanho final do lote adaptado
   */
  finalBatchSize?: number
}

/**
 * Converte a linha do CSV para o objeto JSON final pronto para persistência no PocketBase
 */
export function buildRecordPayload(
  collectionDef: ImportCollectionDefinition,
  row: Record<string, string>,
  mappings: Record<string, string>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {}

  for (const field of collectionDef.fields) {
    const csvCol = mappings[field.key]
    if (!csvCol) continue
    const raw = row[csvCol]
    if (raw === undefined || raw === '') continue

    const s = String(raw).trim()

    switch (field.type) {
      case 'cpf':
        payload[field.key] = normalizeCpf(s)
        break
      case 'cpf_formato':
        // Mantém só dígitos; se não houver dígitos, grava o valor como veio
        payload[field.key] = normalizeCpf(s) || s
        break
      case 'number':
        if (field.key === 'controle') {
          payload[field.key] = normalizeControle(s)
        } else if (field.key === 'categoria') {
          payload[field.key] = parseCategoria(s)
        } else {
          const n = parseInt(s.replace(/\D/g, ''), 10)
          payload[field.key] = isNaN(n) ? undefined : n
        }
        break
      case 'currency':
        payload[field.key] = parseCurrencyToNumber(s) ?? 0
        break
      case 'date':
        payload[field.key] = parseDateToIso(s)
        break
      case 'bool':
        payload[field.key] = parseBoolean(s)
        break
      case 'select':
        payload[field.key] = s
        break
      default:
        payload[field.key] = s
    }
  }

  // Regras de negócio para payments (Mensalidades)
  if (collectionDef.id === 'payments') {
    // 1. Status:
    // Regra do projeto: CODIGO indica a FORMA de cobrança, não quitação — só data_pagamento presente define status 'pago'.
    // Status 'pago' APENAS quando a linha tem data_pagamento.
    // Sem data_pagamento: 'pendente' — ou 'atrasado' se a competência (mes_referencia) for anterior ao mês corrente.
    // Quando o CSV trouxer status explícito, manter normalização (pago/pendente/atrasado).
    const rawStatus = payload.status ? String(payload.status).trim() : ''
    const hasDataPagamento = Boolean(
      payload.data_pagamento && String(payload.data_pagamento).trim() !== '',
    )
    const mesRefVal = payload.mes_referencia ? String(payload.mes_referencia) : undefined
    const isVencida = isCompetenciaVencida(mesRefVal)

    if (!rawStatus) {
      if (hasDataPagamento) {
        payload.status = 'pago'
      } else {
        payload.status = isVencida ? 'atrasado' : 'pendente'
      }
    } else {
      const stNorm = rawStatus.toLowerCase()
      if (
        stNorm === 'pago' ||
        stNorm === 'paga' ||
        stNorm === 'liquidado' ||
        stNorm === 'baixado'
      ) {
        payload.status = 'pago'
      } else if (stNorm === 'atrasado' || stNorm === 'vencido') {
        payload.status = 'atrasado'
      } else {
        // Se explícito como pendente mas vencido, ou vice-versa
        payload.status = isVencida ? 'atrasado' : 'pendente'
      }
    }

    // 2. Forma de Cobrança: inferir pelo CODIGO (02/06->debito, 99->boleto, 11/88->holerite)
    // Se ausente ou informada no CSV, CODIGO define forma_cobranca:
    // 02=Pago na Sede (debito), 06=Débito (debito), 11=Funcionário (holerite), 88=Holerite (holerite), 99=Boleto (boleto)
    const rawOrigem = payload.origem !== undefined ? String(payload.origem).trim() : ''
    const mappedCodigo = (
      mappings['origem'] && row[mappings['origem']] !== undefined
        ? String(row[mappings['origem']]).trim()
        : mappings['codigo'] && row[mappings['codigo']] !== undefined
          ? String(row[mappings['codigo']]).trim()
          : rawOrigem
    ).padStart(2, '0')

    const hasSpecificCode =
      mappedCodigo === '02' ||
      mappedCodigo === '06' ||
      mappedCodigo === '11' ||
      mappedCodigo === '88' ||
      mappedCodigo === '99'

    if (hasSpecificCode) {
      if (mappedCodigo === '02' || mappedCodigo === '06') {
        payload.forma_cobranca = 'debito'
      } else if (mappedCodigo === '99') {
        payload.forma_cobranca = 'boleto'
      } else {
        payload.forma_cobranca = 'holerite'
      }
    } else if (!payload.forma_cobranca || String(payload.forma_cobranca).trim() === '') {
      payload.forma_cobranca = 'holerite'
    } else {
      const fcNorm = String(payload.forma_cobranca).trim().toLowerCase()
      if (fcNorm.includes('boleto')) {
        payload.forma_cobranca = 'boleto'
      } else if (
        fcNorm.includes('debito') ||
        fcNorm.includes('débito') ||
        fcNorm.includes('conta')
      ) {
        payload.forma_cobranca = 'debito'
      } else if (
        fcNorm.includes('cartao') ||
        fcNorm.includes('cartão') ||
        fcNorm.includes('credito') ||
        fcNorm.includes('crédito')
      ) {
        payload.forma_cobranca = 'cartao'
      } else if (
        fcNorm.includes('pix') ||
        fcNorm.includes('sede') ||
        fcNorm.includes('balcao') ||
        fcNorm.includes('balcão')
      ) {
        payload.forma_cobranca = 'pix'
      } else {
        payload.forma_cobranca = 'holerite'
      }
    }
  }

  // Regras de negócio adicionais para members
  if (collectionDef.id === 'members') {
    if (!payload.vinculo) payload.vinculo = 'associado'
    if (
      payload.vinculo === 'funcionario' ||
      payload.vinculo === 'diretoria' ||
      payload.vinculo === 'isencao_adm'
    ) {
      payload.valormensal = 0
    }
  }

  // Regras de negócio para dependents
  if (collectionDef.id === 'dependents') {
    if (!payload.situacao) payload.situacao = 'D'
    if (!payload.grau_parentesco) payload.grau_parentesco = 'O'
    if (payload.nome) payload.nome = String(payload.nome).toUpperCase()
  }

  // Regras de negócio para excluidos
  if (collectionDef.id === 'excluidos') {
    if (!payload.operador) payload.operador = 'Importação Manual'
  }

  // Regras de negócio para access_logs (Controle de Acesso)
  if (collectionDef.id === 'access_logs') {
    const socioNorm = String(payload.socio ?? '').trim()
    payload.socio = socioNorm === '2' ? '2' : '1'
    if (payload.cpf) {
      const cpfLimpo = normalizeCpf(String(payload.cpf))
      if (cpfLimpo) payload.cpf = cpfLimpo
    } else {
      delete payload.cpf
    }
    if (payload.nome) payload.nome = String(payload.nome).trim().toUpperCase()
    // Registro histórico importado sem saída fica como entrada aberta (dataSaida vazio)
  }

  // Regras de negócio para access_destinations (Controle de Acesso)
  if (collectionDef.id === 'access_destinations') {
    if (payload.codigo) payload.codigo = String(payload.codigo).trim()
    if (payload.descricao) payload.descricao = String(payload.descricao).trim()
  }

  return payload
}

/**
 * Executa a carga dos registros com:
 * - Lotes adaptativos (redução automática perante 429 repetido, de 500 até min 50)
 * - Até 6 tentativas com backoff exponencial generoso (2s até >30s)
 * - Pausas dinâmicas entre lotes
 * - Retomada inteligente: relata a linha exata onde parou e a linha de retomada do CSV
 */
export async function executeImport(
  options: ImportExecutionOptions,
): Promise<ImportExecutionResult> {
  const {
    collectionDef,
    rows,
    mappings,
    ignoreErrors,
    batchSize: initialBatchSize = 500,
    onProgress,
    signal,
    startRowIndex = 0,
  } = options

  const total = rows.length
  let inserted = 0
  let updated = 0
  let alreadyPaidSkipped = 0
  let failed = 0
  let ignored = 0
  const failures: {
    lineIndex: number
    nameOrKey: string
    reason: string
    rawRow: Record<string, string>
  }[] = []

  // Cache e acompanhamento para deduplicação da coleção payments
  const isPaymentsCollection = collectionDef.id === 'payments'
  const paymentsMemberCache = new Map<string, { id: string; cpf: string; nome: string }>()
  const paymentsExcluidosCache = new Map<
    string,
    { id: string; cpf: string; nome: string; motivo?: string; data_exclusao?: string }
  >()
  const paymentsMatchedIds = new Set<string>()

  // Cache e acompanhamento para atualização de registros existentes na coleção members
  const isMembersCollection = collectionDef.id === 'members'
  let membersUpdatedCount = 0
  const membersCpfCache = new Map<
    string,
    { id: string; cpf: string; controle?: number; nome: string }
  >()
  const membersControleCache = new Map<
    number,
    { id: string; cpf: string; controle?: number; nome: string }
  >()

  // Cache e acompanhamento para atualização de registros existentes na coleção dependents
  const isDependentsCollection = collectionDef.id === 'dependents'
  let dependentsUpdatedCount = 0
  // Cache em memória indexado por cpf_titular contendo a lista de dependentes daquele titular
  const dependentsByTitularCache = new Map<
    string,
    Array<{
      id: string
      cpf_titular: string
      cpf_dep?: string
      controle?: number
      nome: string
    }>
  >()
  // Guarda quais CPFs de titulares já tiveram sua lista carregada do banco
  const loadedTitularsSet = new Set<string>()

  const informativeExceptions: {
    lineIndex: number
    nameOrKey: string
    reason: string
    tipo: 'member_updated' | 'dependent_updated' | 'payment_already_paid' | 'payment_updated'
  }[] = []

  // Operador padrão caso não tenha sido passado explicitamente
  const effectiveOperator =
    options.operatorName ||
    (pb.authStore.record as { nome_completo?: string; name?: string; email?: string } | null)
      ?.nome_completo ||
    (pb.authStore.record as { nome_completo?: string; name?: string; email?: string } | null)
      ?.name ||
    pb.authStore.record?.email ||
    'Importador CSV'

  let isCancelled = false
  let abortedByRateLimit = false
  let lastProcessedLine: number | undefined = undefined
  let resumeFromCsvLine: number | undefined = undefined

  // Parâmetros adaptativos
  const MIN_BATCH_SIZE = 50
  let currentBatchSize = Math.max(initialBatchSize, MIN_BATCH_SIZE)
  let batchPauseMs = 150
  let consecutiveRateLimits = 0
  let consecutiveSuccessfulBatches = 0
  const MAX_RETRIES_PER_ROW = 6

  const startTime = Date.now()

  const updateProgress = (
    processedCount: number,
    currentBatch: number,
    totalBatchesEstimate: number,
    statusText?: string,
  ) => {
    if (!onProgress) return
    const elapsedSeconds = Math.max((Date.now() - startTime) / 1000, 0.1)
    const speed = Math.round((processedCount / elapsedSeconds) * 10) / 10
    const percent = total > 0 ? Math.min(100, Math.round((processedCount / total) * 100)) : 100

    onProgress({
      processed: processedCount,
      total,
      inserted,
      updated,
      alreadyPaidSkipped,
      failed,
      ignored,
      percent,
      currentBatch,
      totalBatches: totalBatchesEstimate,
      currentBatchSize,
      speedLinesPerSec: speed,
      statusText,
      lastProcessedLine,
      consecutiveRateLimits,
    })
  }

  let processedCount = Math.min(startRowIndex, total)
  let cursor = startRowIndex
  let batchIdx = 0

  updateProgress(processedCount, 0, Math.ceil(total / currentBatchSize), 'Iniciando importação...')

  while (cursor < total) {
    if (signal?.aborted) {
      isCancelled = true
      break
    }

    batchIdx++
    const start = cursor
    const end = Math.min(start + currentBatchSize, total)
    const batchRows = rows.slice(start, end)
    const estimatedTotalBatches = batchIdx + Math.ceil((total - end) / currentBatchSize)

    let batchHadRateLimit = false

    for (let rIdx = 0; rIdx < batchRows.length; rIdx++) {
      if (signal?.aborted) {
        isCancelled = true
        resumeFromCsvLine = start + rIdx + 2
        break
      }

      const row = batchRows[rIdx]
      const lineIndex = start + rIdx + 2 // 1-based data row (linha 1 é cabeçalho)
      const nameOrKey =
        row[mappings['nome'] || ''] ||
        row[mappings['cpf'] || ''] ||
        row[mappings['codigo'] || ''] ||
        `Linha ${lineIndex}`

      try {
        const payload = buildRecordPayload(collectionDef, row, mappings)

        // Validação defensiva de CPF para coleções de pessoas
        if (collectionDef.isPersonCollection && collectionDef.id === 'members') {
          const cpfVal = String(payload.cpf || '')
          if (!cpfVal || !isValidCpf(cpfVal)) {
            throw new Error(`CPF inválido ("${cpfVal || 'em branco'}")`)
          }
        }

        // ----------------------------------------------------
        // LÓGICA ESPECIAL DE DEDUPLICAÇÃO / ATUALIZAÇÃO
        // ----------------------------------------------------
        let actionToPerform: 'create' | 'update' | 'skip_already_paid' | 'skip_unfound' = 'create'
        let targetUpdateId: string | null = null
        let payloadToSave: Record<string, unknown> = payload

        // ====================================================
        // COLEÇÃO DEPENDENTS: CASCATA CPF_DEP -> CONTROLE -> NOME DENTRO DO MESMO TITULAR
        // ====================================================
        if (isDependentsCollection) {
          const rawTitular = payload.cpf_titular ? String(payload.cpf_titular).trim() : ''
          const cleanTitular = normalizeCpf(rawTitular)

          const rawCpfDep = payload.cpf_dep ? String(payload.cpf_dep).trim() : ''
          const cleanCpfDep = normalizeCpf(rawCpfDep)
          const isCpfDepValid = cleanCpfDep && isValidCpf(cleanCpfDep)

          const rawCtrl = payload.controle
          const cleanCtrl =
            rawCtrl !== undefined && rawCtrl !== null
              ? normalizeControle(rawCtrl as string | number)
              : undefined

          const rawNome = payload.nome ? String(payload.nome).trim() : ''
          const upperNome = rawNome.toUpperCase()

          // 4. Linha sem nenhuma chave identificável (sem cpf_dep, sem controle e sem nome) continua como erro real
          if (!isCpfDepValid && (cleanCtrl === undefined || cleanCtrl <= 0) && !upperNome) {
            throw new Error(
              'Faltam chaves de identificação do dependente (informe ao menos CPF do dependente, Controle ou Nome)',
            )
          }

          // Se tiver titular, assegura que o cache dos dependentes deste titular está carregado
          if (cleanTitular && !loadedTitularsSet.has(cleanTitular)) {
            try {
              const existingList = await pb.collection('dependents').getFullList({
                filter: `cpf_titular = '${cleanTitular}'`,
                fields: 'id,cpf_titular,cpf_dep,controle,nome',
                requestKey: null,
              })
              const mapped = existingList.map((d) => ({
                id: d.id,
                cpf_titular: cleanTitular,
                cpf_dep: d.cpf_dep ? normalizeCpf(d.cpf_dep) : undefined,
                controle: normalizeControle(d.controle),
                nome: d.nome ? String(d.nome).trim().toUpperCase() : '',
              }))
              dependentsByTitularCache.set(cleanTitular, mapped)
              loadedTitularsSet.add(cleanTitular)
            } catch (err) {
              console.warn(
                `[Importador] Falha ao carregar dependentes do titular ${cleanTitular}:`,
                err,
              )
            }
          }

          const depsOfTitular = cleanTitular ? dependentsByTitularCache.get(cleanTitular) || [] : []

          // CASCATA DE IDENTIFICAÇÃO DE EXISTÊNCIA (DENTRO DO MESMO cpf_titular):
          // 1º: cpf_dep preenchido e válido -> procura por ele dentro do mesmo cpf_titular
          let match = isCpfDepValid
            ? depsOfTitular.find((d) => d.cpf_dep && d.cpf_dep === cleanCpfDep)
            : undefined
          let matchedBy = match ? `CPF Dependente ${cleanCpfDep}` : ''

          // 2º: controle mapeado e > 0 -> procura por controle + cpf_titular
          if (!match && cleanCtrl !== undefined && cleanCtrl > 0) {
            match = depsOfTitular.find((d) => d.controle !== undefined && d.controle === cleanCtrl)
            if (match) matchedBy = `Controle ${cleanCtrl}`
          }

          // 3º: nome do dependente + cpf_titular (comparação exata)
          if (!match && upperNome) {
            match = depsOfTitular.find((d) => d.nome && d.nome === upperNome)
            if (match) matchedBy = `Nome "${upperNome}"`
          }

          if (match) {
            // REGRA: Dependente já existe -> ATUALIZAR registro existente
            actionToPerform = 'update'
            targetUpdateId = match.id

            const updatePayload: Record<string, unknown> = { ...payload }
            // Preserva usuario_inclusao e data_inclusao originais
            delete updatePayload.usuario_inclusao
            delete updatePayload.data_inclusao

            updatePayload.usuario_alteracao = effectiveOperator
            updatePayload.data_alteracao = new Date().toISOString()

            payloadToSave = updatePayload
          } else {
            // REGRA: Dependente novo -> CRIAR normalmente
            actionToPerform = 'create'
            if (!payload.usuario_inclusao) {
              payload.usuario_inclusao = effectiveOperator
            }
            if (!payload.data_inclusao) {
              payload.data_inclusao = new Date().toISOString()
            }
            payloadToSave = payload
          }
        }

        // ====================================================
        // COLEÇÃO MEMBERS: ATUALIZAR SE JÁ EXISTE POR CPF OU CONTROLE
        // ====================================================
        if (isMembersCollection) {
          const cleanCpf = payload.cpf ? normalizeCpf(String(payload.cpf)) : ''
          const cleanCtrl =
            payload.controle !== undefined && payload.controle !== null
              ? normalizeControle(payload.controle as string | number)
              : undefined

          let existingMember:
            | { id: string; cpf: string; controle?: number; nome: string }
            | undefined = undefined

          if (cleanCpf && membersCpfCache.has(cleanCpf)) {
            existingMember = membersCpfCache.get(cleanCpf)
          } else if (
            cleanCtrl !== undefined &&
            cleanCtrl > 0 &&
            membersControleCache.has(cleanCtrl)
          ) {
            existingMember = membersControleCache.get(cleanCtrl)
          }

          if (!existingMember) {
            const filterParts: string[] = []
            if (cleanCpf && cleanCpf.length === 11) {
              filterParts.push(`cpf = '${cleanCpf}'`)
            }
            if (cleanCtrl !== undefined && cleanCtrl > 0) {
              filterParts.push(`controle = ${cleanCtrl}`)
            }

            if (filterParts.length > 0) {
              try {
                const found = await pb.collection('members').getList(1, 1, {
                  filter: filterParts.join(' || '),
                  fields: 'id,cpf,controle,nome,data_inclusao,usuario_inclusao',
                  requestKey: null,
                })
                if (found.items.length > 0) {
                  const m = found.items[0]
                  existingMember = {
                    id: m.id,
                    cpf: normalizeCpf(m.cpf),
                    controle: normalizeControle(m.controle),
                    nome: m.nome || '',
                  }
                  if (existingMember.cpf) membersCpfCache.set(existingMember.cpf, existingMember)
                  if (existingMember.controle)
                    membersControleCache.set(existingMember.controle, existingMember)
                }
              } catch (err) {
                console.warn(
                  `[Importador] Falha ao verificar existência do membro CPF=${cleanCpf}:`,
                  err,
                )
              }
            }
          }

          if (existingMember) {
            // REGRA: Associado já existe no banco -> ATUALIZAR registro existente
            actionToPerform = 'update'
            targetUpdateId = existingMember.id

            // Prepara payload de atualização:
            // 1. Somente campos mapeados no CSV (payload já contém apenas campos que vieram no CSV)
            // 2. Preservar usuario_inclusao e data_inclusao originais (remover se vieram mapeados)
            const updatePayload: Record<string, unknown> = { ...payload }
            delete updatePayload.usuario_inclusao
            delete updatePayload.data_inclusao

            // 3. Gravar usuario_alteracao e data_alteracao com o operador e data da importação
            updatePayload.usuario_alteracao = effectiveOperator
            updatePayload.data_alteracao = new Date().toISOString()

            payloadToSave = updatePayload
          } else {
            // REGRA: Associado novo -> CRIAR normalmente
            actionToPerform = 'create'
            if (!payload.usuario_inclusao) {
              payload.usuario_inclusao = effectiveOperator
            }
            if (!payload.data_inclusao) {
              payload.data_inclusao = new Date().toISOString()
            }
            payloadToSave = payload
          }
        }

        if (isPaymentsCollection) {
          const rawMemberVal = String(payload.member || '').trim()
          const cleanCpf = normalizeCpf(rawMemberVal)

          // 1. Resolver member ativo em `members` (usando cache local)
          let memberRecord = paymentsMemberCache.get(rawMemberVal)
          if (!memberRecord && cleanCpf) {
            memberRecord = paymentsMemberCache.get(cleanCpf)
          }

          if (!memberRecord) {
            try {
              const filterCond =
                cleanCpf && cleanCpf.length === 11
                  ? `cpf = '${cleanCpf}' || id = '${rawMemberVal}'`
                  : `id = '${rawMemberVal}' || cpf = '${rawMemberVal}'`
              const foundMembers = await pb.collection('members').getList(1, 1, {
                filter: filterCond,
                fields: 'id,cpf,nome',
                requestKey: null,
              })
              if (foundMembers.items.length > 0) {
                const m = foundMembers.items[0]
                memberRecord = { id: m.id, cpf: normalizeCpf(m.cpf), nome: m.nome || '' }
                paymentsMemberCache.set(m.id, memberRecord)
                if (memberRecord.cpf) paymentsMemberCache.set(memberRecord.cpf, memberRecord)
              }
            } catch (err) {
              console.warn(`[Importador] Falha ao consultar associado ${rawMemberVal}:`, err)
            }
          }

          // Se não encontrou em members, pesquisar na coleção `excluidos`
          let excluidoRecord:
            | { id: string; cpf: string; nome: string; motivo?: string; data_exclusao?: string }
            | undefined
          if (!memberRecord) {
            excluidoRecord = paymentsExcluidosCache.get(rawMemberVal)
            if (!excluidoRecord && cleanCpf) {
              excluidoRecord = paymentsExcluidosCache.get(cleanCpf)
            }

            if (!excluidoRecord) {
              try {
                const filterCond =
                  cleanCpf && cleanCpf.length === 11
                    ? `cpf = '${cleanCpf}' || id = '${rawMemberVal}'`
                    : `id = '${rawMemberVal}' || cpf = '${rawMemberVal}'`
                const foundExcluidos = await pb.collection('excluidos').getList(1, 1, {
                  filter: filterCond,
                  fields: 'id,cpf,nome,motivo,data_exclusao',
                  requestKey: null,
                })
                if (foundExcluidos.items.length > 0) {
                  const e = foundExcluidos.items[0]
                  excluidoRecord = {
                    id: e.id,
                    cpf: normalizeCpf(e.cpf),
                    nome: e.nome || '',
                    motivo: e.motivo || '',
                    data_exclusao: e.data_exclusao || '',
                  }
                  paymentsExcluidosCache.set(e.id, excluidoRecord)
                  if (excluidoRecord.cpf)
                    paymentsExcluidosCache.set(excluidoRecord.cpf, excluidoRecord)
                }
              } catch (err) {
                console.warn(`[Importador] Falha ao consultar excluído ${rawMemberVal}:`, err)
              }
            }
          }

          let targetMemberId: string | null = null

          // REGRA DE EXCLUSÃO: Se encontrado em `excluidos`
          if (!memberRecord && excluidoRecord) {
            const dtFmt = excluidoRecord.data_exclusao
              ? new Date(excluidoRecord.data_exclusao).toLocaleDateString('pt-BR')
              : 'data não informada'
            const motFmt = excluidoRecord.motivo || 'motivo não informado'
            const prevObs = payload.observacao ? `${payload.observacao} | ` : ''
            const obsPadronizada = `${prevObs}Associado excluído (${motFmt} em ${dtFmt}) — pagamento registrado via arquivo mensal (Linha ${lineIndex})`

            delete payload.member // NÃO vincular member (relação fica vazia)
            payload.cpf = excluidoRecord.cpf || cleanCpf
            payload.nome = excluidoRecord.nome
            payload.status = 'pago' // Status SEMPRE pago
            payload.observacao = obsPadronizada

            actionToPerform = 'create'
            payloadToSave = payload
          } else if (!memberRecord && !excluidoRecord) {
            // REGRA: Não encontrado em members nem em excluidos: classificar como exceção SEM tentar criar
            actionToPerform = 'skip_unfound'
            failed++
            const mesRefExcecao = String(payload.mes_referencia || '').substring(0, 7)
            const valorExcecao = Number(payload.valor) || 0
            failures.push({
              lineIndex,
              nameOrKey,
              reason: `CPF não encontrado nem em associados ativos nem em excluídos (Nome: ${nameOrKey} | CPF: ${cleanCpf || rawMemberVal || 'não informado'} | Competência: ${mesRefExcecao || 'não informada'} | Valor: R$ ${valorExcecao.toFixed(2)})`,
              rawRow: row,
            })
            lastProcessedLine = lineIndex
            resumeFromCsvLine = lineIndex + 1
            processedCount++
            continue
          } else {
            targetMemberId = memberRecord ? memberRecord.id : rawMemberVal
            payload.member = targetMemberId
            if (memberRecord) {
              if (!payload.cpf) payload.cpf = memberRecord.cpf
              if (!payload.nome) payload.nome = memberRecord.nome
            }
          }

          // 2. Extrair mês de referência
          const mesRefStr = String(payload.mes_referencia || '')
          const mesRefYearMonth = mesRefStr ? mesRefStr.substring(0, 7) : ''

          if (targetMemberId && mesRefYearMonth) {
            try {
              // Buscar lançamentos existentes para este membro neste mês de referência
              const existingPayments = await pb.collection('payments').getFullList({
                filter: `member = '${targetMemberId}' && mes_referencia ~ '${mesRefYearMonth}'`,
                fields:
                  'id,member,mes_referencia,status,valor,forma_cobranca,observacao,data_pagamento',
                requestKey: null,
              })

              const alreadyPaid = existingPayments.find((p) => p.status === 'pago')
              if (alreadyPaid) {
                // REGRA 2.2: Se existe e já está paga -> classificar como exceção informativa "já paga — não duplicada"
                actionToPerform = 'skip_already_paid'
              } else {
                const pendingPayment = existingPayments.find(
                  (p) =>
                    (p.status === 'pendente' || p.status === 'atrasado') &&
                    !paymentsMatchedIds.has(p.id),
                )

                if (pendingPayment) {
                  // REGRA 2.1: Se existe e está pendente -> NÃO criar outra; atualizar/relacionar o lançamento existente
                  actionToPerform = 'update'
                  targetUpdateId = pendingPayment.id
                  paymentsMatchedIds.add(pendingPayment.id)

                  const prevObs = pendingPayment.observacao ? `${pendingPayment.observacao} | ` : ''
                  const updatedObs = `${prevObs}Atualizado/relacionado via importador de bases (Linha ${lineIndex})`

                  // Se a linha importada possui data_pagamento ou CODIGO de pagamento, deve gravar 'pago'
                  const resolvedStatus =
                    payload.status !== undefined
                      ? payload.status
                      : payload.data_pagamento
                        ? 'pago'
                        : pendingPayment.status

                  const updateData: Record<string, unknown> = {
                    observacao: updatedObs,
                    status: resolvedStatus,
                  }
                  if (payload.valor !== undefined) updateData.valor = payload.valor
                  if (payload.forma_cobranca !== undefined)
                    updateData.forma_cobranca = payload.forma_cobranca
                  if (payload.data_pagamento) updateData.data_pagamento = payload.data_pagamento
                  if (payload.desconto !== undefined) updateData.desconto = payload.desconto
                  if (payload.origem) updateData.origem = payload.origem

                  payloadToSave = updateData
                } else {
                  // REGRA 2.3: Se não existe nenhum -> criar lançamento novo
                  actionToPerform = 'create'
                }
              }
            } catch (err) {
              console.warn(`[Importador] Falha ao verificar duplicidade de pagamento:`, err)
              // Em caso de erro na consulta de duplicidade, cai no create padrão
              actionToPerform = 'create'
            }
          }
        }

        // Se já está paga, registra exceção informativa com nome/CPF/competência/valor e pula a gravação
        if (actionToPerform === 'skip_already_paid') {
          alreadyPaidSkipped++
          const rawMemberVal = String(payload.member || '').trim()
          const cleanMemberCpf = normalizeCpf(rawMemberVal)
          const rawCpfLinha = payload.cpf
            ? String(payload.cpf)
            : cleanMemberCpf || rawMemberVal || ''
          const mesRefFmt = String(payload.mes_referencia || '').substring(0, 7)
          const valFmt = Number(payload.valor) || 0
          informativeExceptions.push({
            lineIndex,
            nameOrKey,
            reason: `Mensalidade já paga — não duplicada (CPF: ${rawCpfLinha || 'não informado'} | Competência: ${mesRefFmt || 'não informada'} | Valor: R$ ${valFmt.toFixed(2)})`,
            tipo: 'payment_already_paid',
          })
          lastProcessedLine = lineIndex
          resumeFromCsvLine = lineIndex + 1
          processedCount++
          continue
        }

        // Tentativas com backoff exponencial generoso contra 429
        // Tentativa 1: falha -> espera ~2.0s
        // Tentativa 2: falha -> espera ~4.0s
        // Tentativa 3: falha -> espera ~8.0s
        // Tentativa 4: falha -> espera ~16.0s
        // Tentativa 5: falha -> espera ~32.0s
        // Tentativa 6: se falhar, esgota
        // Pausa curta entre gravações para não estourar o rate limit do servidor
        const ROW_PACE_MS = 150
        let attempts = 0
        let success = false
        let lastErr: unknown = null

        while (attempts < MAX_RETRIES_PER_ROW && !success) {
          if (signal?.aborted) {
            isCancelled = true
            resumeFromCsvLine = lineIndex
            break
          }

          if (attempts === 0) {
            try {
              await delay(ROW_PACE_MS, signal)
            } catch {
              isCancelled = true
              resumeFromCsvLine = lineIndex
              break
            }
          }

          attempts++
          try {
            if (actionToPerform === 'update' && targetUpdateId) {
              await pb
                .collection(collectionDef.collectionName)
                .update(targetUpdateId, payloadToSave, { requestKey: null })
              updated++
              if (isMembersCollection) {
                membersUpdatedCount++
                informativeExceptions.push({
                  lineIndex,
                  nameOrKey,
                  reason: 'Associado já cadastrado — atualizado',
                  tipo: 'member_updated',
                })
              } else if (isDependentsCollection) {
                dependentsUpdatedCount++
                const rawTitular = payloadToSave.cpf_titular
                  ? String(payloadToSave.cpf_titular)
                  : ''
                const cleanTit = normalizeCpf(rawTitular)
                const descTitular = cleanTit ? ` | Titular: ${cleanTit}` : ''
                informativeExceptions.push({
                  lineIndex,
                  nameOrKey,
                  reason: `Dependente já cadastrado — atualizado${descTitular}`,
                  tipo: 'dependent_updated',
                })

                // Atualiza o item no cache em memória
                if (cleanTit && dependentsByTitularCache.has(cleanTit)) {
                  const list = dependentsByTitularCache.get(cleanTit)!
                  const targetItem = list.find((d) => d.id === targetUpdateId)
                  if (targetItem) {
                    if (payloadToSave.cpf_dep) {
                      targetItem.cpf_dep = normalizeCpf(String(payloadToSave.cpf_dep))
                    }
                    if (payloadToSave.controle !== undefined) {
                      targetItem.controle = normalizeControle(
                        payloadToSave.controle as string | number,
                      )
                    }
                    if (payloadToSave.nome) {
                      targetItem.nome = String(payloadToSave.nome).trim().toUpperCase()
                    }
                  }
                }
              } else if (isPaymentsCollection) {
                const rawMemberVal = String(payload.member || payloadToSave.member || '').trim()
                const cleanMemberCpf = normalizeCpf(rawMemberVal)
                const rawCpfLinha = payloadToSave.cpf
                  ? String(payloadToSave.cpf)
                  : payload.cpf
                    ? String(payload.cpf)
                    : cleanMemberCpf || rawMemberVal || ''
                const mesRefFmt = String(
                  payloadToSave.mes_referencia || payload.mes_referencia || '',
                ).substring(0, 7)
                const valFmt = Number(payloadToSave.valor ?? payload.valor) || 0
                informativeExceptions.push({
                  lineIndex,
                  nameOrKey,
                  reason: `Mensalidade pendente localizada — atualizada/relacionada (CPF: ${rawCpfLinha || 'não informado'} | Competência: ${mesRefFmt || 'não informada'} | Valor: R$ ${valFmt.toFixed(2)})`,
                  tipo: 'payment_updated',
                })
              }
            } else {
              const createdRecord = await pb
                .collection(collectionDef.collectionName)
                .create(payloadToSave, { requestKey: null })
              inserted++

              // Se foi dependente criado novo, alimenta cache em memória para próximas linhas
              if (isDependentsCollection) {
                const rawTitular = payloadToSave.cpf_titular
                  ? String(payloadToSave.cpf_titular)
                  : ''
                const cleanTit = normalizeCpf(rawTitular)
                if (cleanTit) {
                  const list = dependentsByTitularCache.get(cleanTit) || []
                  list.push({
                    id: createdRecord.id,
                    cpf_titular: cleanTit,
                    cpf_dep: payloadToSave.cpf_dep
                      ? normalizeCpf(String(payloadToSave.cpf_dep))
                      : undefined,
                    controle:
                      payloadToSave.controle !== undefined
                        ? normalizeControle(payloadToSave.controle as string | number)
                        : undefined,
                    nome: payloadToSave.nome ? String(payloadToSave.nome).trim().toUpperCase() : '',
                  })
                  dependentsByTitularCache.set(cleanTit, list)
                  loadedTitularsSet.add(cleanTit)
                }
              }
            }
            success = true
            // Se foi membro criado novo, alimenta cache
            if (isMembersCollection && actionToPerform === 'create') {
              const cleanCpf = payloadToSave.cpf ? normalizeCpf(String(payloadToSave.cpf)) : ''
              const cleanCtrl =
                payloadToSave.controle !== undefined && payloadToSave.controle !== null
                  ? normalizeControle(payloadToSave.controle as string | number)
                  : undefined
              const newMInfo = {
                id: '',
                cpf: cleanCpf,
                controle: cleanCtrl,
                nome: String(payloadToSave.nome || ''),
              }
              if (cleanCpf) membersCpfCache.set(cleanCpf, newMInfo)
              if (cleanCtrl) membersControleCache.set(cleanCtrl, newMInfo)
            }
            lastProcessedLine = lineIndex
            resumeFromCsvLine = lineIndex + 1
          } catch (err) {
            lastErr = err

            if (signal?.aborted) {
              isCancelled = true
              resumeFromCsvLine = lineIndex
              break
            }

            if (isRateLimitError(err)) {
              batchHadRateLimit = true
              consecutiveRateLimits++

              // Redução preventiva do ritmo assim que 429 é detectado
              if (currentBatchSize > MIN_BATCH_SIZE) {
                const prevSize = currentBatchSize
                currentBatchSize = Math.max(MIN_BATCH_SIZE, Math.floor(currentBatchSize / 2))
                batchPauseMs = Math.min(2500, Math.max(400, batchPauseMs * 2))
                console.info(
                  `[Importador] Rate limit 429 detectado: ajustando lote de ${prevSize} para ${currentBatchSize} e intervalo entre lotes para ${batchPauseMs}ms`,
                )
              } else {
                batchPauseMs = Math.min(3000, batchPauseMs + 300)
              }

              if (attempts < MAX_RETRIES_PER_ROW) {
                // Backoff exponencial generoso: 2s, 4s, 8s, 16s, 32s (+ jitter)
                const baseWait = Math.min(32000, 2000 * Math.pow(2, attempts - 1))
                const jitter = Math.floor(Math.random() * 800)
                const waitMs = baseWait + jitter

                const waitSec = (waitMs / 1000).toFixed(1)
                updateProgress(
                  processedCount,
                  batchIdx,
                  estimatedTotalBatches,
                  `Limite de requisições (429) na linha ${lineIndex}. Aguardando ${waitSec}s (tentativa ${attempts}/${MAX_RETRIES_PER_ROW}) com ritmo reduzido (lote de ${currentBatchSize})...`,
                )

                try {
                  await delay(waitMs, signal)
                } catch {
                  isCancelled = true
                  resumeFromCsvLine = lineIndex
                  break
                }
                continue
              }
            }

            // Para outros tipos de erro (400, validação, etc.), não faz sentido repetir 6x
            break
          }
        }

        if (isCancelled) {
          break
        }

        if (!success && lastErr) {
          const is429 = isRateLimitError(lastErr)
          const reason = formatImportErrorReason(lastErr, attempts, MAX_RETRIES_PER_ROW)
          failed++
          failures.push({
            lineIndex,
            nameOrKey,
            reason,
            rawRow: row,
          })

          if (is429) {
            abortedByRateLimit = true
            isCancelled = true
            resumeFromCsvLine = lineIndex

            const errorMsg = `O servidor continuou limitando requisições após ${MAX_RETRIES_PER_ROW} tentativas generosas. ${inserted} registro(s) já foram gravados com sucesso. Importação interrompida na linha ${lineIndex} do CSV. Você pode retomar a partir da linha ${lineIndex} ou reduzir o lote.`
            if (!ignoreErrors) {
              throw new Error(errorMsg)
            } else {
              // Mesmo com ignoreErrors, 429 contínuo indica que o servidor está bloqueando a carga inteira
              break
            }
          }

          if (!ignoreErrors) {
            resumeFromCsvLine = lineIndex
            throw new Error(`Erro na linha ${lineIndex} (${nameOrKey}): ${reason}`)
          }
        }
      } catch (err) {
        if (isCancelled) break

        failed++
        const reason = err instanceof Error ? err.message : String(err)
        failures.push({
          lineIndex,
          nameOrKey,
          reason,
          rawRow: row,
        })

        if (!ignoreErrors) {
          isCancelled = true
          resumeFromCsvLine = lineIndex
          throw err
        }
      }

      processedCount++
      // Notifica progresso com status de ritmo adaptativo
      if (processedCount % 10 === 0 || processedCount === total) {
        updateProgress(
          processedCount,
          batchIdx,
          estimatedTotalBatches,
          batchHadRateLimit
            ? `Ritmo adaptado: lotes de ${currentBatchSize} reg. com pausa de ${batchPauseMs}ms`
            : undefined,
        )
      }
    }

    if (isCancelled) {
      break
    }

    // Gerenciamento dinâmico de ritmo pós-lote
    if (!batchHadRateLimit) {
      consecutiveSuccessfulBatches++
      consecutiveRateLimits = 0

      // Se passou 3 lotes seguidos sem nenhum 429, pode gradualmente voltar a aumentar o lote e reduzir a pausa
      if (consecutiveSuccessfulBatches >= 3 && currentBatchSize < initialBatchSize) {
        const nextSize = Math.min(initialBatchSize, currentBatchSize + 50)
        batchPauseMs = Math.max(150, Math.floor(batchPauseMs * 0.75))
        console.info(
          `[Importador] Conexão estável: restaurando lote para ${nextSize} (pausa: ${batchPauseMs}ms)`,
        )
        currentBatchSize = nextSize
        consecutiveSuccessfulBatches = 0
      }
    } else {
      consecutiveSuccessfulBatches = 0
    }

    // Avança o cursor para o próximo bloco baseado no batchSize adaptado
    cursor = end

    // Pausa adaptativa entre lotes para respirar a conexão
    if (cursor < total) {
      try {
        await delay(batchPauseMs, signal)
      } catch {
        isCancelled = true
        resumeFromCsvLine = cursor + 2
        break
      }
    }
  }

  updateProgress(
    processedCount,
    batchIdx,
    batchIdx,
    isCancelled
      ? abortedByRateLimit
        ? `Importação pausada por limite de requisições. Retome a partir da linha ${resumeFromCsvLine ?? lastProcessedLine ?? 2}.`
        : 'Importação interrompida.'
      : 'Importação concluída com sucesso.',
  )

  // PARTE 2: Gravação automática em import_logs para members, excluidos, dependents e payments
  // A gravação NUNCA interrompe ou falha a importação
  if (
    collectionDef.id === 'members' ||
    collectionDef.id === 'excluidos' ||
    collectionDef.id === 'dependents' ||
    collectionDef.id === 'payments'
  ) {
    try {
      const tipoLog = collectionDef.id as 'members' | 'excluidos' | 'dependents' | 'payments'
      const updatedFinal = isMembersCollection
        ? membersUpdatedCount
        : isDependentsCollection
          ? dependentsUpdatedCount
          : updated
      const excecoesCount = informativeExceptions.length

      // Detalhes compilando falhas/erros e exceções informativas
      const detalhesList: Array<{
        linha?: number
        identificador?: string
        motivo: string
        tipo?: string
      }> = []

      // 1. Erros/falhas
      failures.forEach((f) => {
        detalhesList.push({
          linha: f.lineIndex,
          identificador: f.nameOrKey,
          motivo: f.reason,
          tipo: 'erro',
        })
      })

      // 2. Exceções informativas (associados atualizados, mensalidades já pagas / atualizadas, etc)
      informativeExceptions.forEach((exc) => {
        detalhesList.push({
          linha: exc.lineIndex,
          identificador: exc.nameOrKey,
          motivo: exc.reason,
          tipo: exc.tipo,
        })
      })

      // Gravação assíncrona protegida
      await pb.collection('import_logs').create(
        {
          tipo: tipoLog,
          arquivo: options.fileName || `${collectionDef.id}_import.csv`,
          operador: effectiveOperator,
          data_importacao: new Date().toISOString(),
          linhas_lidas: total,
          criados: inserted,
          atualizados: updatedFinal,
          ignorados: ignored,
          erros: failed,
          excecoes: excecoesCount,
          detalhes: detalhesList,
        },
        { requestKey: null },
      )
    } catch (logErr) {
      console.warn(
        `[executeImport] Falha ao gravar log em import_logs para ${collectionDef.id} (não fatal):`,
        logErr,
      )
    }
  }

  return {
    total,
    inserted,
    updated,
    alreadyPaidSkipped,
    membersUpdatedCount,
    dependentsUpdatedCount,
    failed,
    ignored,
    failures,
    informativeExceptions,
    isCancelled,
    lastLineProcessed: lastProcessedLine,
    resumeFromCsvLine,
    abortedByRateLimit,
    finalBatchSize: currentBatchSize,
  }
}

/**
 * Faz o download do arquivo CSV contendo os erros ocorridos durante a importação
 */
export function downloadImportFailuresCsv(
  failures: {
    lineIndex: number
    nameOrKey: string
    reason: string
    rawRow: Record<string, string>
  }[],
  collectionName: string,
): void {
  if (failures.length === 0) return

  const headers = ['Linha_Original', 'Identificador', 'Motivo_Erro']
  const sampleRaw = failures[0]?.rawRow || {}
  const rawHeaders = Object.keys(sampleRaw)
  const allHeaders = [...headers, ...rawHeaders]

  const escapeCol = (val: unknown) => {
    if (val === undefined || val === null) return '""'
    const s = String(val).replace(/"/g, '""')
    return `"${s}"`
  }

  const lines: string[] = ['\uFEFF' + allHeaders.map(escapeCol).join(';')]

  for (const f of failures) {
    const rowValues = [
      escapeCol(f.lineIndex),
      escapeCol(f.nameOrKey),
      escapeCol(f.reason),
      ...rawHeaders.map((h) => escapeCol(f.rawRow[h] || '')),
    ]
    lines.push(rowValues.join(';'))
  }

  const csv = lines.join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `falhas_importacao_${collectionName}_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Faz o download do arquivo CSV contendo as exceções informativas da importação
 * (ex: mensalidades já pagas não duplicadas, registros atualizados)
 */
export function downloadImportInformativeExceptionsCsv(
  exceptions: {
    lineIndex: number
    nameOrKey: string
    reason: string
    tipo: 'member_updated' | 'dependent_updated' | 'payment_already_paid' | 'payment_updated'
  }[],
  collectionName: string,
): void {
  if (exceptions.length === 0) return

  const headers = ['Linha', 'Identificador', 'Tipo', 'Descricao_Status']
  const escapeCol = (val: unknown) => {
    if (val === undefined || val === null) return '""'
    const s = String(val).replace(/"/g, '""')
    return `"${s}"`
  }

  const lines: string[] = ['\uFEFF' + headers.map(escapeCol).join(';')]

  for (const exc of exceptions) {
    const rowValues = [
      escapeCol(exc.lineIndex),
      escapeCol(exc.nameOrKey),
      escapeCol(exc.tipo),
      escapeCol(exc.reason),
    ]
    lines.push(rowValues.join(';'))
  }

  const csv = lines.join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `excecoes_informativas_${collectionName}_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

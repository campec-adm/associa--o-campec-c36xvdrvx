import pb from '@/lib/pocketbase/client'
import { isValidCpf, normalizeCpf, normalizeControle } from '@/lib/cpf'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { isRateLimitError, formatImportErrorReason, delay } from '@/services/batchImport'

export interface ImportTargetField {
  key: string
  label: string
  required?: boolean
  type?: 'text' | 'number' | 'date' | 'select' | 'bool' | 'cpf' | 'currency'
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
      { key: 'vinculo', label: 'Vínculo (associado/funcionario/diretoria)', type: 'select' },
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
        label: 'Mês de Referência (YYYY-MM-01)',
        required: true,
        type: 'date',
      },
      { key: 'valor', label: 'Valor (R$)', required: true, type: 'currency' },
      { key: 'desconto', label: 'Desconto (R$)', type: 'currency' },
      { key: 'status', label: 'Status (pago/pendente/atrasado)', required: true, type: 'select' },
      {
        key: 'forma_cobranca',
        label: 'Forma Cobrança (holerite/boleto/debito/cartao)',
        required: true,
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
  if (num > 5000 && !s.includes('.')) {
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
  const splitLine = (line: string): string[] => {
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

      // Aliases de Valor
      if (
        field.key === 'valormensal' &&
        (hNorm === 'valor' || hNorm === 'mensalidade' || hNorm === 'valormensalidade')
      )
        return true

      // Aliases de Mês de Referência
      if (
        field.key === 'mes_referencia' &&
        (hNorm === 'mes' || hNorm === 'referencia' || hNorm === 'mesref')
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
}

export function validateImportRows(
  collectionDef: ImportCollectionDefinition,
  rows: Record<string, string>[],
  mappings: Record<string, string>,
): ValidationSummary {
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
        if (!csvCol || !cleanVal) {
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

  return {
    totalRows: rows.length,
    validRowsCount: rows.length - errorRowIndices.size,
    errorRowsCount: errorRowIndices.size,
    warningRowsCount: warningRowIndices.size,
    errors,
  }
}

// ==========================================
// ZERAR COLEÇÃO (TRUNCATE) VIA ENDPOINT BACKEND
// ==========================================

export async function truncateCollectionApi(
  collectionName: string,
  confirmationText: string,
): Promise<{ success: boolean; deletedCount: number; message: string }> {
  const res = await pb.send('/backend/v1/admin/collections/truncate', {
    method: 'POST',
    body: {
      collectionName,
      confirmation: confirmationText,
    },
  })

  return res as { success: boolean; deletedCount: number; message: string }
}

// ==========================================
// EXECUÇÃO EM LOTES DA IMPORTAÇÃO
// ==========================================

export interface ImportExecutionProgress {
  processed: number
  total: number
  inserted: number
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
   * Índice inicial baseado em 0 (opcional, para retomar a partir de uma linha específica do CSV)
   */
  startRowIndex?: number
}

export interface ImportExecutionResult {
  total: number
  inserted: number
  failed: number
  ignored: number
  failures: {
    lineIndex: number
    nameOrKey: string
    reason: string
    rawRow: Record<string, string>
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

  // Regras de negócio adicionais para members
  if (collectionDef.id === 'members') {
    if (!payload.vinculo) payload.vinculo = 'associado'
    if (payload.vinculo === 'funcionario' || payload.vinculo === 'diretoria') {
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
  let failed = 0
  let ignored = 0
  const failures: {
    lineIndex: number
    nameOrKey: string
    reason: string
    rawRow: Record<string, string>
  }[] = []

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

        // Tentativas com backoff exponencial generoso contra 429
        // Tentativa 1: falha -> espera ~2.0s
        // Tentativa 2: falha -> espera ~4.0s
        // Tentativa 3: falha -> espera ~8.0s
        // Tentativa 4: falha -> espera ~16.0s
        // Tentativa 5: falha -> espera ~32.0s
        // Tentativa 6: se falhar, esgota
        let attempts = 0
        let success = false
        let lastErr: unknown = null

        while (attempts < MAX_RETRIES_PER_ROW && !success) {
          if (signal?.aborted) {
            isCancelled = true
            resumeFromCsvLine = lineIndex
            break
          }

          attempts++
          try {
            await pb.collection(collectionDef.collectionName).create(payload, { requestKey: null })
            inserted++
            success = true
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

  return {
    total,
    inserted,
    failed,
    ignored,
    failures,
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

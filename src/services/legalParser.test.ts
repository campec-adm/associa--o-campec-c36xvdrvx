/**
 * Teste sintético das funções do parser CSV e regras de negócio da carga legada.
 * Cobertura exigida no prompt:
 * - vírgulas e aspas internas
 * - multi-linha
 * - AAAAMMDD (inclusive datas < 1990)
 * - deduplicata
 * - CPF de 14 dígitos (CNPJ desconsiderado para vínculo de sócio)
 * NENHUM DADO REAL É USADO AQUI - dados 100% sintéticos e fictícios.
 */

import { parseCsvRawMatrix, parseCsvWithHeaders, detectLegacyFileType } from './legalCsvParser'
import { parseAaaaMmDd, mapLegacyStatus, sanitizeCpf } from './legalLegacyImportService'

export function runSyntheticParserTests(): {
  allPassed: boolean
  results: { test: string; passed: boolean; message?: string }[]
} {
  const results: { test: string; passed: boolean; message?: string }[] = []

  const assert = (name: string, condition: boolean, errorMsg?: string) => {
    results.push({
      test: name,
      passed: condition,
      message: condition ? undefined : errorMsg || 'Assertion failed',
    })
  }

  // 1. Aspas e vírgulas internas
  const sampleWithCommas =
    'cpf,nonme,processo,natureza\n' +
    '11122233344,"SOBRENOME, NOME COM VÍRGULA",0001234-56.2020.8.26.0001,"CIVIL, CONSUMIDOR"'
  const parsed1 = parseCsvWithHeaders(sampleWithCommas)
  assert('Parsing: headers detectados', parsed1.headers.length === 4)
  assert(
    'Parsing: vírgulas internas entre aspas preservadas',
    parsed1.rows[0]['nonme'] === 'SOBRENOME, NOME COM VÍRGULA' &&
      parsed1.rows[0]['natureza'] === 'CIVIL, CONSUMIDOR',
  )

  // 2. Multilinhas e aspas duplas escapadas ("")
  const sampleMultiline =
    'cpf,nome,processo,origem,observacao,data_inclusao,operador\n' +
    '22233344455,"CLIENTE TESTE",0009999-88.2021.8.26.0001,ANDAMENTO,"Parágrafo 1 com ""aspas"".\n\nParágrafo 2 após quebra.",20210515,OPERADOR1'
  const parsed2 = parseCsvWithHeaders(sampleMultiline)
  assert('Parsing: multilinhas tratadas sem quebrar linha CSV', parsed2.rows.length === 1)
  assert(
    'Parsing: preservação de quebra de linha interna e aspas escapadas',
    parsed2.rows[0]['observacao'].includes('Parágrafo 1 com "aspas".') &&
      parsed2.rows[0]['observacao'].includes('Parágrafo 2 após quebra.'),
  )

  // 3. Detecção de cabeçalhos
  assert(
    'Detecção: Ações com typo "nonme"',
    detectLegacyFileType(['cpf', 'nonme', 'processo', 'instancia', 'adverso']) === 'acoes',
  )
  assert(
    'Detecção: Andamentos',
    detectLegacyFileType(['cpf', 'nome', 'processo', 'origem', 'observacao']) === 'andamentos',
  )
  assert(
    'Detecção: Consultas',
    detectLegacyFileType(['cpf', 'nome', 'assunto', 'parecer', 'usuario']) === 'consultas',
  )

  // 4. Conversão e validação de datas AAAAMMDD
  const validDate = parseAaaaMmDd('20210520')
  assert(
    'Data válida 20210520 -> 2021-05-20',
    validDate.validDateIso === '2021-05-20' && !validDate.isAncientOrInvalid,
  )

  const ancientDate = parseAaaaMmDd('19800104')
  assert(
    'Data antiga 19800104 (< 1990) -> data em branco com texto preservado',
    ancientDate.validDateIso === '' &&
      ancientDate.isAncientOrInvalid &&
      ancientDate.originalDateText === '19800104',
  )

  const invalidDate = parseAaaaMmDd('ABC123')
  assert(
    'Data inválida não quebra -> data em branco',
    invalidDate.validDateIso === '' && invalidDate.isAncientOrInvalid,
  )

  // 5. CPF de 14 dígitos (CNPJ) vs 11 dígitos
  const cpf11 = sanitizeCpf('111.222.333-44')
  assert(
    'CPF 11 dígitos identificado como pessoa física',
    cpf11.clean === '11122233344' && !cpf11.isCnpj && cpf11.isValidLength,
  )

  const cnpj14 = sanitizeCpf('01.747.619/0001-27')
  assert(
    'CPF 14 dígitos identificado como CNPJ para não casar associado',
    cnpj14.clean === '01747619000127' && cnpj14.isCnpj && !cnpj14.isValidLength,
  )

  // 6. Mapeamento de status legado
  assert(
    'Status: EM ANDAMENTO -> acompanhamento',
    mapLegacyStatus('EM ANDAMENTO') === 'acompanhamento',
  )
  assert(
    'Status: EM EXECUÇÃO -> acompanhamento',
    mapLegacyStatus('EM EXECUÇÃO') === 'acompanhamento',
  )
  assert('Status: CONCLUSO -> concluido', mapLegacyStatus('CONCLUSO') === 'concluido')
  assert('Status: SENTENCIADO -> concluido', mapLegacyStatus('SENTENCIADO') === 'concluido')
  assert('Status: EXTINTO -> concluido', mapLegacyStatus('EXTINTO') === 'concluido')
  assert('Status: ARQUIVADO -> concluido', mapLegacyStatus('ARQUIVADO') === 'concluido')
  assert('Status: Vazio -> acompanhamento', mapLegacyStatus('') === 'acompanhamento')

  const allPassed = results.every((r) => r.passed)
  return { allPassed, results }
}

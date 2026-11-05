// Testes e validações de regras para o BalanceteParser
import {
  parseBalanceteCsv,
  normalizeLegacyEncoding,
  detectTransferPairs,
  buildBalanceteFingerprint,
} from './balanceteParser'

export function runBalanceteParserTests() {
  const results: { name: string; passed: boolean; message?: string }[] = []

  // 1. Teste de normalização de acentos corrompidos e mojibake DOS/CP437 + entidades HTML
  try {
    const raw = 'SËCIO com Gest?o e Sal?rio e Benef?cios e Saque para Caixinha'
    const norm = normalizeLegacyEncoding(raw)

    const rawMojibake = 'APLICAÃ├O RF LP CORP &amp; SAL┴RIO & REUNI├O & GONÃALVES'
    const normMojibake = normalizeLegacyEncoding(rawMojibake)

    const passed =
      norm.includes('SÓCIO') &&
      norm.includes('Gestão') &&
      norm.includes('Salário') &&
      norm.includes('Benefícios') &&
      normMojibake.includes('APLICAÇÃO RF LP CORP') &&
      normMojibake.includes('SALÁRIO') &&
      normMojibake.includes('REUNIÃO') &&
      normMojibake.includes('GONÇALVES') &&
      normMojibake.includes('&') &&
      !normMojibake.includes('&amp;')

    results.push({
      name: 'Normalização de acentuação antiga e mojibake CP437/HTML',
      passed,
      message: `${norm} || ${normMojibake}`,
    })
  } catch (err: any) {
    results.push({
      name: 'Normalização de acentuação antiga e mojibake CP437/HTML',
      passed: false,
      message: err.message,
    })
  }

  // 2. Teste de CSV com 2 contas, 2 meses e validação de cadeia de saldos
  try {
    const csvSample = `MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO
09/2026;;;100.184-1 Banco do Brasil;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;1000,00;1000,00
09/2026;10/09/2026;10/09/2026;100.184-1 Banco do Brasil;Mensalidades;SËCIO;JOSE DA SILVA;0;105,00;1105,00
09/2026;15/09/2026;15/09/2026;100.184-1 Banco do Brasil;Despesas Gerais;Energia;CELESC;200,00;0;905,00
09/2026;;;100.184-1 Banco do Brasil;SALDO;;SALDO;0;0;905,00
10/2026;;;100.184-1 Banco do Brasil;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;905,00;905,00
10/2026;10/10/2026;10/10/2026;100.184-1 Banco do Brasil;Mensalidades;SËCIO;MARIA SANTOS;0;105,00;1010,00
10/2026;;;100.184-1 Banco do Brasil;SALDO;;SALDO;0;0;1010,00
09/2026;;;Caixinha CAMPEC;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;500,00;500,00
09/2026;05/09/2026;05/09/2026;Caixinha CAMPEC;Despesas;Material;PAPELARIA;50,00;0;450,00
09/2026;;;Caixinha CAMPEC;SALDO;;SALDO;0;0;450,00
10/2026;;;Caixinha CAMPEC;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;450,00;450,00
10/2026;20/10/2026;20/10/2026;Caixinha CAMPEC;Despesas;Cafe;MERCADO;30,00;0;420,00
10/2026;;;Caixinha CAMPEC;SALDO;;SALDO;0;0;420,00`

    const parsed = parseBalanceteCsv(csvSample)
    const passed =
      parsed.contas.length === 2 &&
      parsed.avisosCadeia.length === 0 &&
      parsed.totalTransacoes === 4 &&
      parsed.contas.find((c) => c.contaOriginal === '100.184-1 Banco do Brasil')
        ?.saldoFinalCalculado === 1010 &&
      parsed.contas.find((c) => c.contaOriginal === 'Caixinha CAMPEC')?.saldoFinalCalculado === 420

    results.push({
      name: 'Parse e validação de cadeia de saldos consistente (2 contas, 2 meses)',
      passed,
      message: `Contas: ${parsed.contas.length}, Avisos: ${parsed.avisosCadeia.length}`,
    })
  } catch (err: any) {
    results.push({
      name: 'Parse e validação de cadeia de saldos consistente',
      passed: false,
      message: err.message,
    })
  }

  // 3. Teste de detecção de quebra na cadeia de saldos (divergência proposital)
  try {
    const csvDivergente = `MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO
09/2026;;;100.184-1 Banco do Brasil;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;1000,00;1000,00
09/2026;15/09/2026;15/09/2026;100.184-1 Banco do Brasil;Despesas Gerais;Energia;CELESC;200,00;0;800,00
09/2026;;;100.184-1 Banco do Brasil;SALDO;;SALDO;0;0;800,00
10/2026;;;100.184-1 Banco do Brasil;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;999,00;999,00
10/2026;10/10/2026;10/10/2026;100.184-1 Banco do Brasil;Mensalidades;SËCIO;MARIA;0;105,00;1104,00
10/2026;;;100.184-1 Banco do Brasil;SALDO;;SALDO;0;0;1104,00`

    const parsedDiv = parseBalanceteCsv(csvDivergente)
    const temAlerta = parsedDiv.avisosCadeia.some((a) => a.includes('Quebra de cadeia'))
    results.push({
      name: 'Alerta em divergência na cadeia de saldos',
      passed: temAlerta,
      message: parsedDiv.avisosCadeia.join(' | '),
    })
  } catch (err: any) {
    results.push({
      name: 'Alerta em divergência na cadeia de saldos',
      passed: false,
      message: err.message,
    })
  }

  // 4. Teste de par espelhado de transferência / suprimento entre contas
  try {
    const csvTransf = `MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO
10/2026;05/10/2026;05/10/2026;100.184-1 Banco do Brasil;Transferências;Suprimento;TRANSF PARA CAIXINHA CAMPEC;500,00;0;500,00
10/2026;05/10/2026;05/10/2026;Caixinha CAMPEC;Transferências;Suprimento;SUPRIMENTO DE CAIXA DE BB;0;500,00;1000,00`

    const parsedTransf = parseBalanceteCsv(csvTransf)
    const passedTransf =
      parsedTransf.transferPairs.length === 1 &&
      parsedTransf.transferPairs[0].valor === 500 &&
      parsedTransf.transferPairs[0].contaOrigem === '100.184-1 Banco do Brasil' &&
      parsedTransf.transferPairs[0].contaDestino === 'Caixinha CAMPEC'

    results.push({
      name: 'Detecção de pares espelhados de transferência',
      passed: passedTransf,
      message: `Pares: ${parsedTransf.transferPairs.length}`,
    })
  } catch (err: any) {
    results.push({
      name: 'Detecção de pares espelhados de transferência',
      passed: false,
      message: err.message,
    })
  }

  // 5. Teste de fingerprint de deduplicação
  try {
    const fp1 = buildBalanceteFingerprint(
      'acc_123',
      '2026-10-15',
      105.0,
      'MENSALIDADE JOÃO DA SILVA',
    )
    const fp2 = buildBalanceteFingerprint(
      'acc_123',
      '2026-10-15',
      105.0,
      'Mensalidade João da Silva',
    )
    results.push({
      name: 'Fingerprint idêntico para variações de maiúsculas/acentos',
      passed: fp1 === fp2 && fp1.length > 10,
      message: fp1,
    })
  } catch (err: any) {
    results.push({ name: 'Fingerprint idêntico', passed: false, message: err.message })
  }

  // 6. Teste sintético de linhas especiais de saldo sem conta/mês herdando do bloco vizinho
  try {
    // Sintético: linhas SALDO DE ABERTURA e SALDO vêm sem CONTA, sem MES_PROD, sem data, apenas na coluna SALDO.
    // O parser deve atribuir ao bloco correspondente e preencher abertura e fechamento sem alertar divergência.
    const csvSinteticoSemContaMes = `MES_PROD;VENCIMENTO;DATA_PAGTO;CONTA;CATEGORIA;SUBCATEG;FAVORECIDO;PAGAMENTO;DEPOSITO;SALDO
;;;;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;0;10000,00
01/2026;10/01/2026;10/01/2026;Conta Corrente Sintetica 100.184;Mensalidades;Socio;Associado Sintetico;0;5715,69;15715,69
;;;;SALDO;;SALDO;0;0;15715,69
;;;;SALDO DE ABERTURA;;SALDO DE ABERTURA;0;0;1107056,28
01/2026;31/01/2026;31/01/2026;Aplicacao RF LP Corp Sintetica;Rendimentos;Aplicacao;Rendimento Mensal;0;13160,68;1120216,96
;;;;SALDO;;SALDO;0;0;1120216,96`

    const parsedSintetico = parseBalanceteCsv(csvSinteticoSemContaMes)

    const c1 = parsedSintetico.contas.find(
      (c) => c.contaOriginal === 'Conta Corrente Sintetica 100.184',
    )
    const c2 = parsedSintetico.contas.find(
      (c) => c.contaOriginal === 'Aplicacao RF LP Corp Sintetica',
    )

    const passedSintetico =
      parsedSintetico.avisosCadeia.length === 0 &&
      c1 !== undefined &&
      c1.saldoInicialGeral === 10000 &&
      c1.saldoFinalGeral === 15715.69 &&
      c1.saldoFinalCalculado === 15715.69 &&
      c2 !== undefined &&
      c2.saldoInicialGeral === 1107056.28 &&
      c2.saldoFinalGeral === 1120216.96 &&
      c2.saldoFinalCalculado === 1120216.96

    results.push({
      name: 'Linhas SALDO sem conta/mês herdadas por vizinhança sintética',
      passed: Boolean(passedSintetico),
      message: `Contas encontradas: ${parsedSintetico.contas.length}, Avisos: ${parsedSintetico.avisosCadeia.join('; ')}`,
    })
  } catch (err: any) {
    results.push({
      name: 'Linhas SALDO sem conta/mês herdadas por vizinhança sintética',
      passed: false,
      message: err.message,
    })
  }

  return results
}

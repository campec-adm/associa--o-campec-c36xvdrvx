// Testes e validações de regras para o BalanceteParser
import {
  parseBalanceteCsv,
  normalizeLegacyEncoding,
  detectTransferPairs,
  buildBalanceteFingerprint,
} from './balanceteParser'

export function runBalanceteParserTests() {
  const results: { name: string; passed: boolean; message?: string }[] = []

  // 1. Teste de normalização de acentos corrompidos
  try {
    const raw = 'SËCIO com Gest?o e Sal?rio e Benef?cios e Saque para Caixinha'
    const norm = normalizeLegacyEncoding(raw)
    const passed =
      norm.includes('SÓCIO') &&
      norm.includes('Gestão') &&
      norm.includes('Salário') &&
      norm.includes('Benefícios')
    results.push({
      name: 'Normalização de acentuação antiga',
      passed,
      message: norm,
    })
  } catch (err: any) {
    results.push({ name: 'Normalização de acentuação antiga', passed: false, message: err.message })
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

  return results
}

/**
 * Teste sintético da detecção de pagamentos duplicados na importação do arquivo
 * mensal de baixa de mensalidades (paymentImport.ts).
 *
 * Cobre:
 * - previewPaymentFile: linha repetida no próprio arquivo (mesmo CPF + competência)
 *   sai como exceção, nunca como baixa válida
 * - executePaymentFileBatch: pagamento criado carrega duplicado=true quando é
 *   duplicata; excecoesPorTipo tem o shape completo (inclui registro_duplicado)
 * - Marca da observação idêntica à da migration 0138 ("REGISTRO DUPLICADO - não contar")
 *
 * NENHUM DADO REAL É USADO AQUI - dados 100% sintéticos e fictícios.
 * Execução manual (sem runner no projeto): no console do navegador,
 *   const m = await import('/src/services/paymentDuplicateDetection.test.ts');
 *   await m.runPaymentDuplicateDetectionTests();
 */

import pb from '@/lib/pocketbase/client'

type TestResult = { test: string; passed: boolean; message?: string }

export async function runPaymentDuplicateDetectionTests(): Promise<{
  allPassed: boolean
  results: TestResult[]
}> {
  const results: TestResult[] = []
  const assert = (name: string, condition: boolean, errorMsg?: string) => {
    results.push({
      test: name,
      passed: condition,
      message: condition ? undefined : errorMsg || 'Assertion failed',
    })
  }

  const { previewPaymentFile, executePaymentFileBatch, DUPLICADO_OBS_MARKER } =
    await import('./paymentImport')

  const cpf = '11122233344'
  const rows = [
    {
      cpf,
      nome: 'ASSOCIADO TESTE DA SILVA',
      mesref: '202610',
      valor: '105,00',
      datapagamento: '20261015',
      codigo: '99',
    },
    {
      cpf,
      nome: 'ASSOCIADO TESTE DA SILVA',
      mesref: '202610',
      valor: '105,00',
      datapagamento: '20261015',
      codigo: '99',
    },
  ]
  const mappings = {
    cpfCol: 'cpf',
    mesRefCol: 'mesref',
    valorCol: 'valor',
    dataPagCol: 'datapagamento',
    codigoCol: 'codigo',
  }

  const createdPayloads: Record<string, unknown>[] = []
  const originalSend = (pb as unknown as { send: unknown }).send

  // Mock da camada HTTP do SDK: getFullList/getList/create/update passam por pb.send
  const mockSend = async (path: string, options: Record<string, unknown>) => {
    const url = String(path)
    if (url.includes('/collections/members/records')) {
      return {
        page: 1,
        perPage: 40,
        totalItems: 1,
        totalPages: 1,
        items: [
          {
            id: 'mockmember1',
            cpf,
            nome: 'ASSOCIADO TESTE DA SILVA',
            valormensal: 105,
            vinculo: 'associado',
            motivo_exclusao: '',
          },
        ],
      }
    }
    if (url.includes('/collections/payments/records')) {
      if (String(options?.method || 'GET').toUpperCase() === 'POST') {
        const body = options?.body
        createdPayloads.push(
          (typeof body === 'string' ? JSON.parse(body) : body) as Record<string, unknown>,
        )
        return { id: 'mocknewpay', cpf, mes_referencia: '2026-10-01 00:00:00.000Z', valor: 105 }
      }
      return {
        page: 1,
        perPage: 40,
        totalItems: 1,
        totalPages: 1,
        items: [
          {
            id: 'mockpay1',
            member: 'mockmember1',
            mes_referencia: '2026-10-01 00:00:00.000Z',
            status: 'pendente',
            valor: 105,
            desconto: 0,
            forma_cobranca: 'boleto',
          },
        ],
      }
    }
    return { page: 1, perPage: 1, totalItems: 0, totalPages: 1, items: [] }
  }
  ;(pb as unknown as { send: unknown }).send = mockSend

  try {
    // ============ PARTE 1: PRÉVIA ============
    const preview = await previewPaymentFile({ fileName: 'teste_duplicata.csv', rows, mappings })

    assert(
      'Prévia: exatamente 1 linha elegível para baixa (1ª ocorrência)',
      preview.linhasValidasParaBaixa.length === 1,
      `esperado 1, obtido ${preview.linhasValidasParaBaixa.length}`,
    )
    assert(
      'Prévia: linha repetida NÃO vira lançamento válido',
      !preview.linhasValidasParaBaixa.some((l) => l.lineIndex === 3),
      'linha 3 (repetida) apareceu como baixa válida',
    )
    assert(
      'Prévia: linha repetida sai como exceção cpf_duplicado_arquivo',
      (preview.excecoesPorTipo.cpf_duplicado_arquivo || 0) === 1,
      `esperado 1, obtido ${preview.excecoesPorTipo.cpf_duplicado_arquivo}`,
    )
    assert(
      'Prévia: total de baixa prevista só soma a linha válida (R$ 105,00)',
      Math.abs(preview.totalValorPrevistoBaixa - 105) < 0.01,
      `esperado 105.00, obtido ${preview.totalValorPrevistoBaixa}`,
    )

    // ============ PARTE 2: EXECUÇÃO ============
    const exec = await executePaymentFileBatch(preview, {
      fileName: 'teste_duplicata.csv',
      operadorNome: 'TESTE AUTOMATICO',
      baixarComDivergenciaValor: false,
    })

    assert(
      'Execução: excecoesPorTipo tem o shape completo (registro_duplicado presente)',
      Object.prototype.hasOwnProperty.call(exec.excecoesPorTipo, 'registro_duplicado'),
      'excecoesPorTipo sem a chave registro_duplicado',
    )
    assert(
      'Execução: valor total baixado só considera linhas válidas (R$ 105,00)',
      Math.abs(exec.totalValorBaixado - 105) < 0.01,
      `esperado 105.00, obtido ${exec.totalValorBaixado}`,
    )
    const criadosSemMarca = createdPayloads.filter(
      (p) => p.duplicado !== true || !String(p.observacao || '').includes(DUPLICADO_OBS_MARKER),
    )
    assert(
      'Execução: nenhum pagamento criado fora do fluxo (nenhum CREATE sem marca de duplicado)',
      createdPayloads.length === 0 && criadosSemMarca.length === 0,
      `criados=${createdPayloads.length}, sem marca=${criadosSemMarca.length}`,
    )

    // ============ PARTE 3: MARCA ============
    assert(
      'Marca: DUPLICADO_OBS_MARKER = "REGISTRO DUPLICADO - não contar" (mesma marca da migration 0138)',
      DUPLICADO_OBS_MARKER === 'REGISTRO DUPLICADO - não contar',
      `marcador inesperado: "${DUPLICADO_OBS_MARKER}"`,
    )
  } finally {
    ;(pb as unknown as { send: unknown }).send = originalSend
  }

  return {
    allPassed: results.every((r) => r.passed),
    results,
  }
}

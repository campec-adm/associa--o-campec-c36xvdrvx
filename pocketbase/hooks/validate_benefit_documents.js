/// <reference path="../pb_data/types.d.ts" />

/**
 * Validação no backend de Requerimento de Benefícios (benefit_requests)
 * Regra do usuário: "em todos os formulários de solicitação de auxílio os documentos
 * devem ser obrigatórios e anexados por foto e não buscar documento."
 *
 * Exigências:
 * - doc_solicitante: Obrigatório em todos os requerimentos.
 * - funeral_conjuge: doc_obito e doc_casamento_uniao obrigatórios.
 * - natalidade: doc_nascimento obrigatório.
 * - solidariedade: doc_boletim_ocorrencia obrigatório.
 */
onRecordCreate((e) => {
  const tipo = e.record.get('tipo')

  // Funeral do Titular: não há exigência de upload de documentos no sistema.
  // Os formulários e documentos são de responsabilidade exclusiva do solicitante junto à corretora.
  if (tipo === 'funeral_titular') {
    e.next()
    return
  }

  const docSolicitante = e.record.get('doc_solicitante')
  if (!docSolicitante || String(docSolicitante).trim() === '') {
    throw new BadRequestError(
      'Documento de identificação do solicitante (RG/CPF com foto) é obrigatório por foto.',
    )
  }

  if (tipo === 'funeral_conjuge') {
    const docObito = e.record.get('doc_obito')
    const docCasamento = e.record.get('doc_casamento_uniao')

    if (!docObito || String(docObito).trim() === '') {
      throw new BadRequestError('Certidão de Óbito do cônjuge é obrigatória por foto.')
    }
    if (!docCasamento || String(docCasamento).trim() === '') {
      throw new BadRequestError(
        'Certidão de Casamento ou Declaração de União Estável é obrigatória por foto.',
      )
    }
  } else if (tipo === 'natalidade') {
    const docNascimento = e.record.get('doc_nascimento')
    if (!docNascimento || String(docNascimento).trim() === '') {
      throw new BadRequestError('Certidão de Nascimento do filho(a) é obrigatória por foto.')
    }
  } else if (tipo === 'solidariedade') {
    const docBoletim = e.record.get('doc_boletim_ocorrencia')
    if (!docBoletim || String(docBoletim).trim() === '') {
      throw new BadRequestError(
        'Boletim de Ocorrência Policial (B.O.) ou Laudo Oficial é obrigatório por foto.',
      )
    }
  }

  e.next()
}, 'benefit_requests')

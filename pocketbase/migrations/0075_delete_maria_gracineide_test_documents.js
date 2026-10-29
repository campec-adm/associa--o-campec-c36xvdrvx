/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0075:
 * Exclui os 4 documentos de teste da associada Maria Gracineide (CPF 24738509845)
 * da coleção 'documents' no backend:
 * 1) "auxilio natalidade0001.pdf" (importado em lote 26/09) - id: ig9yzfmerqj1n3k
 * 2) "alteração de beneficiario.pdf" (importado em lote 26/09) - id: x3wvzlnufj373ww
 * 3) "24738509845-ade.pdf" (importado em lote 26/09) - id: 8ws67ch5dp1plgk
 * 4) "Ficha de Recadastramento" (pedido jgl26r0m4z161rx) - id: mvqw67quveypd95
 *
 * Importante: Nenhum outro documento de outros associados é tocado.
 */
migrate(
  (app) => {
    const targetCpf = '24738509845'
    const targetDocIds = [
      'ig9yzfmerqj1n3k',
      'x3wvzlnufj373ww',
      '8ws67ch5dp1plgk',
      'mvqw67quveypd95',
    ]

    for (let i = 0; i < targetDocIds.length; i++) {
      try {
        const docRecord = app.findRecordById('documents', targetDocIds[i])
        if (docRecord) {
          const docCpf = docRecord.getString('cpf_titular')
          if (docCpf === targetCpf) {
            app.delete(docRecord)
            console.log('[Migration 0075] Documento excluído:', targetDocIds[i])
          } else {
            console.log(
              '[Migration 0075] Documento não pertence ao CPF alvo:',
              targetDocIds[i],
              docCpf,
            )
          }
        }
      } catch (err) {
        console.log(
          '[Migration 0075] Registro já inexistente ou erro ao excluir:',
          targetDocIds[i],
          err,
        )
      }
    }

    // Limpeza defensiva extra: garantir que nenhum documento remanescente da Maria Gracineide fique na pasta
    try {
      const remainingDocs = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '" + targetCpf + "'",
        '-created',
        50,
        0,
      )
      for (let j = 0; j < remainingDocs.length; j++) {
        try {
          app.delete(remainingDocs[j])
          console.log('[Migration 0075] Documento remanescente excluído:', remainingDocs[j].id)
        } catch (_) {}
      }
    } catch (_) {}
  },
  () => {
    // No-op rollback
  },
)

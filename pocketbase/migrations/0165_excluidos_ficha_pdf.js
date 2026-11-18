/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0165 — campos da Ficha de Pedido de Exclusão em PDF na coleção
 * `excluidos` (padrão adesões: geração client-side html2canvas+jsPDF):
 *  - ficha_pdf: file, maxSelect 1 (PDF da ficha, arquivado por UPDATE idempotente
 *    — gerar 2× não duplica, o mesmo registro é atualizado);
 *  - ficha_pdf_descricao: text (descrição exibida na seção Pedido de Exclusão);
 *  - ficha_pdf_gerada_em: date (auditoria da geração/regeneração);
 *  - ficha_pdf_gerada: bool (marcador/flag p/ o botão e a rotina retroativa —
 *    setada false no hook de efetivação, true quando o client arquiva o PDF).
 *
 * A geração é client-side (botão na seção Pedido de Exclusão e rotina
 * retroativa em /excluidos); esta migration só prepara o schema.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('excluidos')

    if (!col.fields.getByName('ficha_pdf')) {
      col.fields.add(
        new FileField({
          name: 'ficha_pdf',
          required: false,
          maxSelect: 1,
          maxSize: 20971520, // 20MB
          mimeTypes: ['application/pdf'],
        }),
      )
    }

    if (!col.fields.getByName('ficha_pdf_descricao')) {
      col.fields.add(new TextField({ name: 'ficha_pdf_descricao' }))
    }

    if (!col.fields.getByName('ficha_pdf_gerada_em')) {
      col.fields.add(new DateField({ name: 'ficha_pdf_gerada_em' }))
    }

    if (!col.fields.getByName('ficha_pdf_gerada')) {
      col.fields.add(new BoolField({ name: 'ficha_pdf_gerada' }))
    }

    app.save(col)
    console.log(
      '[0165] campos ficha_pdf/ficha_pdf_descricao/ficha_pdf_gerada_em/ficha_pdf_gerada garantidos em excluidos',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('excluidos')
      const paraRemover = [
        'ficha_pdf',
        'ficha_pdf_descricao',
        'ficha_pdf_gerada_em',
        'ficha_pdf_gerada',
      ]
      for (const nome of paraRemover) {
        const f = col.fields.getByName(nome)
        if (f) col.fields.removeByName(nome)
      }
      app.save(col)
    } catch (_) {}
    console.log('[0165] down: campos ficha_pdf removidos de excluidos')
  },
)

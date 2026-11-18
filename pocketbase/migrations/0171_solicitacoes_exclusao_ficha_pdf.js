/// <reference path="../_migration.d.ts" />
/**
 * Migration 0171 — campo `ficha_pdf` na coleção solicitacoes_exclusao (v0.0.335).
 *
 * Arquivamento COMO ENVIADO: o snapshot PDF da Ficha de Pedido de Exclusão é
 * gerado server-side no ato do ENVIO do pedido pelo portal (hook
 * ficha_exclusao_pdf.js) e gravado AQUI, no próprio registro da solicitação.
 * Imutável: nada regera sob demanda; na efetivação o arquivo é copiado para
 * o campo ficha_pdf da ficha do excluído (excluir_associado.js).
 *
 * Idempotente: só cria o campo se ele não existir.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('solicitacoes_exclusao')
    if (!col.fields.getByName('ficha_pdf')) {
      col.fields.add(
        new FileField({
          name: 'ficha_pdf',
          maxSelect: 1,
          maxSize: 20971520,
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
    app.save(col)
  },
  (app) => {
    // Revert: remove os campos (nunca executado em produção salvo rollback manual)
    const col = app.findCollectionByNameOrId('solicitacoes_exclusao')
    for (const nome of ['ficha_pdf', 'ficha_pdf_descricao', 'ficha_pdf_gerada_em']) {
      const f = col.fields.getByName(nome)
      if (f) col.fields.removeByName(nome)
    }
    app.save(col)
  },
)

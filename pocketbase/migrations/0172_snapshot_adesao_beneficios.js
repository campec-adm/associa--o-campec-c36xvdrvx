/// <reference path="../_migration.d.ts" />
/**
 * Migration 0172 — campos `ficha_pdf*` em adhesion_requests e benefit_requests (v0.0.336).
 *
 * Arquivamento COMO ENVIADO: o snapshot PDF é gerado server-side no ato do ENVIO
 * (hooks ficha_adesao_snapshot.js / ficha_beneficio_snapshot.js) e gravado no
 * próprio registro do pedido. Imutável: nada regera sob demanda.
 *
 * Idempotente: só cria os campos se não existirem.
 */
migrate(
  (app) => {
    const nomes = ['adhesion_requests', 'benefit_requests']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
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
    }
  },
  (app) => {
    // Revert: remove os campos (nunca executado em produção salvo rollback manual)
    const nomes = ['adhesion_requests', 'benefit_requests']
    const campos = ['ficha_pdf', 'ficha_pdf_descricao', 'ficha_pdf_gerada_em']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
      for (let j = 0; j < campos.length; j++) {
        if (col.fields.getByName(campos[j])) col.fields.removeByName(campos[j])
      }
      app.save(col)
    }
  },
)

/// <reference path="../_migration.d.ts" />
/**
 * Migration 0174 — campos `historico_pdf*` (Histórico de Aprovações) nas três
 * coleções de pedidos online (v0.0.344).
 *
 * DOCUMENTO COMPLEMENTAR (não altera o snapshot imutável do envio): o hook
 * historico_aprovacoes_pdf.js arquivou um PDF próprio a cada aprovação
 * (1ª e 2ª) de pedidos recebidos pelo portal. O snapshot `ficha_pdf` do envio
 * permanece intocado — nunca é regerado.
 *
 * Campos:
 *   historico_pdf           — arquivo PDF do histórico de aprovações
 *   historico_pdf_dados     — JSON: { aprovacoes: [ {estagio, aprovado_por,
 *                              perfil, data, observacao} ], gerado_em, protocolo }
 *   historico_pdf_gerada_em — data da última geração do documento
 *
 * Idempotente: só cria os campos se não existirem.
 */
migrate(
  (app) => {
    const nomes = ['adhesion_requests', 'benefit_requests', 'solicitacoes_exclusao']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
      if (!col.fields.getByName('historico_pdf')) {
        col.fields.add(
          new FileField({
            name: 'historico_pdf',
            maxSelect: 1,
            maxSize: 20971520,
            mimeTypes: ['application/pdf'],
          }),
        )
      }
      if (!col.fields.getByName('historico_pdf_dados')) {
        col.fields.add(new TextField({ name: 'historico_pdf_dados' }))
      }
      if (!col.fields.getByName('historico_pdf_gerada_em')) {
        col.fields.add(new DateField({ name: 'historico_pdf_gerada_em' }))
      }
      app.save(col)
    }
  },
  (app) => {
    // Revert: remove os campos (nunca executado em produção salvo rollback manual)
    const nomes = ['adhesion_requests', 'benefit_requests', 'solicitacoes_exclusao']
    const campos = ['historico_pdf', 'historico_pdf_dados', 'historico_pdf_gerada_em']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
      for (let j = 0; j < campos.length; j++) {
        if (col.fields.getByName(campos[j])) col.fields.removeByName(campos[j])
      }
      app.save(col)
    }
  },
)

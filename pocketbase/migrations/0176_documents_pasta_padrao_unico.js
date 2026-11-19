/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0176 — Padrão único de arquivo (tela /documentos).
 *
 * O usuário decidiu que TODOS os documentos arquivados (fichas de adesão,
 * recadastramento, benefícios e exclusão) devem aparecer na coleção
 * `documents` e, portanto, na tela /documentos — é onde todos procuram.
 *
 * Campos necessários na coleção documents:
 *   - pasta:            select (Exclusões, Adesões, Benefícios) — filtro da tela
 *   - registro_vinculado: relation polimórfica por TEXTO ("<colecao>_<id>")
 *                       (não existe relation polimórfica no PocketBase)
 *   - nome_origem:      text — nome do arquivo no registro de origem, para
 *                       idempotência e rastreabilidade
 *   - tipo "Ficha de Exclusão" adicionado ao select `tipo`
 *
 * Idempotente: cada alteração é protegida por guarda (fields.getByName /
 * valores já presentes no select).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('documents')

    if (!col.fields.getByName('pasta')) {
      col.fields.add(
        new SelectField({
          name: 'pasta',
          values: ['Exclusões', 'Adesões', 'Benefícios'],
          maxSelect: 1,
        }),
      )
    }

    if (!col.fields.getByName('registro_vinculado')) {
      col.fields.add(
        new TextField({
          name: 'registro_vinculado',
          max: 80,
        }),
      )
    }

    if (!col.fields.getByName('nome_origem')) {
      col.fields.add(
        new TextField({
          name: 'nome_origem',
          max: 255,
        }),
      )
    }

    // adiciona "Ficha de Exclusão" ao select `tipo` (idempotente)
    const tipoField = col.fields.getByName('tipo')
    if (tipoField && tipoField.values && tipoField.values.indexOf('Ficha de Exclusão') === -1) {
      tipoField.values.push('Ficha de Exclusão')
      if (tipoField.maxSelect < tipoField.values.length) {
        tipoField.maxSelect = tipoField.values.length
      }
    }

    app.save(col)
    console.log(
      '[0176] documents: campos pasta/registro_vinculado/nome_origem + tipo "Ficha de Exclusão" garantidos.',
    )
  },
  (app) => {
    // down: remove os campos adicionados (não remove o valor do select tipo —
    // registros existentes podem usá-lo)
    try {
      const col = app.findCollectionByNameOrId('documents')
      const pasta = col.fields.getByName('pasta')
      if (pasta) col.fields.removeByName('pasta')
      const vinc = col.fields.getByName('registro_vinculado')
      if (vinc) col.fields.removeByName('registro_vinculado')
      const nomeO = col.fields.getByName('nome_origem')
      if (nomeO) col.fields.removeByName('nome_origem')
      app.save(col)
    } catch (e) {
      console.error('[0176] erro no down:', e)
    }
  },
)

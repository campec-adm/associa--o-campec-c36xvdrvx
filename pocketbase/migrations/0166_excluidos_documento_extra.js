/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0166 — documentos extras digitalizados arquivados na própria ficha
 * do excluído (coleção `excluidos`). Motivação: a coleção `documents` é ligada
 * por relação a `members`, então associados EXCLUÍDOS não têm endereço para
 * documentos — a importação em lote (/documentos) grava o arquivo aqui:
 *  - documento_extra: file, maxSelect 20 (lista — acumula arquivos de
 *    importações diferentes sem sobrescrever os anteriores);
 *  - documento_extra_descricao: text — descrição do último lote importado
 *    ('Importado em lote (<nome do arquivo>)');
 *  - documento_extra_data: date — data/hora do último arquivamento;
 *  - documento_extra_registrado_por: text — operador que importou.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('excluidos')

    if (!col.fields.getByName('documento_extra')) {
      col.fields.add(
        new FileField({
          name: 'documento_extra',
          required: false,
          maxSelect: 20,
          maxSize: 20971520, // 20MB
          mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        }),
      )
    }

    if (!col.fields.getByName('documento_extra_descricao')) {
      col.fields.add(new TextField({ name: 'documento_extra_descricao' }))
    }

    if (!col.fields.getByName('documento_extra_data')) {
      col.fields.add(new DateField({ name: 'documento_extra_data' }))
    }

    if (!col.fields.getByName('documento_extra_registrado_por')) {
      col.fields.add(new TextField({ name: 'documento_extra_registrado_por' }))
    }

    app.save(col)
    console.log(
      '[0166] campos documento_extra/documento_extra_descricao/documento_extra_data/documento_extra_registrado_por garantidos em excluidos',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('excluidos')
      const paraRemover = [
        'documento_extra',
        'documento_extra_descricao',
        'documento_extra_data',
        'documento_extra_registrado_por',
      ]
      for (const nome of paraRemover) {
        const f = col.fields.getByName(nome)
        if (f) col.fields.removeByName(nome)
      }
      app.save(col)
    } catch (_) {}
    console.log('[0166] down: campos documento_extra removidos de excluidos')
  },
)

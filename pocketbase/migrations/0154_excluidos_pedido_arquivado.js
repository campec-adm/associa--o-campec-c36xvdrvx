// Arquiva o pedido de exclusão original na ficha do excluído:
// 1) adiciona à coleção `excluidos` os campos assinatura (file), documento (file)
//    e solicitacao_id (text);
// 2) backfill idempotente: para cada solicitação com status 'atendida' que tem
//    excluido_id, copia os arquivos assinatura/documento da solicitação para o
//    registro do excluído e grava solicitacao_id — cobre pedidos já efetivados
//    antes desta mudança (ex.: SILAS PEDROSO #6a7eorkk4fbqp3r).
//
// Lembretes do ambiente: em migrations goja NÃO existem $app, require nem __hooks —
// usar o parâmetro `app` da migrate(); cópia de arquivo segue o padrão da
// migration 0044 (app.newFilesystem() + $files.newFileFromReader).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('excluidos')

    if (!col.fields.getByName('assinatura')) {
      col.fields.add(
        new FileField({
          name: 'assinatura',
          required: false,
          maxSelect: 1,
          maxSize: 5242880, // 5MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        }),
      )
    }

    if (!col.fields.getByName('documento')) {
      col.fields.add(
        new FileField({
          name: 'documento',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
        }),
      )
    }

    if (!col.fields.getByName('solicitacao_id')) {
      col.fields.add(new TextField({ name: 'solicitacao_id' }))
    }

    app.save(col)

    // ---- Backfill idempotente ----
    try {
      const atendidas = app.findRecordsByFilter(
        'solicitacoes_exclusao',
        "status = 'atendida' && excluido_id != ''",
        '-created',
        500,
        0,
      )

      let copiados = 0
      for (let i = 0; i < atendidas.length; i++) {
        const sol = atendidas[i]
        const solId = sol.id
        const excluidoId = sol.getString('excluido_id')
        if (!excluidoId) continue

        let exc = null
        try {
          exc = app.findRecordById('excluidos', excluidoId)
        } catch (_) {
          console.log('[0154] excluido não encontrado para solicitacao ' + solId, excluidoId)
          continue
        }
        if (!exc) continue

        // Idempotência: registro já arquivado deste pedido — nada a fazer
        if (exc.getString('solicitacao_id') === solId) continue

        exc.set('solicitacao_id', solId)

        let fsys = null
        try {
          fsys = app.newFilesystem()
        } catch (fsErr) {
          console.log('[0154] Erro ao abrir filesystem:', fsErr)
        }

        const campos = ['assinatura', 'documento']
        for (let c = 0; c < campos.length; c++) {
          const campo = campos[c]
          const filename = sol.getString(campo)
          if (!filename) {
            console.log('[0154] solicitacao ' + solId + ' sem arquivo em ' + campo)
            continue
          }
          try {
            const sourceKey = sol.baseFilesPath() + '/' + filename
            console.log('[0154] copiando ' + campo + ' de ' + sourceKey)
            const reader = fsys.getReader(sourceKey)
            console.log('[0154] reader aberto p/ ' + sourceKey + ': ' + (reader ? 'ok' : 'null'))
            const fileObj = $files.newFileFromReader(reader, filename)
            exc.set(campo, fileObj)
            copiados++
          } catch (fileErr) {
            console.log(
              '[0154] Erro ao copiar ' + campo + ' da solicitacao ' + solId + ':',
              fileErr,
            )
          }
        }

        try {
          app.save(exc)
          console.log('[0154] excluido ' + excluidoId + ' salvo com solicitacao_id=' + solId)
        } catch (saveErr) {
          console.log('[0154] Erro ao salvar excluido ' + excluidoId + ':', saveErr)
        }
      }

      console.log('[0154] Backfill concluído: ' + copiados + ' arquivo(s) copiado(s)')
    } catch (backfillErr) {
      console.log('[0154] Backfill falhou (coleção não afetada):', backfillErr)
    }
  },
  (app) => {
    // Down: remove apenas os campos (não toca nos arquivos já copiados)
    try {
      const col = app.findCollectionByNameOrId('excluidos')
      const paraRemover = ['assinatura', 'documento', 'solicitacao_id']
      for (const nome of paraRemover) {
        const f = col.fields.getByName(nome)
        if (f) {
          col.fields.removeByName(nome)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)

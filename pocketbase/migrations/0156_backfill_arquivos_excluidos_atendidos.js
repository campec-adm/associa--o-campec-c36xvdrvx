// Migration corretiva (one-shot idempotente): a migration 0154 gravou solicitacao_id
// nos excluídos 'atendidos', mas NÃO copiou os arquivos assinatura/documento
// (caso real: SILAS PEDROSO #6a7eorkk4fbqp3r, registro dstfxgyicem3tn1 com os campos de
// arquivo vazios). Esta migration repete o backfill copiando os arquivos da solicitação
// para o registro do excluído.
//
// Idempotência: por solicitacao_id — se o excluído já tem o arquivo do campo gravado,
// nada é copiado de novo. Nunca duplica.
//
// Lembretes do ambiente (goja): sem $app, require nem __hooks — usar o parâmetro `app`
// da migrate(); cópia de arquivo segue o padrão validado nas migrations 0043/0044
// (app.newFilesystem() + fsys.getReader + $files.newFileFromReader).
migrate(
  (app) => {
    let atendidas = []
    try {
      atendidas = app.findRecordsByFilter(
        'solicitacoes_exclusao',
        "status = 'atendida' && excluido_id != ''",
        '-created',
        500,
        0,
      )
    } catch (err) {
      console.log('[0156] falha ao buscar solicitações atendidas: ' + err)
      return
    }

    let excOk = 0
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
        console.log('[0156] excluido não encontrado para solicitacao ' + solId + ': ' + excluidoId)
        continue
      }
      if (!exc) continue

      let fsys = null
      try {
        fsys = app.newFilesystem()
      } catch (fsErr) {
        console.log('[0156] erro ao abrir filesystem: ' + fsErr)
      }

      let alterou = false
      const campos = ['assinatura', 'documento']
      for (let c = 0; c < campos.length; c++) {
        const campo = campos[c]

        // Idempotência: arquivo já arquivado neste excluído — não copia de novo
        if (exc.getString(campo)) continue

        const filename = sol.getString(campo)
        if (!filename) continue

        try {
          const sourceKey = sol.baseFilesPath() + '/' + filename
          const reader = fsys.getReader(sourceKey)
          const fileObj = $files.newFileFromReader(reader, filename)
          exc.set(campo, fileObj)
          alterou = true
          copiados++
          console.log('[0156] copiado ' + campo + ' (' + filename + ') p/ excluido ' + excluidoId)
        } catch (fileErr) {
          console.log('[0156] erro ao copiar ' + campo + ' da solicitacao ' + solId + ':', fileErr)
        }
      }

      if (alterou) {
        try {
          app.save(exc)
          excOk++
          console.log('[0156] excluido ' + excluidoId + ' atualizado (solicitacao ' + solId + ')')
        } catch (saveErr) {
          console.log('[0156] erro ao salvar excluido ' + excluidoId + ':', saveErr)
        }
      }
    }

    console.log(
      '[0156] Backfill concluído: ' +
        excOk +
        ' excluído(s) atualizado(s), ' +
        copiados +
        ' arquivo(s) copiado(s)',
    )
  },
  (app) => {
    // Down: sem efeito — não remove arquivos já arquivados
    console.log('[0156] down: no-op')
  },
)

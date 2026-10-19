migrate(
  (app) => {
    try {
      const targetCpf = '24738509845'
      const reqId = 'jgl26r0m4z161rx' // pedido aprovado em 15/10

      // 1. Obter registro do pedido e do associado
      const req = app.findFirstRecordByData('adhesion_requests', 'id', reqId)
      let memberId = '7mrumgumlsqgrdt'
      try {
        const mem = app.findFirstRecordByData('members', 'cpf', targetCpf)
        if (mem) memberId = mem.id
      } catch (_) {}

      const docCol = app.findCollectionByNameOrId('documents')
      const fs = app.newFilesystem()

      // 2. Anexos do pedido a arquivar se existirem
      const attachments = [
        {
          file: req.getString('documento_foto'), // cnh_neide_m9grb8183y.png
          tipo: 'Outro',
          desc:
            'Documento de Identificação (RG/CNH) — Enviado no Recadastramento (Pedido: ' +
            reqId +
            ')',
        },
        {
          file: req.getString('selfie_documento'), // img_0675_40nt2ak0ie.JPG
          tipo: 'Outro',
          desc: 'Selfie com Documento — Enviado no Recadastramento (Pedido: ' + reqId + ')',
        },
        {
          file: req.getString('assinatura_arquivo'), // assinatura_24738509845_a57lln20js.png
          tipo: 'Outro',
          desc:
            'Assinatura Eletrônica Registrada — Enviada no Recadastramento (Pedido: ' + reqId + ')',
        },
      ]

      for (let i = 0; i < attachments.length; i++) {
        const att = attachments[i]
        if (!att.file) continue

        // Verificar idempotência
        let alreadyExists = false
        try {
          const existing = app.findRecordsByFilter(
            'documents',
            "cpf_titular = '" +
              targetCpf +
              "' && descricao ~ '" +
              reqId +
              "' && descricao ~ '" +
              att.file +
              "'",
            '-created',
            1,
            0,
          )
          if (existing && existing.length > 0) {
            alreadyExists = true
          }
        } catch (_) {}

        if (!alreadyExists) {
          try {
            const sourceKey = req.baseFilesPath() + '/' + att.file
            const r = fs.getReader(sourceKey)
            const fileObj = $files.newFileFromReader(r, att.file)

            const newDoc = new Record(docCol)
            newDoc.set('member', memberId)
            newDoc.set('cpf_titular', targetCpf)
            newDoc.set('tipo', att.tipo)
            newDoc.set('descricao', att.desc + ' [' + att.file + ']')
            newDoc.set('data_documento', '2026-10-15')
            newDoc.set(
              'registrado_por',
              req.getString('decidido_por') || 'Administrador do Sistema',
            )
            newDoc.set('arquivo', fileObj)

            app.save(newDoc)
          } catch (fileErr) {
            console.log('Erro ao arquivar anexo ' + att.file + ':', fileErr)
          }
        }
      }
    } catch (err) {
      console.log('Migration 0043 error:', err)
    }
  },
  (app) => {
    try {
      const records = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '24738509845' && descricao ~ 'jgl26r0m4z161rx'",
        '-created',
        10,
        0,
      )
      for (let i = 0; i < records.length; i++) {
        app.delete(records[i])
      }
    } catch (_) {}
  },
)

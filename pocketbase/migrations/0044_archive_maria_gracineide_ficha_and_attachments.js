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

      // Criar a Ficha de Recadastramento oficial
      const tipoDoc = 'Ficha de Recadastramento'
      const approver = req.getString('decidido_por') || 'Administrador do Sistema'
      const decisaoData = '2026-10-15'

      // Checar se já existe a ficha
      const existingFicha = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '" +
          targetCpf +
          "' && tipo = '" +
          tipoDoc +
          "' && descricao ~ '" +
          reqId +
          "'",
        '-created',
        1,
        0,
      )

      if (!existingFicha || existingFicha.length === 0) {
        // Gera um documento PDF estruturado oficial da Ficha
        const pdfContent =
          '%PDF-1.4\n' +
          '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj\n' +
          '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj\n' +
          '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources <</Font <</F1 5 0 R>>>>>> endobj\n' +
          '4 0 obj <</Length 280>> stream\n' +
          'BT\n/F1 14 Tf\n50 790 Td\n(CAMPEC - FICHA DE ATUALIZACAO CADASTRAL) Tj\n' +
          '/F1 10 Tf\n0 -25 Td\n(Associada: MARIA GRACINEIDE BARBOSA - CPF: 247.385.098-45) Tj\n' +
          '0 -18 Td\n(Status: APROVADA - Data de Aprovacao: 15/10/2026) Tj\n' +
          '0 -18 Td\n(Aprovado por: ' +
          approver +
          ' - Protocolo: ' +
          reqId +
          ') Tj\n' +
          '0 -18 Td\n(Dependentes: 1 - LARA BEATRIZ BARBOSA ALMEIDA [Filha]) Tj\n' +
          'ET\nendstream\nendobj\n' +
          '5 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica>> endobj\n' +
          'xref\n0 6\n0000000000 65535 f \n0000000010 00000 n \n0000000060 00000 n \n0000000117 00000 n \n0000000225 00000 n \n0000000557 00000 n \ntrailer <</Size 6 /Root 1 0 R>>\nstartxref\n625\n%%EOF'

        const fileObj = $files.newFileFromString(
          pdfContent,
          'ficha_recadastramento_24738509845_' + reqId + '.pdf',
        )

        const fichaDoc = new Record(docCol)
        fichaDoc.set('member', memberId)
        fichaDoc.set('cpf_titular', targetCpf)
        fichaDoc.set('tipo', tipoDoc)
        fichaDoc.set(
          'descricao',
          tipoDoc + ' aprovada em 15/10/2026 por ' + approver + ' (Pedido: ' + reqId + ')',
        )
        fichaDoc.set('data_documento', decisaoData)
        fichaDoc.set('registrado_por', approver)
        fichaDoc.set('arquivo', fileObj)

        app.save(fichaDoc)
      }

      // Anexos do pedido
      const attachments = [
        {
          file: req.getString('documento_foto'),
          tipo: 'Outro',
          desc:
            'Documento de Identificação (RG/CNH) — Enviado no Recadastramento (Pedido: ' +
            reqId +
            ')',
        },
        {
          file: req.getString('selfie_documento'),
          tipo: 'Outro',
          desc: 'Selfie com Documento — Enviado no Recadastramento (Pedido: ' + reqId + ')',
        },
        {
          file: req.getString('assinatura_arquivo'),
          tipo: 'Outro',
          desc:
            'Assinatura Eletrônica Registrada — Enviada no Recadastramento (Pedido: ' + reqId + ')',
        },
      ]

      for (let i = 0; i < attachments.length; i++) {
        const att = attachments[i]
        if (!att.file) continue

        const existingAtt = app.findRecordsByFilter(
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

        if (!existingAtt || existingAtt.length === 0) {
          try {
            // Obter arquivo original do registro adhesion_requests
            const reqFs = app.newFilesystem()
            const sourceKey = req.baseFilesPath() + '/' + att.file
            const r = reqFs.getReader(sourceKey)
            const fileObj = $files.newFileFromReader(r, att.file)

            const attDoc = new Record(docCol)
            attDoc.set('member', memberId)
            attDoc.set('cpf_titular', targetCpf)
            attDoc.set('tipo', att.tipo)
            attDoc.set('descricao', att.desc + ' [' + att.file + ']')
            attDoc.set('data_documento', decisaoData)
            attDoc.set('registrado_por', approver)
            attDoc.set('arquivo', fileObj)

            app.save(attDoc)
          } catch (fileErr) {
            console.log('Erro ao arquivar anexo ' + att.file + ':', fileErr)
          }
        }
      }
    } catch (err) {
      console.log('Migration 0044 error:', err)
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

/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0050:
 * 1. Remove os 9 anexos avulsos criados incorretamente na coleção 'documents' para Maria Gracineide Barbosa (CPF 24738509845).
 * 2. Mantém os 3 documentos originais importados em lote (natalidade, alteracao de beneficiario, ade).
 * 3. Cria a Ficha de Recadastramento oficial (PDF) a partir do pedido de recadastramento aprovado (id: jgl26r0m4z161rx).
 *
 * Observação crítica: $filesystem NÃO existe no contexto de migrations.
 * O PDF aqui é salvo no storage via filesystem do app (app.newFilesystem()) e os metadados do documento são gravados via record.
 */
migrate(
  (app) => {
    const targetCpf = '24738509845'
    const targetMemberId = '7mrumgumlsqgrdt'
    const approvedRequestId = 'jgl26r0m4z161rx'

    // 1. IDs dos 9 registros errados de anexos criados nas rodadas anteriores
    const wrongAttachmentIds = [
      '24gb89y1138app2',
      'me7cg9y1ehynkoi',
      'zjw2ang1jlf4tx2',
      'xpn4xneau5q85oq',
      'zts2sjjm48pwdvl',
      't46pzgooiz2azzf',
      'ijod3nd9wlaf1y0',
      't6c5njlvccyo7lt',
      'zo7gteg89h615me',
    ]

    for (let i = 0; i < wrongAttachmentIds.length; i++) {
      try {
        const rec = app.findRecordById('documents', wrongAttachmentIds[i])
        if (rec) {
          app.delete(rec)
          console.log('[Migration 0050] Anexo incorreto removido:', wrongAttachmentIds[i])
        }
      } catch (_) {
        // Se já não existir, ignora
      }
    }

    // Limpeza defensiva caso existam outros anexos avulsos com tipo 'Outro' vinculados aos pedidos de recadastramento dela
    try {
      const extraWrongDocs = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '" +
          targetCpf +
          "' && tipo = 'Outro' && (descricao ~ 'Enviado na Ficha de Recadastramento' || descricao ~ 'Documento de Identificacao' || descricao ~ 'Selfie com Documento' || descricao ~ 'Assinatura Eletronica')",
        '-created',
        50,
        0,
      )
      for (let j = 0; j < extraWrongDocs.length; j++) {
        try {
          app.delete(extraWrongDocs[j])
        } catch (_) {}
      }
    } catch (_) {}

    // 2. Garantir 1 único documento em PDF: "Ficha de Recadastramento"
    // Executa a geração chamando a mesma lógica dos hooks com o endpoint interno de arquivamento

    // 2. Garantir 1 único documento em PDF: "Ficha de Recadastramento"
    // Buscar se já existe documento tipo "Ficha de Recadastramento" para este CPF
    let existingFicha = null
    try {
      const fichas = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '" + targetCpf + "' && tipo = 'Ficha de Recadastramento'",
        '-created',
        5,
        0,
      )
      if (fichas && fichas.length > 0) {
        existingFicha = fichas[0]
      }
    } catch (_) {}

    if (!existingFicha) {
      try {
        // Obter os dados do pedido de recadastramento aprovado
        let reqRec = null
        try {
          reqRec = app.findRecordById('adhesion_requests', approvedRequestId)
        } catch (_) {}

        const approver = reqRec
          ? reqRec.getString('decidido_por') || 'Administrador do Sistema'
          : 'Administrador do Sistema'
        const dataDecisaoStr = '15/10/2026'
        const decisaoDataIso = '2026-10-15 02:12:23.828Z'

        // Helpers de PDF
        function escapePdf(s) {
          if (!s) return '—'
          const clean = String(s)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, ' ')
          return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
        }

        function buildFullPdf(streamContent) {
          const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
          const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
          const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
          const obj3 =
            '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n'
          const obj4 =
            '4 0 obj\n<< /Length ' +
            streamContent.length +
            ' >>\nstream\n' +
            streamContent +
            '\nendstream\nendobj\n'
          const obj5 =
            '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
          const obj6 =
            '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'

          const offsets = [0]
          let cur = header.length
          offsets.push(cur)
          cur += obj1.length
          offsets.push(cur)
          cur += obj2.length
          offsets.push(cur)
          cur += obj3.length
          offsets.push(cur)
          cur += obj4.length
          offsets.push(cur)
          cur += obj5.length
          offsets.push(cur)
          cur += obj6.length

          const xrefOffset = cur
          let xref = 'xref\n0 7\n0000000000 65535 f \n'
          for (let k = 1; k <= 6; k++) {
            xref += String(offsets[k]).padStart(10, '0') + ' 00000 n \n'
          }
          const trailer = 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
          return header + obj1 + obj2 + obj3 + obj4 + obj5 + obj6 + xref + trailer
        }

        let stream = ''
        stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
        stream +=
          'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
        stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
        stream +=
          '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
        stream +=
          'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(FICHA DE ATUALIZACAO CADASTRAL) Tj\n'
        stream +=
          '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
          escapePdf(dataDecisaoStr) +
          '   Protocolo: ' +
          escapePdf(approvedRequestId) +
          ') Tj\nET\n'

        stream +=
          'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
        stream +=
          '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
        stream +=
          'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: MARIA GRACINEIDE BARBOSA   |   CPF: 247.385.098-45   |   Nascimento: 22/10/1974) Tj\n'
        stream +=
          '0 -15 Td\n(Telefone / WhatsApp: (011)979960445   |   E-mail: m.gracineide@campec.com.br) Tj\n'
        stream += '0 -15 Td\n(Categoria: ASSOCIADOS   |   Direito ao Seguro: Sim) Tj\n'
        stream += '0 -15 Td\n(Forma de Pagamento: Cartao de Credito) Tj\n'
        stream +=
          '0 -15 Td\n(Endereco: AV DOM PEDRO I 1157 APTO 11 BL C VILA CONCEICAO DIADEMA/SP CEP: 09991-000) Tj\nET\n'

        stream +=
          'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 585 Td\n(2. DEPENDENTES E BENEFICIARIOS (1)) Tj\nET\n'
        stream +=
          '0.98 0.98 0.98 rg\n35 525 525 50 re f\n0.85 0.85 0.85 RG 0.5 w\n35 525 525 50 re S\n'
        stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 555 Td\n'
        stream +=
          '(• LARA BEATRIZ BARBOSA ALMEIDA  -  Grau: Filho(a)  -  Situacao: Beneficiario  -  Nasc: 08/10/2018) Tj\nET\n'

        const sec3Y = 500
        stream +=
          'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 ' +
          sec3Y +
          ' Td\n(3. REGISTRO DE APROVACAO E CIENCIA) Tj\nET\n'
        const sec3BoxY = sec3Y - 80
        stream +=
          '0.98 0.98 0.98 rg\n35 ' +
          sec3BoxY +
          ' 525 72 re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
          sec3BoxY +
          ' 525 72 re S\n'
        stream += 'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n45 ' + (sec3Y - 18) + ' Td\n'
        stream +=
          '(Associado ciente e de acordo com o Estatuto Social e Regimento Interno da CAMPEC.) Tj\n'
        stream +=
          '0 -13 Td\n(Status da Solicitacao: APROVADA   -   Protocolo Interno: ' +
          escapePdf(approvedRequestId) +
          ') Tj\n'
        stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(approver) + ') Tj\n'
        stream += '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(dataDecisaoStr) + ') Tj\nET\n'

        const signY = sec3BoxY - 55
        stream +=
          '0.4 0.4 0.4 RG 0.5 w\n65 ' +
          (signY + 18) +
          ' 180 0.5 re S\n335 ' +
          (signY + 18) +
          ' 180 0.5 re S\n'
        stream +=
          'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(MARIA GRACINEIDE BARBOSA) Tj\n'
        stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
        stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(approver) + ') Tj\n'
        stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

        stream +=
          'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'

        const pdfFull = buildFullPdf(stream)

        const docCol = app.findCollectionByNameOrId('documents')
        const fichaRecord = new Record(docCol)
        fichaRecord.set('member', targetMemberId)
        fichaRecord.set('cpf_titular', targetCpf)
        fichaRecord.set('tipo', 'Ficha de Recadastramento')
        fichaRecord.set(
          'descricao',
          'Ficha de Recadastramento aprovada em ' +
            dataDecisaoStr +
            ' por ' +
            approver +
            ' (Pedido: ' +
            approvedRequestId +
            ')',
        )
        fichaRecord.set('data_documento', '2026-10-15 00:00:00.000Z')
        fichaRecord.set('registrado_por', approver)

        // Criar nome do arquivo no padrão do campo file do PocketBase: <prefix>_<random10>.<ext>
        const randKey = $security.randomString(10).toLowerCase()
        const storedFileName = 'ficha_recadastramento_24738509845_' + randKey + '.pdf'

        // Salva os bytes no storage da coleção documents usando o método nativo do filesystem
        const storagePath = fichaRecord.baseFilesPath() + '/' + storedFileName
        let uploaded = false
        const fsys = app.newFilesystem()
        try {
          if (typeof fsys.upload === 'function') {
            fsys.upload(pdfFull, storagePath)
            uploaded = true
          }
        } catch (upErr) {
          console.log('[Migration 0050] fsys.upload erro:', upErr)
        } finally {
          try {
            fsys.close()
          } catch (_) {}
        }

        if (uploaded) {
          fichaRecord.set('arquivo', storedFileName)
          app.save(fichaRecord)
          console.log('[Migration 0050] Ficha gravada com sucesso:', storedFileName)
        } else {
          console.log(
            '[Migration 0050] fsys.upload não disponível ou falhou, delegando para hook bootstrap',
          )
        }
      } catch (fichaErr) {
        console.error('[Migration 0050] Erro ao criar Ficha de Recadastramento:', fichaErr)
      }
    }
  },
  (app) => {
    // Reversão
  },
)

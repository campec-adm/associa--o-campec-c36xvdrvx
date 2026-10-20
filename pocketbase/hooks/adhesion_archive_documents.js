/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook para arquivamento automático de Fichas de Adesão e Recadastramento.
 * Quando o status de um pedido é atualizado para 'aprovada', arquiva a ficha e os anexos na pasta do associado.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    if (current.getString('status') !== 'aprovada') {
      e.next()
      return
    }

    const app = $app
    const cleanCpf = current.getString('cpf')
    const reqId = current.id
    const isAdesao = current.getString('modo') === 'adesao'
    const tipoDoc = isAdesao ? 'Ficha de Adesão' : 'Ficha de Recadastramento'
    const approver = current.getString('decidido_por') || 'Administrador do Sistema'
    const decisaoData = current.getString('data_decisao') || new Date().toISOString()

    // Helpers locais
    function formatCpfBr(cpf) {
      if (!cpf) return ''
      const c = String(cpf).replace(/\D/g, '')
      if (c.length !== 11) return cpf
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function formatDateBr(isoStr) {
      if (!isoStr) return '—'
      try {
        const raw = String(isoStr).split('T')[0].split(' ')[0]
        const parts = raw.split('-')
        if (parts.length === 3) return parts[2] + '/' + parts[1] + '/' + parts[0]
        return isoStr
      } catch (_) {
        return isoStr
      }
    }

    function escapePdf(s) {
      if (!s) return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }

    function getCategoriaNome(cat) {
      const c = parseInt(cat, 10)
      switch (c) {
        case 1:
          return 'CB/SD (Cabos e Soldados)'
        case 2:
          return 'SGT (Sargentos)'
        case 3:
          return 'SUB TEN (Subtenentes)'
        case 4:
          return 'OFICIAIS'
        case 5:
          return 'PENSIONISTAS'
        case 6:
          return 'CIVIS'
        case 7:
          return 'BENEMERITOS'
        case 10:
          return 'ASSOCIADOS'
        default:
          return 'Categoria ' + (cat || 'Geral')
      }
    }

    function getFormaPagtoNome(fp) {
      const f = parseInt(fp, 10)
      switch (f) {
        case 1:
          return 'Holerite (Desconto em Folha)'
        case 2:
          return 'Debito Automatico em Conta'
        case 3:
          return 'Boleto Bancario'
        case 4:
          return 'Cartao de Credito'
        case 5:
          return 'PIX / Pagamento Direto'
        default:
          return 'Mensalidade Padrao'
      }
    }

    function getParentescoNome(p) {
      switch (String(p).toUpperCase()) {
        case 'C':
          return 'Conjuge'
        case 'F':
          return 'Filho(a)'
        case 'E':
          return 'Enteado(a)'
        case 'P':
          return 'Pai / Mae'
        case 'M':
          return 'Menor sob Guarda'
        case 'T':
          return 'Tutelado(a)'
        default:
          return 'Dependente'
      }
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
      for (let i = 1; i <= 6; i++) {
        xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
      }
      const trailer = 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
      return header + obj1 + obj2 + obj3 + obj4 + obj5 + obj6 + xref + trailer
    }

    const dataAprovacaoStr = formatDateBr(decisaoData)

    let memberId = ''
    let memberRec = null
    try {
      memberRec = app.findFirstRecordByData('members', 'cpf', cleanCpf)
      if (memberRec) memberId = memberRec.id
    } catch (_) {}

    const docCol = app.findCollectionByNameOrId('documents')

    // Checar se já existe a Ficha
    let fichaExists = false
    try {
      const existingFicha = app.findRecordsByFilter(
        'documents',
        "cpf_titular = '" +
          cleanCpf +
          "' && tipo = '" +
          tipoDoc +
          "' && descricao ~ '" +
          reqId +
          "'",
        '-created',
        1,
        0,
      )
      if (existingFicha && existingFicha.length > 0) {
        fichaExists = true
      }
    } catch (_) {}

    if (!fichaExists) {
      try {
        const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL'
        const nome = current.getString('nome') || (memberRec ? memberRec.getString('nome') : '')
        const dtanasc =
          current.getString('dtanasc') || (memberRec ? memberRec.getString('dtanasc') : '')
        const tel =
          current.getString('telefone') || (memberRec ? memberRec.getString('telefone') : '')
        const email = current.getString('email') || (memberRec ? memberRec.getString('email') : '')
        const cat = current.getInt('categoria') || (memberRec ? memberRec.getInt('categoria') : 6)
        const forma =
          current.getInt('formadesconto') || (memberRec ? memberRec.getInt('formadesconto') : 3)
        const direitoSeguro =
          current.getString('direito_seguro') ||
          (memberRec ? memberRec.getString('direito_seguro') : 'S')
        const end =
          current.getString('endereco') ||
          (memberRec ? memberRec.getString('endereco') : '') +
            ' ' +
            (current.getString('numero') || (memberRec ? memberRec.getString('numero') : '')) +
            ' ' +
            (current.getString('bairro') || (memberRec ? memberRec.getString('bairro') : '')) +
            ' ' +
            (current.getString('cidade') || (memberRec ? memberRec.getString('cidade') : '')) +
            '/' +
            (current.getString('estado') || (memberRec ? memberRec.getString('estado') : '')) +
            ' CEP: ' +
            (current.getString('cep') || (memberRec ? memberRec.getString('cep') : ''))

        let dependentes = []
        try {
          const rawJson = current.getString('dependentes_json')
          if (rawJson) dependentes = JSON.parse(rawJson) || []
        } catch (_) {
          dependentes = []
        }

        let stream = ''
        stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
        stream +=
          'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
        stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
        stream +=
          '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
        stream += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(title) + ') Tj\n'
        stream +=
          '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
          escapePdf(dataAprovacaoStr) +
          '   Protocolo: ' +
          escapePdf(reqId) +
          ') Tj\nET\n'

        stream +=
          'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
        stream +=
          '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
        stream +=
          'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
          escapePdf(nome) +
          '   |   CPF: ' +
          escapePdf(formatCpfBr(cleanCpf)) +
          '   |   Nascimento: ' +
          escapePdf(formatDateBr(dtanasc)) +
          ') Tj\n'
        stream +=
          '0 -15 Td\n(Telefone / WhatsApp: ' +
          escapePdf(tel) +
          '   |   E-mail: ' +
          escapePdf(email) +
          ') Tj\n'
        stream +=
          '0 -15 Td\n(Categoria: ' +
          escapePdf(getCategoriaNome(cat)) +
          '   |   Direito ao Seguro: ' +
          (direitoSeguro === 'N' ? 'Nao' : 'Sim') +
          ') Tj\n'
        stream += '0 -15 Td\n(Forma de Pagamento: ' + escapePdf(getFormaPagtoNome(forma)) + ') Tj\n'
        stream += '0 -15 Td\n(Endereco: ' + escapePdf(end) + ') Tj\nET\n'

        stream +=
          'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 585 Td\n(2. DEPENDENTES E BENEFICIARIOS (' +
          dependentes.length +
          ')) Tj\nET\n'
        const depBoxH = Math.max(50, Math.min(180, dependentes.length * 20 + 20))
        const depBoxY = 575 - depBoxH
        stream +=
          '0.98 0.98 0.98 rg\n35 ' +
          depBoxY +
          ' 525 ' +
          depBoxH +
          ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
          depBoxY +
          ' 525 ' +
          depBoxH +
          ' re S\n'
        stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 ' + (575 - 16) + ' Td\n'
        if (dependentes.length === 0) {
          stream += '(Nenhum dependente cadastrado.) Tj\n'
        } else {
          for (let d = 0; d < dependentes.length; d++) {
            const dep = dependentes[d] || {}
            const depDesc =
              '• ' +
              escapePdf(dep.nome || 'Dependente') +
              '  -  Grau: ' +
              escapePdf(getParentescoNome(dep.grau_parentesco)) +
              '  -  Situacao: ' +
              (dep.situacao === 'B' ? 'Beneficiario' : 'Dependente') +
              (dep.cpf_dep ? '  (CPF: ' + escapePdf(formatCpfBr(dep.cpf_dep)) + ')' : '') +
              (dep.data_nascimento || dep.dtanasc
                ? '  Nasc: ' + escapePdf(formatDateBr(dep.data_nascimento || dep.dtanasc))
                : '')
            if (d === 0) {
              stream += '(' + depDesc + ') Tj\n'
            } else {
              stream += '0 -16 Td\n(' + depDesc + ') Tj\n'
            }
          }
        }
        stream += 'ET\n'

        const sec3Y = depBoxY - 25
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
          escapePdf(reqId) +
          ') Tj\n'
        stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(approver) + ') Tj\n'
        stream +=
          '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(dataAprovacaoStr) + ') Tj\nET\n'

        const signY = sec3BoxY - 55
        stream +=
          '0.4 0.4 0.4 RG 0.5 w\n65 ' +
          (signY + 18) +
          ' 180 0.5 re S\n335 ' +
          (signY + 18) +
          ' 180 0.5 re S\n'
        stream +=
          'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(' + escapePdf(nome) + ') Tj\n'
        stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
        stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(approver) + ') Tj\n'
        stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

        stream +=
          'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'

        const pdfFull = buildFullPdf(stream)
        const fileName =
          (isAdesao ? 'ficha_adesao_' : 'ficha_recadastramento_') + cleanCpf + '_' + reqId + '.pdf'
        const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

        const fichaRecord = new Record(docCol)
        if (memberId) fichaRecord.set('member', memberId)
        fichaRecord.set('cpf_titular', cleanCpf)
        fichaRecord.set('tipo', tipoDoc)
        fichaRecord.set(
          'descricao',
          tipoDoc +
            ' aprovada em ' +
            dataAprovacaoStr +
            ' por ' +
            approver +
            ' (Pedido: ' +
            reqId +
            ')',
        )
        fichaRecord.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
        fichaRecord.set('registrado_por', approver)
        fichaRecord.set('arquivo', fileObj)

        app.save(fichaRecord)
        console.log('[adhesion_archive_hook] Ficha arquivada com sucesso para CPF:', cleanCpf)
      } catch (fichaErr) {
        console.error(
          '[adhesion_archive_hook] Erro ao salvar ficha PDF:',
          fichaErr.message || fichaErr,
        )
      }
    }

    // Copiar anexos
    const attachments = [
      { field: 'documento_foto', tipo: 'Outro', descPrefix: 'Documento de Identificacao (RG/CNH)' },
      { field: 'selfie_documento', tipo: 'Outro', descPrefix: 'Selfie com Documento' },
      {
        field: 'assinatura_arquivo',
        tipo: 'Outro',
        descPrefix: 'Assinatura Eletronica Registrada',
      },
    ]

    let fsys = null
    for (let i = 0; i < attachments.length; i++) {
      const item = attachments[i]
      const filename = current.getString(item.field)
      if (!filename) continue

      let attExists = false
      try {
        const existingAtt = app.findRecordsByFilter(
          'documents',
          "cpf_titular = '" +
            cleanCpf +
            "' && descricao ~ '" +
            reqId +
            "' && descricao ~ '" +
            filename +
            "'",
          '-created',
          1,
          0,
        )
        if (existingAtt && existingAtt.length > 0) attExists = true
      } catch (_) {}

      if (attExists) continue

      try {
        if (!fsys) fsys = app.newFilesystem()
        const fileKey = current.baseFilesPath() + '/' + filename
        let fileObj = null
        try {
          if (typeof fsys.getReuploadableFile === 'function') {
            fileObj = fsys.getReuploadableFile(fileKey, true)
          }
        } catch (_) {}

        if (!fileObj) {
          try {
            const fullPath = app.dataDir() + '/storage/' + fileKey
            fileObj = $filesystem.fileFromPath(fullPath)
          } catch (_) {}
        }

        if (fileObj) {
          const attDoc = new Record(docCol)
          if (memberId) attDoc.set('member', memberId)
          attDoc.set('cpf_titular', cleanCpf)
          attDoc.set('tipo', item.tipo)
          attDoc.set(
            'descricao',
            item.descPrefix +
              ' — Enviado na ' +
              tipoDoc +
              ' (Pedido: ' +
              reqId +
              ') [' +
              filename +
              ']',
          )
          attDoc.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
          attDoc.set('registrado_por', approver)
          attDoc.set('arquivo', fileObj)

          app.save(attDoc)
          console.log('[adhesion_archive_hook] Anexo arquivado:', filename, 'para CPF:', cleanCpf)
        }
      } catch (attErr) {
        console.warn('[adhesion_archive_hook] Falha ao arquivar anexo ' + filename + ':', attErr)
      }
    }

    if (fsys) {
      try {
        fsys.close()
      } catch (_) {}
    }
  } catch (err) {
    console.error('[adhesion_archive_hook] Erro geral ao arquivar pedido:', err)
  }
  e.next()
}, 'adhesion_requests')

/**
 * Endpoint POST /backend/v1/adhesions/archive-retroactive
 * Permite arquivamento retroativo sob demanda (ou chamado na inicialização).
 */
routerAdd(
  'POST',
  '/backend/v1/adhesions/archive-retroactive',
  (e) => {
    try {
      const app = $app
      const approvedRequests = app.findRecordsByFilter(
        'adhesion_requests',
        "status = 'aprovada'",
        '-created',
        500,
        0,
      )

      function formatCpfBr(cpf) {
        if (!cpf) return ''
        const c = String(cpf).replace(/\D/g, '')
        if (c.length !== 11) return cpf
        return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
      }

      function formatDateBr(isoStr) {
        if (!isoStr) return '—'
        try {
          const raw = String(isoStr).split('T')[0].split(' ')[0]
          const parts = raw.split('-')
          if (parts.length === 3) return parts[2] + '/' + parts[1] + '/' + parts[0]
          return isoStr
        } catch (_) {
          return isoStr
        }
      }

      function escapePdf(s) {
        if (!s) return '—'
        const clean = String(s)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^\x20-\x7E]/g, ' ')
        return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
      }

      function getCategoriaNome(cat) {
        const c = parseInt(cat, 10)
        switch (c) {
          case 1:
            return 'CB/SD (Cabos e Soldados)'
          case 2:
            return 'SGT (Sargentos)'
          case 3:
            return 'SUB TEN (Subtenentes)'
          case 4:
            return 'OFICIAIS'
          case 5:
            return 'PENSIONISTAS'
          case 6:
            return 'CIVIS'
          case 7:
            return 'BENEMERITOS'
          case 10:
            return 'ASSOCIADOS'
          default:
            return 'Categoria ' + (cat || 'Geral')
        }
      }

      function getFormaPagtoNome(fp) {
        const f = parseInt(fp, 10)
        switch (f) {
          case 1:
            return 'Holerite (Desconto em Folha)'
          case 2:
            return 'Debito Automatico em Conta'
          case 3:
            return 'Boleto Bancario'
          case 4:
            return 'Cartao de Credito'
          case 5:
            return 'PIX / Pagamento Direto'
          default:
            return 'Mensalidade Padrao'
        }
      }

      function getParentescoNome(p) {
        switch (String(p).toUpperCase()) {
          case 'C':
            return 'Conjuge'
          case 'F':
            return 'Filho(a)'
          case 'E':
            return 'Enteado(a)'
          case 'P':
            return 'Pai / Mae'
          case 'M':
            return 'Menor sob Guarda'
          case 'T':
            return 'Tutelado(a)'
          default:
            return 'Dependente'
        }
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
        for (let i = 1; i <= 6; i++) {
          xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
        }
        const trailer = 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
        return header + obj1 + obj2 + obj3 + obj4 + obj5 + obj6 + xref + trailer
      }

      const docCol = app.findCollectionByNameOrId('documents')
      let archivedRequests = 0
      let alreadyArchivedRequests = 0
      const details = []

      for (let idx = 0; idx < approvedRequests.length; idx++) {
        const req = approvedRequests[idx]
        const cleanCpf = req.getString('cpf')
        const reqId = req.id
        const isAdesao = req.getString('modo') === 'adesao'
        const tipoDoc = isAdesao ? 'Ficha de Adesão' : 'Ficha de Recadastramento'
        const approver = req.getString('decidido_por') || 'Administrador do Sistema'
        const decisaoData = req.getString('data_decisao') || new Date().toISOString()
        const dataAprovacaoStr = formatDateBr(decisaoData)

        let memberId = ''
        let memberRec = null
        try {
          memberRec = app.findFirstRecordByData('members', 'cpf', cleanCpf)
          if (memberRec) memberId = memberRec.id
        } catch (_) {}

        let createdCount = 0

        // Checar ficha
        let fichaExists = false
        try {
          const existingFicha = app.findRecordsByFilter(
            'documents',
            "cpf_titular = '" +
              cleanCpf +
              "' && tipo = '" +
              tipoDoc +
              "' && descricao ~ '" +
              reqId +
              "'",
            '-created',
            1,
            0,
          )
          if (existingFicha && existingFicha.length > 0) fichaExists = true
        } catch (_) {}

        if (!fichaExists) {
          try {
            const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL'
            const nome = req.getString('nome') || (memberRec ? memberRec.getString('nome') : '')
            const dtanasc =
              req.getString('dtanasc') || (memberRec ? memberRec.getString('dtanasc') : '')
            const tel =
              req.getString('telefone') || (memberRec ? memberRec.getString('telefone') : '')
            const email = req.getString('email') || (memberRec ? memberRec.getString('email') : '')
            const cat = req.getInt('categoria') || (memberRec ? memberRec.getInt('categoria') : 6)
            const forma =
              req.getInt('formadesconto') || (memberRec ? memberRec.getInt('formadesconto') : 3)
            const direitoSeguro =
              req.getString('direito_seguro') ||
              (memberRec ? memberRec.getString('direito_seguro') : 'S')
            const end =
              req.getString('endereco') ||
              (memberRec ? memberRec.getString('endereco') : '') +
                ' ' +
                (req.getString('numero') || (memberRec ? memberRec.getString('numero') : '')) +
                ' ' +
                (req.getString('bairro') || (memberRec ? memberRec.getString('bairro') : '')) +
                ' ' +
                (req.getString('cidade') || (memberRec ? memberRec.getString('cidade') : '')) +
                '/' +
                (req.getString('estado') || (memberRec ? memberRec.getString('estado') : '')) +
                ' CEP: ' +
                (req.getString('cep') || (memberRec ? memberRec.getString('cep') : ''))

            let dependentes = []
            try {
              const rawJson = req.getString('dependentes_json')
              if (rawJson) dependentes = JSON.parse(rawJson) || []
            } catch (_) {
              dependentes = []
            }

            let stream = ''
            stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
            stream +=
              'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
            stream +=
              '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
            stream +=
              '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
            stream +=
              'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(title) + ') Tj\n'
            stream +=
              '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
              escapePdf(dataAprovacaoStr) +
              '   Protocolo: ' +
              escapePdf(reqId) +
              ') Tj\nET\n'

            stream +=
              'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
            stream +=
              '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
            stream +=
              'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
              escapePdf(nome) +
              '   |   CPF: ' +
              escapePdf(formatCpfBr(cleanCpf)) +
              '   |   Nascimento: ' +
              escapePdf(formatDateBr(dtanasc)) +
              ') Tj\n'
            stream +=
              '0 -15 Td\n(Telefone / WhatsApp: ' +
              escapePdf(tel) +
              '   |   E-mail: ' +
              escapePdf(email) +
              ') Tj\n'
            stream +=
              '0 -15 Td\n(Categoria: ' +
              escapePdf(getCategoriaNome(cat)) +
              '   |   Direito ao Seguro: ' +
              (direitoSeguro === 'N' ? 'Nao' : 'Sim') +
              ') Tj\n'
            stream +=
              '0 -15 Td\n(Forma de Pagamento: ' + escapePdf(getFormaPagtoNome(forma)) + ') Tj\n'
            stream += '0 -15 Td\n(Endereco: ' + escapePdf(end) + ') Tj\nET\n'

            stream +=
              'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 585 Td\n(2. DEPENDENTES E BENEFICIARIOS (' +
              dependentes.length +
              ')) Tj\nET\n'
            const depBoxH = Math.max(50, Math.min(180, dependentes.length * 20 + 20))
            const depBoxY = 575 - depBoxH
            stream +=
              '0.98 0.98 0.98 rg\n35 ' +
              depBoxY +
              ' 525 ' +
              depBoxH +
              ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
              depBoxY +
              ' 525 ' +
              depBoxH +
              ' re S\n'
            stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 ' + (575 - 16) + ' Td\n'
            if (dependentes.length === 0) {
              stream += '(Nenhum dependente cadastrado.) Tj\n'
            } else {
              for (let d = 0; d < dependentes.length; d++) {
                const dep = dependentes[d] || {}
                const depDesc =
                  '• ' +
                  escapePdf(dep.nome || 'Dependente') +
                  '  -  Grau: ' +
                  escapePdf(getParentescoNome(dep.grau_parentesco)) +
                  '  -  Situacao: ' +
                  (dep.situacao === 'B' ? 'Beneficiario' : 'Dependente') +
                  (dep.cpf_dep ? '  (CPF: ' + escapePdf(formatCpfBr(dep.cpf_dep)) + ')' : '') +
                  (dep.data_nascimento || dep.dtanasc
                    ? '  Nasc: ' + escapePdf(formatDateBr(dep.data_nascimento || dep.dtanasc))
                    : '')
                if (d === 0) {
                  stream += '(' + depDesc + ') Tj\n'
                } else {
                  stream += '0 -16 Td\n(' + depDesc + ') Tj\n'
                }
              }
            }
            stream += 'ET\n'

            const sec3Y = depBoxY - 25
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
              escapePdf(reqId) +
              ') Tj\n'
            stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(approver) + ') Tj\n'
            stream +=
              '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(dataAprovacaoStr) + ') Tj\nET\n'

            const signY = sec3BoxY - 55
            stream +=
              '0.4 0.4 0.4 RG 0.5 w\n65 ' +
              (signY + 18) +
              ' 180 0.5 re S\n335 ' +
              (signY + 18) +
              ' 180 0.5 re S\n'
            stream +=
              'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' +
              (signY + 8) +
              ' Td\n(' +
              escapePdf(nome) +
              ') Tj\n'
            stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
            stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(approver) + ') Tj\n'
            stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

            stream +=
              'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'

            const pdfFull = buildFullPdf(stream)
            const fileName =
              (isAdesao ? 'ficha_adesao_' : 'ficha_recadastramento_') +
              cleanCpf +
              '_' +
              reqId +
              '.pdf'
            const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

            const fichaRecord = new Record(docCol)
            if (memberId) fichaRecord.set('member', memberId)
            fichaRecord.set('cpf_titular', cleanCpf)
            fichaRecord.set('tipo', tipoDoc)
            fichaRecord.set(
              'descricao',
              tipoDoc +
                ' aprovada em ' +
                dataAprovacaoStr +
                ' por ' +
                approver +
                ' (Pedido: ' +
                reqId +
                ')',
            )
            fichaRecord.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
            fichaRecord.set('registrado_por', approver)
            fichaRecord.set('arquivo', fileObj)

            app.save(fichaRecord)
            createdCount++
            console.log('[adhesion_archive_endpoint] Ficha salva para CPF:', cleanCpf)
          } catch (pdfErr) {
            console.error('[adhesion_archive_endpoint] Falha ao criar PDF:', pdfErr)
          }
        }

        // Anexos
        const attachments = [
          {
            field: 'documento_foto',
            tipo: 'Outro',
            descPrefix: 'Documento de Identificacao (RG/CNH)',
          },
          { field: 'selfie_documento', tipo: 'Outro', descPrefix: 'Selfie com Documento' },
          {
            field: 'assinatura_arquivo',
            tipo: 'Outro',
            descPrefix: 'Assinatura Eletronica Registrada',
          },
        ]

        let fsys = null
        for (let i = 0; i < attachments.length; i++) {
          const item = attachments[i]
          const filename = req.getString(item.field)
          if (!filename) continue

          let attExists = false
          try {
            const existingAtt = app.findRecordsByFilter(
              'documents',
              "cpf_titular = '" +
                cleanCpf +
                "' && descricao ~ '" +
                reqId +
                "' && descricao ~ '" +
                filename +
                "'",
              '-created',
              1,
              0,
            )
            if (existingAtt && existingAtt.length > 0) attExists = true
          } catch (_) {}

          if (attExists) continue

          try {
            if (!fsys) fsys = app.newFilesystem()
            const fileKey = req.baseFilesPath() + '/' + filename
            let fileObj = null
            try {
              if (typeof fsys.getReuploadableFile === 'function') {
                fileObj = fsys.getReuploadableFile(fileKey, true)
              }
            } catch (_) {}

            if (!fileObj) {
              try {
                const fullPath = app.dataDir() + '/storage/' + fileKey
                fileObj = $filesystem.fileFromPath(fullPath)
              } catch (_) {}
            }

            if (fileObj) {
              const attDoc = new Record(docCol)
              if (memberId) attDoc.set('member', memberId)
              attDoc.set('cpf_titular', cleanCpf)
              attDoc.set('tipo', item.tipo)
              attDoc.set(
                'descricao',
                item.descPrefix +
                  ' — Enviado na ' +
                  tipoDoc +
                  ' (Pedido: ' +
                  reqId +
                  ') [' +
                  filename +
                  ']',
              )
              attDoc.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
              attDoc.set('registrado_por', approver)
              attDoc.set('arquivo', fileObj)

              app.save(attDoc)
              createdCount++
            }
          } catch (attErr) {
            console.warn('[adhesion_archive_endpoint] Falha anexo:', attErr)
          }
        }

        if (fsys) {
          try {
            fsys.close()
          } catch (_) {}
        }

        if (createdCount > 0) {
          archivedRequests++
          details.push({
            requestId: reqId,
            cpf: cleanCpf,
            nome: req.getString('nome'),
            status: 'arquivado',
            archivedCount: createdCount,
          })
        } else {
          alreadyArchivedRequests++
          details.push({
            requestId: reqId,
            cpf: cleanCpf,
            nome: req.getString('nome'),
            status: 'ja_arquivado',
            archivedCount: 0,
          })
        }
      }

      return e.json(200, {
        success: true,
        totalProcessed: approvedRequests.length,
        archivedRequests: archivedRequests,
        alreadyArchivedRequests: alreadyArchivedRequests,
        details: details,
      })
    } catch (err) {
      console.error('[adhesion_archive_endpoint] Erro:', err)
      return e.json(500, {
        success: false,
        error: err.message || String(err),
      })
    }
  },
  $apis.requireAuth(),
)

/**
 * onAfterBootstrap: ao inicializar, verifica retroativamente pedidos aprovados
 */
onBootstrap((e) => {
  try {
    const app = $app
    const approvedRequests = app.findRecordsByFilter(
      'adhesion_requests',
      "status = 'aprovada'",
      '-created',
      500,
      0,
    )

    function formatCpfBr(cpf) {
      if (!cpf) return ''
      const c = String(cpf).replace(/\D/g, '')
      if (c.length !== 11) return cpf
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function formatDateBr(isoStr) {
      if (!isoStr) return '—'
      try {
        const raw = String(isoStr).split('T')[0].split(' ')[0]
        const parts = raw.split('-')
        if (parts.length === 3) return parts[2] + '/' + parts[1] + '/' + parts[0]
        return isoStr
      } catch (_) {
        return isoStr
      }
    }

    function escapePdf(s) {
      if (!s) return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }

    function getCategoriaNome(cat) {
      const c = parseInt(cat, 10)
      switch (c) {
        case 1:
          return 'CB/SD (Cabos e Soldados)'
        case 2:
          return 'SGT (Sargentos)'
        case 3:
          return 'SUB TEN (Subtenentes)'
        case 4:
          return 'OFICIAIS'
        case 5:
          return 'PENSIONISTAS'
        case 6:
          return 'CIVIS'
        case 7:
          return 'BENEMERITOS'
        case 10:
          return 'ASSOCIADOS'
        default:
          return 'Categoria ' + (cat || 'Geral')
      }
    }

    function getFormaPagtoNome(fp) {
      const f = parseInt(fp, 10)
      switch (f) {
        case 1:
          return 'Holerite (Desconto em Folha)'
        case 2:
          return 'Debito Automatico em Conta'
        case 3:
          return 'Boleto Bancario'
        case 4:
          return 'Cartao de Credito'
        case 5:
          return 'PIX / Pagamento Direto'
        default:
          return 'Mensalidade Padrao'
      }
    }

    function getParentescoNome(p) {
      switch (String(p).toUpperCase()) {
        case 'C':
          return 'Conjuge'
        case 'F':
          return 'Filho(a)'
        case 'E':
          return 'Enteado(a)'
        case 'P':
          return 'Pai / Mae'
        case 'M':
          return 'Menor sob Guarda'
        case 'T':
          return 'Tutelado(a)'
        default:
          return 'Dependente'
      }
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
      for (let i = 1; i <= 6; i++) {
        xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
      }
      const trailer = 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
      return header + obj1 + obj2 + obj3 + obj4 + obj5 + obj6 + xref + trailer
    }

    const docCol = app.findCollectionByNameOrId('documents')

    for (let idx = 0; idx < approvedRequests.length; idx++) {
      const req = approvedRequests[idx]
      const cleanCpf = req.getString('cpf')
      const reqId = req.id
      const isAdesao = req.getString('modo') === 'adesao'
      const tipoDoc = isAdesao ? 'Ficha de Adesão' : 'Ficha de Recadastramento'
      const approver = req.getString('decidido_por') || 'Administrador do Sistema'
      const decisaoData = req.getString('data_decisao') || new Date().toISOString()
      const dataAprovacaoStr = formatDateBr(decisaoData)

      let memberId = ''
      let memberRec = null
      try {
        memberRec = app.findFirstRecordByData('members', 'cpf', cleanCpf)
        if (memberRec) memberId = memberRec.id
      } catch (_) {}

      // Checar ficha
      let fichaExists = false
      try {
        const existingFicha = app.findRecordsByFilter(
          'documents',
          "cpf_titular = '" +
            cleanCpf +
            "' && tipo = '" +
            tipoDoc +
            "' && descricao ~ '" +
            reqId +
            "'",
          '-created',
          1,
          0,
        )
        if (existingFicha && existingFicha.length > 0) fichaExists = true
      } catch (_) {}

      if (!fichaExists) {
        try {
          const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL'
          const nome = req.getString('nome') || (memberRec ? memberRec.getString('nome') : '')
          const dtanasc =
            req.getString('dtanasc') || (memberRec ? memberRec.getString('dtanasc') : '')
          const tel =
            req.getString('telefone') || (memberRec ? memberRec.getString('telefone') : '')
          const email = req.getString('email') || (memberRec ? memberRec.getString('email') : '')
          const cat = req.getInt('categoria') || (memberRec ? memberRec.getInt('categoria') : 6)
          const forma =
            req.getInt('formadesconto') || (memberRec ? memberRec.getInt('formadesconto') : 3)
          const direitoSeguro =
            req.getString('direito_seguro') ||
            (memberRec ? memberRec.getString('direito_seguro') : 'S')
          const end =
            req.getString('endereco') ||
            (memberRec ? memberRec.getString('endereco') : '') +
              ' ' +
              (req.getString('numero') || (memberRec ? memberRec.getString('numero') : '')) +
              ' ' +
              (req.getString('bairro') || (memberRec ? memberRec.getString('bairro') : '')) +
              ' ' +
              (req.getString('cidade') || (memberRec ? memberRec.getString('cidade') : '')) +
              '/' +
              (req.getString('estado') || (memberRec ? memberRec.getString('estado') : '')) +
              ' CEP: ' +
              (req.getString('cep') || (memberRec ? memberRec.getString('cep') : ''))

          let dependentes = []
          try {
            const rawJson = req.getString('dependentes_json')
            if (rawJson) dependentes = JSON.parse(rawJson) || []
          } catch (_) {
            dependentes = []
          }

          let stream = ''
          stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
          stream +=
            'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
          stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
          stream +=
            '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
          stream += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(title) + ') Tj\n'
          stream +=
            '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
            escapePdf(dataAprovacaoStr) +
            '   Protocolo: ' +
            escapePdf(reqId) +
            ') Tj\nET\n'

          stream +=
            'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
          stream +=
            '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
          stream +=
            'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
            escapePdf(nome) +
            '   |   CPF: ' +
            escapePdf(formatCpfBr(cleanCpf)) +
            '   |   Nascimento: ' +
            escapePdf(formatDateBr(dtanasc)) +
            ') Tj\n'
          stream +=
            '0 -15 Td\n(Telefone / WhatsApp: ' +
            escapePdf(tel) +
            '   |   E-mail: ' +
            escapePdf(email) +
            ') Tj\n'
          stream +=
            '0 -15 Td\n(Categoria: ' +
            escapePdf(getCategoriaNome(cat)) +
            '   |   Direito ao Seguro: ' +
            (direitoSeguro === 'N' ? 'Nao' : 'Sim') +
            ') Tj\n'
          stream +=
            '0 -15 Td\n(Forma de Pagamento: ' + escapePdf(getFormaPagtoNome(forma)) + ') Tj\n'
          stream += '0 -15 Td\n(Endereco: ' + escapePdf(end) + ') Tj\nET\n'

          stream +=
            'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 585 Td\n(2. DEPENDENTES E BENEFICIARIOS (' +
            dependentes.length +
            ')) Tj\nET\n'
          const depBoxH = Math.max(50, Math.min(180, dependentes.length * 20 + 20))
          const depBoxY = 575 - depBoxH
          stream +=
            '0.98 0.98 0.98 rg\n35 ' +
            depBoxY +
            ' 525 ' +
            depBoxH +
            ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
            depBoxY +
            ' 525 ' +
            depBoxH +
            ' re S\n'
          stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 ' + (575 - 16) + ' Td\n'
          if (dependentes.length === 0) {
            stream += '(Nenhum dependente cadastrado.) Tj\n'
          } else {
            for (let d = 0; d < dependentes.length; d++) {
              const dep = dependentes[d] || {}
              const depDesc =
                '• ' +
                escapePdf(dep.nome || 'Dependente') +
                '  -  Grau: ' +
                escapePdf(getParentescoNome(dep.grau_parentesco)) +
                '  -  Situacao: ' +
                (dep.situacao === 'B' ? 'Beneficiario' : 'Dependente') +
                (dep.cpf_dep ? '  (CPF: ' + escapePdf(formatCpfBr(dep.cpf_dep)) + ')' : '') +
                (dep.data_nascimento || dep.dtanasc
                  ? '  Nasc: ' + escapePdf(formatDateBr(dep.data_nascimento || dep.dtanasc))
                  : '')
              if (d === 0) {
                stream += '(' + depDesc + ') Tj\n'
              } else {
                stream += '0 -16 Td\n(' + depDesc + ') Tj\n'
              }
            }
          }
          stream += 'ET\n'

          const sec3Y = depBoxY - 25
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
            escapePdf(reqId) +
            ') Tj\n'
          stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(approver) + ') Tj\n'
          stream +=
            '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(dataAprovacaoStr) + ') Tj\nET\n'

          const signY = sec3BoxY - 55
          stream +=
            '0.4 0.4 0.4 RG 0.5 w\n65 ' +
            (signY + 18) +
            ' 180 0.5 re S\n335 ' +
            (signY + 18) +
            ' 180 0.5 re S\n'
          stream +=
            'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' +
            (signY + 8) +
            ' Td\n(' +
            escapePdf(nome) +
            ') Tj\n'
          stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
          stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(approver) + ') Tj\n'
          stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

          stream +=
            'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'

          const pdfFull = buildFullPdf(stream)
          const fileName =
            (isAdesao ? 'ficha_adesao_' : 'ficha_recadastramento_') +
            cleanCpf +
            '_' +
            reqId +
            '.pdf'
          const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

          const fichaRecord = new Record(docCol)
          if (memberId) fichaRecord.set('member', memberId)
          fichaRecord.set('cpf_titular', cleanCpf)
          fichaRecord.set('tipo', tipoDoc)
          fichaRecord.set(
            'descricao',
            tipoDoc +
              ' aprovada em ' +
              dataAprovacaoStr +
              ' por ' +
              approver +
              ' (Pedido: ' +
              reqId +
              ')',
          )
          fichaRecord.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
          fichaRecord.set('registrado_por', approver)
          fichaRecord.set('arquivo', fileObj)

          app.save(fichaRecord)
          console.log('[adhesion_bootstrap] Ficha salva para CPF:', cleanCpf)
        } catch (bootPdfErr) {
          console.error('[adhesion_bootstrap] Falha ao criar PDF:', bootPdfErr)
        }
      }

      // Anexos
      const attachments = [
        {
          field: 'documento_foto',
          tipo: 'Outro',
          descPrefix: 'Documento de Identificacao (RG/CNH)',
        },
        { field: 'selfie_documento', tipo: 'Outro', descPrefix: 'Selfie com Documento' },
        {
          field: 'assinatura_arquivo',
          tipo: 'Outro',
          descPrefix: 'Assinatura Eletronica Registrada',
        },
      ]

      let fsys = null
      for (let i = 0; i < attachments.length; i++) {
        const item = attachments[i]
        const filename = req.getString(item.field)
        if (!filename) continue

        let attExists = false
        try {
          const existingAtt = app.findRecordsByFilter(
            'documents',
            "cpf_titular = '" +
              cleanCpf +
              "' && descricao ~ '" +
              reqId +
              "' && descricao ~ '" +
              filename +
              "'",
            '-created',
            1,
            0,
          )
          if (existingAtt && existingAtt.length > 0) attExists = true
        } catch (_) {}

        if (attExists) continue

        try {
          if (!fsys) fsys = app.newFilesystem()
          const fileKey = req.baseFilesPath() + '/' + filename
          let fileObj = null
          try {
            if (typeof fsys.getReuploadableFile === 'function') {
              fileObj = fsys.getReuploadableFile(fileKey, true)
            }
          } catch (_) {}

          if (!fileObj) {
            try {
              const fullPath = app.dataDir() + '/storage/' + fileKey
              fileObj = $filesystem.fileFromPath(fullPath)
            } catch (_) {}
          }

          if (fileObj) {
            const attDoc = new Record(docCol)
            if (memberId) attDoc.set('member', memberId)
            attDoc.set('cpf_titular', cleanCpf)
            attDoc.set('tipo', item.tipo)
            attDoc.set(
              'descricao',
              item.descPrefix +
                ' — Enviado na ' +
                tipoDoc +
                ' (Pedido: ' +
                reqId +
                ') [' +
                filename +
                ']',
            )
            attDoc.set('data_documento', decisaoData.split('T')[0] + ' 00:00:00.000Z')
            attDoc.set('registrado_por', approver)
            attDoc.set('arquivo', fileObj)

            app.save(attDoc)
          }
        } catch (attErr) {
          console.warn('[adhesion_bootstrap] Falha anexo:', attErr)
        }
      }

      if (fsys) {
        try {
          fsys.close()
        } catch (_) {}
      }
    }
  } catch (err) {
    console.error('[adhesion_bootstrap] Erro no bootstrap:', err)
  }
  e.next()
})

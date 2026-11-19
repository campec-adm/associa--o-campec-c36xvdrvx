/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0172b — SNAPSHOT IMUTÁVEL "COMO ENVIADO" do Requerimento de Benefício.
 *
 * onRecordAfterCreateSuccess em benefit_requests: no ATO DO ENVIO gera o PDF
 * com os dados EXATOS do requerimento + assinatura e documentos ORIGINAIS
 * embutidos (lidos do storage em BINÁRIO, nunca toString) e grava nos campos
 * ficha_pdf / ficha_pdf_descricao / ficha_pdf_gerada_em do próprio registro.
 *
 * NUNCA regera: sem endpoint, sem botão, sem fluxo retroativo.
 * JSVM: toda a lógica é INLINE no corpo do callback. Datas do PocketBase vêm
 * com ESPAÇO (não "T").
 */

onRecordAfterCreateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const rec = e.record

    // ---------- helpers ----------
    function getStr(r, campo) {
      try {
        const v = r.getString(campo)
        return v ? String(v).trim() : ''
      } catch (_) {
        return ''
      }
    }

    function formatCpfBr(cpf) {
      if (!cpf) return ''
      const c = String(cpf).replace(/\D/g, '')
      if (c.length !== 11) return cpf
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    // Datas do PocketBase vêm com ESPAÇO (não "T").
    function parsePbDate(s) {
      if (!s) return null
      const raw = String(s).trim().replace(' ', 'T')
      try {
        const d = new Date(raw)
        if (isNaN(d.getTime())) return null
        return d
      } catch (_) {
        return null
      }
    }

    function formatDateBr(s) {
      const d = parsePbDate(s)
      if (!d) return '—'
      const p = (n) => String(n).padStart(2, '0')
      return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear()
    }

    function formatDateTimeBr(s) {
      const d = parsePbDate(s)
      if (!d) return '—'
      const p = (n) => String(n).padStart(2, '0')
      return (
        p(d.getDate()) +
        '/' +
        p(d.getMonth() + 1) +
        '/' +
        d.getFullYear() +
        ' ' +
        p(d.getHours()) +
        ':' +
        p(d.getMinutes())
      )
    }

    function escapePdf(s) {
      if (!s) return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }

    function utf8Bytes(str) {
      const out = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 0x80) out.push(c)
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
        else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(i + 1)
          i++
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 63),
            0x80 | ((cp >> 6) & 63),
            0x80 | (cp & 63),
          )
        } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
      }
      return out
    }

    // Lê o conteúdo binário de um arquivo do registro (storage local ou S3).
    function readStoredFileBytes(r, field) {
      const fname = getStr(r, field)
      if (!fname) return null
      let fsys = null
      let reader = null
      try {
        fsys = $app.newFilesystem()
        reader = fsys.getReader(r.baseFilesPath() + '/' + fname)
        const chunks = []
        let total = 0
        for (let guard = 0; guard < 512; guard++) {
          const buf = new Uint8Array(65536)
          let n = 0
          try {
            n = reader.read(buf)
          } catch (_) {
            break
          }
          if (!n || n <= 0) break
          chunks.push({ buf: buf, n: n })
          total += n
          if (n < 65536) break
        }
        if (total === 0) return null
        const out = new Array(total)
        let off = 0
        for (let c = 0; c < chunks.length; c++) {
          const ch = chunks[c]
          for (let i = 0; i < ch.n; i++) out[off + i] = ch.buf[i]
          off += ch.n
        }
        return out
      } catch (_) {
        return null
      } finally {
        try {
          if (reader) reader.close()
        } catch (_) {}
        try {
          if (fsys) fsys.close()
        } catch (_) {}
      }
    }

    function jpegSize(bytes) {
      try {
        let i = 2
        while (i + 9 < bytes.length) {
          if (bytes[i] !== 0xff) {
            i++
            continue
          }
          const marker = bytes[i + 1]
          if (
            marker >= 0xc0 &&
            marker <= 0xcf &&
            marker !== 0xc4 &&
            marker !== 0xc8 &&
            marker !== 0xcc
          ) {
            const h = bytes[i + 5] * 256 + bytes[i + 6]
            const w = bytes[i + 7] * 256 + bytes[i + 8]
            if (w > 0 && h > 0) return { w: w, h: h }
            return null
          }
          const len = bytes[i + 2] * 256 + bytes[i + 3]
          if (len <= 0) return null
          i += 2 + len
        }
      } catch (_) {}
      return null
    }

    function buildFullPdfWithImages(streamContent, images) {
      // Apenas imagens realmente embutíveis (bytes JPEG válidos); entradas
      // "noEmbed" (arquivo ausente ou não-JPEG) ficam FORA dos XObjects —
      // um bytes nulo quebraria img.bytes.length e abortaria o snapshot.
      images = (images || []).filter(function (im) {
        return im && im.bytes && !im.noEmbed
      })
      let xobj = ''
      for (let i = 0; i < images.length; i++) xobj += '/Im' + (i + 1) + ' ' + (7 + i) + ' 0 R '
      const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
      const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
      const obj3 =
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >>' +
        (images.length > 0 ? ' /XObject << ' + xobj + '>>' : '') +
        ' >>\nendobj\n'
      const streamB = utf8Bytes(streamContent)
      const obj5 =
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
      const obj6 =
        '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'

      const chunks = []
      let cur = 0
      const off = {}
      function push(a) {
        chunks.push(a)
        cur += a.length
      }
      function pushStr(s) {
        push(utf8Bytes(s))
      }
      function startObj(n, s) {
        off[n] = cur
        pushStr(s)
      }

      pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
      startObj(1, obj1)
      startObj(2, obj2)
      startObj(3, obj3)
      off[4] = cur
      pushStr('4 0 obj\n<< /Length ' + streamB.length + ' >>\nstream\n')
      push(streamB)
      pushStr('\nendstream\nendobj\n')
      startObj(5, obj5)
      startObj(6, obj6)
      for (let i = 0; i < images.length; i++) {
        const img = images[i]
        const head =
          7 +
          i +
          ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' +
          img.w +
          ' /Height ' +
          img.h +
          ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
          img.bytes.length +
          ' >>\nstream\n'
        startObj(7 + i, head)
        push(img.bytes)
        pushStr('\nendstream\nendobj\n')
      }

      const xrefOffset = cur
      const total = 7 + images.length
      let xref = 'xref\n0 ' + total + '\n0000000000 65535 f \n'
      for (let k = 1; k < total; k++) {
        xref += String(off[k]).padStart(10, '0') + ' 00000 n \n'
      }
      pushStr(xref)
      pushStr(
        'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF',
      )

      let totalLen = 0
      for (let i = 0; i < chunks.length; i++) totalLen += chunks[i].length
      const out = new Array(totalLen)
      let o = 0
      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i]
        for (let j = 0; j < ch.length; j++) out[o + j] = ch[j] & 0xff
        o += ch.length
      }
      return out
    }

    // ---------- dados do requerimento ----------
    const reqId = rec.id
    const cpf = getStr(rec, 'member_cpf')
    const nome = getStr(rec, 'member_nome')
    const tipo = getStr(rec, 'tipo')
    const solicitadoPor = getStr(rec, 'solicitado_por') || 'Portal do Associado'
    const descFato = getStr(rec, 'descricao_fato')
    const dataFato = getStr(rec, 'data_fato')
    const valorSolic = rec.getFloat ? String(rec.getFloat('valor_solicitado') || '') : ''
    const status = getStr(rec, 'status') || 'pendente'
    const dataEnvioStr = formatDateTimeBr(getStr(rec, 'created'))

    let memberRec = null
    try {
      const mid = rec.getString('member')
      if (mid) memberRec = app.findRecordById('members', mid)
    } catch (_) {}
    if (!memberRec && cpf) {
      try {
        memberRec = app.findFirstRecordByData('members', 'cpf', cpf)
      } catch (_) {}
    }

    // imagens originais embutidas (apenas JPEG tem dimensão extraível)
    const images = []
    const fileFields = [
      'assinatura_solicitante',
      'doc_solicitante',
      'doc_obito',
      'doc_casamento_uniao',
      'doc_nascimento',
      'doc_boletim_ocorrencia',
    ]
    const labels = [
      'Assinatura do Solicitante',
      'Documento de Identificacao',
      'Certidao de Obito',
      'Certidao de Casamento / Uniao Estavel',
      'Certidao de Nascimento',
      'Boletim de Ocorrencia / Laudo',
    ]
    for (let f = 0; f < fileFields.length; f++) {
      try {
        const b = readStoredFileBytes(rec, fileFields[f])
        if (b && b.length > 100) {
          let dim = null
          if (b[0] === 0xff && b[1] === 0xd8) dim = jpegSize(b)
          if (dim) images.push({ bytes: b, w: dim.w, h: dim.h, label: labels[f] })
          else images.push({ bytes: null, w: 0, h: 0, label: labels[f], noEmbed: true })
        } else {
          images.push({ bytes: null, w: 0, h: 0, label: labels[f], noEmbed: true })
        }
      } catch (_) {
        images.push({ bytes: null, w: 0, h: 0, label: labels[f], noEmbed: true })
      }
    }

    // ---------- stream do PDF ----------
    let stream = ''
    stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
    stream +=
      'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
    stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
    stream += '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
    stream += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(REQUERIMENTO DE BENEFICIO) Tj\n'
    stream +=
      '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(ENVIADO EM: ' +
      escapePdf(dataEnvioStr) +
      '   Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    stream +=
      'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS DO ASSOCIADO REQUERENTE) Tj\nET\n'
    stream += '0.98 0.98 0.98 rg\n35 635 525 72 re f\n0.85 0.85 0.85 RG 0.5 w\n35 635 525 72 re S\n'
    stream +=
      'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
      escapePdf(nome) +
      '   |   CPF: ' +
      escapePdf(formatCpfBr(cpf)) +
      ') Tj\n'
    stream += '0 -15 Td\n(Tipo de Beneficio: ' + escapePdf(tipo) + ') Tj\n'
    stream +=
      '0 -15 Td\n(Solicitado via: ' +
      escapePdf(solicitadoPor) +
      ' em: ' +
      escapePdf(dataEnvioStr) +
      ') Tj\nET\n'

    stream += 'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 615 Td\n(2. REQUERIMENTO) Tj\nET\n'
    stream += '0.98 0.98 0.98 rg\n35 525 525 82 re f\n0.85 0.85 0.85 RG 0.5 w\n35 525 525 82 re S\n'
    stream += 'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 590 Td\n'
    stream += '(Descricao do Fato: ' + escapePdf(descFato || 'Nao informado') + ') Tj\n'
    stream += '0 -15 Td\n(Data do Fato: ' + escapePdf(formatDateBr(dataFato)) + ') Tj\n'
    stream +=
      '0 -15 Td\n(Valor Solicitado: ' +
      escapePdf(valorSolic || 'Nao informado') +
      '   Status no ato do envio: ' +
      escapePdf(status) +
      ') Tj\nET\n'

    // 3. DOCUMENTOS APRESENTADOS NO ENVIO (grade 2 colunas)
    const sec3Y = 505
    const nImgs = images.filter((i) => !i.noEmbed).length
    const rows = Math.ceil(fileFields.length / 2)
    const gridH = rows * 105 + 25
    const boxTop = sec3Y - 25
    stream +=
      'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 ' +
      sec3Y +
      ' Td\n(3. DOCUMENTOS APRESENTADOS NO ENVIO) Tj\nET\n'
    stream +=
      '0.98 0.98 0.98 rg\n35 ' +
      (boxTop - gridH) +
      ' 525 ' +
      gridH +
      ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
      (boxTop - gridH) +
      ' 525 ' +
      gridH +
      ' re S\n'
    const imgTop = boxTop - 18
    // Índice de cada slot DENTRO da lista apenas de imagens embutidas
    // (o nome do XObject /ImN é sequencial sobre a lista filtrada).
    const embedIdx = []
    let curEmbed = 0
    for (let i = 0; i < images.length; i++) {
      if (!images[i].noEmbed && images[i].bytes) embedIdx[i] = curEmbed++
      else embedIdx[i] = -1
    }
    for (let i = 0; i < images.length; i++) {
      const col = i % 2
      const row = Math.floor(i / 2)
      const x = col === 0 ? 60 : 315
      const yLabel = imgTop - row * 105 - 14
      stream +=
        'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n' +
        x +
        ' ' +
        yLabel +
        ' Td\n(' +
        escapePdf(images[i].label) +
        ') Tj\nET\n'
      if (!images[i].noEmbed && images[i].bytes) {
        const img = images[i]
        let w = img.w || 140
        let h = img.h || 70
        const scale = Math.min(140 / w, 80 / h)
        w = Math.max(1, Math.round(w * scale))
        h = Math.max(1, Math.round(h * scale))
        const ix = x + Math.round((140 - w) / 2)
        const iy = yLabel - 8 - h
        stream +=
          'q\n' +
          w +
          ' 0 0 ' +
          h +
          ' ' +
          ix +
          ' ' +
          iy +
          ' cm\n/Im' +
          (embedIdx[i] + 1) +
          ' Do\nQ\n'
      } else {
        stream +=
          'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n' +
          x +
          ' ' +
          (yLabel - 40) +
          ' Td\n(' +
          escapePdf('Não anexado') +
          ') Tj\nET\n'
      }
    }
    if (nImgs === 0) {
      stream +=
        'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n45 ' +
        (boxTop - gridH - 14) +
        ' Td\n(' +
        escapePdf('Nenhum arquivo embutido no envio.') +
        ') Tj\nET\n'
    }

    const signY = boxTop - gridH - 45
    stream += '0.4 0.4 0.4 RG 0.5 w\n65 ' + (signY + 18) + ' 180 0.5 re S\n'
    stream +=
      'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(' + escapePdf(nome) + ') Tj\n'
    stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Requerente - enviada no ato) Tj\nET\n'

    stream +=
      'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(SNAPSHOT IMUTAVEL DO ENVIO - gerado automaticamente no ato do envio pelo Sistema de Gestao da CAMPEC. Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    const pdfFull = buildFullPdfWithImages(stream, images)
    const fileName = 'ficha_beneficio_' + cpf + '_' + reqId + '.pdf'
    const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

    rec.set('ficha_pdf', fileObj)
    rec.set(
      'ficha_pdf_descricao',
      'Snapshot do envio gerado automaticamente em ' + dataEnvioStr + ' (Protocolo: ' + reqId + ')',
    )
    rec.set('ficha_pdf_gerada_em', new Date().toISOString().replace('T', ' '))
    app.save(rec)
    console.log('[ficha_beneficio_snapshot] Snapshot do envio arquivado. Protocolo: ' + reqId)

    // ------------------------------------------------------------------
    // Padrão único de arquivo (v0.0.348): o MESMO PDF também vira um
    // registro na coleção documents (pasta "Benefícios"), visível na tela
    // /documentos. Idempotente: não cria documents duplicado.
    // ------------------------------------------------------------------
    try {
      const filtro = "registro_vinculado = 'benefit_requests_" + reqId + "'"
      const dupes = app.findRecordsByFilter('documents', filtro, '-created', 1, 0)
      if (dupes && dupes.length > 0) {
        console.log(
          '[ficha_beneficio_snapshot] documents já existe para o protocolo ' +
            reqId +
            ' — pulando.',
        )
      } else {
        const docCol = app.findCollectionByNameOrId('documents')
        const docRec = new Record(docCol)
        if (memberRec) docRec.set('member', memberRec.id)
        docRec.set('cpf_titular', cpf)
        docRec.set('tipo', 'Pedido de Benefício')
        docRec.set('pasta', 'Benefícios')
        docRec.set('registro_vinculado', 'benefit_requests_' + reqId)
        docRec.set('nome_origem', fileName)
        docRec.set(
          'descricao',
          'Requerimento de Benefício (' +
            tipo +
            ') — ' +
            nome +
            ' (CPF ' +
            formatCpfBr(cpf) +
            ') — Protocolo: ' +
            reqId,
        )
        docRec.set('data_documento', getStr(rec, 'created'))
        docRec.set('registrado_por', 'Snapshot automático do envio (portal)')
        docRec.set('arquivo', fileObj)
        app.save(docRec)
        console.log('[ficha_beneficio_snapshot] documents criado (Benefícios) — protocolo ' + reqId)
      }
    } catch (docErr) {
      console.error(
        '[ficha_beneficio_snapshot] Falha ao criar documents (não afeta o snapshot):',
        docErr,
      )
    }
  } catch (err) {
    console.error('[ficha_beneficio_snapshot] Erro onRecordAfterCreateSuccess:', err)
  }
}, 'benefit_requests')

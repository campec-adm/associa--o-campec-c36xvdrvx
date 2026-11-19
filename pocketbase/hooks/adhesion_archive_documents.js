/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook SNAPSHOT IMUTÁVEL "COMO ENVIADO" da Ficha de Adesão / Recadastramento.
 *
 * onRecordAfterCreateSuccess em adhesion_requests: no ATO DO ENVIO (create),
 * gera o PDF com os dados EXATOS do formulário + assinatura, documento e
 * selfie ORIGINAIS embutidos (lidos do storage em BINÁRIO, nunca toString)
 * e grava nos campos ficha_pdf / ficha_pdf_descricao / ficha_pdf_gerada_em
 * do PRÓPRIO registro (migration 0172).
 *
 * A APROVAÇÃO não gera PDF — não há endpoint, onBootstrap nem fluxo retroativo.
 * Idempotente: se ficha_pdf já está preenchida, não faz nada.
 * JSVM: toda a lógica é INLINE no corpo do callback. Datas do PocketBase vêm
 * com ESPAÇO (não "T").
 */

onRecordAfterCreateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const rec = e.record

    // ---------- helpers (inline no callback — JSVM) ----------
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

    // Data de nascimento/aniversário: 'YYYY-MM-DD' (date-only) mantém o dia
    // LITERAL (new Date interpretaria como UTC e pularia um dia no Brasil).
    function formatDateBrSafe(s) {
      if (!s) return '—'
      const raw = String(s).trim().replace(' ', 'T')
      const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[3] + '/' + m[2] + '/' + m[1]
      const d = parsePbDate(s)
      if (!d) return String(s)
      const p = (n) => String(n).padStart(2, '0')
      return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear()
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

    // PNG de assinatura tem dimensões no cabeçalho IHDR.
    function pngSize(bytes) {
      try {
        if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
          const w = bytes[16] * 16777216 + bytes[17] * 65536 + bytes[18] * 256 + bytes[19]
          const h = bytes[20] * 16777216 + bytes[21] * 65536 + bytes[22] * 256 + bytes[23]
          if (w > 0 && h > 0) return { w: w, h: h }
        }
      } catch (_) {}
      return null
    }

    // Monta o PDF completo com imagens JPEG/PNG embutidas (em binário).
    // Entradas noEmbed (arquivo ausente ou não-JPEG/PNG) ficam FORA dos
    // XObjects — bytes nulo nunca aborta o snapshot.
    function buildFullPdfWithImages(streamContent, images) {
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
        // PNG entra com decode params de paleta (device RGB direto p/ imagem
        // com Filter FlateDecode não é possível sem zlib aqui) — assinaturas
        // da câmera/canvas do portal são JPEG; PNG só entra se fosse preciso
        // decodificar. Tratamos tudo como DCTDecode (JPEG), igual hook 0172.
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

    // ---------- idempotência: já existe snapshot? ----------
    if (getStr(rec, 'ficha_pdf')) {
      console.log('[ficha_adesao_snapshot] Snapshot ja existe, pulando. Protocolo: ' + rec.id)
      return
    }

    // ---------- dados do formulário (como enviado) ----------
    const reqId = rec.id
    const cpf = getStr(rec, 'cpf')
    const nome = getStr(rec, 'nome')
    const modo = getStr(rec, 'modo') || 'adesao'
    const isAdesao = modo === 'adesao'
    const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL (RECADASTRAMENTO)'
    const dtanasc = getStr(rec, 'dtanasc')
    const tel = getStr(rec, 'telefone')
    const email = getStr(rec, 'email')
    const cat = getStr(rec, 'categoria') || '6'
    const forma = getStr(rec, 'formadesconto') || '3'
    const banco = getStr(rec, 'banco')
    const agencia = getStr(rec, 'agencia')
    const conta = getStr(rec, 'conta')
    const direitoSeguro = getStr(rec, 'direito_seguro') || 'S'
    const status = getStr(rec, 'status') || 'pendente'
    const dataEnvioStr = formatDateTimeBr(getStr(rec, 'created'))

    function getCategoriaNome(c) {
      const v = parseInt(c, 10)
      switch (v) {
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
          return 'Categoria ' + (c || 'Geral')
      }
    }

    function getFormaPagtoNome(f) {
      const v = parseInt(f, 10)
      switch (v) {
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

    // Endereço composto com filtro de partes vazias (padrão 0.0.248).
    function buildEndereco() {
      const endereco = getStr(rec, 'endereco')
      const numero = getStr(rec, 'numero')
      const compl = getStr(rec, 'compl')
      const bairro = getStr(rec, 'bairro')
      const cidade = getStr(rec, 'cidade')
      const estado = getStr(rec, 'estado')
      const cep = getStr(rec, 'cep')
      const parts = []
      if (endereco) {
        parts.push(numero ? endereco + ', ' + numero : endereco)
        if (compl) parts.push(compl)
        if (bairro) parts.push(bairro)
      }
      const cidadeUf = [cidade, estado].filter(Boolean).join('/')
      if (cidadeUf) parts.push(cidadeUf)
      if (cep) parts.push('CEP ' + cep)
      return parts.length > 0 ? parts.join(', ') : 'Não informado'
    }
    const end = buildEndereco()

    let dependentes = []
    try {
      const rawJson = getStr(rec, 'dependentes_json')
      if (rawJson) dependentes = JSON.parse(rawJson) || []
    } catch (_) {
      dependentes = []
    }

    // ---------- anexos originais embutidos (binário) ----------
    const fileFields = ['assinatura_arquivo', 'documento_foto', 'selfie_documento']
    const labels = ['Assinatura do Associado', 'Documento de Identificacao', 'Selfie com Documento']
    const images = []
    for (let f = 0; f < fileFields.length; f++) {
      try {
        const b = readStoredFileBytes(rec, fileFields[f])
        if (b && b.length > 100) {
          let dim = null
          if (b[0] === 0xff && b[1] === 0xd8) dim = jpegSize(b)
          else if (b[0] === 0x89 && b[1] === 0x50) dim = pngSize(b)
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
    stream += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(title) + ') Tj\n'
    stream +=
      '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(ENVIADO EM: ' +
      escapePdf(dataEnvioStr) +
      '   Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    stream +=
      'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
    stream +=
      '0.98 0.98 0.98 rg\n35 600 525 105 re f\n0.85 0.85 0.85 RG 0.5 w\n35 600 525 105 re S\n'
    stream +=
      'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 688 Td\n(Nome: ' +
      escapePdf(nome) +
      '   |   CPF: ' +
      escapePdf(formatCpfBr(cpf)) +
      '   |   Nascimento: ' +
      escapePdf(formatDateBrSafe(dtanasc)) +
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
    if (banco || agencia || conta) {
      stream +=
        'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 588 Td\n(Banco: ' +
        escapePdf(banco || '—') +
        '   Agencia: ' +
        escapePdf(agencia || '—') +
        '   Conta: ' +
        escapePdf(conta || '—') +
        ') Tj\nET\n'
    }

    stream +=
      'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 565 Td\n(2. DEPENDENTES E BENEFICIARIOS (' +
      dependentes.length +
      ')) Tj\nET\n'
    const depBoxH = Math.max(30, Math.min(140, dependentes.length * 18 + 14))
    const depBoxY = 555 - depBoxH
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
    stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 ' + (555 - 16) + ' Td\n'
    if (dependentes.length === 0) {
      stream += '(Nenhum dependente cadastrado.) Tj\nET\n'
    } else {
      for (let d = 0; d < dependentes.length; d++) {
        const dep = dependentes[d] || {}
        const depDesc =
          '- ' +
          escapePdf(dep.nome || 'Dependente') +
          '  -  Grau: ' +
          escapePdf(getParentescoNome(dep.grau_parentesco)) +
          '  -  Situacao: ' +
          (dep.situacao === 'B' ? 'Beneficiario' : 'Dependente') +
          (dep.cpf_dep ? '  (CPF: ' + escapePdf(formatCpfBr(dep.cpf_dep)) + ')' : '') +
          (dep.data_nascimento || dep.dtanasc
            ? '  Nasc: ' + escapePdf(formatDateBrSafe(dep.data_nascimento || dep.dtanasc))
            : '')
        if (d === 0) {
          stream += '(' + depDesc + ') Tj\n'
        } else {
          stream += '0 -16 Td\n(' + depDesc + ') Tj\n'
        }
      }
      stream += 'ET\n'
    }

    // 3. DOCUMENTOS APRESENTADOS NO ENVIO (grade 2 colunas, imagens embutidas)
    const sec3Y = depBoxY - 25
    const rows = Math.ceil(images.length / 2)
    const gridH = rows * 105 + 20
    const boxTop = sec3Y - 20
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
    const imgTop = boxTop - 16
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
      const yLabel = imgTop - row * 105 - 12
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

    const signY = boxTop - gridH - 45
    stream += '0.4 0.4 0.4 RG 0.5 w\n65 ' + (signY + 18) + ' 180 0.5 re S\n'
    stream +=
      'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(' + escapePdf(nome) + ') Tj\n'
    stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado - enviada no ato) Tj\nET\n'

    stream +=
      'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(SNAPSHOT IMUTAVEL DO ENVIO - gerado automaticamente no ato do envio pelo Sistema de Gestao da CAMPEC. Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    const pdfFull = buildFullPdfWithImages(stream, images)
    const fileName = 'ficha_adesao_' + cpf + '_' + reqId + '.pdf'
    const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

    rec.set('ficha_pdf', fileObj)
    rec.set(
      'ficha_pdf_descricao',
      'Snapshot do envio gerado automaticamente em ' + dataEnvioStr + ' (Protocolo: ' + reqId + ')',
    )
    rec.set('ficha_pdf_gerada_em', new Date().toISOString().replace('T', ' '))
    app.save(rec)
    console.log(
      '[ficha_adesao_snapshot] Snapshot do envio arquivado (' + modo + '). Protocolo: ' + reqId,
    )

    // ------------------------------------------------------------------
    // Padrão único de arquivo (v0.0.348): o MESMO PDF também vira um
    // registro na coleção documents (pasta "Adesões" — cobre adesão e
    // recadastramento/atualização), visível na tela /documentos.
    // Idempotente: não cria documents duplicado para o mesmo registro.
    // ------------------------------------------------------------------
    try {
      const filtro = "registro_vinculado = 'adhesion_requests_" + reqId + "'"
      const dupes = app.findRecordsByFilter('documents', filtro, '-created', 1, 0)
      if (dupes && dupes.length > 0) {
        console.log(
          '[ficha_adesao_snapshot] documents já existe para o protocolo ' + reqId + ' — pulando.',
        )
      } else {
        let memberRecDoc = null
        try {
          if (cpf) memberRecDoc = app.findFirstRecordByData('members', 'cpf', cpf)
        } catch (_) {}

        const docCol = app.findCollectionByNameOrId('documents')
        const docRec = new Record(docCol)
        if (memberRecDoc) docRec.set('member', memberRecDoc.id)
        docRec.set('cpf_titular', cpf)
        docRec.set('tipo', isAdesao ? 'Ficha de Adesão' : 'Ficha de Recadastramento')
        docRec.set('pasta', 'Adesões')
        docRec.set('registro_vinculado', 'adhesion_requests_' + reqId)
        docRec.set('nome_origem', fileName)
        docRec.set(
          'descricao',
          (isAdesao ? 'Ficha de Adesão' : 'Ficha de Atualização Cadastral') +
            ' — ' +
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
        console.log('[ficha_adesao_snapshot] documents criado (Adesões) — protocolo ' + reqId)
      }
    } catch (docErr) {
      console.error(
        '[ficha_adesao_snapshot] Falha ao criar documents (não afeta o snapshot):',
        docErr,
      )
    }
  } catch (err) {
    console.error('[ficha_adesao_snapshot] Erro onRecordAfterCreateSuccess:', err)
  }
}, 'adhesion_requests')

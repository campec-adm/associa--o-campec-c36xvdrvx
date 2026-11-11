/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0140 — REPROCESSO RETROATIVO (one-shot) das Fichas de Adesão / Recadastramento
 * arquivadas, agora COM a seção "Documentos Apresentados" (foto do documento e selfie
 * embutidas no PDF como XObject JPEG).
 *
 * Modelo: hook 0136 (reprocess_fichas_0136.js), que funciona — a lógica completa de
 * regeneração foi copiada de lá (buildEnderecoCompleto, buildFichaStream, buildFullPdf,
 * escapePdf etc.) e estendida com a nova seção de fotos.
 *
 * IDEMPOTÊNCIA DUPLA:
 *  - Por ficha: chave 'fichas_fotos_0140_<docId>' em system_notifications (dados_json),
 *    gravada ANTES da substituição do arquivo. Fichas já marcadas são puladas.
 *  - Mestra: a execução inteira é pulada se existir a chave 'fichas_fotos_0140_concluido',
 *    gravada APENAS quando falhas === 0 (permite retomada no próximo boot).
 *
 * Idempotência: chaves gravadas em system_notifications com tipo 'reprocesso_0140'
 * (cada ficha: 'fichas_fotos_0140_<docId>'; mestra: 'fichas_fotos_0140_concluido',
 * gravada só quando falhas === 0, para permitir retomada no próximo boot).
 *
 * Regras do reprocesso (mesmas do 0136):
 *  - documents: tipo 'Ficha de Adesão' ou 'Ficha de Recadastramento' com descricao
 *    contendo "(Pedido: " — fichas "Importado em lote" NUNCA são tocadas.
 *  - Preserva o registro original (id, member, cpf_titular, tipo, data_documento,
 *    registrado_por); substitui APENAS o campo 'arquivo', mantendo o filename base.
 *  - NUNCA duplica registros (só update do arquivo da ficha existente).
 *  - Se uma das fotos não existir/no for JPEG, imprime "Não anexado" no lugar — nunca erro.
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app

    const CHAVE_MESTRA = 'fichas_fotos_0140_concluido'

    function getStr(rec, campo) {
      try {
        const v = rec.getString(campo)
        return v ? String(v).trim() : ''
      } catch (_) {
        return ''
      }
    }

    function buildEnderecoCompleto(req, memberRec) {
      function g(rec, campo) {
        return rec ? getStr(rec, campo) : ''
      }
      const endereco = g(req, 'endereco') || g(memberRec, 'endereco')
      const numero = g(req, 'numero') || g(memberRec, 'numero')
      const compl = g(req, 'compl') || g(memberRec, 'compl')
      const bairro = g(req, 'bairro') || g(memberRec, 'bairro')
      const cidade = g(req, 'cidade') || g(memberRec, 'cidade')
      const estado = g(req, 'estado') || g(memberRec, 'estado')
      const cep = g(req, 'cep') || g(memberRec, 'cep')

      // Mesma lógica corrigida da 0.0.248 (adhesionPdfService.ts):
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

    // ---------- helpers de fotos (mesmo mecanismo do arquivamento) ----------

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

    // Lê o conteúdo binário de um arquivo armazenado no registro (storage local ou S3).
    function readStoredFileBytes(rec, field) {
      let fname = ''
      try {
        fname = String(rec.getString(field) || '').trim()
      } catch (_) {
        return null
      }
      if (!fname) return null
      let fsys = null
      let reader = null
      try {
        fsys = $app.newFilesystem()
        reader = fsys.getReader(rec.baseFilesPath() + '/' + fname)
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
        if (total === 0) {
          // fallback: helper global toBytes(reader) (PocketBase >= 0.29)
          try {
            const raw = toBytes(reader, 0)
            if (raw && raw.length > 0) {
              const out2 = new Array(raw.length)
              for (let i = 0; i < raw.length; i++) out2[i] = raw[i] & 0xff
              return out2
            }
          } catch (_) {}
          return null
        }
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

    // Extrai Width/Height do marcador SOF do JPEG (bytes = number[]).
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

    // Monta o PDF completo (number[] de bytes) com suporte a imagens XObject JPEG.
    function buildFullPdfWithImages(streamContent, images) {
      images = images || []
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

    // Seção "4. DOCUMENTOS APRESENTADOS" — duas imagens lado a lado ou "Não anexado".
    function buildDocumentosFotosStream(opts) {
      const images = opts.images || []
      let s = ''
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 ' +
        opts.secY +
        ' Td\n(4. DOCUMENTOS APRESENTADOS) Tj\nET\n'
      const imgTop = opts.secY - 18
      const boxH = 205
      const boxY = imgTop - boxH
      s +=
        '0.98 0.98 0.98 rg\n35 ' +
        boxY +
        ' 525 ' +
        boxH +
        ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        boxY +
        ' 525 ' +
        boxH +
        ' re S\n'
      const slots = [
        { x: 60, label: 'Documento de Identidade', idx: opts.idxDoc },
        { x: 315, label: 'Selfie com Documento', idx: opts.idxSelfie },
      ]
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]
        s +=
          'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n' +
          sl.x +
          ' ' +
          (imgTop - 14) +
          ' Td\n(' +
          escapePdf(sl.label) +
          ') Tj\nET\n'
        if (sl.idx >= 0 && images[sl.idx]) {
          const img = images[sl.idx]
          let w = img.w || 300
          let h = img.h || 400
          const scale = Math.min(160 / w, 165 / h)
          w = Math.max(1, Math.round(w * scale))
          h = Math.max(1, Math.round(h * scale))
          const ix = sl.x + Math.round((160 - w) / 2)
          const iy = imgTop - 22 - h
          s +=
            'q\n' + w + ' 0 0 ' + h + ' ' + ix + ' ' + iy + ' cm\n/Im' + (sl.idx + 1) + ' Do\nQ\n'
        } else {
          s +=
            'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n' +
            sl.x +
            ' ' +
            (imgTop - 105) +
            ' Td\n(' +
            escapePdf('Não anexado') +
            ') Tj\nET\n'
        }
      }
      return s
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

    function buildFichaStream(opts) {
      const dependentes = opts.dependentes || []
      let stream = ''
      stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      stream +=
        'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      stream +=
        '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
      stream +=
        'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(opts.title) + ') Tj\n'
      stream +=
        '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
        escapePdf(opts.dataAprovacaoStr) +
        '   Protocolo: ' +
        escapePdf(opts.reqId) +
        ') Tj\nET\n'

      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
      stream +=
        '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
      stream +=
        'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
        escapePdf(opts.nome) +
        '   |   CPF: ' +
        escapePdf(formatCpfBr(opts.cpf)) +
        '   |   Nascimento: ' +
        escapePdf(formatDateBr(opts.dtanasc)) +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Telefone / WhatsApp: ' +
        escapePdf(opts.tel) +
        '   |   E-mail: ' +
        escapePdf(opts.email) +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Categoria: ' +
        escapePdf(getCategoriaNome(opts.cat)) +
        '   |   Direito ao Seguro: ' +
        (opts.direitoSeguro === 'N' ? 'Nao' : 'Sim') +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Forma de Pagamento: ' + escapePdf(getFormaPagtoNome(opts.forma)) + ') Tj\n'
      stream += '0 -15 Td\n(Endereco: ' + escapePdf(opts.end) + ') Tj\nET\n'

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
        escapePdf(opts.reqId) +
        ') Tj\n'
      stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(opts.approver) + ') Tj\n'
      stream +=
        '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(opts.dataAprovacaoStr) + ') Tj\nET\n'

      // 4. DOCUMENTOS APRESENTADOS — fotos do documento e selfie embutidas (lado a lado);
      // se não couber na página (muitos dependentes), a seção é omitida sem quebrar o PDF.
      const espacoOk = sec3BoxY - 283 >= 60
      const sec4Y = sec3BoxY - 25
      const signY = espacoOk ? sec3BoxY - 283 : sec3BoxY - 55
      if (espacoOk) {
        stream +=
          buildDocumentosFotosStream({
            secY: sec4Y,
            images: opts.images || [],
            idxDoc: opts.idxDoc,
            idxSelfie: opts.idxSelfie,
          }) + '\n'
      }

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
        escapePdf(opts.nome) +
        ') Tj\n'
      stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
      stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(opts.approver) + ') Tj\n'
      stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

      stream +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'
      return { stream: stream, espacoOk: espacoOk }
    }

    // ---------- execução ----------

    // Idempotência mestra: se a chave concluída já existe, não faz nada.
    let jaConcluido = false
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'reprocesso_0140' && dados_json ~ '" + CHAVE_MESTRA + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        jaConcluido = true
      }
    } catch (chkErr) {
      console.error('[0140] Erro ao checar chave mestra de idempotência:', chkErr)
    }

    if (jaConcluido) {
      console.log('[0140] Reprocesso retroativo já concluído em execução anterior — pulando.')
      return
    }

    // 1. Localiza TODAS as fichas de origem do sistema (descricao contém "(Pedido: ")
    let fichas = []
    try {
      fichas = app.findRecordsByFilter(
        'documents',
        "(tipo = 'Ficha de Adesão' || tipo = 'Ficha de Recadastramento') && descricao ~ '(Pedido: '",
        '-created',
        250,
        0,
      )
    } catch (qErr) {
      console.error('[0140] Erro ao buscar fichas arquivadas:', qErr)
      return
    }

    const sysCol = app.findCollectionByNameOrId('system_notifications')
    let regeneradas = 0
    let puladas = 0
    let falhas = 0
    const detalhes = []

    for (let i = 0; i < fichas.length; i++) {
      const ficha = fichas[i]
      const docId = ficha.id
      const chave = 'fichas_fotos_0140_' + docId

      // idempotência por ficha: já marcada => pulada
      let jaFeito = false
      try {
        const existing = app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'reprocesso_0140' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) jaFeito = true
      } catch (_) {}

      if (jaFeito) {
        puladas++
        detalhes.push({ docId: docId, status: 'ja_reprocessada' })
        continue
      }

      // extrai o protocolo do pedido da descricao: "... (Pedido: <id>)"
      const desc = getStr(ficha, 'descricao')
      const m = desc.match(/\(Pedido:\s*([a-zA-Z0-9]+)\)/)
      const reqId = m ? m[1] : ''
      if (!reqId) {
        puladas++
        detalhes.push({ docId: docId, status: 'sem_pedido_na_descricao' })
        continue
      }

      try {
        const req = app.findRecordById('adhesion_requests', reqId)

        // resolve o associado vinculado (mesma resolução do hook de arquivamento)
        let memberRec = null
        try {
          const fichaMember = getStr(ficha, 'member')
          if (fichaMember) memberRec = app.findRecordById('members', fichaMember)
        } catch (_) {}
        if (!memberRec) {
          try {
            memberRec = app.findFirstRecordByData('members', 'cpf', req.getString('cpf'))
          } catch (_) {}
        }

        const cpf = req.getString('cpf') || ficha.getString('cpf_titular')
        const isAdesao = req.getString('modo') === 'adesao'
        const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL'
        const approver =
          req.getString('decidido_por') ||
          getStr(ficha, 'registrado_por') ||
          'Administrador do Sistema'
        const decisaoData =
          req.getString('data_decisao') ||
          getStr(ficha, 'data_documento') ||
          new Date().toISOString()
        const dataAprovacaoStr = formatDateBr(decisaoData)

        const nome = req.getString('nome') || (memberRec ? memberRec.getString('nome') : '')
        const dtanasc = getStr(req, 'dtanasc') || (memberRec ? getStr(memberRec, 'dtanasc') : '')
        const tel = getStr(req, 'telefone') || (memberRec ? getStr(memberRec, 'telefone') : '')
        const email = getStr(req, 'email') || (memberRec ? getStr(memberRec, 'email') : '')
        const cat = req.getInt('categoria') || (memberRec ? memberRec.getInt('categoria') : 6)
        const forma =
          req.getInt('formadesconto') || (memberRec ? memberRec.getInt('formadesconto') : 3)
        const direitoSeguro =
          getStr(req, 'direito_seguro') || (memberRec ? getStr(memberRec, 'direito_seguro') : 'S')
        const end = buildEnderecoCompleto(req, memberRec)

        let dependentes = []
        try {
          const rawJson = req.getString('dependentes_json')
          if (rawJson) dependentes = JSON.parse(rawJson) || []
        } catch (_) {
          dependentes = []
        }

        // fotos do pedido (documento + selfie) — lidas do storage; só JPEG é embutido
        const images = []
        let idxDoc = -1
        let idxSelfie = -1
        try {
          const docFotoBytes = readStoredFileBytes(req, 'documento_foto')
          if (
            docFotoBytes &&
            docFotoBytes.length > 100 &&
            docFotoBytes[0] === 0xff &&
            docFotoBytes[1] === 0xd8
          ) {
            const dim = jpegSize(docFotoBytes) || { w: 300, h: 400 }
            idxDoc = images.length
            images.push({ bytes: docFotoBytes, w: dim.w, h: dim.h })
          }
        } catch (_) {}
        try {
          const selfieBytes = readStoredFileBytes(req, 'selfie_documento')
          if (
            selfieBytes &&
            selfieBytes.length > 100 &&
            selfieBytes[0] === 0xff &&
            selfieBytes[1] === 0xd8
          ) {
            const dim2 = jpegSize(selfieBytes) || { w: 300, h: 400 }
            idxSelfie = images.length
            images.push({ bytes: selfieBytes, w: dim2.w, h: dim2.h })
          }
        } catch (_) {}

        const built = buildFichaStream({
          title: title,
          dataAprovacaoStr: dataAprovacaoStr,
          reqId: reqId,
          nome: nome,
          cpf: cpf,
          dtanasc: dtanasc,
          tel: tel,
          email: email,
          cat: cat,
          forma: forma,
          direitoSeguro: direitoSeguro,
          end: end,
          dependentes: dependentes,
          approver: approver,
          images: images,
          idxDoc: idxDoc,
          idxSelfie: idxSelfie,
        })
        const pdfFull =
          built.espacoOk && images.length > 0
            ? buildFullPdfWithImages(built.stream, images)
            : buildFullPdf(built.stream)

        // preserva o nome original do arquivo (mesmo filename base, mesmo registro)
        const arquivoAtual = getStr(ficha, 'arquivo')
        const mSuffix = arquivoAtual.match(/_[a-z0-9]{8,}\.pdf$/i)
        const fileName = mSuffix
          ? arquivoAtual
          : (isAdesao ? 'ficha_adesao_' : 'ficha_recadastramento_') + cpf + '_' + reqId + '.pdf'

        const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

        // grava o marcador de idempotência ANTES da substituição do arquivo
        try {
          const notif = new Record(sysCol)
          notif.set('tipo', 'reprocesso_0140')
          notif.set('titulo', 'Reprocesso retroativo de ficha (fotos embutidas 0.0.252)')
          notif.set(
            'mensagem',
            'Ficha regenerada com fotos embutidas: ' + nome + ' (Pedido: ' + reqId + ').',
          )
          notif.set(
            'detalhe',
            'Reprocesso retroativo hook 0140 — PDF da ficha substituído no registro ' +
              docId +
              ' com a seção Documentos Apresentados (foto do documento e selfie).',
          )
          notif.set('lida', true)
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem_entidade: 'hook_0140_reprocesso_fichas_fotos',
            document_id: docId,
            pedido: reqId,
            cpf: cpf,
            fotos_embutidas: images.length,
            arquivo: fileName,
            data_execucao: new Date().toISOString(),
          })
          app.save(notif)
        } catch (logErr) {
          console.warn('[0140] Falha ao gravar marcador de ' + docId + ':', logErr)
        }

        // substitui APENAS o campo arquivo — o registro original é preservado
        ficha.set('arquivo', fileObj)
        app.save(ficha)

        regeneradas++
        detalhes.push({
          docId: docId,
          pedido: reqId,
          nome: nome,
          fotos: images.length,
          status: 'regenerada',
        })
      } catch (itemErr) {
        falhas++
        detalhes.push({
          docId: docId,
          pedido: reqId,
          status: 'erro',
          erro: (itemErr && itemErr.message) || String(itemErr),
        })
        console.error('[0140] Falha ao regenerar ficha ' + docId + ':', itemErr)
      }
    }

    console.log(
      '[0140] Reprocesso retroativo concluído: ' +
        regeneradas +
        ' regeneradas, ' +
        puladas +
        ' puladas, ' +
        falhas +
        ' falhas. Total de fichas de origem do sistema: ' +
        fichas.length,
    )
    try {
      console.log('[0140] Detalhes: ' + JSON.stringify(detalhes))
    } catch (_) {}

    // grava a chave mestra APENAS quando não houve falhas — falhas podem ser
    // retomadas no próximo boot (fichas já regeneradas são puladas pelo marcador).
    if (falhas === 0) {
      try {
        const master = new Record(sysCol)
        master.set('tipo', 'reprocesso_0140')
        master.set('titulo', 'Reprocesso retroativo 0140 concluído')
        master.set(
          'mensagem',
          'Reprocesso retroativo das fichas (fotos embutidas 0.0.252) concluído: ' +
            regeneradas +
            ' regeneradas, ' +
            puladas +
            ' puladas, ' +
            falhas +
            ' falhas.',
        )
        master.set('detalhe', 'Chave mestra de idempotência do hook 0140.')
        master.set('lida', true)
        master.set('destinatario_perfil', 'admin')
        master.set('dados_json', {
          chave_idempotencia: CHAVE_MESTRA,
          origem_entidade: 'hook_0140_reprocesso_fichas_fotos',
          total_fichas: fichas.length,
          regeneradas: regeneradas,
          puladas: puladas,
          falhas: falhas,
          data_execucao: new Date().toISOString(),
        })
        app.save(master)
      } catch (mErr) {
        console.warn('[0140] Falha ao gravar chave mestra de idempotência:', mErr)
      }
    }
  } catch (err) {
    console.error('[0140] Erro no bootstrap do reprocesso:', err)
  }
})

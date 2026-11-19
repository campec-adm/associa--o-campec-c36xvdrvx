/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0175 — RECONSTRUÇÃO ONE-SHOT da Ficha de Pedido de Exclusão (v0.0.346).
 *
 * Caso real: os 3 excluídos efetivados abaixo ficaram sem ficha_pdf válida
 * ("Não tenho como recuperar formulário on line"):
 *   - JOAO AVANZI:    ch8nu3a39necd3t  (pedido adg9cawbkngvs0u)
 *   - SILAS PEDROSO:  dstfxgyicem3tn1  (pedido 6a7eorkk4fbqp3r)
 *   - JOAO BRIZOTI:   8zzcp6jbse77im1  (sem pedido online recuperável)
 *
 * A primeira tentativa (v0.0.345) NUNCA gerou os PDFs: a migration 0175 gravou
 * o marcador de idempotência ANTES da geração real (o hook da reconstrução
 * ainda nem tinha sido implantado), e ao subir o hook viu a MESMA chave
 * ("reconstrucao_fichas_exclusao_0175"), entendeu como já concluído e pulou.
 *
 * Correção (v0.0.346):
 *   - idempotência POR REGISTRO: gera o PDF de cada excluído apenas se a
 *     descrição atual do campo ficha_pdf NÃO contém "Reconstrução do original"
 *     (nada de chave mestra decidir o pulo);
 *   - marcador de conclusão PRÓPRIO do hook, sob chave distinta
 *     "reconstrucao_fichas_exclusao_0175_hook" — a migration nunca deve gravar
 *     marcador de conclusão antes da geração real dos arquivos;
 *   - datas corretas (PB devolve com ESPAÇO em vez de "T" — parse corrigido),
 *     nada de "Invalid Date";
 *   - selo "Reconstrução do original — gerado em <data> por <usuário>" e
 *     rodapé com a versão 0.0.346.
 *
 * O PDF segue EXATAMENTE o construtor do snapshot de exclusão
 * (ficha_exclusao_snapshot.js — mesmos helpers, mesmo layout A4 CAMPEC),
 * alimentado pelos dados do pedido de exclusão (solicitacoes_exclusao) quando
 * existe, com assinatura e documento ORIGINAIS embutidos em BINÁRIO; anexos
 * ausentes aparecem como "Não anexado".
 *
 * JSVM: toda a lógica é INLINE no corpo do callback. Datas PB vêm com ESPAÇO.
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app
    const CHAVE_HOOK = 'reconstrucao_fichas_exclusao_0175_hook'
    const VERSAO = '0.0.346'
    const ALVOS = [
      { excluidoId: 'ch8nu3a39necd3t', pedidoId: 'adg9cawbkngvs0u', nome: 'JOAO AVANZI' },
      { excluidoId: 'dstfxgyicem3tn1', pedidoId: '6a7eorkk4fbqp3r', nome: 'SILAS PEDROSO' },
      { excluidoId: '8zzcp6jbse77im1', pedidoId: '', nome: 'JOAO BRIZOTI' },
    ]

    // =====================================================================
    // ====================== HELPERS (inline no callback) =================
    // =====================================================================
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

    // Datas do PocketBase vêm com ESPAÇO (não "T"): 2026-11-19 14:03:22.123Z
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
            const w = bytes[i + 7] * 256 + bytes[i + 7 - 1]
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

    // Monta o PDF completo (number[] de bytes) com imagens XObject JPEG.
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

    // =====================================================================
    // ================== CONSTRUTOR DO STREAM (layout A4) =================
    // =====================================================================
    function buildExclusaoStream(ctx) {
      const nome = ctx.nome
      const cpf = ctx.cpf
      const controle = ctx.controle
      const motivo = ctx.motivo
      const observacoes = ctx.observacoes
      const pedidoId = ctx.pedidoId || ctx.excluidoId
      const status = ctx.status
      const dataEnvioStr = ctx.dataEnvioStr
      const temImagens = ctx.images.length > 0
      const agora = new Date()
      const p2 = (n) => String(n).padStart(2, '0')
      const geradoEm =
        p2(agora.getDate()) +
        '/' +
        p2(agora.getMonth() + 1) +
        '/' +
        agora.getFullYear() +
        ' ' +
        p2(agora.getHours()) +
        ':' +
        p2(agora.getMinutes())

      // ---------- selo da reconstrução (faixa amarela sob o cabeçalho) ----------
      const seloLinha1 = 'RECONSTRUÇÃO DO ORIGINAL'
      const seloLinha2 =
        'gerado em ' +
        geradoEm +
        ' por Sistema de Gestão CAMPEC — v' +
        VERSAO +
        ' — gerado fora do ato do envio'
      let yCursor = 725
      let stream = ''
      stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      stream +=
        'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      // faixa do selo: fundo amarelo claro, contorno âmbar
      stream +=
        '1 0.965 0.753 rg\n35 725 525 34 re f\n0.83 0.59 0.09 RG 1.2 w\n35 725 525 34 re S\n'
      stream +=
        'BT\n0.55 0.35 0.02 rg\n/F2 10.5 Tf\n48 749 Td\n(' + escapePdf(seloLinha1) + ') Tj\n'
      stream += '/F1 7.5 Tf\n0 -14 Td\n(' + escapePdf(seloLinha2) + '  v' + VERSAO + ') Tj\nET\n'

      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 705 Td\n(1. DADOS DO ASSOCIADO SOLICITANTE) Tj\nET\n'
      stream +=
        '0.98 0.98 0.98 rg\n35 625 525 72 re f\n0.85 0.85 0.85 RG 0.5 w\n35 625 525 72 re S\n'
      stream +=
        'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 680 Td\n(Nome: ' +
        escapePdf(nome) +
        '   |   CPF: ' +
        escapePdf(formatCpfBr(cpf)) +
        ') Tj\n'
      stream += '0 -15 Td\n(Controle: ' + escapePdf(controle || '—') + ') Tj\n'
      stream += '0 -15 Td\n(Envio do pedido de exclusão: ' + escapePdf(dataEnvioStr) + ') Tj\nET\n'

      stream += 'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 605 Td\n(2. SOLICITACAO) Tj\nET\n'
      stream +=
        '0.98 0.98 0.98 rg\n35 510 525 87 re f\n0.85 0.85 0.85 RG 0.5 w\n35 510 525 87 re S\n'
      stream += 'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 575 Td\n'
      stream += '(Motivo declarado pelo solicitante: ' + escapePdf(motivo) + ') Tj\n'
      stream += '0 -15 Td\n(Observacoes: ' + escapePdf(observacoes || 'Nao informado') + ') Tj\n'
      stream +=
        '0 -15 Td\n(Status: ' +
        escapePdf(status) +
        '   Protocolo: ' +
        escapePdf(pedidoId) +
        ') Tj\n'
      stream += '0 -15 Td\n(Reconstrucao do original - gerado fora do ato do envio) Tj\nET\n'

      // 3. DOCUMENTOS — assinatura e documento originais embutidos, ou "Não anexado"
      const sec3Y = 485
      const sec4BoxTop = sec3Y - 25
      const sec4BoxH = temImagens ? 205 : 30
      const signY = sec4BoxTop - sec4BoxH - 30
      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 ' +
        sec3Y +
        ' Td\n(3. DOCUMENTOS APRESENTADOS NO ENVIO) Tj\nET\n'
      if (temImagens) {
        stream +=
          '0.98 0.98 0.98 rg\n35 ' +
          (sec4BoxTop - sec4BoxH) +
          ' 525 ' +
          sec4BoxH +
          ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
          (sec4BoxTop - sec4BoxH) +
          ' 525 ' +
          sec4BoxH +
          ' re S\n'
        const imgTop = sec4BoxTop - 18
        const slots = [
          { x: 60, label: 'Assinatura do Solicitante', idx: ctx.idxAssin },
          { x: 315, label: 'Documento de Identidade', idx: ctx.idxDoc },
        ]
        for (let i = 0; i < slots.length; i++) {
          const sl = slots[i]
          stream +=
            'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n' +
            sl.x +
            ' ' +
            (imgTop - 14) +
            ' Td\n(' +
            escapePdf(sl.label) +
            ') Tj\nET\n'
          if (sl.idx >= 0 && ctx.images[sl.idx]) {
            const img = ctx.images[sl.idx]
            let w = img.w || 200
            let h = img.h || 160
            const scale = Math.min(160 / w, 160 / h)
            w = Math.max(1, Math.round(w * scale))
            h = Math.max(1, Math.round(h * scale))
            const ix = sl.x + Math.round((160 - w) / 2)
            const iy = imgTop - 22 - h
            stream +=
              'q\n' + w + ' 0 0 ' + h + ' ' + ix + ' ' + iy + ' cm\n/Im' + (sl.idx + 1) + ' Do\nQ\n'
          } else {
            stream +=
              'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n' +
              sl.x +
              ' ' +
              (imgTop - 105) +
              ' Td\n(' +
              escapePdf('Não anexado') +
              ') Tj\nET\n'
          }
        }
      } else {
        stream +=
          'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n45 ' +
          (sec4BoxTop - 14) +
          ' Td\n(' +
          escapePdf('Nenhum arquivo de imagem anexado ao envio.') +
          ') Tj\nET\n'
      }

      // rodapé + linha de autenticidade (com a versão)
      stream +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(RECONSTRUÇÃO DO ORIGINAL - v' +
        VERSAO +
        ' - gerado fora do ato do envio pelo Sistema de Gestao da CAMPEC. Protocolo: ' +
        escapePdf(pedidoId) +
        ') Tj\nET\n'
      stream += '0.4 0.4 0.4 RG 0.5 w\n65 ' + (signY + 18) + ' 180 0.5 re S\n'
      stream +=
        'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(' + escapePdf(nome) + ') Tj\n'
      stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Solicitante - enviada no ato) Tj\nET\n'
      return stream
    }

    // =====================================================================
    // ============ VERIFICAÇÃO PRÉVIA — o que está pendente? ==============
    // =====================================================================
    let jaOk = 0
    for (let i = 0; i < ALVOS.length; i++) {
      const alvo = ALVOS[i]
      try {
        const recPre = app.findRecordById('excluidos', alvo.excluidoId)
        const descPre = getStr(recPre, 'ficha_pdf_descricao')
        if (descPre.indexOf('Reconstrução do original') !== -1) {
          jaOk++
          console.log('[0175] ' + alvo.nome + ' já possui ficha reconstruída — pulando.')
        }
      } catch (_) {}
    }
    if (jaOk === ALVOS.length) {
      console.log(
        '[0175] Todos os ' +
          ALVOS.length +
          ' excluídos já possuem ficha reconstruída — nada a fazer.',
      )
      return
    }

    // =====================================================================
    // ==================== LOOP DE RECONSTRUÇÃO (3 alvos) =================
    // =====================================================================
    const resultados = []
    let gerados = 0
    let pulados = 0
    let falhas = 0

    for (let i = 0; i < ALVOS.length; i++) {
      const alvo = ALVOS[i]

      let rec = null
      try {
        rec = app.findRecordById('excluidos', alvo.excluidoId)
      } catch (errF) {
        falhas++
        resultados.push({
          id: alvo.excluidoId,
          nome: alvo.nome,
          status: 'nao_encontrado',
          erro: String(errF),
        })
        console.error('[0175] excluido não encontrado: ' + alvo.excluidoId + ' — ' + errF)
        continue
      }
      if (!rec) continue

      // trava POR REGISTRO: ficha_pdf já com marcação de reconstrução — pula
      const descAtual = getStr(rec, 'ficha_pdf_descricao')
      if (descAtual.indexOf('Reconstrução do original') !== -1) {
        pulados++
        resultados.push({ id: alvo.excluidoId, nome: alvo.nome, status: 'ja_reconstruido' })
        continue
      }

      // ---------- dados do registro excluido ----------
      const cpf = getStr(rec, 'cpf')
      const nome = getStr(rec, 'nome') || alvo.nome
      const controle = getStr(rec, 'controle')
      const excluidoEm = getStr(rec, 'excluido_em') || getStr(rec, 'created')

      // ---------- dados do pedido (solicitacoes_exclusao) ----------
      let pedidoRec = null
      if (alvo.pedidoId) {
        try {
          pedidoRec = app.findRecordById('solicitacoes_exclusao', alvo.pedidoId)
        } catch (_) {}
      }
      if (!pedidoRec && cpf) {
        try {
          const encontrados = app.findRecordsByFilter(
            'solicitacoes_exclusao',
            "member_cpf = '" + cpf + "'",
            '-created',
            1,
            0,
          )
          if (encontrados && encontrados.length > 0) pedidoRec = encontrados[0]
        } catch (_) {}
      }

      const motivo = pedidoRec ? getStr(pedidoRec, 'motivo') : ''
      const observacoes = pedidoRec ? getStr(pedidoRec, 'observacoes') : ''
      const status = pedidoRec ? getStr(pedidoRec, 'status') : getStr(rec, 'motivo')
      const dataEnvioBruta = pedidoRec
        ? getStr(pedidoRec, 'solicitado_em') || getStr(pedidoRec, 'created')
        : excluidoEm
      const dataEnvioStr = formatDateTimeBr(dataEnvioBruta)

      // ---------- imagens originais (BINÁRIO, nunca toString) ----------
      const images = []
      let idxAssin = -1
      let idxDoc = -1
      const fonteAssin = pedidoRec || rec
      const fonteDoc = pedidoRec || rec
      try {
        const assinBytes = readStoredFileBytes(fonteAssin, 'assinatura')
        if (assinBytes && assinBytes.length > 100) {
          let dim = null
          if (assinBytes[0] === 0xff && assinBytes[1] === 0xd8) dim = jpegSize(assinBytes)
          if (dim) {
            idxAssin = images.length
            images.push({ bytes: assinBytes, w: dim.w, h: dim.h })
          }
        }
      } catch (_) {}
      try {
        const docBytes = readStoredFileBytes(fonteDoc, 'documento')
        if (docBytes && docBytes.length > 100) {
          let dim = null
          if (docBytes[0] === 0xff && docBytes[1] === 0xd8) dim = jpegSize(docBytes)
          if (dim) {
            idxDoc = images.length
            images.push({ bytes: docBytes, w: dim.w, h: dim.h })
          }
        }
      } catch (_) {}

      // ---------- gera o PDF ----------
      const ctx = {
        nome: nome,
        cpf: cpf,
        controle: controle,
        motivo: motivo || 'SOLICITOU CANCELAMENTO',
        observacoes: observacoes,
        pedidoId: pedidoRec ? pedidoRec.id : '',
        status: status || 'atendida',
        dataEnvioStr: dataEnvioStr,
        images: images,
        idxAssin: idxAssin,
        idxDoc: idxDoc,
        excluidoId: alvo.excluidoId,
      }
      const stream = buildExclusaoStream(ctx)
      const pdfFull = buildFullPdfWithImages(stream, images)
      const fileName = 'ficha_exclusao_' + cpf + '_' + alvo.excluidoId + '.pdf'
      const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

      const agora = new Date()
      const p2 = (n) => String(n).padStart(2, '0')
      const agoraBr =
        p2(agora.getDate()) +
        '/' +
        p2(agora.getMonth() + 1) +
        '/' +
        agora.getFullYear() +
        ' ' +
        p2(agora.getHours()) +
        ':' +
        p2(agora.getMinutes())

      rec.set('ficha_pdf', fileObj)
      rec.set(
        'ficha_pdf_descricao',
        'Reconstrução do original — gerado em ' +
          agoraBr +
          ' por Sistema de Gestão CAMPEC — v' +
          VERSAO +
          ' — gerado fora do ato do envio' +
          (pedidoRec ? ' (Protocolo: ' + pedidoRec.id + ')' : ''),
      )
      rec.set('ficha_pdf_gerada_em', agora.toISOString().replace('T', ' '))
      app.save(rec)
      gerados++

      // ------------------------------------------------------------------
      // Padrão único de arquivo (v0.0.348): o MESMO PDF reconstruído também
      // vira registro na coleção documents (pasta "Exclusões"), visível na
      // tela /documentos. Idempotente por registro_vinculado.
      // ------------------------------------------------------------------
      try {
        let jaTemDoc = false
        try {
          const dupes = app.findRecordsByFilter(
            'documents',
            "registro_vinculado = 'excluidos_" + alvo.excluidoId + "'",
            '-created',
            1,
            0,
          )
          jaTemDoc = dupes && dupes.length > 0
        } catch (_) {}

        if (!jaTemDoc) {
          let memberRecDoc = null
          try {
            if (cpf) memberRecDoc = app.findFirstRecordByData('members', 'cpf', cpf)
          } catch (_) {}

          const docCol = app.findCollectionByNameOrId('documents')
          const docRec = new Record(docCol)
          if (memberRecDoc) docRec.set('member', memberRecDoc.id)
          docRec.set('cpf_titular', cpf)
          docRec.set('tipo', 'Ficha de Exclusão')
          docRec.set('pasta', 'Exclusões')
          docRec.set('registro_vinculado', 'excluidos_' + alvo.excluidoId)
          docRec.set('nome_origem', fileName)
          docRec.set(
            'descricao',
            'Ficha de Exclusão — ' +
              nome +
              ' (CPF ' +
              formatCpfBr(cpf) +
              '), controle ' +
              (controle || '—') +
              ' — Reconstrução do original (v' +
              VERSAO +
              ')',
          )
          docRec.set('data_documento', excluidoEm)
          docRec.set('registrado_por', 'Reconstrução automática v' + VERSAO)
          docRec.set('arquivo', fileObj)
          app.save(docRec)
          console.log('[0175] documents criado (Exclusões) — excluído ' + alvo.excluidoId)
        } else {
          console.log('[0175] documents já existe para excluído ' + alvo.excluidoId + ' — pulando.')
        }
      } catch (docErr) {
        console.error('[0175] Falha ao criar documents (não afeta a reconstrução):', docErr)
      }
      resultados.push({
        id: alvo.excluidoId,
        nome: nome,
        status: 'reconstruido',
        pedido: pedidoRec ? pedidoRec.id : '',
        imagens: images.length,
        versao: VERSAO,
      })
      console.log(
        '[0175] Ficha de exclusão reconstruída: ' +
          nome +
          ' (' +
          alvo.excluidoId +
          ') — pedido: ' +
          (pedidoRec ? pedidoRec.id : 'n/a') +
          ', imagens: ' +
          images.length +
          ', v' +
          VERSAO,
      )
    }

    console.log(
      '[0175] Concluído: ' +
        gerados +
        ' ficha(s) reconstruída(s), ' +
        pulados +
        ' já reconstruída(s) (puladas), ' +
        falhas +
        ' falha(s).',
    )

    // ---------- marcador PRÓPRIO do hook + trilha de auditoria ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Reconstrução das fichas de exclusão — 3 excluídos (0175, hook v0.0.346)')
      notif.set(
        'mensagem',
        'Reconstrução concluída pelo hook: ' +
          gerados +
          ' ficha(s) gerada(s) com selo "Reconstrução do original", ' +
          pulados +
          ' já reconstruída(s), ' +
          falhas +
          ' falha(s). Alvos: AVANZI, SILAS PEDROSO, BRIZOTI.',
      )
      notif.set('detalhe', 'Hook one-shot 0175 (idempotente POR REGISTRO via ficha_pdf_descricao).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE_HOOK,
        origem_entidade: 'hook_0175_reconstrucao_fichas_exclusao',
        resultados: resultados,
        gerados: gerados,
        pulados: pulados,
        falhas: falhas,
        versao: VERSAO,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0175] Falha ao gravar marcador de idempotência:', logErr)
    }
  } catch (err) {
    console.error('[0175] Erro inesperado na reconstrução das fichas de exclusão:', err)
  }
})

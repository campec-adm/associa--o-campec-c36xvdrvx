/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0172 — SNAPSHOT IMUTÁVEL "COMO ENVIADO" da Solicitação de Exclusão.
 *
 * onRecordAfterCreateSuccess em solicitacoes_exclusao: no ATO DO ENVIO gera o PDF
 * com os dados EXATOS do pedido + assinatura e documento ORIGINAIS embutidos
 * (lidos do storage em BINÁRIO, nunca toString) e grava nos campos ficha_pdf /
 * ficha_pdf_descricao / ficha_pdf_gerada_em do próprio registro.
 *
 * NUNCA regera: não há endpoint, botão ou fluxo retroativo. Registros antigos
 * sem snapshot são tratados apenas pela migration one-shot de reconstrução
 * (marcada "Reconstrução do original"), travada por chave de idempotência.
 *
 * JSVM: toda a lógica é INLINE no corpo do callback (declarações de nível-topo
 * não são visíveis dentro de callbacks). Datas do PocketBase vêm com ESPAÇO.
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

    // =====================================================================
    // ======== SUPORTE A ANEXOS: JPEG + PNG + PDF (v0.0.352) ==============
    // =====================================================================
    // PNG não-entrelaçado 8-bit: decode completo (inflate zlib + unfilter)
    // e embutido como XObject RGB sem filtro, com /SMask DeviceGray quando há
    // canal alfa. Interlaçado ou profundidade exótica → fallback "Não anexado".
    // Anexo em PDF ("%PDF") → slot textual com o nome do arquivo.
    function zlibInflate(src, maxOut) {
      try {
        let inPos = 0
        let bitBuf = 0
        let bitCnt = 0
        function bits(need) {
          let val = bitBuf
          while (bitCnt < need) {
            if (inPos >= src.length) throw new Error('eof')
            val |= src[inPos++] << bitCnt
            bitCnt += 8
          }
          bitBuf = val >> need
          bitCnt -= need
          return val & ((1 << need) - 1)
        }
        function construct(lengths, n) {
          const MAXBITS = 15
          const count = []
          for (let i = 0; i <= MAXBITS; i++) count[i] = 0
          for (let s = 0; s < n; s++) count[lengths[s]]++
          if (count[0] === n) return null
          let left = 1
          for (let len = 1; len <= MAXBITS; len++) {
            left <<= 1
            left -= count[len]
            if (left < 0) return null
          }
          const offs = []
          offs[1] = 0
          for (let len = 1; len < MAXBITS; len++) offs[len + 1] = offs[len] + count[len]
          const symbol = []
          for (let sym = 0; sym < n; sym++)
            if (lengths[sym] !== 0) symbol[offs[lengths[sym]]++] = sym
          return { count: count, symbol: symbol }
        }
        function decodeSym(h) {
          let code = 0
          let first = 0
          let index = 0
          for (let len = 1; len <= 15; len++) {
            code |= bits(1)
            const cnt = h.count[len]
            if (code - first < cnt) return h.symbol[index + (code - first)]
            index += cnt
            first += cnt
            first <<= 1
            code <<= 1
          }
          throw new Error('codigo huffman invalido')
        }
        const LBASE = [
          3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
          131, 163, 195, 227, 258,
        ]
        const LEXT = [
          0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
        ]
        const DBASE = [
          1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
          2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
        ]
        const DEXT = [
          0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12,
          13, 13,
        ]
        bits(8) // CMF
        bits(8) // FLG
        const out = new Uint8Array(maxOut)
        let outLen = 0
        let fixedLit = null
        let fixedDist = null
        for (let guard = 0; guard < 100000; guard++) {
          const last = bits(1)
          const tipo = bits(2)
          if (tipo === 0) {
            bitBuf = 0
            bitCnt = 0
            const len = src[inPos] | (src[inPos + 1] << 8)
            const nlen = src[inPos + 2] | (src[inPos + 3] << 8)
            inPos += 4
            if ((len ^ 0xffff) !== nlen) throw new Error('bloco stored invalido')
            for (let i = 0; i < len; i++) {
              if (outLen >= maxOut) throw new Error('overflow')
              out[outLen++] = src[inPos++] & 0xff
            }
          } else if (tipo === 1 || tipo === 2) {
            let litH = null
            let distH = null
            if (tipo === 1) {
              if (!fixedLit) {
                const ll = []
                for (let i = 0; i < 144; i++) ll[i] = 8
                for (let i = 144; i < 256; i++) ll[i] = 9
                for (let i = 256; i < 280; i++) ll[i] = 7
                for (let i = 280; i < 288; i++) ll[i] = 8
                fixedLit = construct(ll, 288)
                const dl = []
                for (let i = 0; i < 30; i++) dl[i] = 5
                fixedDist = construct(dl, 30)
              }
              litH = fixedLit
              distH = fixedDist
            } else {
              const hlit = bits(5) + 257
              const hdist = bits(5) + 1
              const hclen = bits(4) + 4
              const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
              const cl = []
              for (let i = 0; i < 19; i++) cl[i] = 0
              for (let i = 0; i < hclen; i++) cl[ORDER[i]] = bits(3)
              const clh = construct(cl, 19)
              if (!clh) throw new Error('tabela de codigos invalida')
              const lens = []
              let n = 0
              while (n < hlit + hdist) {
                const sym = decodeSym(clh)
                if (sym < 16) lens[n++] = sym
                else if (sym === 16) {
                  if (n === 0) throw new Error('repeticao invalida')
                  const prev = lens[n - 1]
                  const rep = 3 + bits(2)
                  for (let i = 0; i < rep && n < hlit + hdist; i++) lens[n++] = prev
                } else if (sym === 17) {
                  const rep = 3 + bits(3)
                  for (let i = 0; i < rep && n < hlit + hdist; i++) lens[n++] = 0
                } else {
                  const rep = 11 + bits(7)
                  for (let i = 0; i < rep && n < hlit + hdist; i++) lens[n++] = 0
                }
              }
              litH = construct(lens.slice(0, hlit), hlit)
              distH = construct(lens.slice(hlit), hdist)
              if (!litH) throw new Error('tabela literal invalida')
            }
            for (let guard2 = 0; guard2 < 10000000; guard2++) {
              const sym = decodeSym(litH)
              if (sym < 256) {
                if (outLen >= maxOut) throw new Error('overflow')
                out[outLen++] = sym
              } else if (sym === 256) break
              else {
                const li = sym - 257
                if (li >= LBASE.length) throw new Error('comprimento invalido')
                const length = LBASE[li] + (LEXT[li] ? bits(LEXT[li]) : 0)
                if (!distH) throw new Error('distancia ausente')
                const dsym = decodeSym(distH)
                if (dsym >= DBASE.length) throw new Error('distancia invalida')
                const dist = DBASE[dsym] + (DEXT[dsym] ? bits(DEXT[dsym]) : 0)
                if (dist > outLen || dist <= 0) throw new Error('distancia fora do alcance')
                for (let i = 0; i < length; i++) {
                  if (outLen >= maxOut) throw new Error('overflow')
                  out[outLen] = out[outLen - dist]
                  outLen++
                }
              }
            }
          } else throw new Error('tipo de bloco invalido')
          if (last) break
        }
        return out.slice(0, outLen)
      } catch (_) {
        return null
      }
    }

    function pngDecode(bytes) {
      try {
        if (!bytes || bytes.length < 57) return null
        if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47)
          return null
        const w = bytes[16] * 16777216 + bytes[17] * 65536 + bytes[18] * 256 + bytes[19]
        const h = bytes[20] * 16777216 + bytes[21] * 65536 + bytes[22] * 256 + bytes[23]
        const bitDepth = bytes[24]
        const colorType = bytes[25]
        const interlace = bytes[28]
        if (w <= 0 || h <= 0 || w * h > 4000000) return null
        // interlaçado ou profundidade exótica → fallback (null = "Não anexado")
        if (bitDepth !== 8 || interlace !== 0) return null
        let ch = 0
        let hasAlpha = false
        if (colorType === 2) ch = 3
        else if (colorType === 6) {
          ch = 4
          hasAlpha = true
        } else if (colorType === 0) ch = 1
        else if (colorType === 4) {
          ch = 2
          hasAlpha = true
        } else if (colorType === 3) ch = 1
        else return null
        let pos = 8
        const idat = []
        let idatLen = 0
        let plte = null
        let trns = null
        while (pos + 8 <= bytes.length) {
          const len =
            bytes[pos] * 16777216 + bytes[pos + 1] * 65536 + bytes[pos + 2] * 256 + bytes[pos + 3]
          if (len < 0 || pos + 8 + len + 4 > bytes.length) break
          const t0 = bytes[pos + 4]
          const t1 = bytes[pos + 5]
          const t2 = bytes[pos + 6]
          const t3 = bytes[pos + 7]
          const ds = pos + 8
          if (t0 === 0x49 && t1 === 0x44 && t2 === 0x41 && t3 === 0x54) {
            for (let i = 0; i < len; i++) idat[idatLen++] = bytes[ds + i]
          } else if (t0 === 0x50 && t1 === 0x4c && t2 === 0x54 && t3 === 0x45) {
            plte = bytes.slice(ds, ds + len)
          } else if (t0 === 0x74 && t1 === 0x52 && t2 === 0x4e && t3 === 0x53) {
            trns = bytes.slice(ds, ds + len)
          }
          pos = ds + len + 4
        }
        if (idatLen === 0) return null
        const stride = w * ch
        const raw = zlibInflate(idat, (stride + 1) * h + 64)
        if (!raw || raw.length < (stride + 1) * h) return null
        const recData = new Uint8Array(stride * h)
        for (let r = 0; r < h; r++) {
          const ft = raw[r * (stride + 1)]
          const rs = r * (stride + 1) + 1
          const dss = r * stride
          for (let x = 0; x < stride; x++) {
            const a = x >= ch ? recData[dss + x - ch] : 0
            const b = r > 0 ? recData[dss + x - stride] : 0
            const c = r > 0 && x >= ch ? recData[dss + x - stride - ch] : 0
            let v = raw[rs + x]
            if (ft === 1) v = v + a
            else if (ft === 2) v = v + b
            else if (ft === 3) v = v + ((a + b) >> 1)
            else if (ft === 4) {
              const pp = a + b - c
              const pa = Math.abs(pp - a)
              const pb = Math.abs(pp - b)
              const pc = Math.abs(pp - c)
              v = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
            }
            recData[dss + x] = v & 0xff
          }
        }
        const rgb = new Uint8Array(w * h * 3)
        let alpha = null
        if (hasAlpha) alpha = new Uint8Array(w * h)
        if (colorType === 3 && trns && trns.length > 0 && !alpha) {
          alpha = new Uint8Array(w * h)
          for (let i = 0; i < w * h; i++) alpha[i] = 255
        }
        for (let i = 0; i < w * h; i++) {
          if (colorType === 2) {
            rgb[i * 3] = recData[i * 3]
            rgb[i * 3 + 1] = recData[i * 3 + 1]
            rgb[i * 3 + 2] = recData[i * 3 + 2]
          } else if (colorType === 6) {
            rgb[i * 3] = recData[i * 4]
            rgb[i * 3 + 1] = recData[i * 4 + 1]
            rgb[i * 3 + 2] = recData[i * 4 + 2]
            alpha[i] = recData[i * 4 + 3]
          } else if (colorType === 0) {
            const g = recData[i]
            rgb[i * 3] = g
            rgb[i * 3 + 1] = g
            rgb[i * 3 + 2] = g
          } else if (colorType === 4) {
            const g = recData[i * 2]
            rgb[i * 3] = g
            rgb[i * 3 + 1] = g
            rgb[i * 3 + 2] = g
            alpha[i] = recData[i * 2 + 1]
          } else {
            const idx = recData[i]
            if (plte && idx * 3 + 2 < plte.length) {
              rgb[i * 3] = plte[idx * 3]
              rgb[i * 3 + 1] = plte[idx * 3 + 1]
              rgb[i * 3 + 2] = plte[idx * 3 + 2]
            }
            if (alpha && trns) alpha[i] = idx < trns.length ? trns[idx] : 255
          }
        }
        return { w: w, h: h, rgb: rgb, alpha: alpha }
      } catch (_) {
        return null
      }
    }

    // classificação do anexo: imagem embutível (JPEG/PNG decodificado), PDF
    // anexado (slot textual com o nome do arquivo) ou nada ("Não anexado")
    function classifyAnexo(bytes, fileName) {
      if (!bytes || bytes.length < 8) return { state: 'none', imgIdx: -1, pdfNome: '' }
      if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
        return { state: 'pdf', imgIdx: -1, pdfNome: fileName || 'arquivo.pdf' }
      }
      if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        const dim = jpegSize(bytes)
        if (dim)
          return {
            state: 'img',
            imgIdx: -1,
            pdfNome: '',
            img: { kind: 'jpeg', bytes: bytes, w: dim.w, h: dim.h },
          }
        return { state: 'none', imgIdx: -1, pdfNome: '' }
      }
      if (bytes[0] === 0x89 && bytes[1] === 0x50) {
        const dec = pngDecode(bytes)
        if (dec)
          return {
            state: 'img',
            imgIdx: -1,
            pdfNome: '',
            img: { kind: 'raw', w: dec.w, h: dec.h, rgb: dec.rgb, alpha: dec.alpha },
          }
        return { state: 'none', imgIdx: -1, pdfNome: '' }
      }
      return { state: 'none', imgIdx: -1, pdfNome: '' }
    }

    function registerSlotImage(images, slot) {
      if (slot.state === 'img' && slot.img) {
        slot.imgIdx = images.length
        images.push(slot.img)
      }
      return slot
    }

    // Monta o PDF completo (number[] de bytes) com imagens XObject:
    //   - JPEG: /DCTDecode (binário original);
    //   - PNG decodificado: amostras cruas SEM filtro (RGB) + /SMask opcional.
    // Cada imagem ocupa 2 números de objeto (imagem + SMask reservado).
    function buildFullPdfWithImages(streamContent, images) {
      images = images || []
      let xobj = ''
      for (let i = 0; i < images.length; i++) xobj += '/Im' + (i + 1) + ' ' + (7 + 2 * i) + ' 0 R '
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
        const objNum = 7 + 2 * i
        if (img.kind === 'jpeg') {
          const head =
            objNum +
            ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' +
            img.w +
            ' /Height ' +
            img.h +
            ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
            img.bytes.length +
            ' >>\nstream\n'
          startObj(objNum, head)
          push(img.bytes)
          pushStr('\nendstream\nendobj\n')
        } else {
          const head =
            objNum +
            ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' +
            img.w +
            ' /Height ' +
            img.h +
            ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ' +
            img.rgb.length +
            (img.alpha ? ' /SMask ' + (objNum + 1) + ' 0 R' : '') +
            ' >>\nstream\n'
          startObj(objNum, head)
          push(img.rgb)
          pushStr('\nendstream\nendobj\n')
          if (img.alpha) {
            const smaskHead =
              objNum +
              1 +
              ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' +
              img.w +
              ' /Height ' +
              img.h +
              ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ' +
              img.alpha.length +
              ' >>\nstream\n'
            startObj(objNum + 1, smaskHead)
            push(img.alpha)
            pushStr('\nendstream\nendobj\n')
          }
        }
      }

      const total = 7 + 2 * images.length
      const xrefOffset = cur
      let xref = 'xref\n0 ' + total + '\n0000000000 65535 f \n'
      for (let k = 1; k < total; k++) {
        if (off[k] === undefined) xref += '0000000000 65535 f \n'
        else xref += String(off[k]).padStart(10, '0') + ' 00000 n \n'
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

    // ---------- dados do pedido (exatamente como enviado) ----------
    const reqId = rec.id
    const cpf = getStr(rec, 'member_cpf')
    const nome = getStr(rec, 'member_nome')
    const motivo = getStr(rec, 'motivo')
    const observacoes = getStr(rec, 'observacoes')
    const status = getStr(rec, 'status') || 'pendente'
    const solicitadoEm = getStr(rec, 'solicitado_em') || getStr(rec, 'created')
    const dataEnvioStr = formatDateTimeBr(solicitadoEm)
    const dataEnvioDia = formatDateBr(solicitadoEm)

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
    const controle = memberRec ? getStr(memberRec, 'controle') : ''

    // anexos originais (BINÁRIO): JPEG/PNG embutidos, PDF → marcação textual (v0.0.352)
    const images = []
    let slotAssin = { state: 'none', imgIdx: -1, pdfNome: '' }
    let slotDoc = { state: 'none', imgIdx: -1, pdfNome: '' }
    try {
      slotAssin = classifyAnexo(readStoredFileBytes(rec, 'assinatura'), getStr(rec, 'assinatura'))
      registerSlotImage(images, slotAssin)
    } catch (_) {}
    try {
      slotDoc = classifyAnexo(readStoredFileBytes(rec, 'documento'), getStr(rec, 'documento'))
      registerSlotImage(images, slotDoc)
    } catch (_) {}

    // ---------- stream do PDF ----------
    let stream = ''
    stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
    stream +=
      'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
    stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
    stream += '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
    stream += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(SOLICITACAO DE EXCLUSAO) Tj\n'
    stream +=
      '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(ENVIADO EM: ' +
      escapePdf(dataEnvioStr) +
      '   Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    stream +=
      'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS DO ASSOCIADO SOLICITANTE) Tj\nET\n'
    stream += '0.98 0.98 0.98 rg\n35 635 525 72 re f\n0.85 0.85 0.85 RG 0.5 w\n35 635 525 72 re S\n'
    stream +=
      'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
      escapePdf(nome) +
      '   |   CPF: ' +
      escapePdf(formatCpfBr(cpf)) +
      ') Tj\n'
    stream += '0 -15 Td\n(Controle: ' + escapePdf(controle || '—') + ') Tj\n'
    stream +=
      '0 -15 Td\n(Enviado pelo Portal do Associado em: ' + escapePdf(dataEnvioStr) + ') Tj\nET\n'

    stream += 'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 615 Td\n(2. SOLICITACAO) Tj\nET\n'
    stream += '0.98 0.98 0.98 rg\n35 525 525 82 re f\n0.85 0.85 0.85 RG 0.5 w\n35 525 525 82 re S\n'
    stream += 'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 590 Td\n'
    stream += '(Motivo declarado pelo solicitante: ' + escapePdf(motivo) + ') Tj\n'
    stream += '0 -15 Td\n(Observacoes: ' + escapePdf(observacoes || 'Nao informado') + ') Tj\n'
    stream +=
      '0 -15 Td\n(Status no ato do envio: ' +
      escapePdf(status) +
      '   Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'

    // 3. DOCUMENTOS APRESENTADOS — assinatura e documento originais embutidos
    const sec3Y = 505
    const temImagens =
      (slotAssin && slotAssin.state !== 'none') || (slotDoc && slotDoc.state !== 'none')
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
        { x: 60, label: 'Assinatura do Solicitante', sl: slotAssin },
        { x: 315, label: 'Documento de Identidade', sl: slotDoc },
      ]
      for (let i = 0; i < slots.length; i++) {
        const item = slots[i]
        stream +=
          'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n' +
          item.x +
          ' ' +
          (imgTop - 14) +
          ' Td\n(' +
          escapePdf(item.label) +
          ') Tj\nET\n'
        const slot = item.sl || { state: 'none', imgIdx: -1, pdfNome: '' }
        if (slot.state === 'img' && slot.imgIdx >= 0 && images[slot.imgIdx]) {
          const img = images[slot.imgIdx]
          let w = img.w || 200
          let h = img.h || 160
          const scale = Math.min(160 / w, 160 / h)
          w = Math.max(1, Math.round(w * scale))
          h = Math.max(1, Math.round(h * scale))
          const ix = item.x + Math.round((160 - w) / 2)
          const iy = imgTop - 22 - h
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
            (slot.imgIdx + 1) +
            ' Do\nQ\n'
        } else if (slot.state === 'pdf') {
          const nomeArq = String(slot.pdfNome || '').slice(0, 44)
          stream +=
            'BT\n0.2 0.25 0.3 rg\n/F2 8 Tf\n' +
            item.x +
            ' ' +
            (imgTop - 58) +
            ' Td\n(Documento apresentado em) Tj\n'
          stream += '/F1 8 Tf\n0 -12 Td\n(arquivo PDF anexo:) Tj\n'
          stream += '/F1 7 Tf\n0 -14 Td\n(' + escapePdf('(' + nomeArq + ')') + ') Tj\nET\n'
        } else {
          stream +=
            'BT\n0.45 0.45 0.45 rg\n/F1 8 Tf\n' +
            item.x +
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

    // rodapé + linha de autenticidade
    stream +=
      'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(SNAPSHOT IMUTAVEL DO ENVIO - gerado automaticamente no ato do envio pelo Sistema de Gestao da CAMPEC. Protocolo: ' +
      escapePdf(reqId) +
      ') Tj\nET\n'
    stream += '0.4 0.4 0.4 RG 0.5 w\n65 ' + (signY + 18) + ' 180 0.5 re S\n'
    stream +=
      'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' + (signY + 8) + ' Td\n(' + escapePdf(nome) + ') Tj\n'
    stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Solicitante - enviada no ato) Tj\nET\n'

    const pdfFull = buildFullPdfWithImages(stream, images)
    const fileName = 'ficha_exclusao_' + cpf + '_' + reqId + '.pdf'
    const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

    rec.set('ficha_pdf', fileObj)
    rec.set(
      'ficha_pdf_descricao',
      'Snapshot do envio gerado automaticamente em ' + dataEnvioStr + ' (Protocolo: ' + reqId + ')',
    )
    rec.set('ficha_pdf_gerada_em', new Date().toISOString().replace('T', ' '))
    app.save(rec)
    console.log('[ficha_exclusao_snapshot] Snapshot do envio arquivado. Protocolo: ' + reqId)

    // ------------------------------------------------------------------
    // Padrão único de arquivo (v0.0.348): o MESMO PDF também vira um
    // registro na coleção documents (pasta "Exclusões"), visível na tela
    // /documentos. Reaproveita o fileObj — binário gravado uma única vez
    // (PocketBase copia o fonte para a nova localização na hora do save).
    // Idempotente: não cria documents duplicado para o mesmo registro.
    // ------------------------------------------------------------------
    try {
      const filtro = "registro_vinculado = 'solicitacoes_exclusao_" + reqId + "'"
      const dupes = app.findRecordsByFilter('documents', filtro, '-created', 1, 0)
      if (dupes && dupes.length > 0) {
        console.log(
          '[ficha_exclusao_snapshot] documents já existe para o protocolo ' + reqId + ' — pulando.',
        )
      } else {
        const docCol = app.findCollectionByNameOrId('documents')
        const docRec = new Record(docCol)
        if (memberRec) docRec.set('member', memberRec.id)
        docRec.set('cpf_titular', cpf)
        docRec.set('tipo', 'Ficha de Exclusão')
        docRec.set('pasta', 'Exclusões')
        docRec.set('registro_vinculado', 'solicitacoes_exclusao_' + reqId)
        docRec.set('nome_origem', fileName)
        docRec.set(
          'descricao',
          'Ficha de Exclusão — ' +
            nome +
            ' (CPF ' +
            formatCpfBr(cpf) +
            '), controle ' +
            (controle || '—') +
            ' — Protocolo: ' +
            reqId,
        )
        docRec.set('data_documento', solicitadoEm)
        docRec.set('registrado_por', 'Snapshot automático do envio (portal)')
        docRec.set('arquivo', fileObj)
        app.save(docRec)
        console.log('[ficha_exclusao_snapshot] documents criado (Exclusões) — protocolo ' + reqId)
      }
    } catch (docErr) {
      console.error(
        '[ficha_exclusao_snapshot] Falha ao criar documents (não afeta o snapshot):',
        docErr,
      )
    }
  } catch (err) {
    console.error('[ficha_exclusao_snapshot] Erro onRecordAfterCreateSuccess:', err)
  }
}, 'solicitacoes_exclusao')

/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0174 — HISTÓRICO DE APROVAÇÕES em PDF (documento complementar).
 *
 * A cada aprovação (1ª e 2ª) de um pedido recebido ONLINE, arquiva/atualiza um
 * PDF "Histórico de Aprovações" no PRÓPRIO registro (campos historico_pdf /
 * historico_pdf_dados / historico_pdf_gerada_em, migration 0174). O snapshot
 * imutável do envio (ficha_pdf) NÃO é tocado — nada é regerado nele.
 *
 * Gatilhos (mesmos da 2ª aprovação do sino impressao_arquivo_sino.js):
 *   adhesion_requests       -> aprovacao1_status vira 'aprovada' (1ª) e
 *                              aprovacao2_status/status viram 'aprovada' (2ª)
 *   benefit_requests        -> aprovacao1_status 'aprovada' (1ª) e
 *                              aprovacao2_status 'aprovada' (2ª)
 *   solicitacoes_exclusao   -> status 'aprovada_1' (1ª) e 'aprovada_2' (2ª)
 *   (adhesion_requests cobre adesão E recadastramento/atualização cadastral —
 *   mesma coleção, campo modo)
 *
 * IDEMPOTÊNCIA POR APROVAÇÃO: a lista vive em historico_pdf_dados (JSON); cada
 * entrada tem a chave "<estagio>_<aprovador>_<data>" e duplicatas são
 * descartadas. Quando o documento ainda não existe é criado; se já existe é
 * SUBSTITUÍDO pela nova versão (uma página com todas as aprovações).
 *
 * JSVM POCKETBASE: declarações de nível-topo NÃO são visíveis dentro de
 * callbacks (pool de VM separado) — TODA a lógica fica INLINE no corpo de cada
 * callback. Datas do PocketBase vêm com ESPAÇO (não "T").
 */

// ---------- Módulo 1: adhesion_requests (adesão, recadastramento/atualização) ----------
onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const current = e.record
    const original = current.original()
    const getStr = function (r, campo) {
      try {
        const v = r.getString(campo)
        return v ? String(v).trim() : ''
      } catch (err) {
        return ''
      }
    }
    const parsePbDate = function (s) {
      if (!s) return null
      try {
        const d = new Date(String(s).trim().replace(' ', 'T'))
        if (isNaN(d.getTime())) return null
        return d
      } catch (err) {
        return null
      }
    }
    const formatDateTimeBr = function (s) {
      const d = parsePbDate(s)
      if (!d) return '—'
      const p = function (n) {
        return String(n).padStart(2, '0')
      }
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
    const escapePdf = function (s) {
      if (s === undefined || s === null || s === '') return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }
    const utf8Bytes = function (str) {
      const out = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 0x80) {
          out.push(c)
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(i + 1)
          i++
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 63),
            0x80 | ((cp >> 6) & 63),
            0x80 | (cp & 63),
          )
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
        }
      }
      return out
    }
    const buildPdf = function (streamContent) {
      const streamB = utf8Bytes(streamContent)
      const chunks = []
      let cur = 0
      const off = {}
      const push = function (a) {
        chunks.push(a)
        cur += a.length
      }
      const pushStr = function (s) {
        push(utf8Bytes(s))
      }
      const startObj = function (n, s) {
        off[n] = cur
        pushStr(s)
      }
      pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
      startObj(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
      startObj(2, '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')
      startObj(
        3,
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
      )
      off[4] = cur
      pushStr('4 0 obj\n<< /Length ' + streamB.length + ' >>\nstream\n')
      push(streamB)
      pushStr('\nendstream\nendobj\n')
      startObj(
        5,
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      startObj(
        6,
        '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      const xrefOffset = cur
      const total = 7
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
    const coletarAprovacoes = function (reg) {
      const lista = []
      const a1 = getStr(reg, 'aprovacao1_status')
      const a2 = getStr(reg, 'aprovacao2_status')
      const st = getStr(reg, 'status')
      if (a1 === 'aprovada') {
        lista.push({
          chave:
            'aprovada1_' + getStr(reg, 'aprovacao1_por') + '_' + getStr(reg, 'aprovacao1_data'),
          estagio: '1ª Aprovação',
          aprovado_por: getStr(reg, 'aprovacao1_por') || '—',
          data: getStr(reg, 'aprovacao1_data'),
          observacao: getStr(reg, 'aprovacao1_observacao') || '',
        })
      }
      if (a2 === 'aprovada' || st === 'aprovada') {
        lista.push({
          chave:
            'aprovada2_' + getStr(reg, 'aprovacao2_por') + '_' + getStr(reg, 'aprovacao2_data'),
          estagio: '2ª Aprovação (Homologação)',
          aprovado_por: getStr(reg, 'aprovacao2_por') || '—',
          data: getStr(reg, 'aprovacao2_data') || getStr(reg, 'data_decisao'),
          observacao: getStr(reg, 'aprovacao2_observacao') || '',
        })
      }
      return lista
    }
    const montarStream = function (protocolo, tituloDoc, nomeDoc, geradoEm, unicos) {
      let s = ''
      s += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      s += 'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      s += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      s += '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
      s += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(HISTORICO DE APROVACOES) Tj\nET\n'
      s +=
        'BT\n0.2 0.25 0.3 rg\n/F1 7.5 Tf\n48 722 Td\n(Protocolo: ' +
        escapePdf(protocolo) +
        '   Gerado em: ' +
        escapePdf(geradoEm) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 700 Td\n(' +
        escapePdf(tituloDoc) +
        ' - ' +
        escapePdf(nomeDoc) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 676 Td\n(APROVACOES REGISTRADAS NO SISTEMA) Tj\nET\n'
      const rowH = 34
      const boxTop = 660
      const boxH = unicos.length * rowH + 20
      s +=
        '0.98 0.98 0.98 rg\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re S\n'
      let y = boxTop - 22
      for (let i = 0; i < unicos.length; i++) {
        const ap = unicos[i]
        s +=
          'BT\n0.06 0.37 0.27 rg\n/F2 9 Tf\n45 ' + y + ' Td\n(' + escapePdf(ap.estagio) + ') Tj\n'
        s +=
          '0.15 0.15 0.15 rg\n/F1 8 Tf\n220 0 Td\n(Aprovado por: ' +
          escapePdf(ap.aprovado_por) +
          ') Tj\nET\n'
        s +=
          'BT\n0.3 0.3 0.3 rg\n/F1 7.5 Tf\n45 ' +
          (y - 13) +
          ' Td\n(Data/Hora: ' +
          escapePdf(formatDateTimeBr(ap.data)) +
          (ap.observacao ? '   |   Observacao: ' + escapePdf(ap.observacao) : '') +
          ') Tj\nET\n'
        y -= rowH
      }
      if (unicos.length === 1) {
        s +=
          'BT\n0.45 0.45 0.45 rg\n/F1 7.5 Tf\n45 ' +
          (boxTop - boxH - 15) +
          ' Td\n(' +
          escapePdf(
            'Aguardando a aprovação seguinte (este documento é atualizado a cada aprovação).',
          ) +
          ') Tj\nET\n'
      }
      s +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(DOCUMENTO COMPLEMENTAR DO SNAPSHOT DO ENVIO - gerado automaticamente a cada aprovacao. Protocolo: ' +
        escapePdf(protocolo) +
        ') Tj\nET\n'
      return s
    }

    // ---------- detecção do gatilho ----------
    const curA1 = current.getString('aprovacao1_status')
    const prevA1 = original ? original.getString('aprovacao1_status') : ''
    const curA2 = current.getString('aprovacao2_status')
    const prevA2 = original ? original.getString('aprovacao2_status') : ''
    const curStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    const virou1 = curA1 === 'aprovada' && prevA1 !== 'aprovada'
    const virou2 =
      (curA2 === 'aprovada' && prevA2 !== 'aprovada') ||
      (curStatus === 'aprovada' && prevStatus !== 'aprovada')
    if (!virou1 && !virou2) return

    // ---------- idempotência por aprovação (dedup pela chave) ----------
    const lista = coletarAprovacoes(current)
    if (!lista.length) return
    const vistos = {}
    const unicos = []
    for (let i = 0; i < lista.length; i++) {
      const k = lista[i].chave || 'sem_chave_' + i
      if (vistos[k]) continue
      vistos[k] = true
      unicos.push(lista[i])
    }
    if (!unicos.length) return

    // ---------- geração e gravação (snapshot ficha_pdf intocado) ----------
    const agora = new Date().toISOString().replace('T', ' ')
    const protocolo = current.id
    const tituloDoc =
      getStr(current, 'modo') === 'recadastramento'
        ? 'FICHA DE ATUALIZACAO CADASTRAL (RECADASTRAMENTO)'
        : 'FICHA DE ADESAO'
    const nomeDoc = getStr(current, 'nome')
    const pdfBytes = buildPdf(
      montarStream(protocolo, tituloDoc, nomeDoc, formatDateTimeBr(agora), unicos),
    )
    const fileObj = $filesystem.fileFromBytes(
      pdfBytes,
      'historico_aprovacoes_' + protocolo + '.pdf',
    )
    current.set('historico_pdf', fileObj)
    current.set(
      'historico_pdf_dados',
      JSON.stringify({ protocolo: protocolo, gerado_em: agora, aprovacoes: unicos }),
    )
    current.set('historico_pdf_gerada_em', agora)
    app.save(current)
    console.log(
      '[historico_aprovacoes] PDF arquivado (adesao, ' +
        unicos.length +
        ' aprovacao(oes)). Protocolo: ' +
        protocolo,
    )
  } catch (err) {
    console.warn('[Historico Aprovacoes Hook Error - adhesion_requests]', err)
  }
}, 'adhesion_requests')

// ---------- Módulo 2: benefit_requests (benefícios) ----------
onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const current = e.record
    const original = current.original()
    const getStr = function (r, campo) {
      try {
        const v = r.getString(campo)
        return v ? String(v).trim() : ''
      } catch (err) {
        return ''
      }
    }
    const parsePbDate = function (s) {
      if (!s) return null
      try {
        const d = new Date(String(s).trim().replace(' ', 'T'))
        if (isNaN(d.getTime())) return null
        return d
      } catch (err) {
        return null
      }
    }
    const formatDateTimeBr = function (s) {
      const d = parsePbDate(s)
      if (!d) return '—'
      const p = function (n) {
        return String(n).padStart(2, '0')
      }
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
    const escapePdf = function (s) {
      if (s === undefined || s === null || s === '') return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }
    const utf8Bytes = function (str) {
      const out = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 0x80) {
          out.push(c)
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(i + 1)
          i++
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 63),
            0x80 | ((cp >> 6) & 63),
            0x80 | (cp & 63),
          )
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
        }
      }
      return out
    }
    const buildPdf = function (streamContent) {
      const streamB = utf8Bytes(streamContent)
      const chunks = []
      let cur = 0
      const off = {}
      const push = function (a) {
        chunks.push(a)
        cur += a.length
      }
      const pushStr = function (s) {
        push(utf8Bytes(s))
      }
      const startObj = function (n, s) {
        off[n] = cur
        pushStr(s)
      }
      pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
      startObj(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
      startObj(2, '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')
      startObj(
        3,
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
      )
      off[4] = cur
      pushStr('4 0 obj\n<< /Length ' + streamB.length + ' >>\nstream\n')
      push(streamB)
      pushStr('\nendstream\nendobj\n')
      startObj(
        5,
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      startObj(
        6,
        '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      const xrefOffset = cur
      const total = 7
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
    const montarStream = function (protocolo, tituloDoc, nomeDoc, geradoEm, unicos) {
      let s = ''
      s += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      s += 'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      s += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      s += '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
      s += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(HISTORICO DE APROVACOES) Tj\nET\n'
      s +=
        'BT\n0.2 0.25 0.3 rg\n/F1 7.5 Tf\n48 722 Td\n(Protocolo: ' +
        escapePdf(protocolo) +
        '   Gerado em: ' +
        escapePdf(geradoEm) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 700 Td\n(' +
        escapePdf(tituloDoc) +
        ' - ' +
        escapePdf(nomeDoc) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 676 Td\n(APROVACOES REGISTRADAS NO SISTEMA) Tj\nET\n'
      const rowH = 34
      const boxTop = 660
      const boxH = unicos.length * rowH + 20
      s +=
        '0.98 0.98 0.98 rg\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re S\n'
      let y = boxTop - 22
      for (let i = 0; i < unicos.length; i++) {
        const ap = unicos[i]
        s +=
          'BT\n0.06 0.37 0.27 rg\n/F2 9 Tf\n45 ' + y + ' Td\n(' + escapePdf(ap.estagio) + ') Tj\n'
        s +=
          '0.15 0.15 0.15 rg\n/F1 8 Tf\n220 0 Td\n(Aprovado por: ' +
          escapePdf(ap.aprovado_por) +
          ') Tj\nET\n'
        s +=
          'BT\n0.3 0.3 0.3 rg\n/F1 7.5 Tf\n45 ' +
          (y - 13) +
          ' Td\n(Data/Hora: ' +
          escapePdf(formatDateTimeBr(ap.data)) +
          (ap.observacao ? '   |   Observacao: ' + escapePdf(ap.observacao) : '') +
          ') Tj\nET\n'
        y -= rowH
      }
      if (unicos.length === 1) {
        s +=
          'BT\n0.45 0.45 0.45 rg\n/F1 7.5 Tf\n45 ' +
          (boxTop - boxH - 15) +
          ' Td\n(' +
          escapePdf(
            'Aguardando a aprovação seguinte (este documento é atualizado a cada aprovação).',
          ) +
          ') Tj\nET\n'
      }
      s +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(DOCUMENTO COMPLEMENTAR DO SNAPSHOT DO ENVIO - gerado automaticamente a cada aprovacao. Protocolo: ' +
        escapePdf(protocolo) +
        ') Tj\nET\n'
      return s
    }

    // ---------- detecção do gatilho ----------
    const curA1 = current.getString('aprovacao1_status')
    const prevA1 = original ? original.getString('aprovacao1_status') : ''
    const curA2 = current.getString('aprovacao2_status')
    const prevA2 = original ? original.getString('aprovacao2_status') : ''

    const virou1 = curA1 === 'aprovada' && prevA1 !== 'aprovada'
    const virou2 = curA2 === 'aprovada' && prevA2 !== 'aprovada'
    if (!virou1 && !virou2) return

    // ---------- idempotência por aprovação (dedup pela chave) ----------
    const lista = []
    const a1 = getStr(current, 'aprovacao1_status')
    const a2 = getStr(current, 'aprovacao2_status')
    if (a1 === 'aprovada') {
      lista.push({
        chave:
          'aprovada1_' +
          getStr(current, 'aprovacao1_diretor_nome') +
          '_' +
          getStr(current, 'aprovacao1_data'),
        estagio: '1ª Aprovação',
        aprovado_por:
          (getStr(current, 'aprovacao1_diretor_nome') || '—') +
          (getStr(current, 'aprovacao1_diretor_cargo')
            ? ' (' + getStr(current, 'aprovacao1_diretor_cargo') + ')'
            : ''),
        data: getStr(current, 'aprovacao1_data'),
        observacao: getStr(current, 'aprovacao1_observacao') || '',
      })
    }
    if (a2 === 'aprovada') {
      lista.push({
        chave:
          'aprovada2_' +
          getStr(current, 'aprovacao2_diretor_nome') +
          '_' +
          getStr(current, 'aprovacao2_data'),
        estagio: '2ª Aprovação (Homologação da Diretoria)',
        aprovado_por:
          (getStr(current, 'aprovacao2_diretor_nome') || '—') +
          (getStr(current, 'aprovacao2_diretor_cargo')
            ? ' (' + getStr(current, 'aprovacao2_diretor_cargo') + ')'
            : ''),
        data: getStr(current, 'aprovacao2_data'),
        observacao: getStr(current, 'aprovacao2_observacao') || '',
      })
    }
    if (!lista.length) return
    const vistos = {}
    const unicos = []
    for (let i = 0; i < lista.length; i++) {
      const k = lista[i].chave || 'sem_chave_' + i
      if (vistos[k]) continue
      vistos[k] = true
      unicos.push(lista[i])
    }
    if (!unicos.length) return

    // ---------- geração e gravação (snapshot ficha_pdf intocado) ----------
    const agora = new Date().toISOString().replace('T', ' ')
    const protocolo = current.id
    const tituloDoc = 'REQUERIMENTO DE BENEFICIO'
    const nomeDoc = getStr(current, 'member_nome')
    const pdfBytes = buildPdf(
      montarStream(protocolo, tituloDoc, nomeDoc, formatDateTimeBr(agora), unicos),
    )
    const fileObj = $filesystem.fileFromBytes(
      pdfBytes,
      'historico_aprovacoes_' + protocolo + '.pdf',
    )
    current.set('historico_pdf', fileObj)
    current.set(
      'historico_pdf_dados',
      JSON.stringify({ protocolo: protocolo, gerado_em: agora, aprovacoes: unicos }),
    )
    current.set('historico_pdf_gerada_em', agora)
    app.save(current)
    console.log(
      '[historico_aprovacoes] PDF arquivado (beneficio, ' +
        unicos.length +
        ' aprovacao(oes)). Protocolo: ' +
        protocolo,
    )
  } catch (err) {
    console.warn('[Historico Aprovacoes Hook Error - benefit_requests]', err)
  }
}, 'benefit_requests')

// ---------- Módulo 3: solicitacoes_exclusao (exclusão) ----------
onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const current = e.record
    const original = current.original()
    const getStr = function (r, campo) {
      try {
        const v = r.getString(campo)
        return v ? String(v).trim() : ''
      } catch (err) {
        return ''
      }
    }
    const parsePbDate = function (s) {
      if (!s) return null
      try {
        const d = new Date(String(s).trim().replace(' ', 'T'))
        if (isNaN(d.getTime())) return null
        return d
      } catch (err) {
        return null
      }
    }
    const formatDateTimeBr = function (s) {
      const d = parsePbDate(s)
      if (!d) return '—'
      const p = function (n) {
        return String(n).padStart(2, '0')
      }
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
    const escapePdf = function (s) {
      if (s === undefined || s === null || s === '') return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }
    const utf8Bytes = function (str) {
      const out = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 0x80) {
          out.push(c)
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(i + 1)
          i++
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 63),
            0x80 | ((cp >> 6) & 63),
            0x80 | (cp & 63),
          )
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
        }
      }
      return out
    }
    const buildPdf = function (streamContent) {
      const streamB = utf8Bytes(streamContent)
      const chunks = []
      let cur = 0
      const off = {}
      const push = function (a) {
        chunks.push(a)
        cur += a.length
      }
      const pushStr = function (s) {
        push(utf8Bytes(s))
      }
      const startObj = function (n, s) {
        off[n] = cur
        pushStr(s)
      }
      pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
      startObj(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
      startObj(2, '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')
      startObj(
        3,
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
      )
      off[4] = cur
      pushStr('4 0 obj\n<< /Length ' + streamB.length + ' >>\nstream\n')
      push(streamB)
      pushStr('\nendstream\nendobj\n')
      startObj(
        5,
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      startObj(
        6,
        '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      )
      const xrefOffset = cur
      const total = 7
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
    const montarStream = function (protocolo, tituloDoc, nomeDoc, geradoEm, unicos) {
      let s = ''
      s += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      s += 'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      s += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      s += '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
      s += 'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(HISTORICO DE APROVACOES) Tj\nET\n'
      s +=
        'BT\n0.2 0.25 0.3 rg\n/F1 7.5 Tf\n48 722 Td\n(Protocolo: ' +
        escapePdf(protocolo) +
        '   Gerado em: ' +
        escapePdf(geradoEm) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 700 Td\n(' +
        escapePdf(tituloDoc) +
        ' - ' +
        escapePdf(nomeDoc) +
        ') Tj\nET\n'
      s +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 676 Td\n(APROVACOES REGISTRADAS NO SISTEMA) Tj\nET\n'
      const rowH = 34
      const boxTop = 660
      const boxH = unicos.length * rowH + 20
      s +=
        '0.98 0.98 0.98 rg\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        (boxTop - boxH) +
        ' 525 ' +
        boxH +
        ' re S\n'
      let y = boxTop - 22
      for (let i = 0; i < unicos.length; i++) {
        const ap = unicos[i]
        s +=
          'BT\n0.06 0.37 0.27 rg\n/F2 9 Tf\n45 ' + y + ' Td\n(' + escapePdf(ap.estagio) + ') Tj\n'
        s +=
          '0.15 0.15 0.15 rg\n/F1 8 Tf\n220 0 Td\n(Aprovado por: ' +
          escapePdf(ap.aprovado_por) +
          ') Tj\nET\n'
        s +=
          'BT\n0.3 0.3 0.3 rg\n/F1 7.5 Tf\n45 ' +
          (y - 13) +
          ' Td\n(Data/Hora: ' +
          escapePdf(formatDateTimeBr(ap.data)) +
          (ap.observacao ? '   |   Observacao: ' + escapePdf(ap.observacao) : '') +
          ') Tj\nET\n'
        y -= rowH
      }
      if (unicos.length === 1) {
        s +=
          'BT\n0.45 0.45 0.45 rg\n/F1 7.5 Tf\n45 ' +
          (boxTop - boxH - 15) +
          ' Td\n(' +
          escapePdf(
            'Aguardando a aprovação seguinte (este documento é atualizado a cada aprovação).',
          ) +
          ') Tj\nET\n'
      }
      s +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n60 35 Td\n(DOCUMENTO COMPLEMENTAR DO SNAPSHOT DO ENVIO - gerado automaticamente a cada aprovacao. Protocolo: ' +
        escapePdf(protocolo) +
        ') Tj\nET\n'
      return s
    }

    // ---------- detecção do gatilho (status vira aprovada_1 / aprovada_2) ----------
    const curStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''
    const virou1 = curStatus === 'aprovada_1' && prevStatus !== 'aprovada_1'
    const virou2 = curStatus === 'aprovada_2' && prevStatus !== 'aprovada_2'
    if (!virou1 && !virou2) return

    // ---------- idempotência por aprovação (dedup pela chave) ----------
    const lista = []
    const st = getStr(current, 'status')
    const tem1 = st === 'aprovada_1' || st === 'aprovada_2' || st === 'atendida'
    const tem2 = st === 'aprovada_2' || st === 'atendida'
    if (tem1) {
      lista.push({
        chave:
          'aprovada1_' +
          getStr(current, 'aprovacao1_por') +
          '_' +
          getStr(current, 'aprovacao1_data'),
        estagio: '1ª Aprovação',
        aprovado_por: getStr(current, 'aprovacao1_por') || '—',
        data: getStr(current, 'aprovacao1_data'),
        observacao: getStr(current, 'aprovacao1_observacao') || '',
      })
    }
    if (tem2) {
      lista.push({
        chave:
          'aprovada2_' +
          getStr(current, 'aprovacao2_por') +
          '_' +
          getStr(current, 'aprovacao2_data'),
        estagio: '2ª Aprovação (Efetivação)',
        aprovado_por: getStr(current, 'aprovacao2_por') || '—',
        data: getStr(current, 'aprovacao2_data'),
        observacao: getStr(current, 'aprovacao2_observacao') || '',
      })
    }
    if (!lista.length) return
    const vistos = {}
    const unicos = []
    for (let i = 0; i < lista.length; i++) {
      const k = lista[i].chave || 'sem_chave_' + i
      if (vistos[k]) continue
      vistos[k] = true
      unicos.push(lista[i])
    }
    if (!unicos.length) return

    // ---------- geração e gravação (snapshot ficha_pdf intocado) ----------
    const agora = new Date().toISOString().replace('T', ' ')
    const protocolo = current.id
    const tituloDoc = 'SOLICITACAO DE EXCLUSAO'
    const nomeDoc = getStr(current, 'member_nome')
    const pdfBytes = buildPdf(
      montarStream(protocolo, tituloDoc, nomeDoc, formatDateTimeBr(agora), unicos),
    )
    const fileObj = $filesystem.fileFromBytes(
      pdfBytes,
      'historico_aprovacoes_' + protocolo + '.pdf',
    )
    current.set('historico_pdf', fileObj)
    current.set(
      'historico_pdf_dados',
      JSON.stringify({ protocolo: protocolo, gerado_em: agora, aprovacoes: unicos }),
    )
    current.set('historico_pdf_gerada_em', agora)
    app.save(current)
    console.log(
      '[historico_aprovacoes] PDF arquivado (exclusao, ' +
        unicos.length +
        ' aprovacao(oes)). Protocolo: ' +
        protocolo,
    )
  } catch (err) {
    console.warn('[Historico Aprovacoes Hook Error - solicitacoes_exclusao]', err)
  }
}, 'solicitacoes_exclusao')

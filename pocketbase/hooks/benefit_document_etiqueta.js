/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0.0.405 — ETIQUETA DE DECISÃO no document arquivado do requerimento.
 *
 * onRecordAfterUpdateSuccess em benefit_requests: quando o pedido transita para
 * 'aprovada' ou 'rejeitada', atualiza o registro em documents com
 * registro_vinculado = 'benefit_requests_<id>' prefixando a descricao com:
 *   - rejeitada: '⚠️ REJEITADO (<data>) — <motivo> — '
 *   - aprovada:  '✔ DEFERIDO (<data>) — '
 *
 * IDEMPOTENTE: se a descricao já começa com uma das etiquetas, não duplica
 * (remove a etiqueta anterior e grava a corrente — ex.: pedido rejeitado que
 * muda para aprovado).
 *
 * JSVM (padrões do projeto): lógica toda INLINE no callback (declarações de
 * nível-topo não são visíveis em callbacks de pool VM separado), e.next() na
 * 1ª linha, API de registros (findRecordsByFilter/app.save — nunca SQL cru).
 * Não levanta erro: falha aqui não pode afetar a decisão do pedido.
 */

onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    const app = $app
    const rec = e.record
    const original = rec.original()
    const status = rec.getString('status') || ''
    const prevStatus = original ? original.getString('status') || '' : ''

    // Só etiqueta quando a decisão existe (status aprovado/rejeitado), seja na
    // transição ou em qualquer save posterior com a decisão vigente.
    if (status !== 'aprovada' && status !== 'rejeitada') {
      return
    }

    const reqId = rec.id

    // ---------- monta a etiqueta ----------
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

    function dataBr(s) {
      const d = parsePbDate(s)
      if (!d) return ''
      const p = (n) => String(n).padStart(2, '0')
      return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear()
    }

    let etiqueta = ''
    if (status === 'rejeitada') {
      let motivo = ''
      try {
        motivo = String(rec.getString('motivo_decisao') || '').trim()
      } catch (_) {}
      const data = dataBr(rec.getString('data_decisao')) || dataBr(rec.getString('updated'))
      etiqueta = '⚠️ REJEITADO (' + data + ')' + (motivo ? ' — ' + motivo : '') + ' — '
    } else {
      const data = dataBr(rec.getString('data_decisao')) || dataBr(rec.getString('updated'))
      etiqueta = '✔ DEFERIDO (' + data + ') — '
    }

    // ---------- idempotência por prefixo + detecção de mudança ----------
    function jaEtiquetada(descricao, etiquetaAtual) {
      if (!descricao) return false
      if (descricao.indexOf(etiquetaAtual) === 0) return true
      // já carrega QUALQUER etiqueta (outra decisão) => precisa regravar com a nova
      if (descricao.indexOf('⚠️ REJEITADO (') === 0 || descricao.indexOf('✔ DEFERIDO (') === 0) {
        return false
      }
      return false
    }

    const filtro = "registro_vinculado = 'benefit_requests_" + reqId + "'"
    let docs = null
    try {
      docs = app.findRecordsByFilter('documents', filtro, '-created', 10, 0)
    } catch (qErr) {
      console.error('[etiqueta_decisao] Erro ao buscar documents do protocolo ' + reqId + ':', qErr)
      return
    }
    if (!docs || docs.length === 0) return

    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i]
      try {
        let descricao = ''
        try {
          descricao = String(doc.getString('descricao') || '')
        } catch (_) {}
        if (jaEtiquetada(descricao, etiqueta)) continue

        // Remove etiqueta anterior (ex.: rejeitado -> deferido) e grava a nova
        let base = descricao
        if (base.indexOf('⚠️ REJEITADO (') === 0 || base.indexOf('✔ DEFERIDO (') === 0) {
          const sep = base.indexOf(' — ')
          const depoisDaEtiqueta = sep !== -1 ? base.substring(sep + 3) : ''
          base = depoisDaEtiqueta
        }
        doc.set('descricao', etiqueta + base)
        app.save(doc)
        console.log(
          '[etiqueta_decisao] documents do protocolo ' +
            reqId +
            ' etiquetado (' +
            status +
            ') — anterior: ' +
            (prevStatus || '(indefinido)'),
        )
      } catch (errDoc) {
        console.error('[etiqueta_decisao] Falha ao etiquetar document ' + doc.id + ':', errDoc)
      }
    }
  } catch (err) {
    console.error('[etiqueta_decisao] Erro inesperado no hook de decisão de benefícios:', err)
  }
}, 'benefit_requests')

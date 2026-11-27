/// <reference path="../pb_data/types.d.ts" />

/**
 * ONE-SHOT RETROATIVO (v0.0.391) — caso LIDUINA VERAS DE CARVALHO
 * (CPF 28095508837, excluído id k79rqs5pt9qdd1t, controle 48550).
 *
 * Contexto: a associada foi excluída em 27/11/2026 16:17 pela rota direta
 * POST /backend/v1/members/excluir (operador Gileno dos Santos) SEM passar
 * pela fila — a ficha do excluído ficou sem solicitacao_id/assinatura/
 * documento/ficha_pdf, e o pedido 6u8ys1pq0ksx9yy em solicitacoes_exclusao
 * (criado em 23/11, com assinatura, documento e ficha PDF do snapshot)
 * ficou 'pendente'.
 *
 * Este bootstrap, IDEMPOTENTE (roda uma única vez, marcado em
 * system_notifications com tipo 'migracao', chave
 * 'liduina_oneshot_v0.0.391'), faz:
 *   1. Marca o pedido 6u8ys1pq0ksx9yy como 'atendida', vinculando ao
 *      excluído (atendido_por = Gileno dos Santos, atendido_em =
 *      2026-11-27 16:17).
 *   2. Copia assinatura/documento/ficha_pdf do pedido para a ficha do
 *      excluído, com gravação BINÁRIA em chunks (mesmo padrão do
 *      excluir_associado.js e do clementino_oneshot.js).
 *
 * PADRÕES JSVM OBRIGATÓRIOS (goja): em migrate() findRecordsByFilter não
 * aplica filtro e SQL cru via newQuery não executa — usar record API
 * (findRecordById / app.delete). Em hooks, declarações de nível-topo não são
 * visíveis em callbacks (pool de VMs separado) — helpers INLINE. onBootstrap
 * exige e.next() na 1ª linha. Registros em system_notifications exigem o
 * campo tipo (aqui 'migracao').
 */

onBootstrap((e) => {
  e.next()

  // HELPERS: funções de nível-topo NÃO são visíveis dentro do callback do
  // onBootstrap (pool de VMs separado no goja) — tudo tem que ser INLINE aqui.

  // Copia um arquivo binário entre coleções em chunks (toString corrompe imagens/PDFs).
  function copiarArquivoLiduina(app, origemRec, campo, destinoRec) {
    const filename = String(origemRec.getString(campo) || '').trim()
    if (!filename) return false
    try {
      const fsys = app.newFilesystem()
      try {
        const sourceKey = origemRec.baseFilesPath() + '/' + filename
        const reader = fsys.getReader(sourceKey)

        const chunks = []
        let total = 0
        for (let guard = 0; guard < 4096; guard++) {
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
        reader.close()
        if (total <= 0) {
          console.warn('[liduina_oneshot] arquivo ' + campo + ' vazio/ilegível: ' + filename)
          return false
        }
        const bytes = new Array(total)
        let off = 0
        for (let c2 = 0; c2 < chunks.length; c2++) {
          const ch = chunks[c2]
          for (let b = 0; b < ch.n; b++) bytes[off + b] = ch.buf[b]
          off += ch.n
        }
        const fileObj = $filesystem.fileFromBytes(bytes, filename)
        fileObj.name = filename
        fileObj.originalName = filename
        destinoRec.set(campo, fileObj)
        return true
      } finally {
        try {
          fsys.close()
        } catch (_) {}
      }
    } catch (err) {
      console.warn('[liduina_oneshot] falha ao copiar ' + campo + ' (' + filename + '): ' + err)
      return false
    }
  }

  try {
    // Idempotência: trilha em system_notifications (tipo 'migracao' é obrigatório).
    const CHAVE = 'liduina_oneshot_v0.0.391'
    let jaRodou = false
    try {
      const existing = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) jaRodou = true
    } catch (_) {}

    if (!jaRodou) {
      // ---- 1. Excluída da Liduina ----
      const excluido = $app.findRecordById('excluidos', 'k79rqs5pt9qdd1t')
      const cpf = String(excluido.getString('cpf') || '').trim()
      if (cpf !== '28095508837') {
        throw new Error('excluido k79rqs5pt9qdd1t não é a Liduina (cpf=' + cpf + ')')
      }

      // ---- 2. Pedido pendente da Liduina (6u8ys1pq0ksx9yy) ----
      const pedido = $app.findRecordById('solicitacoes_exclusao', '6u8ys1pq0ksx9yy')
      const pedidoCpf = String(pedido.getString('member_cpf') || '').trim()
      if (pedidoCpf !== cpf) {
        throw new Error('pedido 6u8ys1pq0ksx9yy não é da Liduina (member_cpf=' + pedidoCpf + ')')
      }
      const pedidoStatus = String(pedido.getString('status') || '').trim()
      if (
        pedidoStatus === 'atendida' &&
        String(pedido.getString('excluido_id') || '') === excluido.id
      ) {
        console.log('[liduina_oneshot] pedido já estava atendida e vinculado — nada a fazer')
      } else if (pedidoStatus !== 'pendente') {
        throw new Error('pedido 6u8ys1pq0ksx9yy em status inesperado: ' + pedidoStatus)
      } else {
        // ---- 3. Copiar assinatura/documento/ficha_pdf do pedido para a ficha ----
        if (!String(excluido.getString('assinatura') || '').trim()) {
          copiarArquivoLiduina($app, pedido, 'assinatura', excluido)
        }
        if (!String(excluido.getString('documento') || '').trim()) {
          copiarArquivoLiduina($app, pedido, 'documento', excluido)
        }
        if (!String(excluido.getString('ficha_pdf') || '').trim()) {
          copiarArquivoLiduina($app, pedido, 'ficha_pdf', excluido)
        }
        if (!String(excluido.getString('ficha_pdf_descricao') || '').trim()) {
          excluido.set('ficha_pdf_descricao', pedido.getString('ficha_pdf_descricao') || '')
        }
        if (!String(excluido.getString('solicitacao_id') || '').trim()) {
          excluido.set('solicitacao_id', pedido.id)
        }
        try {
          $app.save(excluido)
          console.log(
            '[liduina_oneshot] ficha da excluída atualizada (assinatura/documento/ficha_pdf/solicitacao_id)',
          )
        } catch (saveErr) {
          console.error('[liduina_oneshot] falha ao salvar excluído: ' + saveErr)
        }

        // ---- 4. Marcar o pedido como 'atendida' e vincular ao excluído ----
        try {
          pedido.set('status', 'atendida')
          pedido.set('atendido_por', 'Gileno dos Santos')
          pedido.set('atendido_em', '2026-11-27 16:17:00.000Z')
          pedido.set('excluido_id', excluido.id)
          $app.save(pedido)
          console.log('[liduina_oneshot] pedido 6u8ys1pq0ksx9yy marcado como atendida')
        } catch (err) {
          console.error('[liduina_oneshot] falha ao marcar pedido 6u8ys1pq0ksx9yy: ' + err)
        }
      }
    } else {
      console.log('[liduina_oneshot] já executado — ignorando (idempotente)')
    }

    // ---- Trilha de auditoria (gravada sempre por último, idempotente pela chave) ----
    try {
      const col = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(col)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Correção caso Liduina (v0.0.391)')
      notif.set(
        'mensagem',
        jaRodou
          ? 'One-shot já havia sido executado — nada alterado.'
          : 'Pedido 6u8ys1pq0ksx9yy marcado como atendida (Gileno dos Santos, 27/11 16:17) e assinatura/documento/ficha_pdf copiados para a ficha da excluída.',
      )
      notif.set('detalhe', 'Chave de idempotência: ' + CHAVE)
      notif.set('link', '/excluidos')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'solicitacoes_exclusao',
        registro_id: 'k79rqs5pt9qdd1t',
        estagio: 'migracao',
      })
      $app.save(notif)
      console.log('[liduina_oneshot] trilha gravada')
    } catch (err) {
      console.warn('[liduina_oneshot] erro ao gravar trilha: ' + err)
    }
  } catch (err) {
    console.error('[liduina_oneshot] ERRO no bootstrap: ' + err)
  }
})

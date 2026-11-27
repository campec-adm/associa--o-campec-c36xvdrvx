/// <reference path="../pb_data/types.d.ts" />

/**
 * ONE-SHOT RETROATIVO (v0.0.390) — caso Clementino Simois dos Santos
 * (CPF 32514751853, excluído id 7firm9vt7h5ilqg).
 *
 * Contexto: o associado foi excluído em 27/11/2026 15:58 pela rota direta
 * POST /backend/v1/members/excluir (motivo "EXCLUIDO POR ORDEM JUDICIAL",
 * operador Gileno dos Santos) SEM passar pela fila — a ficha do excluído ficou
 * sem solicitacao_id/assinatura/documento, e os dois pedidos em
 * solicitacoes_exclusao (30w28mxg05dde73 e uudnra3v67zxgv4) ficaram 'pendente'.
 *
 * Este bootstrap, IDEMPOTENTE (roda uma única vez, marcado em
 * system_notifications com tipo 'migracao'), faz:
 *   1. Marca os pedidos pendentes do CPF como 'atendida', vinculando ao
 *      excluído (atendido_por = operador do excluído, atendido_em = data de
 *      criação do excluído — 27/11 15:58).
 *   2. Copia assinatura/documento do pedido (o mais recente que os tiver,
 *      preferindo 30w28mxg05dde73) para a ficha do excluído, com gravação
 *      BINÁRIA em chunks (mesmo padrão do excluir_associado.js).
 *   3. Apaga o pedido duplicado uudnra3v67zxgv4 (decisão explícita do usuário:
 *      envio duplicado 13 min antes; só apaga se o pedido 30w28mxg05dde73
 *      ainda existir).
 *
 * PADRÕES JSVM OBRIGATÓRIOS (goja): em migrate() findRecordsByFilter não
 * aplica filtro e SQL cru via newQuery não executa — usar record API
 * (findRecordById / app.delete). Em hooks, declarações de nível-topo não são
 * visíveis em callbacks (pool de VMs separado) — helpers INLINE. onBootstrap
 * exige e.next() na 1ª linha. Registros em system_notifications exigem o
 * campo tipo (aqui 'migracao').
 */

// Copia um arquivo binário entre coleções em chunks (toString corrompe imagens/PDFs).
function copiarArquivoExclusao(app, origemRec, campo, destinoRec) {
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
        console.warn('[clementino_oneshot] arquivo ' + campo + ' vazio/ilegível: ' + filename)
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
    console.warn('[clementino_oneshot] falha ao copiar ' + campo + ' (' + filename + '): ' + err)
    return false
  }
}

onBootstrap((e) => {
  e.next()

  // HELPERS: funções de nível-topo NÃO são visíveis dentro do callback do
  // onBootstrap (pool de VMs separado no goja) — tudo tem que ser INLINE aqui.

  // Copia um arquivo binário entre coleções em chunks (toString corrompe imagens/PDFs).
  function copiarArquivoExclusao(app, origemRec, campo, destinoRec) {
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
          console.warn('[clementino_oneshot] arquivo ' + campo + ' vazio/ilegível: ' + filename)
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
      console.warn('[clementino_oneshot] falha ao copiar ' + campo + ' (' + filename + '): ' + err)
      return false
    }
  }

  try {
    // Idempotência: trilha em system_notifications (tipo 'migracao' é obrigatório).
    const CHAVE = 'clementino_oneshot_v0.0.390'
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
      // ---- 1. Excluído do Clementino ----
      const excluido = $app.findRecordById('excluidos', '7firm9vt7h5ilqg')
      const cpf = String(excluido.getString('cpf') || '').trim()
      if (cpf !== '32514751853') {
        throw new Error('excluido 7firm9vt7h5ilqg não é o Clementino (cpf=' + cpf + ')')
      }
      const operador = excluido.getString('operador') || 'Sistema'
      const atendidoEm = excluido.getString('created') || new Date().toISOString()

      // ---- 2. Pedidos do CPF ----
      const pedidos = $app.findRecordsByFilter(
        'solicitacoes_exclusao',
        "member_cpf = '32514751853' && status = 'pendente'",
        '-created',
        10,
        0,
      )

      // Preferência de arquivos: pedido principal (30w28mxg05dde73) primeiro;
      // se faltar algo, usa o duplicado (uudnra3v67zxgv4) como fallback.
      let principal = null
      let duplicado = null
      for (let i = 0; i < pedidos.length; i++) {
        if (pedidos[i].id === '30w28mxg05dde73') principal = pedidos[i]
        else if (pedidos[i].id === 'uudnra3v67zxgv4') duplicado = pedidos[i]
      }
      const fonte = principal || duplicado

      if (fonte) {
        if (!String(excluido.getString('assinatura') || '').trim()) {
          copiarArquivoExclusao($app, fonte, 'assinatura', excluido)
        }
        if (!String(excluido.getString('documento') || '').trim()) {
          copiarArquivoExclusao($app, fonte, 'documento', excluido)
        }
        if (!String(excluido.getString('solicitacao_id') || '').trim()) {
          excluido.set('solicitacao_id', fonte.id)
        }
        try {
          $app.save(excluido)
          console.log(
            '[clementino_oneshot] ficha do excluído atualizada (assinatura/documento/solicitacao_id)',
          )
        } catch (saveErr) {
          console.error('[clementino_oneshot] falha ao salvar excluído: ' + saveErr)
        }
      }

      // ---- 3. Marcar pedidos como 'atendida' (o mais recente por último, se houver mais de um) ----
      for (let i = pedidos.length - 1; i >= 0; i--) {
        const pedido = pedidos[i]
        try {
          pedido.set('status', 'atendida')
          pedido.set('atendido_por', operador)
          pedido.set('atendido_em', atendidoEm)
          pedido.set('excluido_id', excluido.id)
          $app.save(pedido)
          console.log('[clementino_oneshot] pedido ' + pedido.id + ' marcado como atendida')
        } catch (err) {
          console.error('[clementino_oneshot] falha ao marcar pedido ' + pedido.id + ': ' + err)
        }
      }

      // ---- 4. Apagar o duplicado uudnra3v67zxgv4 (decisão explícita do usuário) ----
      // Idempotente: só apaga se existir E se o pedido principal 30w28mxg05dde73 existir.
      try {
        const dup = $app.findRecordById('solicitacoes_exclusao', 'uudnra3v67zxgv4')
        try {
          $app.findRecordById('solicitacoes_exclusao', '30w28mxg05dde73')
          $app.delete(dup)
          console.log('[clementino_oneshot] pedido duplicado uudnra3v67zxgv4 apagado')
        } catch (_) {
          console.warn(
            '[clementino_oneshot] pedido principal 30w28mxg05dde73 não existe — duplicado mantido',
          )
        }
      } catch (_) {
        // duplicado já não existe — idempotente
      }
    } else {
      console.log('[clementino_oneshot] já executado — ignorando (idempotente)')
    }

    // ---- Trilha de auditoria (gravada sempre por último, idempotente pela chave) ----
    try {
      const col = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(col)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Correção caso Clementino (v0.0.390)')
      notif.set(
        'mensagem',
        jaRodou
          ? 'One-shot já havia sido executado — nada alterado.'
          : 'Pedidos de exclusão marcados como atendida, arquivos copiados para a ficha e duplicado uudnra3v67zxgv4 apagado.',
      )
      notif.set('detalhe', 'Chave de idempotência: ' + CHAVE)
      notif.set('link', '/excluidos')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'solicitacoes_exclusao',
        registro_id: '7firm9vt7h5ilqg',
        estagio: 'migracao',
      })
      $app.save(notif)
      console.log('[clementino_oneshot] trilha gravada')
    } catch (err) {
      console.warn('[clementino_oneshot] erro ao gravar trilha: ' + err)
    }
  } catch (err) {
    console.error('[clementino_oneshot] ERRO no bootstrap: ' + err)
  }
})

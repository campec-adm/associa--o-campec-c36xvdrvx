/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0164 — Backfill one-shot dos arquivos do PEDIDO DE EXCLUSÃO na ficha do excluído.
 *
 * Por que existe: as migrations 0154/0156 rodaram no contexto goja de migrations, onde a
 * cópia de arquivo não funciona (padrão já documentado no hook 0136) — gravaram
 * solicitacao_id, mas os campos file assinatura/documento ficaram vazios (caso real:
 * SILAS PEDROSO #6a7eorkk4fbqp3r, registro dstfxgyicem3tn1). Aqui o mesmo backfill roda
 * em onBootstrap, onde as APIs de arquivo comprovadamente funcionam.
 *
 * Para cada solicitação 'atendida' com excluido_id, copia assinatura/documento da
 * solicitação para o registro do excluído (somente campos de arquivo vazios), lendo o
 * conteúdo via fsys.getReader + toString e recriando com $filesystem.fileFromBytes.
 *
 * IDEMPOTÊNCIA (padrão do projeto): chave mestra
 * 'backfill_arquivos_excluidos_0164_concluido' em system_notifications.dados_json —
 * gravada ao final; enquanto não gravada, campos vazios são reprocessados a cada boot.
 *
 * O fluxo de efetivação novo NÃO passa por aqui (o endpoint /backend/v1/members/excluir
 * já copia os arquivos desde a 0.0.312).
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app
    const CHAVE = 'backfill_arquivos_excluidos_0164_concluido'

    // Idempotência mestra: já concluído em execução anterior — não faz nada.
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        console.log('[0164] Backfill de arquivos de excluídos já concluído — pulando.')
        return
      }
    } catch (chkErr) {
      console.error('[0164] Erro ao checar chave de idempotência:', chkErr)
    }

    // 1. Solicitações atendidas com ficha de excluído vinculada
    let atendidas = []
    try {
      atendidas = app.findRecordsByFilter(
        'solicitacoes_exclusao',
        "status = 'atendida' && excluido_id != ''",
        '-created',
        500,
        0,
      )
    } catch (qErr) {
      console.error('[0164] Erro ao buscar solicitações atendidas:', qErr)
      return
    }

    const campos = ['assinatura', 'documento']
    let excOk = 0
    let copiados = 0
    let semArquivo = 0
    const detalhes = []

    for (let i = 0; i < atendidas.length; i++) {
      const sol = atendidas[i]
      const solId = sol.id
      const excluidoId = sol.getString('excluido_id')
      if (!excluidoId) continue

      let exc = null
      try {
        exc = app.findRecordById('excluidos', excluidoId)
      } catch (_) {
        console.log('[0164] excluido não encontrado p/ solicitacao ' + solId + ': ' + excluidoId)
        continue
      }
      if (!exc) continue

      let alterou = false
      const copiadosAqui = []

      for (let c = 0; c < campos.length; c++) {
        const campo = campos[c]

        // Idempotência por campo: arquivo já arquivado — não copia de novo
        if (exc.getString(campo)) continue

        const filename = sol.getString(campo)
        if (!filename) {
          semArquivo++
          continue
        }

        try {
          const fsys = app.newFilesystem()
          const sourceKey = sol.baseFilesPath() + '/' + filename
          const reader = fsys.getReader(sourceKey)
          const content = toString(reader)
          reader.close()
          fsys.close()
          const fileObj = $filesystem.fileFromBytes(content, filename)
          fileObj.name = filename
          fileObj.originalName = filename
          exc.set(campo, fileObj)
          alterou = true
          copiados++
          copiadosAqui.push(campo + '=' + filename)
          console.log('[0164] copiado ' + campo + ' (' + filename + ') p/ excluido ' + excluidoId)
        } catch (fileErr) {
          console.log('[0164] erro ao copiar ' + campo + ' da solicitacao ' + solId + ':', fileErr)
        }
      }

      if (alterou) {
        try {
          app.save(exc)
          excOk++
          detalhes.push({ excluido: excluidoId, pedido: solId, copiado: copiadosAqui })
        } catch (saveErr) {
          console.log('[0164] erro ao salvar excluido ' + excluidoId + ':', saveErr)
        }
      }
    }

    console.log(
      '[0164] Backfill concluído: ' +
        excOk +
        ' excluído(s) atualizado(s), ' +
        copiados +
        ' arquivo(s) copiado(s), ' +
        semArquivo +
        ' arquivo(s) ausente(s) na solicitação',
    )

    // 2. Marcador de idempotência (sempre grava ao final, mesmo sem trabalho a fazer)
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill de arquivos de exclusão arquivados (hook 0164)')
      notif.set(
        'mensagem',
        'Pedido de exclusão arquivado: ' +
          excOk +
          ' ficha(s) de excluído atualizada(s) com ' +
          copiados +
          ' arquivo(s) copiado(s) das solicitações atendidas.',
      )
      notif.set('detalhe', 'Hook one-shot 0164 (corretiva das migrations 0154/0156, idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'hook_0164_backfill_arquivos_excluidos',
        fichas_atualizadas: excOk,
        arquivos_copiados: copiados,
        sem_arquivo: semArquivo,
        detalhes: detalhes,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0164] Falha ao gravar marcador de idempotência:', logErr)
    }
  } catch (err) {
    console.error('[0164] Erro inesperado no backfill de arquivos de excluídos:', err)
  }
})

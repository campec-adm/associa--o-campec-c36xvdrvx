// Migration 0164 (one-shot idempotente) — CORRETIVA das 0154/0156 (arquivamento
// dos arquivos do pedido de exclusão na ficha do excluído).
//
// Diagnóstico: 0154/0156 rodaram no contexto goja de migrations, onde a cópia
// de arquivo de uma coleção para outra não funciona ($filesystem.fileFromBytes
// depende do binário real, indisponível via SQL; padrão já documentado no hook
// 0136). Gravaram solicitacao_id, mas os campos file assinatura/documento de
// 'excluidos' ficaram VAZIOS (caso real: SILAS PEDROSO #6a7eorkk4fbqp3r,
// registro dstfxgyicem3tn1). O mesmo backfill roda aqui APENAS como
// marcador/limpeza do state idempotente — a cópia real dos arquivos é feita
// pelo hook one-shot backfill_arquivos_excluidos_0164.js (onBootstrap), onde
// as APIs de arquivo comprovadamente funcionam (mesmo caminho do fluxo de
// efetivação desde a 0.0.312).
//
// IDEMPOTÊNCIA: chave própria 'backfill_arquivos_excluidos_0164_migration' em
// system_notifications (dados_json) — padrão do projeto (0161).
migrate(
  (app) => {
    const chave = 'backfill_arquivos_excluidos_0164_migration'

    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0164-mig] já aplicada, no-op')
        return
      }
    } catch (_) {}

    // Contagem diagnóstica: excluídos com pedido vinculado e arquivos faltando
    let faltando = 0
    let comArquivos = 0
    try {
      const vics = app.findRecordsByFilter('excluidos', "solicitacao_id != ''", '-created', 500, 0)
      for (let i = 0; i < vics.length; i++) {
        if (vics[i].getString('assinatura') || vics[i].getString('documento')) comArquivos++
        else faltando++
      }
    } catch (err) {
      console.log('[0164-mig] falha ao contar excluidos vinculados: ' + err)
    }

    console.log(
      '[0164-mig] Diagnóstico: ' +
        comArquivos +
        ' ficha(s) com arquivos, ' +
        faltando +
        ' sem arquivos (cópia real feita pelo hook 0164 no bootstrap).',
    )

    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Arquivamento de exclusões — corretiva 0164 (migration)')
      notif.set(
        'mensagem',
        'Diagnóstico do arquivamento: ' +
          comArquivos +
          ' ficha(s) com arquivos e ' +
          faltando +
          ' sem arquivos. A cópia real é executada pelo hook 0164 no bootstrap do backend.',
      )
      notif.set('detalhe', 'Migration 0164 (corretiva das 0154/0156, idempotente).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0164',
        fichas_com_arquivos: comArquivos,
        fichas_sem_arquivos: faltando,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0164-mig] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0164-mig] down: no-op')
  },
)

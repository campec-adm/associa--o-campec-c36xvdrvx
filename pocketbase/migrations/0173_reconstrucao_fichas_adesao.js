/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0173 — RECONSTRUÇÃO ÚNICA (one-shot idempotente) das fichas PDF
 * de adesão/recadastramento antigas (v0.0.341).
 *
 * Alvos (coleção adhesion_requests) — pedidos aprovados ANTES do snapshot
 * passar a ser gerado no create (hooks ficha_adesao_snapshot.js, 0.0.340):
 *   - Avanzi:         adg9cawbkngvs0u
 *   - Silas Pedroso:  6a7eorkk4fbqp3r
 *   - Brizoti:        8zzcp6jbse77im1
 *
 * O PDF gerado segue EXATAMENTE o formato do hook adhesion_archive_documents.js
 * (anexos assinatura_arquivo/documento_foto/selfie_documento em binário via
 * fsys.getReader em chunks, "Não anexado" quando falta, datas com tratamento
 * do espaço do PocketBase), mas com selo/descrição de RECONSTRUÇÃO:
 *   "Reconstrução do original — gerado em <data> por <usuário> —
 *    gerado fora do ato do envio pelo Sistema de Gestão da CAMPEC (Protocolo: <id>)"
 * — nunca como se tivesse sido gerado no ato do envio. Depois disso o registro
 * fica TRAVADO: o hook de create não sobrescreve (ficha_pdf já preenchida) e
 * nada mais regera.
 *
 * CONTEXTO GOJA DE MIGRATION (padrão documentado nas rodadas 0135/0136/0164):
 *  - sem $app, require nem __hooks — usar o parâmetro `app` do migrate();
 *  - $filesystem.fileFromBytes e new Record() podem não funcionar aqui;
 *    por isso a geração real do PDF é feita pelo hook companion one-shot
 *    pocketbase/hooks/reconstrucao_fichas_adesao_0173.js (onBootstrap), onde
 *    essas APIs comprovadamente funcionam (mesmo caminho de 0136/0164);
 *  - esta migration grava o MARCADOR de idempotência em system_notifications
 *    (dados_json.chave_idempotencia = 'reconstrucao_fichas_adesao_0173'),
 *    padrão das migrations 0161/0164/0170 — rodar de novo é no-op.
 */
migrate(
  (app) => {
    const CHAVE = 'reconstrucao_fichas_adesao_0173'
    const ALVOS = ['adg9cawbkngvs0u', '6a7eorkk4fbqp3r', '8zzcp6jbse77im1']

    // ---------- idempotência: já aplicada? ----------
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        console.log('[0173-mig] já aplicada — no-op')
        return
      }
    } catch (_) {}

    // ---------- diagnóstico dos alvos (record API) ----------
    const detalhes = []
    let comPdf = 0
    let semPdf = 0
    let naoEncontrados = 0
    for (let i = 0; i < ALVOS.length; i++) {
      try {
        const r = app.findRecordById('adhesion_requests', ALVOS[i])
        if (r.getString('ficha_pdf')) {
          comPdf++
          detalhes.push({ id: ALVOS[i], status: 'ja_tem_ficha_pdf' })
        } else {
          semPdf++
          detalhes.push({ id: ALVOS[i], status: 'aguardando_hook_0173' })
        }
      } catch (errL) {
        naoEncontrados++
        detalhes.push({ id: ALVOS[i], status: 'nao_encontrado', erro: String(errL) })
      }
    }

    console.log(
      '[0173-mig] Diagnóstico: ' +
        comPdf +
        ' com ficha_pdf, ' +
        semPdf +
        ' sem ficha_pdf, ' +
        naoEncontrados +
        ' não encontrados. Geração real executada pelo hook 0173 (onBootstrap).',
    )

    // ---------- marcador de idempotência ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Reconstrução de fichas de adesão antigas (0173)')
      notif.set(
        'mensagem',
        'Migration 0173 aplicada. Diagnóstico: ' +
          comPdf +
          ' com ficha_pdf, ' +
          semPdf +
          ' sem ficha_pdf, ' +
          naoEncontrados +
          ' não encontrados. A geração real dos PDFs (selo "Reconstrução do original") é executada pelo hook 0173 no bootstrap do backend.',
      )
      notif.set('detalhe', 'Migration one-shot 0173 (idempotente por chave em dados_json).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'migration_0173_reconstrucao_fichas_adesao',
        alvos: ALVOS,
        detalhes: detalhes,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0173-mig] falha ao gravar marcador de idempotência:', logErr)
    }
  },
  (app) => {
    // down: no-op — PDFs reconstruídos não são removidos
    console.log('[0173-mig] down: no-op')
  },
)

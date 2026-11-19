/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0175 — RECONSTRUÇÃO ÚNICA (one-shot idempotente) da Ficha de Pedido
 * de Exclusão em PDF de 3 excluídos efetivados que ficaram SEM ficha arquivada
 * com marcação válida (v0.0.345).
 *
 * Alvos (coleção excluidos, na PRODUÇÃO — o hook roda ao publicar):
 *   - JOAO AVANZI:      ch8nu3a39necd3t  (pedido adg9cawbkngvs0u)
 *   - SILAS PEDROSO:    dstfxgyicem3tn1  (pedido 6a7eorkk4fbqp3r)
 *   - JOAO BRIZOTI:     8zzcp6jbse77im1  (sem pedido online)
 *
 * Contexto (relato do usuário): "joao brizoti, silas pedrozo e joao avanzi não
 * tem o pedido de esclusão salvo na pasta documentos. Não tenho como recuperar
 * formulario on line". Na verdade os 3 registros POSSUEM ficha_pdf preenchida,
 * mas com descrição inválida gerada na versão 0.0.326 ("Efetivada ... em
 * Invalid Date ... [REGERADA v0.0.326]") — marcação que não corresponde à regra
 * atual de snapshot imutável no envio. O arquivo antigo é SUBSTITUÍDO UMA única
 * vez por um PDF reconstruído com o selo:
 *   "Reconstrução do original — gerado em <data> por Sistema de Gestão CAMPEC
 *    — gerado fora do ato do envio"
 * com trilha de auditoria em system_notifications, e depois TRAVADO (nunca um
 * botão de regerar — regeração sob demanda é proibida pela regra do usuário).
 *
 * A geração real do PDF é feita pelo hook companion one-shot
 * pocketbase/hooks/reconstrucao_fichas_exclusao_0175.js (onBootstrap) —
 * no contexto goja de migrate() as APIs de arquivo falham (padrão 0136/0164/
 * 0173). Esta migration apenas grava o MARCADOR de idempotência da migration
 * em system_notifications (dados_json.chave_idempotencia), padrão 0161/0164/
 * 0170/0173 — rodar de novo é no-op.
 */
migrate(
  (app) => {
    const CHAVE = 'reconstrucao_fichas_exclusao_0175'
    const ALVOS = ['ch8nu3a39necd3t', 'dstfxgyicem3tn1', '8zzcp6jbse77im1']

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
        console.log('[0175-mig] já aplicada — no-op')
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
        const r = app.findRecordById('excluidos', ALVOS[i])
        if (r.getString('ficha_pdf')) {
          comPdf++
          detalhes.push({
            id: ALVOS[i],
            nome: r.getString('nome'),
            status: 'possui_ficha_pdf_regerada_0326',
          })
        } else {
          semPdf++
          detalhes.push({ id: ALVOS[i], nome: r.getString('nome'), status: 'sem_ficha_pdf' })
        }
      } catch (errL) {
        naoEncontrados++
        detalhes.push({ id: ALVOS[i], status: 'nao_encontrado', erro: String(errL) })
      }
    }

    console.log(
      '[0175-mig] Diagnóstico: ' +
        comPdf +
        ' com ficha_pdf (marca v0.0.326), ' +
        semPdf +
        ' sem ficha_pdf, ' +
        naoEncontrados +
        ' não encontrados. Geração real executada pelo hook 0175 (onBootstrap).',
    )

    // ---------- marcador de idempotência ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Reconstrução das fichas de exclusão dos 3 excluídos (0175)')
      notif.set(
        'mensagem',
        'Migration 0175 aplicada. Diagnóstico: ' +
          comPdf +
          ' com ficha_pdf antiga (marca v0.0.326), ' +
          semPdf +
          ' sem ficha_pdf, ' +
          naoEncontrados +
          ' não encontrados. A geração real dos PDFs (selo "Reconstrução do original") é executada pelo hook 0175 no bootstrap do backend.',
      )
      notif.set('detalhe', 'Migration one-shot 0175 (idempotente por chave em dados_json).')
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'migration_0175_reconstrucao_fichas_exclusao',
        alvos: ALVOS,
        detalhes: detalhes,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0175-mig] falha ao gravar marcador de idempotência:', logErr)
    }
  },
  (app) => {
    // down: no-op — fichas reconstruídas não são removidas
    console.log('[0175-mig] down: no-op')
  },
)

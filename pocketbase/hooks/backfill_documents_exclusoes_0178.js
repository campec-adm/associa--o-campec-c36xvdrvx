/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0178 — Backfill one-shot (onBootstrap) dos documents das fichas de
 * exclusão já arquivadas (padrão único de arquivo, v0.0.351).
 *
 * Corretiva da migration 0177, que criou 0 documents com 4 falhas: em
 * migrate() (goja) ela gravou o campo file 'arquivo' com uma STRING (nome do
 * arquivo) — sem API de arquivo o save do record falha e o document não é
 * criado. Aqui, no bootstrap (mesmo contexto comprovado do hook 0164), o
 * binário existente de excluidos.ficha_pdf é LIDO e REUTILIZADO:
 *   - excluidos.id tlgqmug8lel6322 (Maria de Fátima, controle 48557)
 *   - excluidos.id ch8nu3a39necd3t (JOAO AVANZI, pedido adg9cawbkngvs0u)
 *   - excluidos.id dstfxgyicem3tn1 (SILAS PEDROSO, pedido 6a7eorkk4fbqp3r)
 *   - excluidos.id 8zzcp6jbse77im1 (JOAO BRIZOTI, sem pedido online)
 *
 * Nota: a premissa de que a ficha estaria em solicitacoes_exclusao está
 * desatualizada — a migration 0165 adicionou ficha_pdf/ficha_pdf_gerada/
 * ficha_pdf_gerada_em à coleção excluidos e é lá que o snapshot 0172 e a
 * reconstrução 0175 gravaram os PDFs (confirmado nos dados reais). Os 4
 * registros de excluidos possuem ficha_pdf com binário válido.
 *
 * O document criado aponta para a MESMA ficha: o binário é lido do storage
 * (app.newFilesystem + getReader, padrão 0164) e recriado apenas como o novo
 * objeto de arquivo do registro de documents (PocketBase copia o fonte na
 * hora do save — o original em excluidos.ficha_pdf permanece intacto).
 *
 * IDEMPOTÊNCIA POR REGISTRO (padrão do projeto): antes de criar, checa se já
 * existe documents com registro_vinculado = 'excluidos_<id>' — nunca chave
 * mestra gravada antes da operação real. O marcador mestre em dados_json é
 * gravado só ao final (padrão 0164) e apenas evita re-escanear a cada boot.
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app
    const CHAVE = 'backfill_documents_exclusoes_0178_v1'
    const VERSAO = '0.0.351'

    const ALVOS = [
      { excluidoId: 'tlgqmug8lel6322', nome: 'MARIA DE FATIMA PEREIRA' },
      { excluidoId: 'ch8nu3a39necd3t', nome: 'JOAO AVANZI' },
      { excluidoId: 'dstfxgyicem3tn1', nome: 'SILAS PEDROSO' },
      { excluidoId: '8zzcp6jbse77im1', nome: 'JOAO BRIZOTI' },
    ]

    // Idempotência mestra: já concluído — só confirma e sai.
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        console.log('[0178] Backfill documents das exclusões já concluído — pulando.')
        return
      }
    } catch (chkErr) {
      console.error('[0178] Erro ao checar chave de idempotência:', chkErr)
    }

    let criados = 0
    let pulados = 0
    let falhas = 0
    const resultados = []

    for (let i = 0; i < ALVOS.length; i++) {
      const alvo = ALVOS[i]
      const vinculo = 'excluidos_' + alvo.excluidoId

      // ---------- excluído alvo ----------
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
        continue
      }
      if (!rec) {
        falhas++
        resultados.push({ id: alvo.excluidoId, nome: alvo.nome, status: 'nao_encontrado' })
        continue
      }

      // ---------- idempotência POR REGISTRO: documents já existe? ----------
      let jaTem = false
      try {
        const dupes = app.findRecordsByFilter(
          'documents',
          "registro_vinculado = '" + vinculo + "'",
          '-created',
          1,
          0,
        )
        jaTem = dupes && dupes.length > 0
      } catch (dupErr) {
        console.error('[0178] Erro ao checar duplicidade de ' + vinculo + ':', dupErr)
      }
      if (jaTem) {
        pulados++
        resultados.push({ id: alvo.excluidoId, nome: alvo.nome, status: 'ja_existe' })
        continue
      }

      // ---------- a ficha DEVE existir (nunca document vazio) ----------
      const fichaNome = rec.getString('ficha_pdf') ? String(rec.getString('ficha_pdf')).trim() : ''
      if (!fichaNome) {
        falhas++
        resultados.push({
          id: alvo.excluidoId,
          nome: alvo.nome,
          status: 'sem_ficha_pdf',
          erro: 'excluído sem ficha_pdf — não criar document vazio',
        })
        continue
      }

      try {
        const cpf = rec.getString('cpf') ? String(rec.getString('cpf')).trim() : ''
        const nome = rec.getString('nome') ? String(rec.getString('nome')).trim() : alvo.nome
        const controle = rec.getString('controle') ? String(rec.getString('controle')).trim() : ''
        const excluidoEm = rec.getString('data_exclusao')
          ? String(rec.getString('data_exclusao')).trim()
          : ''

        // ---------- lê o binário EXISTENTE (não regera, não duplica) ----------
        const fsys = app.newFilesystem()
        const sourceKey = rec.baseFilesPath() + '/' + fichaNome
        const reader = fsys.getReader(sourceKey)
        const content = toString(reader)
        reader.close()
        fsys.close()
        const fileObj = $filesystem.fileFromBytes(content, fichaNome)
        fileObj.name = fichaNome
        fileObj.originalName = fichaNome

        // ---------- vínculo com o PEDIDO de exclusão (quando houver) ----------
        let pedidoId = rec.getString('solicitacao_id')
          ? String(rec.getString('solicitacao_id')).trim()
          : ''
        if (!pedidoId) {
          try {
            const pedidos = app.findRecordsByFilter(
              'solicitacoes_exclusao',
              "excluido_id = '" + alvo.excluidoId + "'",
              '-created',
              1,
              0,
            )
            if (pedidos && pedidos.length > 0) pedidoId = pedidos[0].id
          } catch (_) {}
        }

        // ---------- member pelo CPF (vínculo visual na /documentos) ----------
        let memberRec = null
        try {
          if (cpf) memberRec = app.findFirstRecordByData('members', 'cpf', cpf)
        } catch (_) {}

        const docCol = app.findCollectionByNameOrId('documents')
        const docRec = new Record(docCol)
        if (memberRec) docRec.set('member', memberRec.id)
        docRec.set('cpf_titular', cpf)
        docRec.set('tipo', 'Ficha de Exclusão')
        docRec.set('pasta', 'Exclusões')
        docRec.set('registro_vinculado', vinculo)
        docRec.set('nome_origem', fichaNome)
        docRec.set(
          'descricao',
          'Ficha de Exclusão — ' +
            nome +
            ' (CPF ' +
            cpf +
            ')' +
            (controle ? ', controle ' + controle : '') +
            (pedidoId ? ' — Pedido: ' + pedidoId : '') +
            ' — arquivada da ficha do registro de excluído (backfill v' +
            VERSAO +
            ')',
        )
        docRec.set('data_documento', excluidoEm)
        docRec.set('registrado_por', 'Backfill 0178 (padrão único de arquivo, v' + VERSAO + ')')
        docRec.set('arquivo', fileObj)
        app.save(docRec)
        criados++
        resultados.push({
          id: alvo.excluidoId,
          nome: nome,
          status: 'criado',
          arquivo: fichaNome,
          pedido: pedidoId,
        })
        console.log('[0178] documents criado (Exclusões) — excluído ' + alvo.excluidoId)
      } catch (errD) {
        falhas++
        resultados.push({
          id: alvo.excluidoId,
          nome: alvo.nome,
          status: 'erro',
          erro: String(errD),
        })
        console.error('[0178] Falha ao criar documents para ' + alvo.excluidoId + ':', errD)
      }
    }

    console.log(
      '[0178] Backfill concluído: ' +
        criados +
        ' criado(s), ' +
        pulados +
        ' já existente(s), ' +
        falhas +
        ' falha(s).',
    )

    // ---------- marcador mestre + trilha de auditoria (só DEPOIS de rodar) ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill documents das fichas de exclusão (hook 0178, v' + VERSAO + ')')
      notif.set(
        'mensagem',
        'Backfill concluído: ' +
          criados +
          ' document(s) criado(s) em documents (pasta Exclusões), ' +
          pulados +
          ' já existente(s), ' +
          falhas +
          ' falha(s). Alvos: Maria de Fátima, AVANZI, SILAS PEDROSO, BRIZOTI.',
      )
      notif.set(
        'detalhe',
        'Hook one-shot 0178 (idempotente POR REGISTRO via registro_vinculado; corretiva da migration 0177).',
      )
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'hook_0178_backfill_documents_exclusoes',
        resultados: resultados,
        criados: criados,
        pulados: pulados,
        falhas: falhas,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0178] Falha ao gravar trilha de auditoria:', logErr)
    }
  } catch (err) {
    console.error('[0178] Erro inesperado no backfill de documents das exclusões:', err)
  }
})

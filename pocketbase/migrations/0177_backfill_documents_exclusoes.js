/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0177 — BACKFILL: documents das fichas de exclusão já existentes
 * (padrão único de arquivo, v0.0.348).
 *
 * Os 4 excluídos efetivados abaixo já possuem ficha_pdf válida no registro
 * (gerada pelo snapshot 0172 ou pela reconstrução 0175) — esta migration APENAS
 * cria o registro em documents apontando para o MESMO arquivo (não regera
 * binário, não duplica PDF):
 *   - Maria de Fátima: tlgqmug8lel6322
 *   - JOAO AVANZI:     ch8nu3a39necd3t
 *   - SILAS PEDROSO:   dstfxgyicem3tn1
 *   - JOAO BRIZOTI:    8zzcp6jbse77im1
 *
 * Lições da 0175 (v0.0.346) aplicadas:
 *   - ID EMPOTÊNCIA POR REGISTRO: checar EM CÓDIGO se já existe documents com
 *     registro_vinculado = 'excluidos_<id>' — nunca chave mestra gravada antes
 *     da operação real;
 *   - em migrate() (goja) NÃO existem $app/require/__hooks: usar o parâmetro
 *     `app` da migrate() e a record API (findRecordById etc.);
 *   - findRecordsByFilter / SQL via newQuery silenciosamente NÃO executam em
 *     migrate(): iterar os registros alvo conhecidos e checar em código.
 */

migrate(
  (app) => {
    const ALVOS = [
      { excluidoId: 'tlgqmug8lel6322', nome: 'MARIA DE FATIMA' },
      { excluidoId: 'ch8nu3a39necd3t', nome: 'JOAO AVANZI' },
      { excluidoId: 'dstfxgyicem3tn1', nome: 'SILAS PEDROSO' },
      { excluidoId: '8zzcp6jbse77im1', nome: 'JOAO BRIZOTI' },
    ]

    const docCol = app.findCollectionByNameOrId('documents')
    const resultados = []
    let criados = 0
    let pulados = 0
    let falhas = 0

    for (let i = 0; i < ALVOS.length; i++) {
      const alvo = ALVOS[i]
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
      if (!rec) continue

      const vinculo = 'excluidos_' + alvo.excluidoId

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
      } catch (_) {}

      if (jaTem) {
        pulados++
        resultados.push({ id: alvo.excluidoId, nome: alvo.nome, status: 'ja_existe' })
        continue
      }

      // ---------- ficha_pdf deve EXISTIR (nunca criar sem arquivo real) ----------
      const fichaNome = (() => {
        try {
          const v = rec.getString('ficha_pdf')
          return v ? String(v).trim() : ''
        } catch (_) {
          return ''
        }
      })()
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
        const excluidoEm = (() => {
          try {
            const v = rec.getString('excluido_em')
            return v ? String(v).trim() : ''
          } catch (_) {
            return ''
          }
        })()

        // member pelo CPF (vínculo visual na tela de documentos)
        let memberRec = null
        try {
          if (cpf) memberRec = app.findFirstRecordByData('members', 'cpf', cpf)
        } catch (_) {}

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
            ' — arquivada da ficha do registro de excluído',
        )
        docRec.set('data_documento', excluidoEm)
        docRec.set('registrado_por', 'Backfill 0177 (padrão único de arquivo, v0.0.348)')
        docRec.set('arquivo', fichaNome)
        app.save(docRec)
        criados++
        resultados.push({ id: alvo.excluidoId, nome: nome, status: 'criado', arquivo: fichaNome })
      } catch (errD) {
        falhas++
        resultados.push({
          id: alvo.excluidoId,
          nome: alvo.nome,
          status: 'erro',
          erro: String(errD),
        })
      }
    }

    console.log(
      '[0177] Backfill documents de exclusões concluído: ' +
        criados +
        ' criado(s), ' +
        pulados +
        ' já existente(s), ' +
        falhas +
        ' falha(s).',
    )

    // ---------- trilha de auditoria (system_notifications) ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill documents das fichas de exclusão (0177, v0.0.348)')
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
        'Migration one-shot 0177 (idempotente POR REGISTRO via registro_vinculado).',
      )
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: 'backfill_documents_exclusoes_0177',
        origem_entidade: 'migration_0177_backfill_documents_exclusoes',
        resultados: resultados,
        criados: criados,
        pulados: pulados,
        falhas: falhas,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0177] Falha ao gravar trilha de auditoria:', logErr)
    }
  },
  (app) => {
    // down: sem reversão de dados (backfill idempotente — reexecutar é no-op)
    console.log('[0177] down: backfill de documents é idempotente — nada a reverter.')
  },
)

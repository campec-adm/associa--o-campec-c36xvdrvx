// Diagnóstico 0169 + correção final dos duplicados de `excluidos` (caso
// MARIA DE FATIMA PEREIRA, controle 48557, CPF 15687745831).
//
// Histórico: 0167 e 0168 (corretivas) aplicaram sem erro mas NÃO apagaram
// (nem logaram) — o corpo não deixou rastro, então um guard de idempotência
// via findRecordsByFilter é a suspeita principal (retorna linhas não
// filtradas neste JSVM). Esta migration:
//   1. grava notificação [0169] PASSO 1 (início, incondicional — sempre roda
//      de novo; só é usada para diagnóstico, não para bloquear);
//   2. checa idempotência por SQL cru (LIKE na chave);
//   3. guarda controle/CPF/nome + campos de anexo idênticos aos da 0167;
//   4. apaga APENAS 41axy0ggye4w5fp e hoeb45p7z2rkukm via
//      app.delete(record) — igual ao hook excluir_associado (o único caminho
//      de delete comprovado no goja deste projeto);
//   5. grava notificação [0169] PASSO 2 (conclusão) com o resultado.
migrate(
  (app) => {
    const MANTER = 'tlgqmug8lel6322'
    const APAGAR = ['41axy0ggye4w5fp', 'hoeb45p7z2rkukm']
    const CONTROLE = '48557'
    const CPF = '15687745831'
    const NOME = 'MARIA DE FATIMA PEREIRA'

    // 0) Notificação de início — incondicional (diagnóstico dos one-shots mudos)
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const start = new Record(sysCol)
      start.set('tipo', 'migracao')
      start.set('titulo', '[0169] PASSO 1 — início')
      start.set('mensagem', 'Migration 0169 iniciada (dedupe excluidos 48557).')
      start.set('lida', true)
      start.set('destinatario_perfil', 'admin')
      start.set(
        'dados_json',
        JSON.stringify({
          chave: 'dedupe_excluidos_0169_start',
          data_execucao: new Date().toISOString(),
        }),
      )
      app.save(start)
    } catch (startErr) {
      console.warn('[0169] falha ao gravar notificação de início: ' + startErr)
    }

    // 1) Idempotência via SQL cru
    try {
      const dup = app
        .db()
        .newQuery(
          "SELECT COUNT(*) AS n FROM system_notifications WHERE dados_json LIKE '%dedupe_excluidos_0169_done%'",
        )
        .all()
      if (dup && dup.length > 0 && Number(dup[0].n) > 0) {
        console.log('[0169] já aplicada, no-op')
        return
      }
    } catch (_) {}

    // 2) Ler os 3 registros
    let rows = []
    try {
      rows = app
        .db()
        .newQuery(
          "SELECT id, controle, cpf, nome, assinatura, documento, ficha_pdf, documento_extra, documento_extra_data, documento_extra_descricao, documento_extra_registrado_por, solicitacao_id FROM excluidos WHERE id IN ('" +
            MANTER +
            "', '" +
            APAGAR.join("', '") +
            "')",
        )
        .all()
    } catch (err) {
      console.log('[0169] falha ao consultar excluidos: ' + err)
      return
    }

    const byId = {}
    for (let i = 0; i < rows.length; i++) byId[rows[i].id] = rows[i]

    // 3) Guards de segurança
    const ids = [MANTER].concat(APAGAR)
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const r = byId[id]
      if (!r) {
        console.log('[0169] ABORTADO: registro ' + id + ' não existe. Nada foi apagado.')
        return
      }
      const cpfLimpo = String(r.cpf || '').replace(/\D/g, '')
      const controleStr = String(r.controle || '').trim()
      const nomeUpper = String(r.nome || '')
        .toUpperCase()
        .trim()
      if (controleStr !== CONTROLE || cpfLimpo !== CPF || nomeUpper !== NOME) {
        console.log(
          '[0169] ABORTADO: registro ' +
            id +
            ' não confere (controle=' +
            controleStr +
            ' cpf=' +
            cpfLimpo +
            ' nome=' +
            nomeUpper +
            ')',
        )
        return
      }
    }

    // 4) Guard: campos de anexo idênticos entre mantido e a apagar
    const manter = byId[MANTER]
    const campos = [
      'assinatura',
      'documento',
      'ficha_pdf',
      'documento_extra',
      'documento_extra_data',
      'documento_extra_descricao',
      'documento_extra_registrado_por',
      'solicitacao_id',
    ]
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      for (let j = 0; j < campos.length; j++) {
        const c = campos[j]
        const a = manter[c] == null ? '' : String(manter[c])
        const b = byId[id][c] == null ? '' : String(byId[id][c])
        if (a !== b) {
          console.log(
            '[0169] ABORTADO: campo de anexo "' + c + '" difere entre ' + MANTER + ' e ' + id,
          )
          return
        }
      }
    }

    // 5) Apagar via app.delete(record) — caminho comprovado no goja
    const apagados = []
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      try {
        const rec = app.findRecordById('excluidos', id)
        app.delete(rec)
        apagados.push(id)
        console.log('[0169] apagado: ' + id)
      } catch (delErr) {
        console.log('[0169] erro ao apagar ' + id + ': ' + delErr)
      }
    }

    // 6) Notificação de conclusão
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const done = new Record(sysCol)
      done.set('tipo', 'migracao')
      done.set('titulo', '[0169] PASSO 2 — dedupe concluído')
      done.set(
        'mensagem',
        'Caso Maria de Fátima Pereira (controle 48557): apagados [' +
          apagados.join(', ') +
          ']; mantido ' +
          MANTER +
          '.',
      )
      done.set(
        'detalhe',
        'Migration 0169 (corretiva da 0167/0168, idempotente por chave em dados_json).',
      )
      done.set('lida', true)
      done.set('destinatario_perfil', 'admin')
      done.set(
        'dados_json',
        JSON.stringify({
          chave: 'dedupe_excluidos_0169_done',
          apagados: apagados,
          mantido: MANTER,
          data_execucao: new Date().toISOString(),
        }),
      )
      app.save(done)
    } catch (logErr) {
      console.warn('[0169] falha ao gravar notificação de conclusão: ' + logErr)
    }
  },
  (app) => {
    console.log('[0169] down: no-op')
  },
)

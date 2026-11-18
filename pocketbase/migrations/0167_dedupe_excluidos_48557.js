// Migration 0167 (one-shot idempotente) — Remove duplicados da coleção `excluidos`
// criados pelas 3 tentativas falhas de efetivação de exclusão antes da correção
// v0.0.330 (caso MARIA DE FATIMA PEREIRA, controle 48557, CPF 15687745831).
//
// Mantém tlgqmug8lel6322; apaga 41axy0ggye4w5fp e hoeb45p7z2rkukm.
// Guards de segurança:
//   - idempotência via chave em system_notifications.dados_json;
//   - só apaga se TODOS os 3 ids existirem, pertencerem ao controle 48557 COM o
//     CPF 15687745831 e tiverem nome MARIA DE FATIMA PEREIRA;
//   - aborta se algum dos 2 a apagar tiver campo de arquivo/texto de anexo
//     preenchido de forma diferente do registro mantido.
// Leitura via SQL cru (padrão 0152/0162: findRecordsByFilter no goja retorna vazio).
migrate(
  (app) => {
    const chave = 'dedupe_excluidos_48557_0167'
    const MANTER = 'tlgqmug8lel6322'
    const APAGAR = ['41axy0ggye4w5fp', 'hoeb45p7z2rkukm']
    const CONTROLE = '48557'
    const CPF = '15687745831'
    const NOME = 'MARIA DE FATIMA PEREIRA'

    // 0) Idempotência
    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0167] já aplicada, no-op')
        return
      }
    } catch (_) {}

    // 1) Ler os 3 registros por id via SQL cru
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
      console.log('[0167] falha ao consultar excluidos: ' + err)
      return
    }

    const byId = {}
    for (let i = 0; i < rows.length; i++) byId[rows[i].id] = rows[i]

    // 2) Guard: os 3 ids devem existir e pertencer ao controle/CPF/nome esperados
    const ids = [MANTER].concat(APAGAR)
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const r = byId[id]
      if (!r) {
        console.log(
          '[0167] ABORTADO: registro ' +
            id +
            ' não existe (já removido em execução anterior sem log?).',
        )
        return
      }
      const cpfLimpo = String(r.cpf || '').replace(/\D/g, '')
      const controleStr = String(r.controle || '').trim()
      const nomeUpper = String(r.nome || '')
        .toUpperCase()
        .trim()
      if (controleStr !== CONTROLE || cpfLimpo !== CPF || nomeUpper !== NOME) {
        console.log(
          '[0167] ABORTADO: registro ' +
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

    // 3) Guard: nenhum dos 2 a apagar pode ter arquivo/texto de anexo diferente do mantido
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
            '[0167] ABORTADO: campo de anexo "' + c + '" difere entre ' + MANTER + ' e ' + id,
          )
          return
        }
      }
    }

    // 4) Apagar APENAS os 2 ids (via API de records, com guarda de count)
    let apagados = []
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      try {
        const rec = app.findRecordById('excluidos', id)
        app.delete(rec)
        apagados.push(id)
        console.log('[0167] apagado: ' + id)
      } catch (delErr) {
        console.log('[0167] erro ao apagar ' + id + ': ' + delErr)
      }
    }

    console.log('[0167] concluído: apagados=[' + apagados.join(', ') + '] mantido=' + MANTER)

    // 5) Log em system_notifications (marca idempotência)
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Duplicados de excluidos removidos (corretiva 0167)')
      notif.set(
        'mensagem',
        'Caso Maria de Fátima Pereira (controle 48557): apagados [' +
          apagados.join(', ') +
          ']; mantido ' +
          MANTER +
          '.',
      )
      notif.set(
        'detalhe',
        'Migration 0167 (one-shot idempotente, guards de controle/CPF/nome e anexos).',
      )
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0167',
        apagados: apagados,
        mantido: MANTER,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0167] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0167] down: no-op')
  },
)

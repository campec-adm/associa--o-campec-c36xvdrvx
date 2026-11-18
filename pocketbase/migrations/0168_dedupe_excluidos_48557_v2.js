// Migration 0168 (one-shot idempotente) — CORRETIVA da 0167 (que no-opou).
// Remove duplicados da coleção `excluidos` criados pelas 3 tentativas falhas
// de efetivação de exclusão antes da correção v0.0.330 (caso MARIA DE FATIMA
// PEREIRA, controle 48557, CPF 15687745831). Mantém tlgqmug8lel6322; apaga
// 41axy0ggye4w5fp e hoeb45p7z2rkukm.
//
// Por que a 0167 não fez nada: app.findRecordsByFilter com filtro
// `dados_json ~ '<chave>'` neste JSVM retorna linhas fantasma (não aplica o
// filtro), disparando o retorno antecipado de idempotência. Mesmo sintoma das
// corretivas 0162/0163, que também não gravaram sua notificação de conclusão.
// Aqui TUDO é SQL cru (padrão comprovado da 0152): SELECT, DELETE e a checagem
// de idempotência via LIKE.
migrate(
  (app) => {
    const chave = 'dedupe_excluidos_48557_0168'
    const MANTER = 'tlgqmug8lel6322'
    const APAGAR = ['41axy0ggye4w5fp', 'hoeb45p7z2rkukm']
    const CONTROLE = '48557'
    const CPF = '15687745831'
    const NOME = 'MARIA DE FATIMA PEREIRA'

    // 0) Idempotência — via SQL cru (findRecordsByFilter não é confiável aqui)
    try {
      const dup = app
        .db()
        .newQuery(
          "SELECT COUNT(*) AS n FROM system_notifications WHERE dados_json LIKE '%" + chave + "%'",
        )
        .all()
      if (dup && dup.length > 0 && Number(dup[0].n) > 0) {
        console.log('[0168] já aplicada, no-op')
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
      console.log('[0168] falha ao consultar excluidos: ' + err)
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
          '[0168] ABORTADO: registro ' + id + ' não existe (já removido?). Nada foi apagado.',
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
          '[0168] ABORTADO: registro ' +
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
            '[0168] ABORTADO: campo de anexo "' + c + '" difere entre ' + MANTER + ' e ' + id,
          )
          return
        }
      }
    }

    // 4) Apagar APENAS os 2 ids via SQL cru
    let apagados = []
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      try {
        const res = app
          .db()
          .newQuery('DELETE FROM excluidos WHERE id = {:id}')
          .bind({ id: id })
          .execute()
        if (res && res.rowsAffected > 0) {
          apagados.push(id)
          console.log('[0168] apagado: ' + id)
        } else {
          console.log('[0168] delete sem efeito para ' + id)
        }
      } catch (delErr) {
        console.log('[0168] erro ao apagar ' + id + ': ' + delErr)
      }
    }

    console.log('[0168] concluído: apagados=[' + apagados.join(', ') + '] mantido=' + MANTER)

    // 5) Log em system_notifications (marca idempotência)
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Duplicados de excluidos removidos (corretiva 0168)')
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
        'Migration 0168 (corretiva da 0167, que no-opou por filtro não-confiável; SQL cru).',
      )
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'migration_0168',
        apagados: apagados,
        mantido: MANTER,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0168] log save error', logErr)
    }
  },
  (app) => {
    console.log('[0168] down: no-op')
  },
)

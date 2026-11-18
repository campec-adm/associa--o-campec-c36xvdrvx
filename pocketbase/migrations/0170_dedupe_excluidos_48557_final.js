// Migration 0170 (one-shot idempotente) — dedupe `excluidos`, caso MARIA DE
// FATIMA PEREIRA (controle 48557, CPF 15687745831). Apaga SOMENTE
// 41axy0ggye4w5fp e hoeb45p7z2rkukm; mantém tlgqmug8lel6322.
//
// Corretiva final das silent no-ops 0167/0168/0169-parcial. Diagnóstico até
// aqui: o corpo da migration RODA (0169 gravou a notificação de início) mas
// aborta silenciosamente nos passos com SQL cru. Esta versão usa APENAS a
// record API (findRecordById/app.delete — caminho comprovado pelos hooks de
// rota desta base) e grava TODA a trilha (incluindo mensagens de erro) em
// system_notifications, para que nenhum passo possa falhar sem rastro.
//
// Idempotência: sem chave em dados_json — a própria existência dos 2 ids é o
// estado: se ambos não existirem, já foi aplicado (no-op).
migrate(
  (app) => {
    const MANTER = 'tlgqmug8lel6322'
    const APAGAR = ['41axy0ggye4w5fp', 'hoeb45p7z2rkukm']
    const CONTROLE = '48557'
    const CPF = '15687745831'
    const NOME = 'MARIA DE FATIMA PEREIRA'

    const notificar = function (titulo, dadosJson) {
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const n = new Record(sysCol)
        n.set('tipo', 'migracao')
        n.set('titulo', titulo)
        n.set('mensagem', typeof dadosJson === 'string' ? dadosJson : JSON.stringify(dadosJson))
        n.set('lida', true)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', JSON.stringify({ origem: 'migration_0170', titulo: titulo }))
        app.save(n)
        return true
      } catch (errN) {
        return 'FALHA ao gravar notificação: ' + errN
      }
    }

    const resultado = { inicio: new Date().toISOString(), passos: [] }

    notificar('[0170] PASSO 1 — início', resultado.inicio)

    // 1) Idempotência pelo próprio estado: os 2 ids ainda existem?
    let restantes = 0
    for (let i = 0; i < APAGAR.length; i++) {
      try {
        app.findRecordById('excluidos', APAGAR[i])
        restantes++
      } catch (_) {}
    }
    resultado.passos.push('ids ainda presentes: ' + restantes)
    if (restantes === 0) {
      notificar('[0170] já aplicada — nada a fazer', resultado)
      return
    }

    // 2) Ler os 3 registros pela record API
    const byId = {}
    for (let i = 0; i < 3; i++) {
      const id = i === 0 ? MANTER : APAGAR[i - 1]
      try {
        byId[id] = app.findRecordById('excluidos', id)
        resultado.passos.push('lido ' + id)
      } catch (errL) {
        resultado.passos.push('ERRO ao ler ' + id + ': ' + errL)
      }
    }

    // 3) Guards de segurança
    const ids = [MANTER].concat(APAGAR)
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const r = byId[id]
      if (!r) {
        notificar('[0170] ABORTADO: ' + id + ' indisponível', resultado)
        return
      }
      const cpfLimpo = String(r.get('cpf') || '').replace(/\D/g, '')
      const controleStr = String(r.get('controle') || '').trim()
      const nomeUpper = String(r.get('nome') || '')
        .toUpperCase()
        .trim()
      if (controleStr !== CONTROLE || cpfLimpo !== CPF || nomeUpper !== NOME) {
        resultado.passos.push(
          'GUARD falhou p/ ' +
            id +
            ' (controle=' +
            controleStr +
            ' cpf=' +
            cpfLimpo +
            ' nome=' +
            nomeUpper +
            ')',
        )
        notificar('[0170] ABORTADO: guard de identidade', resultado)
        return
      }
    }

    // 4) Guard: campos de anexo idênticos entre mantido e a apagar
    const campos = [
      'assinatura',
      'documento',
      'ficha_pdf',
      'documento_extra_data',
      'documento_extra_descricao',
      'documento_extra_registrado_por',
      'solicitacao_id',
    ]
    const manter = byId[MANTER]
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      for (let j = 0; j < campos.length; j++) {
        const c = campos[j]
        const a = manter.get(c) == null ? '' : String(manter.get(c))
        const b = byId[id].get(c) == null ? '' : String(byId[id].get(c))
        if (a !== b) {
          resultado.passos.push('GUARD anexo: "' + c + '" difere entre ' + MANTER + ' e ' + id)
          notificar('[0170] ABORTADO: guard de anexos', resultado)
          return
        }
      }
      if (
        JSON.stringify(manter.get('documento_extra')) !==
        JSON.stringify(byId[id].get('documento_extra'))
      ) {
        resultado.passos.push('GUARD anexo: documento_extra difere entre ' + MANTER + ' e ' + id)
        notificar('[0170] ABORTADO: guard de anexos', resultado)
        return
      }
    }

    // 5) Apagar via app.delete (record API)
    const apagados = []
    for (let i = 0; i < APAGAR.length; i++) {
      const id = APAGAR[i]
      try {
        const rec = app.findRecordById('excluidos', id)
        app.delete(rec)
        apagados.push(id)
        resultado.passos.push('apagado ' + id)
      } catch (errD) {
        resultado.passos.push('ERRO ao apagar ' + id + ': ' + errD)
      }
    }

    resultado.fim = new Date().toISOString()
    resultado.apagados = apagados
    resultado.mantido = MANTER

    // 6) Notificação final com a trilha completa
    const okFinal = notificar('[0170] PASSO 2 — dedupe concluído', resultado)
    if (okFinal !== true) {
      // Tentativa minimalista de registro
      notificar(
        '[0170] PASSO 2 (minimal)',
        'apagados=' + apagados.join(',') + ' | ' + String(okFinal),
      )
    }
  },
  (app) => {
    console.log('[0170] down: no-op')
  },
)

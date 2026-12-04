// Migration 0185 (one-shot idempotente) — dedupe do sino 'Remover a Ficha
// Física' (03/12/2026). O modal MemberExclusaoEtapasModal criava 2 notificações
// idênticas por exclusão (atendente ~0,2s antes de admin); o admin via as duas
// (sem filtro em notifications.ts). Correção já feita no frontend (0.0.415);
// aqui apagamos as cópias 'admin' dos pares — mantendo a 'atendente' — só
// quando existe PAR com mesmo registro_id (dados_json.excluidoId) e mensagem.
//
// Mesmo caminho seguro da 0170: record API (findRecordById/app.delete) —
// findRecordsByFilter não aplica filtro e SQL cru via newQuery silenciosamente
// não executa em migrate() nesta base. Trilha completa em system_notifications
// (tipo 'migracao', lida:true). Idempotência: a própria ausência dos ids é o
// estado — re-executar é no-op.
migrate(
  (app) => {
    const TITULO = 'Remover a Ficha Física'
    // Cópias 'admin' conhecidas (03/12). Antes de apagar, conferimos no banco
    // que o par 'atendente' existe (mesmo excluidoId + mensagem) — idempotente
    // por registro_id: só apaga quando existe par.
    const ADMINS_CONHECIDOS = [
      '9lxkc3v1h2cl4r1',
      'wedrcaszkrtlak1',
      'kv4pe7e14jr1gbd',
      'ofmt4qhnzoh00d1',
      '934jk2zo9ot288k',
      'dmr65na2pur8mfg',
      'wkxb5p3tx3elyf4',
      'wkz4yeyhodd931u',
      't5pnw31am8tg7qw',
    ]

    const notificar = function (titulo, dadosJson) {
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const n = new Record(sysCol)
        n.set('tipo', 'migracao')
        n.set('titulo', titulo)
        n.set('mensagem', typeof dadosJson === 'string' ? dadosJson : JSON.stringify(dadosJson))
        n.set('lida', true)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', JSON.stringify({ origem: 'migration_0185', titulo: titulo }))
        app.save(n)
        return true
      } catch (errN) {
        return 'FALHA ao gravar notificação: ' + errN
      }
    }

    const resultado = { inicio: new Date().toISOString(), passos: [] }
    notificar('[0185] PASSO 1 — início', resultado.inicio)

    // Descobrir o par 'atendente' de cada cópia 'admin' lendo TODA a coleção
    // (findRecordsByFilter sem filtro — comportamento confirmado nesta base:
    // retorna linhas; o filtro real do par é aplicado em memória) e agrupando
    // por chave de par = excluidoId + mensagem.
    const grupos = {}
    let lidas = 0
    const TODOS = []
    try {
      let offset = 0
      for (let i = 0; i < 100; i++) {
        const lote = app.findRecordsByFilter('system_notifications', '', '-created', 500, offset)
        if (!lote || lote.length === 0) break
        for (let j = 0; j < lote.length; j++) TODOS.push(lote[j])
        if (lote.length < 500) break
        offset += 500
      }
      lidas = TODOS.length
      resultado.passos.push('notificações lidas: ' + lidas)
    } catch (errL) {
      resultado.passos.push('ERRO ao listar notificações: ' + errL)
      notificar('[0185] ABORTADO: listagem indisponível', resultado)
      return
    }

    for (let i = 0; i < TODOS.length; i++) {
      const r = TODOS[i]
      let titulo = ''
      try {
        titulo = r.getString('titulo')
      } catch (_) {
        continue
      }
      if (titulo !== TITULO) continue
      let perfil = ''
      try {
        perfil = r.getString('destinatario_perfil')
      } catch (_) {}
      let dj = {}
      try {
        dj = JSON.parse(r.getString('dados_json') || '{}')
      } catch (_) {}
      const excluidoId = dj.excluidoId || ''
      let msg = ''
      try {
        msg = r.getString('mensagem')
      } catch (_) {}
      const chavePar = excluidoId + '|' + msg
      if (!grupos[chavePar]) grupos[chavePar] = { admin: [], atendente: [], outros: [] }
      if (perfil === 'admin') grupos[chavePar].admin.push(r.id)
      else if (perfil === 'atendente') grupos[chavePar].atendente.push(r.id)
      else grupos[chavePar].outros.push(r.id)
    }

    // Apagar a cópia 'admin' só quando existe par 'atendente'
    let apagados = []
    let pares = 0
    for (const chave in grupos) {
      const g = grupos[chave]
      if (g.admin.length === 0 || g.atendente.length === 0) continue
      pares++
      // Guard: cópias 'admin' fora da lista conhecida só são apagadas se o
      // registro for de 03/12/2026 (dia do incidente)
      for (let a = 0; a < g.admin.length; a++) {
        const idAdmin = g.admin[a]
        try {
          const rec = app.findRecordById('system_notifications', idAdmin)
          let created = ''
          try {
            created = rec.getString('created')
          } catch (_) {}
          const dia = String(created).slice(0, 10)
          if (dia !== '2026-12-03') {
            resultado.passos.push('PULADO (fora de 03/12): ' + idAdmin + ' dia=' + dia)
            continue
          }
          app.delete(rec)
          apagados.push(idAdmin)
          resultado.passos.push('apagado ' + idAdmin)
        } catch (errD) {
          resultado.passos.push('ERRO ao apagar ' + idAdmin + ': ' + errD)
        }
      }
      // Backfill da chave de idempotência na cópia mantida ('atendente')
      if (g.atendente.length > 0) {
        try {
          const manter = app.findRecordById('system_notifications', g.atendente[0])
          let dj = {}
          try {
            dj = JSON.parse(manter.getString('dados_json') || '{}')
          } catch (_) {}
          if (!dj.chave_idempotencia) {
            dj.chave_idempotencia = 'exclusao_ficha_' + (dj.excluidoId || manter.id)
            manter.set('dados_json', JSON.stringify(dj))
            app.save(manter)
            resultado.passos.push('idempotência gravada em ' + manter.id)
          }
        } catch (errS) {
          resultado.passos.push('ERRO ao gravar idempotência: ' + errS)
        }
      }
    }

    // Guard extra: as cópias conhecidas que NÃO formaram par são reportadas
    // (não apagadas) para revisão manual
    const apagou = {}
    for (let i = 0; i < apagados.length; i++) apagou[apagados[i]] = true
    const conhecidasSemPar = []
    for (let i = 0; i < ADMINS_CONHECIDOS.length; i++) {
      const id = ADMINS_CONHECIDOS[i]
      if (!apagou[id]) {
        try {
          app.findRecordById('system_notifications', id)
          conhecidasSemPar.push(id)
        } catch (_) {}
      }
    }
    if (conhecidasSemPar.length > 0) {
      resultado.passos.push('conhecidas sem par (NÃO apagadas): ' + conhecidasSemPar.join(','))
    }

    resultado.fim = new Date().toISOString()
    resultado.pares = pares
    resultado.apagados = apagados
    const okFinal = notificar('[0185] PASSO 2 — dedupe concluído', resultado)
    if (okFinal !== true) {
      notificar(
        '[0185] PASSO 2 (minimal)',
        'pares=' + pares + ' apagados=' + apagados.join(',') + ' | ' + String(okFinal),
      )
    }
  },
  (app) => {
    console.log('[0185] down: no-op')
  },
)

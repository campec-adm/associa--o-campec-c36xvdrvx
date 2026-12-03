/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0.0.403 — LIMPEZA ONE-SHOT: apaga de system_notifications as trilhas
 * de no-op ("One-shot já havia sido executado — nada alterado.") que os
 * hooks clementino_oneshot.js (v0.0.390) e liduina_oneshot.js (v0.0.391)
 * gravavam a CADA BOOT enquanto existiram — o ruído reportado no sino.
 *
 * As correções reais (fichas, pedidos, arquivos) JÁ foram aplicadas e
 * confirmadas nas coleções; as notificações são apenas trilha duplicada.
 * Os hooks geradores foram removidos do projeto nesta mesma versão — este
 * hook roda uma única vez e nunca mais encontra nada a apagar.
 *
 * Idempotente: trilha própria em system_notifications
 * (dados_json.chave_idempotencia = 'limpeza_sino_oneshots_v0.0.403').
 * Só grava a trilha se APAGOU algo (padrão liduina_orfaos 0.0.396:
 * trilha-somente-quando-há-trabalho-realizado — boot com nada a fazer
 * não grava nada e custa 0 notificações).
 *
 * JSVM (goja): toda a lógica INLINE no callback (declarações de nível-topo
 * não são visíveis dentro dele); onBootstrap exige e.next() na 1ª linha.
 * Regra do projeto em migrate(): findRecordsByFilter não aplica filtro e
 * SQL cru via newQuery silenciosamente não executa — aqui é onBootstrap e
 * a listagem usa a record API ($app.findRecordsByFilter fora de migrate),
 * com fallback por findFirstRecordByData. Delete é sempre por registro
 * ($app.delete(record)).
 */

onBootstrap((e) => {
  e.next()
  try {
    const CHAVE = 'limpeza_sino_oneshots_v0.0.403'

    // ---- 1. Idempotência: já executou? (trilha pela chave) ----
    let jaRodou = false
    try {
      const marca = $app.findFirstRecordByData(
        'system_notifications',
        'dados_json',
        '{"chave_idempotencia":"limpeza_sino_oneshots_v0.0.403"}',
      )
      if (marca) jaRodou = true
    } catch (_) {}

    if (!jaRodou) {
      // ---- 2. Coleta os alvos: trilhas de no-op dos dois one-shots ----
      // findRecordsByFilter FORA de migrate() funciona (é o migrate() que
      // não aplica o filtro) — mas confere a chave em JS em cada registro.
      const alvos = []
      try {
        const encontrados = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'migracao' && mensagem = 'One-shot já havia sido executado — nada alterado.'",
          '-created',
          500,
          0,
        )
        for (let i = 0; i < encontrados.length; i++) {
          let dados = {}
          try {
            dados = JSON.parse(encontrados[i].getString('dados_json') || '{}')
          } catch (_) {}
          const chave = String(dados.chave_idempotencia || '')
          if (chave === 'clementino_oneshot_v0.0.390' || chave === 'liduina_oneshot_v0.0.391') {
            alvos.push(encontrados[i])
          }
        }
      } catch (errFiltro) {
        console.warn('[limpeza_sino_oneshots] falha ao listar: ' + errFiltro)
      }

      // ---- 3. Apaga por registro (record API) ----
      let apagados = 0
      let falhas = 0
      for (let i = 0; i < alvos.length; i++) {
        try {
          $app.delete(alvos[i])
          apagados++
        } catch (errDel) {
          falhas++
          console.error('[limpeza_sino_oneshots] falha ao apagar ' + alvos[i].id + ': ' + errDel)
        }
      }

      console.log(
        '[limpeza_sino_oneshots] conclusão: ' +
          apagados +
          ' trilha(s) de no-op apagada(s), ' +
          falhas +
          ' falha(s).',
      )

      // ---- 4. Trilha-mestra SÓ se apagou algo (sem ruído novo) ----
      if (apagados > 0) {
        try {
          const col = $app.findCollectionByNameOrId('system_notifications')
          const notif = new Record(col)
          notif.set('tipo', 'migracao')
          notif.set('titulo', 'Limpeza do sino — one-shots Clementino/Liduina (v0.0.403)')
          notif.set(
            'mensagem',
            apagados +
              ' notificação(ões) de no-op apagada(s) de system_notifications' +
              (falhas > 0 ? ' com ' + falhas + ' falha(s) — reexecuta no próximo boot.' : '.'),
          )
          notif.set(
            'detalhe',
            'Trilhas duplicadas geradas a cada boot pelos hooks clementino_oneshot (v0.0.390) e liduina_oneshot (v0.0.391), removidos nesta versão. As correções reais dos casos estão nas coleções (excluidos/solicitacoes_exclusao/documents) e não foram tocadas.',
          )
          notif.set('link', '')
          notif.set('lida', true) // já nasce lida — é auditoria, não alerta
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: CHAVE,
            origem_entidade: 'system_notifications',
            registro_id: '',
            estagio: 'migracao',
            apagados: apagados,
            falhas: falhas,
            data_execucao: new Date().toISOString(),
          })
          $app.save(notif)
          console.log('[limpeza_sino_oneshots] trilha-mestra gravada (apagados=' + apagados + ')')
        } catch (errTrilha) {
          console.warn('[limpeza_sino_oneshots] erro ao gravar trilha-mestra: ' + errTrilha)
        }
      }
    } else {
      console.log('[limpeza_sino_oneshots] já executado — nada a fazer (idempotente)')
    }
  } catch (err) {
    console.error('[limpeza_sino_oneshots] ERRO no bootstrap: ' + err)
  }
})

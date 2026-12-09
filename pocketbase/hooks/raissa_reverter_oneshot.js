// pocketbase/hooks/raissa_reverter_oneshot.js — 0.0.431 (oneshot pontual, auto-remove)
//
// Tarefa: reverter a exclusão de RAISSA APARECIDA MOREIRA DOS SANTOS
// (CPF 48886069863, controle 51853, excluidos id 8biosors7a2idre) e deixar as
// mensalidades 2026-07..2026-12 prontas p/ boleto agrupado de R$ 630.
//
// 0.0.431 — CORREÇÃO do bug que impediu a execução: o núcleo registrado com
// `this.__raissaReverterExec = ...` NO NÍVEL-TOPÓ do arquivo NÃO ficava visível
// dentro dos callbacks do cron e da rota (`Object has no member
// '__raissaReverterExec'` nos logs 17:20/17:25). O núcleo inteiro (limpeza +
// reversão + payments + boleto agrupado Asaas, blindagem 0.0.425) moveu-se para
// pocketbase/hooks/raissa_reverter_exec.js, que o registra em **globalThis** —
// mesmo padrão do núcleo asaas_boleto_mensal_exec.js — e este arquivo apenas
// consome `globalThis.__raissaReverterExec()` nos callbacks.
//
// Etapa 1 (cron a cada 5 min, idempotente, trilha em system_notifications):
//   (a) limpa payments NÃO PAGOS (pendente/atrasado/estornado) de 2026 do CPF
//       — nada pago é tocado; se algo não-pago tiver data_pagamento, para e reporta;
//   (b) grava uma ÚNICA flag em app_counters 'raissa_reverter_2026_1' = 1.
//   (c) se houver pagamento PAGO de 2026 (não deveria haver): PARA e reporta.
//
// Etapa 2 (mesma execução — cron OU rota oneshot do usuário):
//   POST /backend/v1/oneshot/raissa-reverter  (autenticado)
//     - reintegra a Raissa a members (valormensal 105, motivo/data de exclusão
//       vazios, operador 'Reversão de Exclusão'), reabre o pedido do portal e
//       remove o registro de excluidos;
//     - cria payments 2026-07..2026-12 (6 × R$ 105, forma boleto, sem multa/juros,
//       competências não pagas);
//     - gera NO ASAAS um ÚNICO boleto agrupado de R$ 630 com a BLINDAGEM 0.0.425
//       (consulta PENDING igual p/ mesmo customer+dueDate antes do POST; VINCULA em vez
//       de duplicar; após o POST grava o vínculo imediatamente — falha de save ⇒ trilha);
//     - marca os 6 payments com o asaas_payment_id / asaas_grouped_payment_id;
//     - trilha final em system_notifications (tipo 'raissa_reverter').
//   O vencimento segue a regra do boleto agrupado: dia 10; se já passou neste mês,
//   vence em 3 dias. Competência jan/2027 em diante: fluxo normal (cron mensal).
//
// JSVM (goja): callbacks de cronAdd/routerAdd rodam num pool de VM separado —
// `globalThis` é o único canal confiável entre o nível-topó e os callbacks
// (padrão comprovado do rate limit de asaas_boleto_mensal.js). A lógica do cron
// que NÃO é o núcleo (flags, auto-remoção) fica inline aqui.
// =====================================================================

// ---- Cron (etapa 1 + 2): limpa, executa a reversão completa 1x (flag raissa_reverter_2026_2) e remove-se.
cronAdd('raissa_reverter', '*/5 * * * *', () => {
  const TAG = '[Raissa Reverter/limpeza]'
  const CHAVE_FLAG = 'raissa_reverter_2026_1'
  const CHAVE_EXEC = 'raissa_reverter_2026_2'
  try {
    // Já executou a reversão completa? → remove-se
    let flagExec = null
    try {
      flagExec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_EXEC + "'")
      if (flagExec && flagExec.getInt('valor') === 1) {
        cronRemove('raissa_reverter')
        return
      }
    } catch (_) {}
    // Proteção: pagamento pago de 2026 → pausa e reporta (não remove o cron, p/ auditoria)
    let pagos2026 = []
    try {
      pagos2026 = $app.findRecordsByFilter(
        'payments',
        "cpf = '48886069863' && mes_referencia >= '2026-01-01 00:00:00' && mes_referencia < '2027-01-01 00:00:00' && status = 'pago'",
        'mes_referencia',
        200,
        0,
      )
    } catch (eP) {
      console.error(TAG + ' falha ao consultar payments 2026: ' + eP)
      return
    }
    if (pagos2026.length > 0) return // pausa: trilha gravada pelo núcleo (raissaLimpeza)
    // Executa a reversão COMPLETA (limpeza idempotente + member + payments + boleto agrupado)
    const executar = globalThis.__raissaReverterExec
    if (typeof executar !== 'function') {
      console.error(TAG + ' núcleo __raissaReverterExec indisponível neste tick.')
      return // reintenta no próximo tick
    }
    let r = null
    try {
      r = executar()
    } catch (errExec) {
      console.error(TAG + ' erro no exec: ' + errExec)
      return // reintenta no próximo tick
    }
    console.log(TAG + ' exec resultado: ' + JSON.stringify(r))
    if (r && r.success) {
      // Flag de execução concluída
      try {
        const col = $app.findCollectionByNameOrId('app_counters')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_EXEC + "'")
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', CHAVE_EXEC)
        }
        rec.set('valor', 1)
        $app.save(rec)
      } catch (_) {}
      cronRemove('raissa_reverter')
    }
  } catch (errCron) {
    console.error(TAG + ' erro no tick: ' + errCron)
  }
})

// ---- Rota oneshot: executa a reversão completa (autenticada) ----
routerAdd('POST', '/backend/v1/oneshot/raissa-reverter', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }
  try {
    const executar = globalThis.__raissaReverterExec
    if (typeof executar !== 'function') {
      return e.json(500, {
        success: false,
        error: 'Núcleo raissaReverterExec indisponível no global deste pool de VM.',
      })
    }
    const r = executar()
    console.log('[Raissa Reverter] rota resultado: ' + JSON.stringify(r))
    return e.json(r.success ? 200 : 400, r)
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    console.error('[Raissa Reverter] erro na rota: ' + msg)
    return e.json(500, { success: false, error: msg })
  }
})

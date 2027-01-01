// pocketbase/hooks/asaas_boleto_mensal.js — 0.0.425
//
// Boleto Asaas para associados de BOLETO (formadesconto = 3) gerados pelo cron mensal.
//
// Fluxo do cron (generate_payments.js, 'automacao_mensal_mensalidades', 0 9 1 * *):
// 1. Gera todas as mensalidades pendentes da competência corrente localmente (payments.status='pendente');
// 2. Em seguida esta etapa percorre as mensalidades PENDENTES da competência corrente com forma_cobranca='boleto'
//    e cria o boleto real no Asaas (POST /v3/payments), gravando asaas_payment_id / asaas_customer_id.
//
// 0.0.401: MESMA lógica exposta também em rota de execução única manual (POST /backend/v1/asaas/boleto-mensal),
// admin-only (mesma guarda de exigirAdmin do seguranca.js), para re-execução manual idempotente
// pelo usuário. O cron NÃO mudou: continua 20 9 1 * *.
//
// 0.0.425: BLINDAGEM anti-duplicação (idempotência REAL, além do asaas_payment_id local):
// - ANTES de qualquer POST /v3/payments (cron E rota manual): GET /v3/payments?customer={id}&status=PENDING
//   &dueDate={dueDate}&billingType=BOLETO. Se já existe EXATAMENTE 1 cobrança pendente igual
//   (mesmo customer + mesmo dueDate + BOLETO), NÃO cria: VINCULA (grava asaas_payment_id /
//   asaas_customer_id no payment local) e segue. Se existirem 2+ pendentes iguais, vincula a
//   mais recente e CANCELA (DELETE /v3/payments/{id}) as demais.
// - PROTEÇÃO ABSOLUTA (mesma da reconciliação 0.0.424): antes de cada DELETE o status ATUAL da
//   cobrança é reavaliado no Asaas — cobrança RECEIVED/CONFIRMED nunca é cancelada; se algum
//   duplicado ficou pago, o pagamento local é vinculado a ele e o run para de mexer naquele CPF.
// - PÓS-POST: o payment local é salvo IMEDIATAMENTE após o POST succeeder; se o save falhar,
//   o asaas_payment_id criado vai para erros_detalhe (prefixo SAVE_FALHOU:) para recuperação
//   manual — o vínculo nunca se perde silenciosamente.
// - Origem do run (cron|manual) segue na trilha system_notifications e no retorno JSON.
// - Contadores: vinculado=0.0.425, cancelado_duplicado=0.0.425, save_falhou=0.0.425.
//
// Requisitos mantidos:
// - Erro do Asaas NÃO interrompe a geração das demais mensalidades/boletos (logar e continuar).
// - IDEMPOTENTE: mensalidade que já tem asaas_payment_id não é recriada (segunda execução = no-op).
// - Autenticação igual às demais integrações Asaas do projeto (adhesion_rule_cutoff.js, asaas_webhook.js):
//   $os.getenv('ASAAS_API_KEY') + ambiente via $os.getenv('ASAAS_ENV') (sandbox|homologacao → sandbox.asaas.com).
// - Trilha de auditoria em system_notifications (tipo 'asaas_boleto_mensal') com o resumo do run.
//
// JSVM (Goja): callbacks de cronAdd e routerAdd rodam num pool de VM separado — TUDO
// (fluxo completo, credenciais, guarda admin, rate limit) vive DENTRO de cada callback,
// declarado como função local construirExecucao() no topo do corpo do callback. Helpers
// compartilhados seriam invisíveis aqui — nenhuma dependência externa a este arquivo.
//
// O texto da trilha diferencia origem do run: cron → "Run do cron asaas_boleto_mensal: ...";
// rota manual → "Run manual (POST /backend/v1/asaas/boleto-mensal): ...". O filtro de
// idempotência é o mesmo para ambas as entradas: asaas_payment_id vazio. Contadores de
// rate limit NÃO são compartilhados entre a rota e o cron (rota tem limite próprio).
// O body da rota manual é lido com e.requestInfo() — nunca via reqInfo (não existe).

// ---- Cron mensal: dia 1º às 09:20 UTC (unchanged de 0.0.399) ----
cronAdd('asaas_boleto_mensal', '20 9 1 * *', () => {
  const TAG = '[Asaas Boleto Mensal]'
  function construirExecucao() {
    // 0.0.466: consumo via globalThis — em pb_hooks (JSVM), callbacks de cronAdd/routerAdd
    // NÃO enxergam `this` do módulo nem declarações de nível-topo de OUTRO arquivo; o núcleo
    // é registrado em globalThis por asaas_boleto_mensal_exec.js (mesma convenção de
    // raissa_reverter_exec.js). Guard defensivo: se o núcleo não estiver registrado, loga
    // erro CLARO em vez de estourar ReferenceError silencioso (o bug do run vazio de 01/01).
    const nucleo = globalThis.__executarRunBoletoMensal
    if (typeof nucleo !== 'function') {
      console.error(
        TAG +
          ' Núcleo __executarRunBoletoMensal não registrado no globalThis — verifique se ' +
          'asaas_boleto_mensal_exec.js foi carregado antes deste callback.',
      )
      return
    }
    return function executar(competenciaYm) {
      return globalThis.__executarRunBoletoMensal('cron', competenciaYm, TAG)
    }
  }
  try {
    construirExecucao()('')
  } catch (err) {
    console.error(TAG + ' Erro fatal no run do cron:', err)
  }
})

// ---- Rota de execução única manual — admin-only, idempotente ----
// POST /backend/v1/asaas/boleto-mensal
// body opcional: { competencia: 'YYYY-MM' } (padrão: competência corrente em Brasília)
routerAdd('POST', '/backend/v1/asaas/boleto-mensal', (e) => {
  const TAG = '[Asaas Boleto Mensal Manual]'
  // 0.0.466: consumo via globalThis (mesma convenção do callback do cron — em pb_hooks,
  // callbacks de rota não enxergam `this` do módulo nem topo de outro arquivo).
  function construirExecucao() {
    return function executar(competenciaYm) {
      return globalThis.__executarRunBoletoMensal('manual', competenciaYm, TAG)
    }
  }

  try {
    // Mesma guarda de exigirAdmin (seguranca.js), refeita inline: helper de outro
    // arquivo de hook não é visível dentro deste callback no pool de VM do JSVM.
    const auth = e.auth
    if (!auth) {
      return e.json(401, {
        success: false,
        error: 'Acesso não autorizado. Faça login para continuar.',
      })
    }
    let isSuperuser = false
    if (typeof e.hasSuperuserAuth === 'function') {
      try {
        isSuperuser = !!e.hasSuperuserAuth()
      } catch (_) {
        isSuperuser = false
      }
    }
    const perfil = String(auth.getString('perfil') || '').trim()
    if (perfil !== 'admin' && !isSuperuser) {
      return e.json(403, {
        success: false,
        error: 'Permissão negada. Esta operação exige perfil administrador.',
      })
    }

    // Rate limit simples em memória por usuário: 3 execuções a cada 10 minutos.
    const rlKey = 'asaas_boleto_mensal_manual|' + (auth.id || 'anon')
    if (typeof globalThis.__asaasBoletoRl === 'undefined') globalThis.__asaasBoletoRl = {}
    const nowTs = Date.now()
    const bucket = globalThis.__asaasBoletoRl[rlKey]
    if (!bucket || bucket.resetAt <= nowTs) {
      globalThis.__asaasBoletoRl[rlKey] = { count: 1, resetAt: nowTs + 600000 }
    } else {
      bucket.count++
      if (bucket.count > 3) {
        return e.json(429, {
          success: false,
          error: 'Muitas execuções em pouco tempo. Aguarde alguns minutos e tente novamente.',
        })
      }
    }

    const body = (e.requestInfo() && e.requestInfo().body) || {}
    const competencia = String(body.competencia || '').trim()
    const operador =
      auth.getString('nome_completo') || auth.getString('name') || auth.email || 'admin'

    console.log(
      TAG +
        ' Execução manual solicitada por ' +
        operador +
        (competencia ? ' (competência ' + competencia + ')' : ' (competência corrente)'),
    )

    const construirNucleo = globalThis.__executarRunBoletoMensal
    if (typeof construirNucleo !== 'function') {
      console.error(
        TAG +
          ' Núcleo __executarRunBoletoMensal não registrado no globalThis — verifique se ' +
          'asaas_boleto_mensal_exec.js foi carregado antes deste callback.',
      )
      return e.json(500, {
        success: false,
        error:
          'Núcleo do gerador não registrado no globalThis (asaas_boleto_mensal_exec.js não carregado).',
      })
    }

    const resumo = construirExecucao()(competencia)

    if (resumo.fatal) {
      return e.json(500, { success: false, error: resumo.fatal, resumo: resumo })
    }

    return e.json(200, { success: true, resumo: resumo })
  } catch (err) {
    console.error(TAG + ' Erro fatal na rota manual:', err)
    return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
  }
})

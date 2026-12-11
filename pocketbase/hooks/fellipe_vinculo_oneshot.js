// pocketbase/hooks/fellipe_vinculo_oneshot.js — 0.0.438 (correção pontual, auto-remove)
//
// Corrige o vínculo do FELLIPE NEVES MEIRA LOBO (controle 48523, id
// 97x2jvda5y1y2et) de 'associado' para 'funcionario' — ele é funcionário e deve
// aparecer no card "Aniversariantes do mês — Diretoria e Funcionários" da Home.
//
// Idempotente pela flag 'fellipe_vinculo_0.0.438' em app_counters: roda 1x
// (cron ou rota), grava trilha em system_notifications, remove-se do
// agendador (cronRemove, padrão Raissa/preview-oneshot). Se já estiver
// 'funcionario', apenas reporta e não grava nada.
//
// OBS: a correção do dia de aniversário (bug de fuso) é 100% frontend — este
// hook só existe para o ajuste de vínculo, que é dado, não código.

cronAdd('fellipe_vinculo_oneshot', '*/5 * * * *', () => {
  const TAG = '[Fellipe Vinculo/oneshot]'
  const MEMBER_ID = '97x2jvda5y1y2et'
  const CHAVE_FLAG = 'fellipe_vinculo_0.0.438'
  try {
    // Idempotência: já executou? → remove-se
    try {
      const flagExec = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
      if (flagExec && flagExec.getInt('valor') === 1) {
        cronRemove('fellipe_vinculo_oneshot')
        return
      }
    } catch (_) {}

    const m = $app.findRecordById('members', MEMBER_ID)
    const vinculoAtual = String(m.getString('vinculo') || '').trim()
    const nome = String(m.getString('nome') || '')
    const controle = String(m.getString('controle') || '')

    if (vinculoAtual === 'funcionario') {
      // Alguém já corrigiu manualmente (ou rodada anterior): flag + remove-se
      const flag = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
      if (flag && flag.id) {
        flag.set('valor', 1)
        $app.save(flag)
      } else {
        const col = $app.findCollectionByNameOrId('app_counters')
        const novo = new Record(col)
        novo.set('chave', CHAVE_FLAG)
        novo.set('valor', 1)
        $app.save(novo)
      }
      console.log(TAG + ' vinculo já era funcionario — nada a fazer')
      cronRemove('fellipe_vinculo_oneshot')
      return
    }

    m.set('vinculo', 'funcionario')
    m.set('usuario_alteracao', 'Correção automática 0.0.438')
    $app.save(m)

    // Trilha em system_notifications (idempotente pela chave)
    const chaveTrilha = 'fellipe_vinculo_48523'
    let trilha = null
    try {
      trilha = $app.findFirstRecordByFilter(
        'system_notifications',
        "chave_idempotencia = '" + chaveTrilha + "'",
      )
    } catch (_) {}
    if (!trilha || !trilha.id) {
      const col = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(col)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Vínculo corrigido — Fellipe Neves Meira Lobo')
      notif.set(
        'mensagem',
        'Vínculo do membro ' +
          controle +
          ' (Fellipe Neves Meira Lobo) corrigido de "' +
          vinculoAtual +
          '" para "funcionario" (0.0.438).',
      )
      notif.set(
        'dados_json',
        JSON.stringify({
          chave_idempotencia: chaveTrilha,
          member_id: MEMBER_ID,
          de: vinculoAtual,
          para: 'funcionario',
        }),
      )
      notif.set('lida', false)
      $app.save(notif)
    }

    // Flag de execução
    let flag2 = null
    try {
      flag2 = $app.findFirstRecordByFilter('app_counters', "chave = '" + CHAVE_FLAG + "'")
    } catch (_) {}
    if (flag2 && flag2.id) {
      flag2.set('valor', 1)
      $app.save(flag2)
    } else {
      const col2 = $app.findCollectionByNameOrId('app_counters')
      const novo2 = new Record(col2)
      novo2.set('chave', CHAVE_FLAG)
      novo2.set('valor', 1)
      $app.save(novo2)
    }

    console.log(
      TAG +
        ' OK: vinculo de ' +
        nome +
        ' (' +
        controle +
        ') corrigido de ' +
        vinculoAtual +
        ' para funcionario',
    )
  } catch (err) {
    console.error(TAG + ' erro: ' + err)
  } finally {
    try {
      cronRemove('fellipe_vinculo_oneshot')
    } catch (_) {}
  }
})

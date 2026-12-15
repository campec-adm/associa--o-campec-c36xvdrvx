// Migration 0187 (one-shot idempotente) — backfill de vínculo dos funcionários:
// vinculo 'associado' → 'funcionario' em EXATAMENTE os 11 members listados
// abaixo (runbook docs/backfill-vinculo-funcionario.md, commit 0.0.449).
//
// Escopo autorizado pelo usuário, textual: "vincular e nada mais".
// - NÃO altera valormensal (permanece 105 em todos os 11).
// - NÃO toca em payments, finance_transactions, lançamentos ou coleções Asaas.
// - NÃO cria hooks; NÃO toca em Fellipe (97x2jvda5y1y2et) nem Quiteria
//   (quxsovqsbnlghmr) — já funcionario.
// - Usa APENAS a record API (findRecordById/record.set/app.save) com os ids
//   explícitos: em migrate() (JSVM/goja) findRecordsByFilter não aplica filtro
//   e SQL cru via newQuery silenciosamente não executa (memória do projeto,
//   diagnosticada nas migrations 0167-0170).
// - Trilha de auditoria em member_audit_log, padrão 0.0.438 (exemplo real:
//   registro pq4dxm6rxe5n25o): member/campo/valor_antigo/valor_novo/usuario/data.
// - Marcador de execução em system_notifications com tipo 'migracao'
//   (campo obrigatório em Record criado em hook/migration).
// - Idempotência: só grava se o vinculo atual for 'associado' e só grava a
//   trilha junto do update; reaplicada, a migration não regrava nada.
migrate(
  (app) => {
    // Guarda de identidade: cpf esperado por id (a migration aborta se algum
    // registro apontar para outra pessoa).
    const ALVOS = [
      { id: 'dy3d3tyjq9fybsy', cpf: '22260040845', nome: 'ANA PAULA FERREIRA ARAUJO' },
      { id: '2za0739m3njh6bj', cpf: '34376667897', nome: 'ELISANGELA BALERO DE CARVALHO' },
      { id: '5ih64nbe61lolew', cpf: '24738509845', nome: 'MARIA GRACINEIDE BARBOSA' },
      { id: '3wlz0wkq081iggp', cpf: '40854839860', nome: 'LISIE FONSECA DE SOUZA' },
      { id: 'qs4dxyj47yyapek', cpf: '05492562886', nome: 'RITA DE CASSIA ALVES MOREIRA' },
      { id: 'uaxblpluq7y7fvh', cpf: '32392262861', nome: 'CAROLINA SILVA NOGUEIRA' },
      { id: 'nj1gnbp36458ksi', cpf: '07354794880', nome: 'MARIA IZABEL DE ANDRADE' },
      { id: 'lr01079c3rw8bfp', cpf: '36081293831', nome: 'MARIANA ORTIZ DE CAMARGO RISSATO' },
      { id: 'dt1fonuc8367v9h', cpf: '38528339149', nome: 'GISLEIDE PEREIRA FELIX SILVA' },
      { id: '49anbw77ywtrpb9', cpf: '37632895850', nome: 'GENICLEITON ANDRE DA SILVA' },
      { id: 'whmsw0dlqlbu2dm', cpf: '90087675897', nome: 'MATHEUS ALVES DOS SANTOS' },
    ]

    const USUARIO = 'Correção automática backfill vinculo funcionário (migration 0187)'

    const notificar = function (titulo, detalhe) {
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const n = new Record(sysCol)
        n.set('tipo', 'migracao')
        n.set('titulo', titulo)
        n.set('mensagem', detalhe || '')
        n.set('lida', true)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', JSON.stringify({ origem: 'migration_0187', titulo: titulo }))
        app.save(n)
      } catch (errN) {
        console.log('[0187] FALHA ao gravar notificação: ' + errN)
      }
    }

    const auditCol = app.findCollectionByNameOrId('member_audit_log')

    let atualizados = 0
    let jaOk = 0
    let abortados = 0
    const detalhes = []

    for (let i = 0; i < ALVOS.length; i++) {
      const alvo = ALVOS[i]
      try {
        const r = app.findRecordById('members', alvo.id)
        const cpfLimpo = String(r.get('cpf') || '').replace(/\D/g, '')
        const vinculoAtual = String(r.get('vinculo') || '')

        // Guarda de identidade: o registro tem de ser a pessoa esperada.
        if (cpfLimpo !== alvo.cpf) {
          abortados++
          detalhes.push('GUARD falhou p/ ' + alvo.id + ' (cpf=' + cpfLimpo + ')')
          notificar('[0187] Guard de identidade falhou p/ ' + alvo.id, 'cpf=' + cpfLimpo)
          continue
        }

        if (vinculoAtual === 'funcionario') {
          jaOk++
          detalhes.push(alvo.id + ' já funcionario (no-op)')
          continue
        }
        if (vinculoAtual !== 'associado') {
          abortados++
          detalhes.push('ABORTADO ' + alvo.id + ': vinculo inesperado=' + vinculoAtual)
          notificar('[0187] Abortado p/ ' + alvo.id, 'vinculo=' + vinculoAtual)
          continue
        }

        // Update idempotente: grava só se está em 'associado'.
        r.set('vinculo', 'funcionario')
        app.save(r)
        atualizados++

        // Trilha de auditoria (padrão 0.0.438), mesmo instante do update.
        const a = new Record(auditCol)
        a.set('member', alvo.id)
        a.set('campo', 'vinculo')
        a.set('valor_antigo', 'associado')
        a.set('valor_novo', 'funcionario')
        a.set('usuario', USUARIO)
        a.set('data', new Date().toISOString().replace('T', ' ').replace('Z', 'Z'))
        app.save(a)
        detalhes.push(alvo.id + ' atualizado + trilha')
      } catch (err) {
        abortados++
        detalhes.push('ERRO em ' + alvo.id + ': ' + err)
        notificar('[0187] Erro em ' + alvo.id, String(err))
      }
    }

    const resumo =
      'atualizados=' + atualizados + ' | já_ok=' + jaOk + ' | abortados/erro=' + abortados
    console.log('[0187_backfill_vinculo_funcionario]', resumo)
    detalhes.forEach(function (d) {
      console.log('[0187]', d)
    })
    notificar('[0187] Backfill vinculo funcionário executado', resumo + '\n' + detalhes.join('\n'))
  },
  (app) => {
    // down: reverter apenas o que esta migration gravou — vinculo volta a
    // 'associado' nos 11 ids, se estiver 'funcionario'. Trilhas gravadas
    // permanecem (histórico não é apagado por down).
    const IDS = [
      'dy3d3tyjq9fybsy',
      '2za0739m3njh6bj',
      '5ih64nbe61lolew',
      '3wlz0wkq081iggp',
      'qs4dxyj47yyapek',
      'uaxblpluq7y7fvh',
      'nj1gnbp36458ksi',
      'lr01079c3rw8bfp',
      'dt1fonuc8367v9h',
      '49anbw77ywtrpb9',
      'whmsw0dlqlbu2dm',
    ]
    for (let i = 0; i < IDS.length; i++) {
      try {
        const r = app.findRecordById('members', IDS[i])
        if (String(r.get('vinculo') || '') === 'funcionario') {
          r.set('vinculo', 'associado')
          app.save(r)
        }
      } catch (_) {}
    }
  },
)

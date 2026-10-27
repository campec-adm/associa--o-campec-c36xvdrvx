migrate(
  (app) => {
    // 0065: Retrogerar lançamentos pendentes para as competências 2026-09 e 2026-10
    //
    // Contexto:
    // O job automático 'automacao_mensal_mensalidades' nunca executou (primeira execução prevista para 01/11/2026).
    // O arquivo mensal de pagamentos importado só trouxe quem PAGOU.
    // Associados ativos (vinculo = 'associado' e sem exclusão) que não pagaram ficaram sem lançamento
    // nas competências 2026-09 (202609) e 2026-10 (202610).
    //
    // Regras:
    // 1. Apenas associados ativos com vinculo = 'associado' (funcionário e diretoria são isentos).
    // 2. Quem já tem registro PAGO na competência permanece inalterado — não criar nada.
    // 3. Quem já tem registro PENDENTE na competência não duplicar.
    // 4. Usar sempre o valormensal do cadastro (fallback 105.0) e formadesconto do cadastro:
    //    1 -> 'holerite', 2 -> 'debito', 3 -> 'boleto'.
    // 5. Salvar também cpf e nome no registro de pagamento para consistência.
    // 6. Idempotente: se já existir qualquer lançamento para o associado na competência, pula.

    console.log(
      '[Migration 0065] Iniciando retrogeração de mensalidades pendentes para 2026-09 e 2026-10...',
    )

    const paymentsCol = app.findCollectionByNameOrId('payments')

    // Competências a processar
    const competencias = [
      {
        ano: '2026',
        mes: '09',
        refDateStr: '2026-09-01 00:00:00.000Z',
        pattern: '2026-09',
        label: '09/2026',
      },
      {
        ano: '2026',
        mes: '10',
        refDateStr: '2026-10-01 00:00:00.000Z',
        pattern: '2026-10',
        label: '10/2026',
      },
    ]

    // 1. Carregar todos os associados elegíveis (vinculo = 'associado' e sem exclusão)
    let eligibleMembers = []
    let page = 0
    const pageSize = 500
    while (true) {
      const batch = app.findRecordsByFilter(
        'members',
        "vinculo = 'associado' && (motivo_exclusao = '' || motivo_exclusao = null)",
        'nome',
        pageSize,
        page * pageSize,
      )
      if (!batch || batch.length === 0) break
      eligibleMembers = eligibleMembers.concat(batch)
      if (batch.length < pageSize) break
      page++
    }

    console.log(
      '[Migration 0065] Total de associados elegíveis carregados: ' + eligibleMembers.length,
    )

    const stats = {
      '2026-09': { created: 0, skipped: 0 },
      '2026-10': { created: 0, skipped: 0 },
    }

    const operadorNome = 'sistema (automático)'

    for (let c = 0; c < competencias.length; c++) {
      const comp = competencias[c]
      console.log('[Migration 0065] Processando competência ' + comp.label + '...')

      for (let i = 0; i < eligibleMembers.length; i++) {
        const m = eligibleMembers[i]
        const mid = m.id
        const cpf = m.getString('cpf') || ''
        const nome = m.getString('nome') || ''

        // Verificar se já existe qualquer pagamento para este associado nesta competência
        // Checa por member ID OU por CPF para máxima segurança
        let checkFilter = "member = '" + mid + "' && mes_referencia ~ '" + comp.pattern + "'"
        if (cpf) {
          checkFilter =
            "(member = '" +
            mid +
            "' || cpf = '" +
            cpf +
            "') && mes_referencia ~ '" +
            comp.pattern +
            "'"
        }

        let existing = []
        try {
          existing = app.findRecordsByFilter('payments', checkFilter, '', 1, 0)
        } catch (_) {}

        if (existing && existing.length > 0) {
          stats[comp.pattern].skipped++
          continue
        }

        // Determinar forma de cobrança
        let formaAssociado = 'holerite'
        const fd = m.getInt('formadesconto')
        if (fd === 1) formaAssociado = 'holerite'
        else if (fd === 2) formaAssociado = 'debito'
        else if (fd === 3) formaAssociado = 'boleto'

        const valorMensal = m.getFloat('valormensal') || 105.0

        const payment = new Record(paymentsCol)
        payment.set('member', mid)
        if (cpf) payment.set('cpf', cpf)
        if (nome) payment.set('nome', nome)
        payment.set('mes_referencia', comp.refDateStr)
        payment.set('valor', valorMensal)
        payment.set('desconto', 0)
        payment.set('status', 'pendente')
        payment.set('forma_cobranca', formaAssociado)
        payment.set('origem', 'lote')
        payment.set('operador', operadorNome)
        payment.set(
          'observacao',
          'Gerado retroativamente pelo sistema (automação mensal ' + comp.label + ')',
        )

        app.save(payment)
        stats[comp.pattern].created++
      }

      console.log(
        '[Migration 0065] Competência ' +
          comp.label +
          ' concluída: ' +
          stats[comp.pattern].created +
          ' criadas, ' +
          stats[comp.pattern].skipped +
          ' puladas (já existiam)',
      )
    }

    console.log('[Migration 0065] Processamento concluído com sucesso!')
  },
  (app) => {
    // Reversão no-op para preservar integridade
  },
)

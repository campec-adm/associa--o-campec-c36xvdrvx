migrate(
  (app) => {
    // 0034: Limpar cobranças órfãs em aberto e regenerar cobranças para o cadastro atual de associados
    //
    // Contexto:
    // A reimportação dos membros em 02/10/2026 recriou os associados com novos IDs.
    // As cobranças anteriores (de 24/09/2026) ficaram órfãs (relation dangling).
    // Cobranças com status = 'pago' são preservadas integralmente.
    //
    // Regra da forma de cobrança a partir do cadastro atual (members.formadesconto):
    // 1 -> 'holerite'
    // 2 -> 'debito'
    // 3 -> 'boleto'
    // fallback / default: 'holerite'

    console.log('[Migration 0034] Iniciando limpeza de órfãos e regeneração de cobranças...')

    // 1. Remover cobranças em aberto (status != 'pago') cujo member NÃO existe na tabela members
    // SQLite raw DELETE via app.db().newQuery
    const orphanDelRes = app
      .db()
      .newQuery(
        `DELETE FROM payments 
         WHERE status != 'pago' 
           AND member NOT IN (SELECT id FROM members)`,
      )
      .execute()

    console.log('[Migration 0034] Cobranças órfãs em aberto removidas.')

    // 2. Se houver alguma cobrança em aberto restante com member válido, realinhar forma_cobranca
    app
      .db()
      .newQuery(
        `UPDATE payments
         SET forma_cobranca = CASE 
           WHEN member IN (SELECT id FROM members WHERE formadesconto = 3) THEN 'boleto'
           WHEN member IN (SELECT id FROM members WHERE formadesconto = 2) THEN 'debito'
           ELSE 'holerite'
         END
         WHERE status != 'pago'
           AND member IN (SELECT id FROM members)`,
      )
      .execute()

    // 3. Obter todos os associados elegíveis do cadastro atual (vinculo = 'associado' e sem exclusão)
    // Usamos paginação findRecordsByFilter ou direto via Record creation
    const paymentsCol = app.findCollectionByNameOrId('payments')
    const refDateStr = '2026-10-01 00:00:00.000Z'

    const pageSize = 500
    let page = 0
    let totalEligible = 0
    let createdCount = 0
    let skippedCount = 0
    let boletoCount = 0
    let debitoCount = 0
    let holeriteCount = 0

    while (true) {
      const membersBatch = app.findRecordsByFilter(
        'members',
        "vinculo = 'associado' && (motivo_exclusao = '' || motivo_exclusao = null)",
        'id',
        pageSize,
        page * pageSize,
      )

      if (!membersBatch || membersBatch.length === 0) break

      for (let i = 0; i < membersBatch.length; i++) {
        const m = membersBatch[i]
        totalEligible++

        // Verificar se este member já possui pagamento para a competência de 2026-10
        // (ex. se já existia cobrança válida ou cobrança paga)
        let hasExisting = false
        try {
          const existing = app.findRecordsByFilter(
            'payments',
            `member = '${m.id}' && mes_referencia ~ '2026-10'`,
            '',
            1,
            0,
          )
          if (existing && existing.length > 0) {
            hasExisting = true
          }
        } catch (_) {}

        if (hasExisting) {
          skippedCount++
          continue
        }

        // Determinar forma_cobranca
        const fd = m.getInt('formadesconto')
        let forma = 'holerite'
        if (fd === 2) forma = 'debito'
        else if (fd === 3) forma = 'boleto'
        else forma = 'holerite'

        const valorMensal = m.getFloat('valormensal') || 105.0

        const rec = new Record(paymentsCol)
        rec.set('member', m.id)
        rec.set('mes_referencia', refDateStr)
        rec.set('valor', valorMensal)
        rec.set('desconto', 0)
        rec.set('status', 'pendente')
        rec.set('forma_cobranca', forma)
        rec.set('origem', 'lote')
        rec.set('observacao', 'Gerado automaticamente pelo sistema')

        app.save(rec)
        createdCount++

        if (forma === 'boleto') boletoCount++
        else if (forma === 'debito') debitoCount++
        else holeriteCount++
      }

      if (membersBatch.length < pageSize) break
      page++
    }

    console.log(
      `[Migration 0034] Concluído! Elegíveis: ${totalEligible}, Criados: ${createdCount}, Ignorados/Já existentes: ${skippedCount}. Formas geradas: Boleto=${boletoCount}, Débito=${debitoCount}, Holerite=${holeriteCount}`,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

migrate(
  (app) => {
    // 0070_fechar_fila_unmatched_asaas_duplicados_09_2026.js
    // Fecha a fila de não conciliados Asaas (unmatched_asaas_payments) para os casos confirmados:
    // 1) ~10 associados identificados cujo pagamento Asaas (boleto/PIX, setembro/2026) é DUPLICADO:
    //    a competência 09/2026 já está quitada pelo arquivo mensal oficial.
    //    Para cada um, valida que a mensalidade 09/2026 está de fato com status='pago'.
    //    Se estiver, marca o registro na fila como status='conciliado' com motivo:
    //    "pagamento duplicado: competência já quitada pelo arquivo mensal",
    //    SEM criar lançamentos novos e SEM alterar as mensalidades existentes.
    // 2) Josue Venancio 36002003800: DEIXAR pendente para decisão manual,
    //    garantindo que o motivo explique o caso (valor divergente da mensalidade e descrição vazia).
    // 3) CPFs sem cadastro permanecem pendentes inalterados.

    console.log('[Migration 0070] Iniciando fechamento da fila Asaas para pagamentos duplicados...')

    const DUPLICATE_CANDIDATES = [
      { cpf: '94973598887', nome: 'Wilson Aparecido de Mello' },
      { cpf: '00394007867', nome: 'Neide Yamanouye' },
      { cpf: '09976426887', nome: 'Valter Roberto da Silva' },
      { cpf: '07503115840', nome: 'Marcelo Massayoshi Ohira' },
      { cpf: '28616354875', nome: 'Luciana Fonseca Batista' },
      { cpf: '31212449819', nome: 'Maria Ivonete Saraiva Leao' },
      { cpf: '04047933805', nome: 'Maria Isabel Godet Lima' },
      { cpf: '93706324504', nome: 'Lindaura Souza Fernandes' },
      { cpf: '05081712884', nome: 'Severina Macedo Barros' },
      { cpf: '23043817826', nome: 'Maria Gabriela R Fagundes Boni' },
    ]

    let conciliadosCount = 0
    let puladosCount = 0

    for (let i = 0; i < DUPLICATE_CANDIDATES.length; i++) {
      const cand = DUPLICATE_CANDIDATES[i]
      const cleanCpf = cand.cpf.replace(/\D/g, '').trim()

      // 1. Localizar o associado na base
      let memberRec = null
      try {
        memberRec = app.findFirstRecordByData('members', 'cpf', cleanCpf)
      } catch (_) {
        try {
          const mList = app.findRecordsByFilter(
            'members',
            "cpf = '" + cleanCpf + "' || cpf ~ '" + cleanCpf + "'",
            '-created',
            1,
            0,
          )
          if (mList && mList.length > 0) memberRec = mList[0]
        } catch (_) {}
      }

      // 2. Verificar se a mensalidade 09/2026 está de fato com status='pago'
      let mensalidade09Paga = null
      try {
        let filter = "mes_referencia ~ '2026-09'"
        if (memberRec) {
          filter += " && (member = '" + memberRec.id + "' || cpf = '" + cleanCpf + "')"
        } else {
          filter += " && cpf = '" + cleanCpf + "'"
        }
        const payList = app.findRecordsByFilter('payments', filter, '-created', 10, 0)
        for (let pIdx = 0; pIdx < payList.length; pIdx++) {
          if (payList[pIdx].getString('status') === 'pago') {
            mensalidade09Paga = payList[pIdx]
            break
          }
        }
      } catch (err) {
        console.warn(
          '[Migration 0070] Erro ao consultar mensalidade 09/2026 para CPF ' + cleanCpf + ':',
          err,
        )
      }

      if (!mensalidade09Paga) {
        puladosCount++
        console.warn(
          '[Migration 0070] ATENÇÃO: Mensalidade 09/2026 NÃO encontrada com status pago para CPF ' +
            cleanCpf +
            ' (' +
            cand.nome +
            '). Registro na fila NÃO será marcado.',
        )
        continue
      }

      // 3. Buscar registros na fila unmatched_asaas_payments para esse CPF que estejam pendentes
      let queueList = []
      try {
        queueList = app.findRecordsByFilter(
          'unmatched_asaas_payments',
          "customer_cpf = '" + cleanCpf + "' && status = 'pendente'",
          '-created',
          20,
          0,
        )
      } catch (qErr) {
        console.warn(
          '[Migration 0070] Erro ao buscar registros pendentes na fila para CPF ' + cleanCpf + ':',
          qErr,
        )
      }

      for (let qIdx = 0; qIdx < queueList.length; qIdx++) {
        const qRec = queueList[qIdx]
        qRec.set('status', 'conciliado')
        qRec.set('motivo', 'pagamento duplicado: competência já quitada pelo arquivo mensal')
        qRec.set(
          'conciliado_por',
          'Sistema (fechamento de pagamentos duplicados competência 09/2026)',
        )
        qRec.set('data_conciliacao', new Date().toISOString())
        if (memberRec && !qRec.getString('member_candidato')) {
          qRec.set('member_candidato', memberRec.id)
        }
        // Linkar à mensalidade já existente se disponível (informativo), sem alterá-la
        if (mensalidade09Paga) {
          qRec.set('payment_conciliado', mensalidade09Paga.id)
        }

        app.save(qRec)
        conciliadosCount++
        console.log(
          '[Migration 0070] Registro ' +
            qRec.id +
            ' marcado como conciliado (duplicado) para ' +
            cand.nome +
            ' (CPF ' +
            cleanCpf +
            ')',
        )
      }
    }

    // 4. Josue Venancio 36002003800: DEIXAR pendente para decisão manual;
    // garantir que o motivo na fila explique o caso (valor divergente da mensalidade e descrição vazia)
    try {
      const josueRecords = app.findRecordsByFilter(
        'unmatched_asaas_payments',
        "customer_cpf = '36002003800' && status = 'pendente'",
        '-created',
        10,
        0,
      )
      for (let jIdx = 0; jIdx < josueRecords.length; jIdx++) {
        const jRec = josueRecords[jIdx]
        jRec.set(
          'motivo',
          'Pendente para decisão manual: valor divergente da mensalidade (R$ 321,30) e descrição vazia.',
        )
        app.save(jRec)
        console.log(
          '[Migration 0070] Atualizado motivo de Josue Venancio (ID ' +
            jRec.id +
            ') para decisão manual.',
        )
      }
    } catch (jErr) {
      console.warn('[Migration 0070] Erro ao atualizar motivo de Josue Venancio:', jErr)
    }

    console.log(
      '[Migration 0070] Concluído. Registros conciliados por duplicidade: ' +
        conciliadosCount +
        ', Pulados (sem mensalidade 09/2026 paga): ' +
        puladosCount,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

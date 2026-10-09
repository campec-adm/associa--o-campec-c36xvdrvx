migrate(
  (app) => {
    // 0033: Realinhar forma_cobranca das cobranças em aberto (pendente/atrasado)
    // usando ORM / txApp.save() com batching para garantir aplicação em SQLite do PocketBase.
    //
    // Regra:
    // members.formadesconto = 1 -> 'holerite'
    // members.formadesconto = 2 -> 'debito'
    // members.formadesconto = 3 -> 'boleto'
    // fallback se não cadastrado: manter o atual ou 'holerite'
    //
    // Cobranças com status = 'pago' NUNCA são alteradas (integridade financeira preservada).

    console.log('[Migration 0033] Iniciando realinhamento de forma_cobranca...')

    // 1. Mapa de formadesconto de todos os associados em memória
    const memberFormaMap = new Map()
    const pageSize = 500
    let page = 0

    while (true) {
      const membersBatch = app.findRecordsByFilter('members', '', 'id', pageSize, page * pageSize)
      if (!membersBatch || membersBatch.length === 0) break

      for (let i = 0; i < membersBatch.length; i++) {
        const m = membersBatch[i]
        const fd = m.getInt('formadesconto')
        let forma = 'holerite'
        if (fd === 2) forma = 'debito'
        else if (fd === 3) forma = 'boleto'
        else if (fd === 1) forma = 'holerite'
        else forma = 'holerite' // fallback

        memberFormaMap.set(m.id, forma)
      }

      if (membersBatch.length < pageSize) break
      page++
    }

    console.log('[Migration 0033] Total de membros mapeados:', memberFormaMap.size)

    // 2. Iterar sobre todos os pagamentos em aberto (pendente ou atrasado)
    let pPage = 0
    let totalUpdated = 0
    let countBoleto = 0
    let countDebito = 0
    let countHolerite = 0

    while (true) {
      const paymentsBatch = app.findRecordsByFilter(
        'payments',
        "status = 'pendente' || status = 'atrasado'",
        'id',
        pageSize,
        pPage * pageSize,
      )

      if (!paymentsBatch || paymentsBatch.length === 0) break

      app.runInTransaction((txApp) => {
        for (let i = 0; i < paymentsBatch.length; i++) {
          const p = paymentsBatch[i]
          const memberId = p.getString('member')
          const targetForma = memberFormaMap.get(memberId)

          if (targetForma) {
            const currentForma = p.getString('forma_cobranca')
            if (currentForma !== targetForma) {
              p.set('forma_cobranca', targetForma)
              txApp.save(p)
              totalUpdated++
              if (targetForma === 'boleto') countBoleto++
              else if (targetForma === 'debito') countDebito++
              else if (targetForma === 'holerite') countHolerite++
            } else {
              // Já está alinhado
              if (targetForma === 'boleto') countBoleto++
              else if (targetForma === 'debito') countDebito++
              else if (targetForma === 'holerite') countHolerite++
            }
          }
        }
      })

      if (paymentsBatch.length < pageSize) break
      pPage++
    }

    console.log(
      `[Migration 0033] Concluído! Total atualizados: ${totalUpdated}. Contagem em aberto: Boleto=${countBoleto}, Débito=${countDebito}, Holerite=${countHolerite}`,
    )
  },
  (app) => {
    // Reversão no-op
  },
)

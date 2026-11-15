// GET /backend/v1/mensalidades/por-excluido/{id}
// Histórico de mensalidades de um associado EXCLUÍDO, a partir do registro da
// coleção `excluidos`. payments.member aponta para o id ORIGINAL em `members`
// (removido da base na exclusão), então a busca NUNCA usa o id do excluído:
// cruza por cpf (com e sem máscara) OU nome, ordenado por -mes_referencia.
//
// Nota: como nos demais hooks deste projeto, usa o $app global (goja).
routerAdd(
  'GET',
  '/backend/v1/mensalidades/por-excluido/{id}',
  (e) => {
    const authUser = e.auth
    if (!authUser) {
      return e.json(401, {
        success: false,
        error: 'Acesso não autorizado. Faça login para continuar.',
      })
    }

    const excluidoId = String(e.request.pathValue('id') || '').trim()
    if (!excluidoId) {
      return e.json(400, { success: false, error: 'ID do excluído é obrigatório.' })
    }

    // 1. Carregar o registro do excluído
    let exc = null
    try {
      exc = $app.findRecordById('excluidos', excluidoId)
    } catch (err) {
      return e.json(404, { success: false, error: 'Registro de excluído não encontrado.' })
    }
    if (!exc) {
      return e.json(404, { success: false, error: 'Registro de excluído não encontrado.' })
    }

    const cpf = String(exc.getString('cpf') || '').replace(/\D/g, '')
    const nome = String(exc.getString('nome') || '').trim()
    const controle = exc.getInt('controle')

    const emptyPayload = {
      success: true,
      excluido: { id: exc.id, nome: nome, cpf: cpf, controle: controle },
      pagamentos: [],
    }

    // 2. Buscar mensalidades por cpf (com e sem máscara) OU nome
    let pagamentos = []
    try {
      const orParts = []
      if (cpf) {
        orParts.push("cpf = '" + cpf + "'")
        if (cpf.length === 11) {
          orParts.push(
            "cpf = '" +
              cpf.substring(0, 3) +
              '.' +
              cpf.substring(3, 6) +
              '.' +
              cpf.substring(6, 9) +
              '-' +
              cpf.substring(9) +
              "'",
          )
        }
      }
      if (nome) {
        orParts.push("nome = '" + nome.replace(/'/g, "''") + "'")
      }
      if (orParts.length === 0) {
        return e.json(200, emptyPayload)
      }

      const list = $app.findRecordsByFilter(
        'payments',
        orParts.join(' || '),
        '-mes_referencia',
        500,
        0,
      )
      for (let i = 0; i < list.length; i++) {
        const p = list[i]
        pagamentos.push({
          id: p.id,
          member: p.getString('member'),
          mes_referencia: p.getString('mes_referencia'),
          valor: p.getFloat('valor'),
          desconto: p.getFloat('desconto') || 0,
          status: p.getString('status'),
          forma_cobranca: p.getString('forma_cobranca'),
          data_pagamento: p.getString('data_pagamento'),
          observacao: p.getString('observacao'),
          origem: p.getString('origem'),
          asaas_payment_id: p.getString('asaas_payment_id'),
          stripe_session_id: p.getString('stripe_session_id'),
          stripe_payment_intent_id: p.getString('stripe_payment_intent_id'),
          juros_multa: p.getFloat('juros_multa') || 0,
          valor_total_pago: p.getFloat('valor_total_pago') || 0,
          duplicado: p.getBool('duplicado'),
          numero_recibo: p.getString('numero_recibo'),
          nome: p.getString('nome'),
          cpf: p.getString('cpf'),
        })
      }
    } catch (err) {
      console.error('[por-excluido] Erro ao buscar payments:', err)
    }

    // beneficios/agendamentos: member_benefits e appointments só têm relação com
    // members (sem campo de texto pesquisável) e o associado original não existe
    // mais após a exclusão — devolve vazio; a aba de benefícios segue como antes.
    return e.json(200, {
      success: true,
      excluido: {
        id: exc.id,
        nome: nome,
        cpf: cpf,
        controle: controle,
      },
      pagamentos: pagamentos,
      beneficios: [],
      agendamentos: [],
    })
  },
  $apis.requireAuth(),
)

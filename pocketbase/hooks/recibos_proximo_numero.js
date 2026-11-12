// POST /backend/v1/recibos/proximo-numero
//
// Incrementa o contador sequencial de recibos de pagamento (coleção app_counters,
// chave 'recibo_pagamento') e devolve o próximo número no formato RC-0001.
// A numeração é SEQUENCIAL SIMPLES: 0001, 0002, 0003, ... — sem ligação com
// competência ou id do pagamento. Reimpressão NÃO chama este endpoint: o
// pagamento guarda o número da emissão original no campo numero_recibo.
//
// Concorrência: leitura + incremento é protegida por retry on fail de
// atualização (o save dispara de novo a operação inteira no JSVM).

routerAdd('POST', '/backend/v1/recibos/proximo-numero', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, { success: false, error: 'Acesso não autorizado. Faça login.' })
  }

  const chave = 'recibo_pagamento'
  let tentativas = 0
  let ultimoErro = ''

  while (tentativas < 5) {
    tentativas++
    try {
      // 1) localizar o registro do contador
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('app_counters', 'chave = {:chave}', { chave: chave })
      } catch (notFound) {
        rec = null
      }

      let novoValor = 1
      if (rec) {
        const atual = Number(rec.getInt('valor') || 0)
        novoValor = atual + 1
        rec.set('valor', novoValor)
        $app.save(rec)
      } else {
        const collection = $app.findCollectionByNameOrId('app_counters')
        rec = new Record(collection)
        rec.set('chave', chave)
        rec.set('valor', 1)
        $app.save(rec)
      }

      const numero = 'RC-' + String(novoValor).padStart(4, '0')
      return e.json(200, { success: true, numero: numero, sequencial: novoValor })
    } catch (err) {
      ultimoErro = String(err)
      // conflito/transiente: tenta novamente
    }
  }

  return e.json(500, {
    success: false,
    error: 'Falha ao gerar número de recibo após várias tentativas.',
    detalhe: ultimoErro,
  })
})

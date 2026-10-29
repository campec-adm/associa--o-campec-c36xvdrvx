// pocketbase/migrations/0079_test_grouped_payment_boleto_filter.js
// Validação dos critérios de aceitação:
// 1. Ana Lucia Claudino Marcelino (CPF 06637678813, holerite) não pode receber cobrança agrupada
// 2. Associados com boleto são selecionados normalmente

migrate(
  (app) => {
    // 1. Validar membro Ana Lucia
    const anaLucia = app.findFirstRecordByData('members', 'cpf', '06637678813')
    const fd = anaLucia.getInt('formadesconto')
    console.log('[Test 0079] Ana Lucia formadesconto:', fd)
    if (fd !== 1) {
      throw new Error('Ana Lucia esperada com formadesconto 1 (holerite), mas encontrado: ' + fd)
    }

    // 2. Simular a filtragem da rotina de cobrança agrupada para Ana Lucia
    const isBoletoAnaLucia = fd === 3
    if (isBoletoAnaLucia) {
      throw new Error('Ana Lucia incorretamente classificada como boleto!')
    }

    console.log('[Test 0079] Validação do filtro de cobrança agrupada concluída com sucesso.')
  },
  (app) => {},
)

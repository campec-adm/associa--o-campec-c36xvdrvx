// Endpoint autenticado para reversão atômica de exclusão (readmissão de associado):
// Transfere o associado de `excluidos` de volta para `members`
// dentro de uma transação garantida e registra o operador que reverteu.
// POST /backend/v1/excluidos/reverter
// Body: { excluidoId: string }
routerAdd('POST', '/backend/v1/excluidos/reverter', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }

  const body = e.requestInfo().body || {}
  const excluidoId = String(body.excluidoId || '').trim()

  if (!excluidoId) {
    return e.json(400, {
      success: false,
      error: 'ID do registro de excluído é obrigatório.',
    })
  }

  // Nome do operador autenticado que está revertendo
  const operadorNome =
    authUser.getString('nome_completo') ||
    authUser.getString('name') ||
    authUser.getString('email') ||
    'Sistema'

  const nowIso = new Date().toISOString()
  let restoredMemberId = ''

  try {
    $app.runInTransaction((txApp) => {
      // 1. Localizar o registro na coleção excluidos
      let excluidoRecord = null
      try {
        excluidoRecord = txApp.findRecordById('excluidos', excluidoId)
      } catch (err) {
        throw new Error('Registro de excluído não encontrado.')
      }

      if (!excluidoRecord) {
        throw new Error('Registro de excluído não encontrado.')
      }

      const cpf = excluidoRecord.getString('cpf')
      const controle = excluidoRecord.getInt('controle')

      // Verificar se já não existe associado ativo com mesmo CPF ou Controle
      if (cpf) {
        try {
          const existingByCpf = txApp.findFirstRecordByData('members', 'cpf', cpf)
          if (existingByCpf) {
            throw new Error('Já existe um associado ativo cadastrado com este CPF (' + cpf + ').')
          }
        } catch (errCpf) {
          // Se não encontrou, está liberado continuar (a exceção sql: no rows in result set é normal)
          if (errCpf && errCpf.message && errCpf.message.indexOf('Já existe') !== -1) {
            throw errCpf
          }
        }
      }

      if (controle && controle > 0) {
        try {
          const existingByCtrl = txApp.findFirstRecordByData('members', 'controle', controle)
          if (existingByCtrl) {
            throw new Error(
              'Já existe um associado ativo com este número de controle (' + controle + ').',
            )
          }
        } catch (errCtrl) {
          if (errCtrl && errCtrl.message && errCtrl.message.indexOf('Já existe') !== -1) {
            throw errCtrl
          }
        }
      }

      // 2. Criar registro na coleção members (cópia integral)
      const membersCol = txApp.findCollectionByNameOrId('members')
      const memberRec = new Record(membersCol)

      memberRec.set('controle', controle)
      memberRec.set('categoria', excluidoRecord.getInt('categoria'))
      memberRec.set('cpf', cpf)
      memberRec.set('nome', excluidoRecord.getString('nome'))
      memberRec.set('dtanasc', excluidoRecord.getString('dtanasc'))
      memberRec.set('endereco', excluidoRecord.getString('endereco'))
      memberRec.set('numero', excluidoRecord.getString('numero'))
      memberRec.set('bairro', excluidoRecord.getString('bairro'))
      memberRec.set('compl', excluidoRecord.getString('compl'))
      memberRec.set('cidade', excluidoRecord.getString('cidade'))
      memberRec.set('estado', excluidoRecord.getString('estado'))
      memberRec.set('cep', excluidoRecord.getString('cep'))
      memberRec.set('telefone', excluidoRecord.getString('telefone'))
      memberRec.set('email', excluidoRecord.getString('email'))
      memberRec.set('formadesconto', excluidoRecord.getInt('formadesconto'))
      memberRec.set('banco', excluidoRecord.getString('banco'))
      memberRec.set('agencia', excluidoRecord.getString('agencia'))
      memberRec.set('dgagen', excluidoRecord.getString('dgagen'))
      memberRec.set('conta', excluidoRecord.getString('conta'))
      memberRec.set('dgconta', excluidoRecord.getString('dgconta'))
      memberRec.set('valormensal', excluidoRecord.getFloat('valormensal'))
      memberRec.set('adesao', excluidoRecord.getString('adesao'))

      // Limpar campos de exclusão ativa em members
      memberRec.set('motivo_exclusao', '')
      memberRec.set('data_exclusao', '')

      // Histórico e auditoria: registrar operador de reversão
      memberRec.set('data_inclusao', excluidoRecord.getString('data_inclusao') || nowIso)
      memberRec.set(
        'usuario_inclusao',
        excluidoRecord.getString('usuario_inclusao') || operadorNome,
      )
      memberRec.set('usuario_alteracao', operadorNome + ' (Reversão de Exclusão)')
      memberRec.set('data_alteracao', nowIso)

      memberRec.set('direito_seguro', excluidoRecord.getString('direito_seguro'))
      memberRec.set('NUAvebcSCC', excluidoRecord.getString('NUAvebcSCC'))
      memberRec.set('NumCtrlConsigrio', excluidoRecord.getString('NumCtrlConsigrio'))
      memberRec.set('captacao', excluidoRecord.getString('captacao'))

      const vinculo = excluidoRecord.getString('vinculo')
      if (vinculo) {
        memberRec.set('vinculo', vinculo)
      } else {
        memberRec.set('vinculo', 'associado')
      }

      memberRec.set('usuario_sistema', excluidoRecord.getBool('usuario_sistema'))
      const perfil = excluidoRecord.getString('perfil')
      if (perfil) {
        memberRec.set('perfil', perfil)
      }

      txApp.save(memberRec)
      restoredMemberId = memberRec.id

      // 3. Se havia pedido de exclusão do portal vínculado, reabrir como aprovada_2
      //    (antes da efetivação) para que os anexos sigam disponíveis na fila.
      const solId = excluidoRecord.getString('solicitacao_id')
      if (solId) {
        try {
          const solicRec = txApp.findRecordById('solicitacoes_exclusao', solId)
          if (solicRec && solicRec.getString('status') === 'atendida') {
            solicRec.set('status', 'aprovada_2')
            solicRec.set('excluido_id', '')
            txApp.save(solicRec)
          }
        } catch (solErr) {
          console.warn('[reverter_exclusao] Falha ao reabrir solicitacao de exclusao:', solErr)
        }
      }

      // 4. Remover de excluidos
      txApp.delete(excluidoRecord)
    })

    return e.json(200, {
      success: true,
      message: 'Exclusão revertida com sucesso. Associado reintegrado ao quadro ativo.',
      memberId: restoredMemberId,
    })
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    return e.json(400, {
      success: false,
      error: 'Falha ao reverter exclusão: ' + msg,
    })
  }
})

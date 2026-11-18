// Endpoint autenticado para exclusão atômica de associado:
// Transfere o associado de `members` para `excluidos` com motivo, data_exclusao e operador,
// e remove de `members` dentro de uma transação garantida.
// POST /backend/v1/members/excluir
// Body: { memberId: string, motivo: string, data_exclusao?: string }
routerAdd('POST', '/backend/v1/members/excluir', (e) => {
  const authUser = e.auth
  if (!authUser) {
    return e.json(401, {
      success: false,
      error: 'Acesso não autorizado. Faça login para continuar.',
    })
  }

  const body = e.requestInfo().body || {}
  const memberId = String(body.memberId || '').trim()
  const rawMotivo = String(body.motivo || '').trim()
  const rawDataExclusao = String(body.data_exclusao || '').trim()
  const rawVerificacoes = String(body.verificacoes_exclusao || '').trim()
  const rawSolicitacaoId = String(body.solicitacao_id || '').trim()

  if (!memberId) {
    return e.json(400, {
      success: false,
      error: 'ID do associado é obrigatório.',
    })
  }

  if (!rawMotivo) {
    return e.json(400, {
      success: false,
      error: 'Motivo de exclusão é obrigatório.',
    })
  }

  // Nome do operador autenticado
  const operadorNome =
    authUser.getString('nome_completo') ||
    authUser.getString('name') ||
    authUser.getString('email') ||
    'Sistema'

  // Formatar data_exclusao (default: data/hora atual em UTC ISO)
  let dataExclusaoIso = ''
  if (rawDataExclusao) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDataExclusao)) {
      dataExclusaoIso = rawDataExclusao + ' 00:00:00.000Z'
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDataExclusao)) {
      const parts = rawDataExclusao.split('/')
      dataExclusaoIso = parts[2] + '-' + parts[1] + '-' + parts[0] + ' 00:00:00.000Z'
    } else {
      dataExclusaoIso = rawDataExclusao
    }
  } else {
    dataExclusaoIso = new Date().toISOString()
  }

  let transferredId = ''

  try {
    $app.runInTransaction((txApp) => {
      // 1. Localizar o associado na coleção members
      let memberRecord = null
      try {
        memberRecord = txApp.findRecordById('members', memberId)
      } catch (err) {
        throw new Error('Associado não encontrado na base ativa.')
      }

      if (!memberRecord) {
        throw new Error('Associado não encontrado na base ativa.')
      }

      // 2. Criar o registro na coleção excluidos
      const excluidosCol = txApp.findCollectionByNameOrId('excluidos')
      const excluidoRec = new Record(excluidosCol)

      // Copiar campos cadastrais do associado
      excluidoRec.set('controle', memberRecord.getInt('controle'))
      excluidoRec.set('categoria', memberRecord.getInt('categoria'))
      excluidoRec.set('cpf', memberRecord.getString('cpf'))
      excluidoRec.set('nome', memberRecord.getString('nome'))
      excluidoRec.set('dtanasc', memberRecord.getString('dtanasc'))
      excluidoRec.set('endereco', memberRecord.getString('endereco'))
      excluidoRec.set('numero', memberRecord.getString('numero'))
      excluidoRec.set('bairro', memberRecord.getString('bairro'))
      excluidoRec.set('compl', memberRecord.getString('compl'))
      excluidoRec.set('cidade', memberRecord.getString('cidade'))
      excluidoRec.set('estado', memberRecord.getString('estado'))
      excluidoRec.set('cep', memberRecord.getString('cep'))
      excluidoRec.set('telefone', memberRecord.getString('telefone'))
      excluidoRec.set('email', memberRecord.getString('email'))
      excluidoRec.set('formadesconto', memberRecord.getInt('formadesconto'))
      excluidoRec.set('banco', memberRecord.getString('banco'))
      excluidoRec.set('agencia', memberRecord.getString('agencia'))
      excluidoRec.set('dgagen', memberRecord.getString('dgagen'))
      excluidoRec.set('conta', memberRecord.getString('conta'))
      excluidoRec.set('dgconta', memberRecord.getString('dgconta'))
      excluidoRec.set('valormensal', memberRecord.getFloat('valormensal'))
      excluidoRec.set('adesao', memberRecord.getString('adesao'))

      // Campos de exclusão
      excluidoRec.set('motivo', rawMotivo)
      excluidoRec.set('data_exclusao', dataExclusaoIso)
      excluidoRec.set('operador', operadorNome)
      if (rawVerificacoes) {
        excluidoRec.set('verificacoes_exclusao', rawVerificacoes)
      }

      // Marcador de que a Ficha de Pedido de Exclusão em PDF ainda NÃO foi
      // gerada/arquivada — o botão "Gerar/Arquivar ficha em PDF" na seção
      // Pedido de Exclusão (/excluidos) e a rotina retroativa geram o PDF
      // client-side e arquivam via update neste mesmo registro (idempotente).
      excluidoRec.set('ficha_pdf_gerada', false)
      excluidoRec.set('ficha_pdf_descricao', '')

      // Histórico original
      excluidoRec.set('data_inclusao', memberRecord.getString('data_inclusao'))
      excluidoRec.set('usuario_inclusao', memberRecord.getString('usuario_inclusao'))
      excluidoRec.set('usuario_alteracao', memberRecord.getString('usuario_alteracao'))
      excluidoRec.set('data_alteracao', memberRecord.getString('data_alteracao'))
      excluidoRec.set('direito_seguro', memberRecord.getString('direito_seguro'))
      excluidoRec.set('NUAvebcSCC', memberRecord.getString('NUAvebcSCC'))
      excluidoRec.set('NumCtrlConsigrio', memberRecord.getString('NumCtrlConsigrio'))
      excluidoRec.set('captacao', memberRecord.getString('captacao'))
      excluidoRec.set('vinculo', memberRecord.getString('vinculo'))
      excluidoRec.set('usuario_sistema', memberRecord.getBool('usuario_sistema'))
      excluidoRec.set('perfil', memberRecord.getString('perfil'))

      txApp.save(excluidoRec)
      transferredId = excluidoRec.id

      // 3. Se houver solicitacao_id vinculada da fila, atualizar como atendida
      if (rawSolicitacaoId) {
        try {
          const solicRec = txApp.findRecordById('solicitacoes_exclusao', rawSolicitacaoId)
          if (solicRec) {
            // Arquivar o pedido original na ficha do excluído:
            // copia assinatura/documento da solicitação e grava solicitacao_id
            try {
              excluidoRec.set('solicitacao_id', rawSolicitacaoId)
              const fsys = txApp.newFilesystem()
              const campos = ['assinatura', 'documento']
              for (let c = 0; c < campos.length; c++) {
                const campo = campos[c]
                const filename = solicRec.getString(campo)
                if (!filename) continue
                try {
                  const sourceKey = solicRec.baseFilesPath() + '/' + filename
                  const reader = fsys.getReader(sourceKey)
                  const content = toString(reader)
                  const fileObj = $filesystem.fileFromBytes(content, filename)
                  fileObj.name = filename
                  fileObj.originalName = filename
                  excluidoRec.set(campo, fileObj)
                } catch (fileErr) {
                  console.warn(
                    '[excluir_associado] Falha ao copiar ' + campo + ' da solicitacao:',
                    fileErr,
                  )
                }
              }
              txApp.save(excluidoRec)
            } catch (archErr) {
              console.warn(
                '[excluir_associado] Falha ao arquivar pedido na ficha do excluido:',
                archErr,
              )
            }

            solicRec.set('status', 'atendida')
            solicRec.set('atendido_por', operadorNome)
            solicRec.set('atendido_em', new Date().toISOString())
            solicRec.set('excluido_id', transferredId)
            txApp.save(solicRec)
          }
        } catch (solicErr) {
          console.warn('[excluir_associado] Falha ao marcar solicitacao como atendida:', solicErr)
        }
      }

      // 4. Remover de members
      txApp.delete(memberRecord)
    })

    return e.json(200, {
      success: true,
      message:
        'Associado excluído e transferido para a base de excluídos com sucesso. ' +
        'Ficha em PDF: gerar via botão "Gerar/Arquivar ficha em PDF" na seção Pedido de Exclusão.',
      excluidoId: transferredId,
      fichaPdfPendente: true,
    })
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    return e.json(400, {
      success: false,
      error: 'Falha ao processar exclusão: ' + msg,
    })
  }
})

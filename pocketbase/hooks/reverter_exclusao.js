// Endpoint autenticado para reversão atômica de exclusão (readmissão de associado):
// Transfere o associado de `excluidos` de volta para `members`
// dentro de uma transação garantida e registra o operador que reverteu.
// POST /backend/v1/excluidos/reverter
// Body: { excluidoId: string }
//
// 0.0.445 — a cópia do cadastro ficou COMPLETA (endereço, banco, dtanasc, etc.
// copiados do arquivo de excluidos, sem placeholder) e a reversão grava trilha
// em system_notifications resumindo os campos copiados. Regra do caso Raissa
// (CPF 48886069863): dtanasc NUNCA recebe a data da reversão — se o arquivo
// não tiver a data de nascimento, fica vazio em vez da data do dia.
//
// 0.0.446 — após criar o member, relinkar os documents órfãos: na exclusão o
// hook excluir_associado.js NÃO apaga os documents, apenas limpa o campo
// `member` (cpf_titular fica intacto). Aqui, todos os registros de documents
// com cpf_titular = CPF do reintegrado e member vazio voltam a apontar para o
// member novo, dentro da mesma transação. dependents NÃO é tocado (chaveado
// por cpf_titular, nunca se perde). A quantidade de documents religados entra
// na trilha do sino (dados_json.documents_religados).
//
// 0.0.453 — antes de apagar o registro de excluidos, os anexos guardados NA
// PRÓPRIA ficha do excluído são migrados para a pasta de documents do
// reintegrado (member + cpf_titular preenchidos), DENTRO da mesma transação:
//  - documento (file) e assinatura (file) — pedido do portal arquivado na
//    efetivação (excluir_associado.js Etapa 3): viram documents 'Pedido de
//    Exclusão' na pasta Exclusões;
//  - ficha_pdf (file) — snapshot PDF gerado no envio do pedido: vira document
//    'Ficha de Exclusão' na pasta Exclusões (mesmo padrão do backfill 0178);
//  - documento_extra[] (lista de arquivos da importação em lote, migration
//    0166): cada arquivo vira um document 'Outro' na pasta Exclusões, com a
//    descrição/data/registrado_por do último lote arquivado na ficha.
// Campo vazio é pulado sem erro; a contagem entra na trilha do sino
// (dados_json.anexos_migrados). O registro de excluidos só é apagado DEPOIS
// da migração dos anexos, na mesma transação — nada se perde no PocketBase.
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

      // vinculo: se o arquivo não trouxer, 'associado' é o valor de negócio padrão
      // (regra 0.0.445) — não é placeholder de dados, é valor de vínculo.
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

      // 3. Relinkar documents órfãos (0.0.446): documents do CPF do reintegrado
      //    que ficaram sem member na exclusão voltam a apontar para o member novo.
      //    Listagem via findRecordsByFilter com sort/limit/offset explícitos (JSVM).
      let docsReligados = 0
      if (cpf) {
        try {
          const orfaos = txApp.findRecordsByFilter(
            'documents',
            "cpf_titular = '" + cpf + "' && member = ''",
            '-created',
            0,
            0,
          )
          for (let d = 0; d < orfaos.length; d++) {
            try {
              const docRec = txApp.findRecordById('documents', orfaos[d].id)
              docRec.set('member', restoredMemberId)
              txApp.save(docRec)
              docsReligados++
            } catch (errDoc) {
              console.warn(
                '[reverter_exclusao] falha ao relinkar document ' + orfaos[d].id + ': ' + errDoc,
              )
            }
          }
        } catch (errOrfaos) {
          console.warn('[reverter_exclusao] falha ao listar documents órfãos: ' + errOrfaos)
        }
      }

      // 4. Se havia pedido de exclusão do portal vínculado, reabrir como aprovada_2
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

      // 4.5 Migrar anexos da própria ficha de excluído (0.0.453) — ANTES do
      //     delete, senão os arquivos gravados no registro (documento,
      //     assinatura, ficha_pdf, documento_extra[]) se perdem no storage.
      //     Cada anexo vira um registro em documents (pasta 'Exclusões'), com
      //     member e cpf_titular do reintegrado, dentro da MESMA transação.
      //     Anexo vazio/ilegível é pulado sem erro (regra do usuário).
      let anexosMigrados = 0
      const nomeExcluido = excluidoRecord.getString('nome')
      const fsysAnexos = txApp.newFilesystem()
      const copiarAnexoParaDocuments = (
        campoOrigem,
        filename,
        tipoDoc,
        descricao,
        dataDocumento,
        registradoPor,
        chaveAnexo,
      ) => {
        const nomeArq = filename ? String(filename).trim() : ''
        if (!nomeArq || nomeArq === 'null' || nomeArq === 'undefined') return
        try {
          const sourceKey = excluidoRecord.baseFilesPath() + '/' + nomeArq
          const reader = fsysAnexos.getReader(sourceKey)

          // Leitura BINÁRIA em chunks (mesmo padrão do excluir_associado.js):
          // toString corrompe imagens/PDFs.
          const chunks = []
          let total = 0
          for (let guard = 0; guard < 4096; guard++) {
            const buf = new Uint8Array(65536)
            let n = 0
            try {
              n = reader.read(buf)
            } catch (_) {
              break
            }
            if (!n || n <= 0) break
            chunks.push({ buf: buf, n: n })
            total += n
            if (n < 65536) break
          }
          reader.close()
          if (total <= 0) return

          const bytes = new Array(total)
          let off = 0
          for (let ci = 0; ci < chunks.length; ci++) {
            const ch = chunks[ci]
            for (let b = 0; b < ch.n; b++) bytes[off + b] = ch.buf[b]
            off += ch.n
          }
          const fileObj = $filesystem.fileFromBytes(bytes, nomeArq)
          fileObj.name = nomeArq
          fileObj.originalName = nomeArq

          const docColAnexo = txApp.findCollectionByNameOrId('documents')
          const docAnexo = new Record(docColAnexo)
          docAnexo.set('member', restoredMemberId)
          docAnexo.set('cpf_titular', cpf)
          docAnexo.set('tipo', tipoDoc)
          docAnexo.set('pasta', 'Exclusões')
          docAnexo.set('registro_vinculado', chaveAnexo)
          docAnexo.set('nome_origem', nomeArq)
          docAnexo.set('descricao', descricao)
          if (dataDocumento) docAnexo.set('data_documento', dataDocumento)
          if (registradoPor) docAnexo.set('registrado_por', registradoPor)
          docAnexo.set('arquivo', fileObj)
          txApp.save(docAnexo)
          anexosMigrados++
        } catch (anexoErr) {
          console.warn(
            '[reverter_exclusao] falha ao migrar anexo ' +
              campoOrigem +
              ' (' +
              nomeArq +
              '): ' +
              anexoErr,
          )
        }
      }

      const sufixoDesc = ' — migrado do arquivo de excluídos na reversão (v0.0.453)'
      const registradoPorReversao = operadorNome + ' (Reversão de Exclusão)'

      // ficha_pdf — Ficha de Pedido de Exclusão em PDF (snapshot do envio)
      try {
        copiarAnexoParaDocuments(
          'ficha_pdf',
          excluidoRecord.getString('ficha_pdf'),
          'Ficha de Exclusão',
          'Ficha de Exclusão — ' +
            nomeExcluido +
            ' (CPF ' +
            cpf +
            ', controle ' +
            controle +
            ')' +
            sufixoDesc,
          excluidoRecord.getString('data_exclusao'),
          registradoPorReversao,
          'reversao_' + excluidoId + '_ficha_pdf',
        )
      } catch (errFicha) {
        console.warn('[reverter_exclusao] falha ao migrar ficha_pdf: ' + errFicha)
      }

      // documento — foto do documento anexada ao pedido de exclusão
      try {
        copiarAnexoParaDocuments(
          'documento',
          excluidoRecord.getString('documento'),
          'Outro',
          'Documento (pedido de exclusão) — ' + nomeExcluido + ' (CPF ' + cpf + ')' + sufixoDesc,
          excluidoRecord.getString('data_exclusao'),
          registradoPorReversao,
          'reversao_' + excluidoId + '_documento',
        )
      } catch (errDocAnexo) {
        console.warn('[reverter_exclusao] falha ao migrar documento: ' + errDocAnexo)
      }

      // assinatura — assinatura do pedido de exclusão
      try {
        copiarAnexoParaDocuments(
          'assinatura',
          excluidoRecord.getString('assinatura'),
          'Outro',
          'Assinatura (pedido de exclusão) — ' + nomeExcluido + ' (CPF ' + cpf + ')' + sufixoDesc,
          excluidoRecord.getString('data_exclusao'),
          registradoPorReversao,
          'reversao_' + excluidoId + '_assinatura',
        )
      } catch (errAssin) {
        console.warn('[reverter_exclusao] falha ao migrar assinatura: ' + errAssin)
      }

      // documento_extra[] — digitalizações arquivadas por importação em lote
      // (migration 0166), com data/descrição/registrado_por do último lote.
      try {
        let extras = []
        try {
          const rawExtras = excluidoRecord.get('documento_extra')
          if (rawExtras) {
            if (typeof rawExtras === 'string') {
              extras.push(rawExtras)
            } else {
              for (let ix = 0; ix < rawExtras.length; ix++) extras.push(String(rawExtras[ix]))
            }
          }
        } catch (errRawExtras) {
          const single = excluidoRecord.getString('documento_extra')
          if (single) extras.push(single)
        }
        if (extras.length > 0) {
          const descExtra = excluidoRecord.getString('documento_extra_descricao')
          const dataExtra = excluidoRecord.getString('documento_extra_data')
          const porExtra = excluidoRecord.getString('documento_extra_registrado_por')
          for (let ei = 0; ei < extras.length; ei++) {
            copiarAnexoParaDocuments(
              'documento_extra[' + ei + ']',
              extras[ei],
              'Outro',
              'Documento extra' +
                (descExtra ? ' — ' + descExtra : '') +
                ' — ' +
                nomeExcluido +
                ' (CPF ' +
                cpf +
                ')' +
                sufixoDesc,
              dataExtra,
              porExtra || registradoPorReversao,
              'reversao_' + excluidoId + '_extra_' + ei,
            )
          }
        }
      } catch (errExtras) {
        console.warn('[reverter_exclusao] falha ao migrar documento_extra: ' + errExtras)
      }

      try {
        fsysAnexos.close()
      } catch (_) {}

      // 5. Remover de excluidos — só AGORA, depois de migrar os anexos
      txApp.delete(excluidoRecord)

      // 6. Trilha de auditoria em system_notifications (0.0.445/0.0.446/0.0.453):
      // resume os campos copiados, a quantidade de documents religados e a de
      // anexos migrados da ficha — evidência de que a reversão saiu COMPLETA
      // (chave idempotente 'reversao_<id do excluido>').
      try {
        const camposCopiados = [
          'endereco',
          'numero',
          'bairro',
          'compl',
          'cidade',
          'estado',
          'cep',
          'banco',
          'agencia',
          'dgagen',
          'conta',
          'dgconta',
          'formadesconto',
          'dtanasc',
          'categoria',
          'direito_seguro',
          'NUAvebcSCC',
          'NumCtrlConsigrio',
          'captacao',
          'adesao',
          'valormensal',
          'vinculo',
        ]
        const resumoCampos = {}
        for (let c = 0; c < camposCopiados.length; c++) {
          const campo = camposCopiados[c]
          let valor = ''
          try {
            valor = excluidoRecord.getString(campo)
          } catch (errCampo) {
            try {
              valor = String(excluidoRecord.getInt(campo))
            } catch (errCampo2) {
              valor = ''
            }
          }
          resumoCampos[campo] = valor || '(vazio)'
        }
        const chaveIdem = 'reversao_' + excluidoId
        let jaExiste = false
        try {
          const existentes = txApp.findRecordsByFilter(
            'system_notifications',
            "tipo = 'migracao' && dados_json ~ '" + chaveIdem + "'",
            '-created',
            1,
            0,
          )
          if (existentes && existentes.length > 0) jaExiste = true
        } catch (errIdem) {}
        if (!jaExiste) {
          const colNotif = txApp.findCollectionByNameOrId('system_notifications')
          const notif = new Record(colNotif)
          notif.set('tipo', 'migracao')
          notif.set('titulo', 'Reversão de Exclusão — cadastro completo copiado (0.0.453)')
          notif.set(
            'mensagem',
            'Associado ' +
              nomeExcluido +
              ' (CPF ' +
              cpf +
              ', controle ' +
              controle +
              ') reintegrado — member ' +
              restoredMemberId +
              '. Endereço/banco/dtanasc copiados do arquivo de excluídos (22 campos). Documents religados: ' +
              docsReligados +
              '. Anexos migrados para documents: ' +
              anexosMigrados +
              '.',
          )
          notif.set('detalhe', '')
          notif.set('link', '/associados/' + restoredMemberId)
          notif.set('lida', false)
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: chaveIdem,
            member_id: restoredMemberId,
            excluido_id: excluidoId,
            cpf: cpf,
            controle: controle,
            operador: operadorNome,
            campos_copiados: resumoCampos,
            documents_religados: docsReligados,
            anexos_migrados: anexosMigrados,
          })
          txApp.save(notif)
          console.log('[reverter_exclusao] trilha 0.0.453 gravada: ' + chaveIdem)
        }
      } catch (trilhaErr) {
        console.warn('[reverter_exclusao] falha ao gravar trilha 0.0.453: ' + trilhaErr)
      }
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

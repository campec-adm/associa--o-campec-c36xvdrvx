// Endpoint autenticado para exclusão atômica de associado:
// Transfere o associado de `members` para `excluidos` com motivo, data_exclusao e operador,
// e remove de `members` dentro de uma transação garantida.
// POST /backend/v1/members/excluir
// Body: { memberId: string, motivo: string, data_exclusao?: string }
//
// v0.0.327 — o delete de members estava sendo recusado silenciosamente por registros
// relacionados (payments, documents, member_benefits, member_audit_log,
// solicitacoes_exclusao, member_documents_extra) apontando para o associado com
// cascadeDelete=false. Agora: logs por etapa (erro real em console.error) e
// desvinculação/limpeza dos dependentes ANTES do delete, dentro da mesma transação.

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
        console.error('[excluir_associado] Etapa 1 (buscar member) falhou:', err)
        throw new Error('Associado não encontrado na base ativa.')
      }

      if (!memberRecord) {
        console.error('[excluir_associado] Etapa 1: member não encontrado id=' + memberId)
        throw new Error('Associado não encontrado na base ativa.')
      }

      const memberCpf = String(memberRecord.getString('cpf') || '').trim()
      const memberControle = memberRecord.getInt('controle')
      const memberNome = String(memberRecord.getString('nome') || '').trim()
      console.log(
        '[excluir_associado] Etapa 1 ok: member id=' +
          memberId +
          ' controle=' +
          memberControle +
          ' cpf=' +
          memberCpf +
          ' nome=' +
          memberNome,
      )

      // 2. GUARD anti-duplicado: se já existe excluído com mesmo controle OU mesmo CPF
      // (e nome igual, para não pegar homônimos legados com controle reciclado), reutilizar.
      let excluidoRec = null
      let reutilizado = false
      try {
        const existentes = txApp.findRecordsByFilter(
          'excluidos',
          'controle = ' + memberControle + " || cpf = '" + memberCpf + "'",
          '-created',
          10,
          0,
        )
        for (let i = 0; i < existentes.length; i++) {
          const cand = existentes[i]
          const candNome = String(cand.getString('nome') || '')
            .trim()
            .toUpperCase()
          if (candNome && candNome === memberNome.toUpperCase()) {
            excluidoRec = cand
            reutilizado = true
            console.log(
              '[excluir_associado] Etapa 2: excluído já existia (id=' +
                cand.id +
                ') — reaproveitando em vez de criar duplicado.',
            )
            break
          }
        }
      } catch (dupErr) {
        console.error(
          '[excluir_associado] Etapa 2: falha ao checar duplicados em excluidos:',
          dupErr,
        )
      }

      if (!reutilizado) {
        const excluidosCol = txApp.findCollectionByNameOrId('excluidos')
        excluidoRec = new Record(excluidosCol)
      }

      // Copiar campos cadastrais do associado
      excluidoRec.set('controle', memberControle)
      excluidoRec.set('categoria', memberRecord.getInt('categoria'))
      excluidoRec.set('cpf', memberCpf)
      excluidoRec.set('nome', memberNome)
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

      try {
        txApp.save(excluidoRec)
        transferredId = excluidoRec.id
        console.log(
          '[excluir_associado] Etapa 2 ok: excluido salvo id=' +
            transferredId +
            ' (reutilizado=' +
            reutilizado +
            ')',
        )
      } catch (saveErr) {
        console.error(
          '[excluir_associado] Etapa 2 FALHOU ao salvar registro em excluidos:',
          saveErr,
        )
        throw saveErr
      }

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

                  // Leitura BINÁRIA em chunks — toString corrompe imagens/PDFs.
                  // O conteúdo precisa ser gravado como number[] de bytes.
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
                  if (total > 0) {
                    const bytes = new Array(total)
                    let off = 0
                    for (let c2 = 0; c2 < chunks.length; c2++) {
                      const ch = chunks[c2]
                      for (let b = 0; b < ch.n; b++) bytes[off + b] = ch.buf[b]
                      off += ch.n
                    }
                    const fileObj = $filesystem.fileFromBytes(bytes, filename)
                    fileObj.name = filename
                    fileObj.originalName = filename
                    excluidoRec.set(campo, fileObj)
                  } else {
                    console.warn(
                      '[excluir_associado] Etapa 3: arquivo ' +
                        campo +
                        ' vazio/ilegível na solicitação ' +
                        rawSolicitacaoId,
                    )
                  }
                } catch (fileErr) {
                  console.warn(
                    '[excluir_associado] Etapa 3: falha ao copiar ' +
                      campo +
                      ' da solicitacao ' +
                      rawSolicitacaoId +
                      ':',
                    fileErr,
                  )
                }
              }
              try {
                fsys.close()
              } catch (_) {}
              txApp.save(excluidoRec)
            } catch (archErr) {
              console.error(
                '[excluir_associado] Etapa 3: falha ao arquivar pedido na ficha do excluido:',
                archErr,
              )
            }

            solicRec.set('status', 'atendida')
            solicRec.set('atendido_por', operadorNome)
            solicRec.set('atendido_em', new Date().toISOString())
            solicRec.set('excluido_id', transferredId)
            try {
              txApp.save(solicRec)
              console.log(
                '[excluir_associado] Etapa 3 ok: solicitacao ' +
                  rawSolicitacaoId +
                  ' marcada como atendida',
              )
            } catch (solicSaveErr) {
              console.error(
                '[excluir_associado] Etapa 3 FALHOU ao salvar solicitacao como atendida:',
                solicSaveErr,
              )
            }
          }
        } catch (solicErr) {
          console.error(
            '[excluir_associado] Etapa 3: falha ao processar solicitacao ' + rawSolicitacaoId + ':',
            solicErr,
          )
        }
      }

      // 4. Desvincular registros que apontam para o associado (cascadeDelete=false
      //    faz o txApp.delete(memberRecord) falhar se algum ainda existir).
      // Lista REAL de relações que apontam para members (schema v0.0.330).
      // 'limpar' = setar o campo p/ '' (relação opcional); se o campo for
      // obrigatório, o fallback deleta o registro (o member não existe mais).
      // 'deletar' = remover sempre. 'dependents' NÃO tem relação c/ members
      // (é chaveado por cpf_titular) — o histórico do dependente permanece.
      const relacoes = [
        { col: 'payments', campo: 'member', acao: 'limpar' },
        { col: 'documents', campo: 'member', acao: 'limpar' },
        { col: 'member_benefits', campo: 'member', acao: 'limpar' },
        { col: 'member_audit_log', campo: 'member', acao: 'limpar' },
        { col: 'solicitacoes_exclusao', campo: 'member', acao: 'limpar' },
        { col: 'appointments', campo: 'member', acao: 'limpar' },
        { col: 'benefit_requests', campo: 'member', acao: 'limpar' },
        { col: 'benefit_payments', campo: 'member', acao: 'limpar' },
        { col: 'legal_cases', campo: 'member', acao: 'limpar' },
        { col: 'unmatched_asaas_payments', campo: 'member_candidato', acao: 'limpar' },
        { col: 'pilates_matriculas', campo: 'member', acao: 'limpar' },
        { col: 'pilates_presencas', campo: 'member', acao: 'limpar' },
        { col: 'pilates_espera', campo: 'member', acao: 'limpar' },
      ]
      let desvinculados = 0
      let dependentesRemovidos = 0
      const falhasEtapa4 = []
      for (let r = 0; r < relacoes.length; r++) {
        const rel = relacoes[r]
        try {
          const filhos = txApp.findRecordsByFilter(
            rel.col,
            rel.campo + " = '" + memberId + "'",
            '',
            1000,
            0,
          )
          if (!filhos || filhos.length === 0) continue
          console.log(
            '[excluir_associado] Etapa 4: ' +
              filhos.length +
              ' registro(s) em ' +
              rel.col +
              ' apontando p/ member ' +
              memberId +
              ' (' +
              rel.acao +
              ')',
          )
          for (let k = 0; k < filhos.length; k++) {
            const filho = filhos[k]
            if (rel.acao === 'deletar') {
              try {
                txApp.delete(filho)
                dependentesRemovidos++
              } catch (delErr) {
                console.error(
                  '[excluir_associado] Etapa 4: falha ao deletar ' +
                    rel.col +
                    ' id=' +
                    filho.id +
                    ':',
                  delErr,
                )
                falhasEtapa4.push(rel.col + '#' + filho.id + ' (delete): ' + delErr)
              }
            } else {
              try {
                filho.set(rel.campo, '')
                txApp.save(filho)
                desvinculados++
              } catch (unlinkErr) {
                // Se a coluna for obrigatória (NOT NULL / required), tentar deletar
                // o registro como último recurso — member não existe mais.
                try {
                  console.error(
                    '[excluir_associado] Etapa 4: desvinculação de ' +
                      rel.col +
                      ' id=' +
                      filho.id +
                      ' falhou (campo obrigatório?), tentando delete:',
                    unlinkErr,
                  )
                  txApp.delete(filho)
                  desvinculados++
                } catch (delErr2) {
                  console.error(
                    '[excluir_associado] Etapa 4: falha ao desvincular E deletar ' +
                      rel.col +
                      ' id=' +
                      filho.id +
                      ' — DELETE de members vai falhar:',
                    delErr2,
                  )
                  falhasEtapa4.push(rel.col + '#' + filho.id + ': ' + delErr2)
                  // NÃO abortar a transação: continuar limpando as outras relações
                  // e deixar o delete de members (etapa 5) decidir o resultado.
                }
              }
            }
          }
        } catch (relErr) {
          // Coleção pode não existir ou campo pode ter outro nome — logar e seguir
          console.error(
            '[excluir_associado] Etapa 4: erro ao buscar registros em ' +
              rel.col +
              ' (' +
              rel.campo +
              '):',
            relErr,
          )
          falhasEtapa4.push(rel.col + ' (busca): ' + relErr)
        }
      }
      console.log(
        '[excluir_associado] Etapa 4 ok: ' +
          desvinculados +
          ' registro(s) desvinculado(s), ' +
          dependentesRemovidos +
          ' dependente(s) removido(s)' +
          (falhasEtapa4.length > 0 ? ' — FALHAS: ' + falhasEtapa4.join(' | ') : ''),
      )

      // 5. Remover de members
      try {
        txApp.delete(memberRecord)
        console.log(
          '[excluir_associado] Etapa 5 ok: member ' +
            memberId +
            ' (controle ' +
            memberControle +
            ') removido da base ativa.',
        )
      } catch (deleteErr) {
        console.error(
          '[excluir_associado] Etapa 5 FALHOU ao deletar member ' +
            memberId +
            ' (controle ' +
            memberControle +
            '):',
          deleteErr,
        )
        throw deleteErr
      }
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
    console.error('[excluir_associado] Exclusão falhou no fim (rollback): ' + msg, err)
    return e.json(400, {
      success: false,
      error: 'Falha ao processar exclusão: ' + msg,
    })
  }
})

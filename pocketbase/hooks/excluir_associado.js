// Endpoint autenticado para exclusão atômica de associado:
// v0.0.390 — (a) GUARD: se houver solicitacoes_exclusao 'pendente' para o mesmo CPF,
// responde 409 orientando a concluir pela fila (não exclui direto);
// (b) exclusão SEM pedido em andamento dispara sinos (padrão exclusao_sino_criacao.js)
// e registra trilha idempotente em system_notifications.
// Transfere o associado de `members` para `excluidos` com motivo, data_exclusao e operador,
// e remove de `members` dentro de uma transação garantida.
// POST /backend/v1/members/excluir
// Body: { memberId: string, motivo: string, data_exclusao?: string }
//
// v0.0.463 — REGRA ANTI-CORRUPÇÃO: a cópia em excluidos é SEMPRE um registro NOVO
// (create puro). NUNCA buscar/reaproveitar registro existente por controle ou CPF.
// Caso real 7471 (16/12/2026): a exclusão do JURANDIR CORREA LEITE localizou o
// registro arquivado antigo de EDUARDO APARECIDO VALENCIO (mesmo controle 7471
// reaproveitado em members) e SOBRESCREVEU-o (data_exclusao, motivo, operador do
// Jurandir sobre nome/CPF do Eduardo) — ficha do Eduardo corrompida e a do
// Jurandir perdida. Agora cada exclusão gera a sua própria ficha; controles
// duplicados legados podem coexistir em excluidos.
// Também: o GUARD 409 movido para DEPOIS da leitura do member (usava memberCpf
// antes da declaração).
// v0.0.327 — o delete de members estava sendo recusado silenciosamente por registros
// relacionados (payments, documents, member_benefits, member_audit_log,
// solicitacoes_exclusao, member_documents_extra) apontando para o associado com
// cascadeDelete=false. Agora: logs por etapa (erro real em console.error) e
// desvinculação/limpeza dos dependentes ANTES do delete, dentro da mesma transação.

routerAdd('POST', '/backend/v1/members/excluir', (e) => {
  // HELPERS JSVM: declarações de nível-topo não são visíveis dentro do callback
  // (pool de VMs separado) — tudo inline aqui.

  // Trilha idempotente em system_notifications (padrão exclusao_sino_criacao.js).
  function registrarTrilhaExclusaoDireta(
    app,
    chave,
    titulo,
    mensagem,
    detalhe,
    excluidoId,
    memberCpf,
  ) {
    try {
      const existing = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'exclusao' && dados_json ~ '" + chave + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[excluir_associado] trilha já existente, ignorado: ' + chave)
        return
      }
    } catch (_) {}

    try {
      const col = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(col)
      notif.set('tipo', 'exclusao')
      notif.set('titulo', titulo)
      notif.set('mensagem', mensagem)
      notif.set('detalhe', detalhe)
      notif.set('link', '/excluidos')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: chave,
        origem_entidade: 'excluidos',
        registro_id: excluidoId,
        cpf: memberCpf,
        estagio: 'efetivada',
      })
      app.save(notif)
      console.log('[excluir_associado] trilha criada: ' + chave)
    } catch (err) {
      console.warn('[excluir_associado] erro ao criar trilha system_notifications: ' + err)
    }
  }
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

      // 0. GUARD 409: pedido de exclusão 'pendente' já em andamento para o mesmo CPF?
      // Nesse caso a exclusão direta é recusada — o pedido deve ser concluído pela fila.
      // (movido para cá em v0.0.463 — usa memberCpf lido do member, evitando uso
      // antes da declaração; o comportamento é o mesmo)
      if (memberCpf) {
        let pendentes = []
        try {
          pendentes = txApp.findRecordsByFilter(
            'solicitacoes_exclusao',
            "member_cpf = '" + memberCpf + "' && status = 'pendente'",
            '-created',
            50,
            0,
          )
        } catch (guardErr) {
          console.error('[excluir_associado] Etapa 0: falha ao checar pedidos pendentes:', guardErr)
        }
        if (pendentes && pendentes.length > 0) {
          const ids = []
          for (let p = 0; p < pendentes.length; p++) ids.push(pendentes[p].id)
          console.log(
            '[excluir_associado] Etapa 0: BLOQUEADO (409) — ' +
              ids.length +
              ' pedido(s) pendente(s) para CPF ' +
              memberCpf +
              ': ' +
              ids.join(', '),
          )
          // Interrompe a transação sem alterar nada; a mensagem orienta a fila.
          throw { __bloqueioPendente: true, total: ids.length }
        }
      }

      // 2. REGRA (v0.0.463): a cópia em excluidos é SEMPRE um registro NOVO — nunca
      //    buscar/reatualizar registro existente por controle ou CPF. Caso real
      //    7471 (16/12/2026): a exclusão do JURANDIR CORREA LEITE reutilizou o
      //    registro arquivado de EDUARDO APARECIDO VALENCIO (mesmo controle 7471
      //    reaproveitado em members), corrompendo a ficha do Eduardo e perdendo a
      //    do Jurandir. Duplicados legados em excluidos podem coexistir: cada
      //    exclusão gera a sua própria ficha.
      const excluidosCol = txApp.findCollectionByNameOrId('excluidos')
      const excluidoRec = new Record(excluidosCol)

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
        console.log('[excluir_associado] Etapa 2 ok: excluido NOVO criado id=' + transferredId)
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

      // 4b. Sinos de exclusão direta + trilha em system_notifications (idempotente).
      // Só dispara quando a exclusão NÃO veio de um pedido da fila (sem solicitacao_id),
      // i.e. exclusão direta de ordem judicial/balcão.
      try {
        const controleTxt = memberControle > 0 ? 'controle ' + memberControle : 'CPF ' + memberCpf
        const msgBase =
          'Exclusão efetivada diretamente (sem pedido em fila) — ' +
          memberNome +
          ', ' +
          controleTxt +
          '.'
        const detBase =
          'Motivo: ' + rawMotivo + '. Operador: ' + operadorNome + '. Data: ' + dataExclusaoIso

        // Trilha de auditoria (uma única por excluído).
        registrarTrilhaExclusaoDireta(
          txApp,
          'exclusao_direta_' + transferredId,
          'Exclusão efetivada (sem pedido em fila)',
          msgBase,
          detBase,
          transferredId,
          memberCpf,
        )

        // Sinos por perfil (admin/atendente/analista), padrão exclusao_sino_criacao.js.
        if (!rawSolicitacaoId) {
          const chavesSino = [
            { chave: 'exclusao_direta_' + transferredId + '_admin', perfil: 'admin' },
            { chave: 'exclusao_direta_' + transferredId + '_atendente', perfil: 'atendente' },
            { chave: 'exclusao_direta_' + transferredId + '_analista', perfil: 'analista' },
          ]
          for (let s = 0; s < chavesSino.length; s++) {
            const cs = chavesSino[s]
            let jaExiste = false
            try {
              const existentes = txApp.findRecordsByFilter(
                'system_notifications',
                "tipo = 'exclusao' && dados_json ~ '" + cs.chave + "'",
                '-created',
                1,
                0,
              )
              if (existentes && existentes.length > 0) jaExiste = true
            } catch (_) {}
            if (jaExiste) continue
            try {
              const col = txApp.findCollectionByNameOrId('system_notifications')
              const sino = new Record(col)
              sino.set('tipo', 'exclusao')
              sino.set('titulo', 'Exclusão efetivada (sem pedido em fila)')
              sino.set('mensagem', msgBase)
              sino.set('detalhe', detBase)
              sino.set('link', '/excluidos')
              sino.set('lida', false)
              sino.set('destinatario_perfil', cs.perfil)
              sino.set('dados_json', {
                chave_idempotencia: cs.chave,
                origem_entidade: 'excluidos',
                registro_id: transferredId,
                cpf: memberCpf,
                estagio: 'efetivada',
              })
              txApp.save(sino)
              console.log(
                '[excluir_associado] Etapa 4b: sino criado ' + cs.chave + ' -> ' + cs.perfil,
              )
            } catch (sinoErr) {
              console.warn(
                '[excluir_associado] Etapa 4b: erro ao criar sino ' + cs.chave + ': ' + sinoErr,
              )
            }
          }
        }
      } catch (trilhaErr) {
        console.warn('[excluir_associado] Etapa 4b: erro ao registrar sinos/trilha: ' + trilhaErr)
      }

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
    // Bloqueio 409: pedido pendente em andamento para o mesmo CPF — rollback sem
    // alteração e resposta orientando a concluir pela fila (aceita forma send e throw).
    if (
      err &&
      (err.__bloqueioPendente === true ||
        (err.message && err.message.indexOf('__bloqueioPendente') !== -1))
    ) {
      console.log(
        '[excluir_associado] respondendo 409 — exclusão direta bloqueada (pedido pendente em andamento)',
      )
      return e.json(409, {
        success: false,
        error:
          'Existe pedido de exclusão pendente para este CPF. Conclua-o pela fila de pedidos de exclusão ' +
          '(/excluidos → seção Pedidos de Exclusão) em vez de excluir diretamente.',
      })
    }
    const msg = err && err.message ? err.message : String(err)
    console.error('[excluir_associado] Exclusão falhou no fim (rollback): ' + msg, err)
    return e.json(400, {
      success: false,
      error: 'Falha ao processar exclusão: ' + msg,
    })
  }
})

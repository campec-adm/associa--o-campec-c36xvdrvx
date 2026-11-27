/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0.0.394b (corrigido) — Backfill one-shot (onBootstrap) de nome_origem nos
 * documents antigos (importados antes da 0.0.393, que criou o campo de controle
 * nome_origem para a checagem de duplicidade do Importador em Lote).
 *
 * Duas CAUSAS RAIZ descobertas na 0.0.394 e na 1ª tentativa da 0.0.394b:
 * 1) Paginação por offset: os registros SAEM do filtro "nome_origem = ''" quando
 *    são preenchidos, então avançar o offset pulava registros. Correção: SEMPRE
 *    reprocessar a página 1 (offset 0) em loop até o filtro voltar vazio.
 * 2) member órfão: ~205 documentos apontam (campo relation 'member') para
 *    associados DELETADOS — o app.save valida as relations e falha com
 *    "member: Failed to find all relation records". Como o CPF já está no campo
 *    próprio cpf_titular, limpamos a relação órfã e gravamos de novo. Na 1ª
 *    tentativa esses registros nunca saíam do filtro e o loop girou 494 voltas
 *    sem progresso (98.785 falhas repetidas) até o boot estourar o tempo.
 *    Correção: limpar member órfão + break quando uma volta não preenche nada.
 *
 * O preenchimento usa o nome do arquivo JÁ GRAVADO no campo file 'arquivo'
 * (nada é renomeado, nem lê binário), NORMALIZADO pelo mesmo critério do modal:
 *   - sem extensão
 *   - sem acentos (NFD, remove combining marks)
 *   - sem o sufixo aleatório do PocketBase (padrão {nome}_{10 chars})
 *   - minúsculas e sem espaços nas pontas
 *
 * IDEMPOTÊNCIA: chave 'backfill_nome_origem_v0.0.394b' em system_notifications
 * (tipo 'migracao' — obrigatório em Record criado em hook). Como a 1ª tentativa
 * gravou a trilha com números de uma execução que falhou, o critério de no-op é
 * o ESTADO REAL: só pula se a trilha existir E não restar nenhum documento com
 * nome_origem vazio. Se restarem, roda e ATUALIZA a trilha existente. Quando
 * nada falta, o hook é no-op (uma consulta por boot).
 *
 * JSVM (padrões do projeto): lógica toda INLINE dentro do callback (declarações
 * de nível-topo não são visíveis em callbacks de pool VM separado), e.next() na
 * 1ª linha, API de registros (findRecordsByFilter/app.save — nunca SQL cru).
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app
    const CHAVE = 'backfill_nome_origem_v0.0.394b'
    const VERSAO = '0.0.394b'
    const PER_PAGE = 200
    // Marcador para registro sem nome aproveitável: sai do filtro sem casar
    // com nenhum nome de arquivo normalizado real (sempre têm conteúdo).
    const MARCADOR_SEM_NOME = '-'

    // ---------- quantos faltam? (sempre lê o estado real da base) ----------
    let restantes = 0
    try {
      const faltando = app.findRecordsByFilter('documents', "nome_origem = ''", '-created', 1, 0)
      restantes = faltando ? faltando.length : 0
    } catch (errProbe) {
      console.error('[0394b] Erro ao sondar documents sem nome_origem:', errProbe)
      return
    }

    // trilha existente com esta chave (1ª tentativa gravou com números errados)
    let trilha = null
    try {
      const found = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (found && found.length > 0) trilha = found[0]
    } catch (chkErr) {
      console.error('[0394b] Erro ao checar chave de idempotência:', chkErr)
    }

    if (restantes === 0) {
      if (trilha) {
        console.log('[0394b] Backfill nome_origem já concluído (nenhum vazio restante) — pulando.')
        return
      }
      // nada a fazer e nenhuma trilha: grava trilha vazia e sai
      try {
        gravarTrilha(app, CHAVE, VERSAO, 0, 0, 0, 0, 0, [])
      } catch (errTr) {
        console.warn('[0394b] Falha ao gravar trilha vazia:', errTr)
      }
      return
    }

    console.log(
      '[0394b] Restam ' + restantes + '+ document(s) com nome_origem vazio — executando backfill.',
    )

    // ---------- normalização IGUAL à do modal (documents.ts) ----------
    const normalizarNomeOrigem = (fileName) => {
      if (!fileName) return ''
      let nome = String(fileName).trim()
      // remove extensão
      nome = nome.replace(/\.[^./\\]+$/, '')
      // remove acentos
      nome = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      // remove sufixo aleatório do PocketBase: _xxxxxxxxxx no final
      nome = nome.replace(/_[a-z0-9]{10}$/i, '')
      // minúsculas + sem espaços nas pontas
      return nome.toLowerCase().trim()
    }

    // ---------- grava/ATUALIZA a trilha (upsert pela chave) ----------
    const gravarTrilha = (
      appRef,
      chave,
      versao,
      processados,
      preenchidos,
      falhas,
      voltas,
      memberOrfao,
      motivos,
    ) => {
      try {
        let rec = null
        try {
          const found = appRef.findRecordsByFilter(
            'system_notifications',
            "tipo = 'migracao' && dados_json ~ '" + chave + "'",
            '-created',
            1,
            0,
          )
          if (found && found.length > 0) rec = found[0]
        } catch (fErr) {
          console.warn('[0394b] Erro ao buscar trilha existente:', fErr)
        }
        const sysCol = appRef.findCollectionByNameOrId('system_notifications')
        if (!rec) rec = new Record(sysCol)
        rec.set('tipo', 'migracao')
        rec.set('titulo', 'Backfill nome_origem nos documents antigos (v' + versao + ')')
        rec.set(
          'mensagem',
          'Backfill concluído: ' +
            preenchidos +
            ' document(s) com nome_origem preenchido a partir do nome do arquivo gravado, ' +
            falhas +
            ' falha(s)' +
            (memberOrfao > 0
              ? ' (' +
                memberOrfao +
                ' com member órfão limpo — associado deletado; CPF preservado em cpf_titular)'
              : '') +
            '. Detecta duplicidade na reimportação pelo Importador em Lote.',
        )
        rec.set(
          'detalhe',
          'Hook one-shot ' +
            versao +
            ' (idempotente pela chave ' +
            chave +
            '; no-op só quando nenhum document fica com nome_origem vazio; corrige a 0.0.394 que pulava registros por offset e a 1ª tentativa 0.0.394b travada em member órfão; critério de normalização: sem extensão, sem acentos, sem sufixo aleatório do PocketBase).',
        )
        rec.set('lida', true)
        rec.set('destinatario_perfil', 'admin')
        rec.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'hook_0394b_backfill_nome_origem',
          processados: processados,
          preenchidos: preenchidos,
          falhas: falhas,
          voltas: voltas,
          member_orfao_limpo: memberOrfao,
          data_execucao: new Date().toISOString(),
        })
        appRef.save(rec)
      } catch (logErr) {
        console.warn('[0394b] Falha ao gravar trilha de auditoria:', logErr)
      }
    }

    // ---------- loop: sempre a página 1 (offset 0) ----------
    // Os registros saem do filtro "nome_origem = ''" conforme são preenchidos,
    // então o offset 0 sempre traz só os que faltam.
    let processados = 0
    let preenchidos = 0
    let falhas = 0
    let memberOrfao = 0
    const motivosFalha = []
    let voltas = 0
    let voltasSemProgresso = 0
    let ultimoPreenchidos = 0

    while (true) {
      voltas++
      let rows = null
      try {
        rows = app.findRecordsByFilter('documents', "nome_origem = ''", '-created', PER_PAGE, 0)
      } catch (errQ) {
        console.error('[0394b] Erro ao listar documents sem nome_origem:', errQ)
        break
      }
      if (!rows || rows.length === 0) break

      for (let i = 0; i < rows.length; i++) {
        const rec = rows[i]
        processados++
        const id = rec.id
        try {
          const arquivoNome = rec.getString('arquivo')
            ? String(rec.getString('arquivo')).trim()
            : ''
          if (!arquivoNome) {
            falhas++
            motivosFalha.push({ id: id, motivo: 'sem_arquivo' })
            console.warn(
              '[0394b] Document ' +
                id +
                ' sem arquivo gravado — marcado com "-" para sair do filtro.',
            )
            rec.set('nome_origem', MARCADOR_SEM_NOME)
            app.save(rec)
            continue
          }
          const normalizado = normalizarNomeOrigem(arquivoNome)
          if (!normalizado) {
            falhas++
            motivosFalha.push({
              id: id,
              motivo: 'nome_vazio_apos_normalizar',
              arquivo: arquivoNome,
            })
            console.warn(
              '[0394b] Document ' +
                id +
                ' ("' +
                arquivoNome +
                '") fica sem nome após normalizar — marcado.',
            )
            rec.set('nome_origem', MARCADOR_SEM_NOME)
            app.save(rec)
            continue
          }
          rec.set('nome_origem', normalizado)
          try {
            app.save(rec)
            preenchidos++
          } catch (errSave) {
            // Causa raiz: member aponta para associado DELETADO (relation órfã)
            // e o app.save valida as relations antes de gravar. CPF já está em
            // cpf_titular, então limpamos a relação e gravamos de novo.
            const msg = String(errSave)
            if (msg.indexOf('relation records') !== -1) {
              try {
                rec.set('member', '')
                app.save(rec)
                preenchidos++
                memberOrfao++
                console.warn(
                  '[0394b] Document ' +
                    id +
                    ': member órfão limpo (associado deletado) e nome_origem preenchido.',
                )
              } catch (errSave2) {
                falhas++
                motivosFalha.push({
                  id: id,
                  motivo: 'erro_ao_limpar_member',
                  erro: String(errSave2),
                })
                console.error(
                  '[0394b] Document ' + id + ': falhou mesmo limpando member:',
                  errSave2,
                )
              }
            } else {
              falhas++
              motivosFalha.push({ id: id, motivo: 'erro_save', erro: msg })
              console.error('[0394b] Falha ao gravar nome_origem do document ' + id + ':', errSave)
            }
          }
        } catch (errRec) {
          falhas++
          motivosFalha.push({ id: id, motivo: 'erro_registro', erro: String(errRec) })
          console.error('[0394b] Falha ao processar document ' + id + ':', errRec)
        }
      }

      // Estagnação: uma volta inteira sem preencher nada — os que restam não
      // conseguem sair do filtro; encerra para não travar o boot.
      if (preenchidos === ultimoPreenchidos) {
        voltasSemProgresso++
        if (voltasSemProgresso >= 2) {
          console.error(
            '[0394b] Voltas sem progresso (' +
              voltasSemProgresso +
              ') — restantes não preenchem mesmo com as correções; encerrando para não travar o boot.',
          )
          break
        }
      } else {
        voltasSemProgresso = 0
      }
      ultimoPreenchidos = preenchidos

      // Trava de segurança dura: 300 voltas x 200 = 60k registros cobertos.
      if (voltas > 300) {
        console.error('[0394b] Trava de segurança atingida (300 voltas) — encerrando loop.')
        break
      }
    }

    console.log(
      '[0394b] Backfill nome_origem concluído: ' +
        processados +
        ' percorrido(s), ' +
        preenchidos +
        ' preenchido(s), ' +
        falhas +
        ' falha(s), ' +
        memberOrfao +
        ' member órfão(s) limpo(s), em ' +
        voltas +
        ' volta(s).',
    )
    for (let f = 0; f < motivosFalha.length; f++) {
      console.warn('[0394b] Falha: ' + JSON.stringify(motivosFalha[f]))
    }

    gravarTrilha(
      app,
      CHAVE,
      VERSAO,
      processados,
      preenchidos,
      falhas,
      voltas,
      memberOrfao,
      motivosFalha,
    )
  } catch (err) {
    console.error('[0394b] Erro inesperado no backfill de nome_origem:', err)
  }
})

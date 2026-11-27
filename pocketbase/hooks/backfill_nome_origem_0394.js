/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0.0.394 — Backfill one-shot (onBootstrap) de nome_origem nos documents
 * antigos (importados antes da 0.0.393, que criou o campo de controle
 * nome_origem para a checagem de duplicidade do Importador em Lote).
 *
 * O usuário apontou: "os documentos importados antes dessa versão serão
 * duplicados" — porque a comparação na prévia usa nome_origem, e os registros
 * antigos estão com o campo vazio. Este hook preenche nome_origem de cada
 * document antigo com o nome do arquivo JÁ GRAVADO no campo file 'arquivo'
 * (o nome presente no registro — nada é renomeado, nem lido binário),
 * NORMALIZADO pelo mesmo critério do modal de importação:
 *   - sem extensão
 *   - sem acentos (NFD, remove combining marks)
 *   - sem o sufixo aleatório do PocketBase (padrão {nome}_{10 chars})
 *   - minúsculas e sem espaços nas pontas
 *
 * IDEMPOTÊNCIA (padrão do projeto): chave mestra 'backfill_nome_origem_v0.0.394'
 * gravada em system_notifications (tipo 'migracao' — obrigatório em Record
 * criado em hook) SÓ DEPOIS de processar; a checagem dela no início de cada
 * bootstrap torna as reinicializações no-op.
 *
 * JSVM (padrões mordidos): helpers INLINE dentro do callback (declarações de
 * nível-topo não são visíveis em callbacks de pool VM separado), e.next() na
 * 1ª linha, API de registros (findRecordsByFilter com filtro aqui funciona em
 * hook; app.save para gravar). Excluídos não entram: a checagem de duplicidade
 * deles lê documento_extra da ficha, que já vem do próprio arquivo.
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app
    const CHAVE = 'backfill_nome_origem_v0.0.394'
    const VERSAO = '0.0.394'

    // ---------- idempotência mestra: já concluído — só confirma e sai ----------
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        console.log('[0394] Backfill nome_origem já concluído — pulando.')
        return
      }
    } catch (chkErr) {
      console.error('[0394] Erro ao checar chave de idempotência:', chkErr)
    }

    // ---------- normalização IGUAL à do modal (documents.ts / batchImport) ----------
    // PocketBase grava file com sufixo aleatório: {nomebase}_{10chars}.{ext}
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

    let processados = 0
    let preenchidos = 0
    let falhas = 0
    const resultados = []

    // Percorre TODOS os documents com nome_origem vazio, em páginas (record API).
    let page = 1
    const perPage = 200
    while (true) {
      let rows = null
      try {
        rows = app.findRecordsByFilter(
          'documents',
          "nome_origem = ''",
          '-created',
          perPage,
          (page - 1) * perPage,
        )
      } catch (errQ) {
        console.error('[0394] Erro ao listar documents sem nome_origem:', errQ)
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
            resultados.push({ id: id, status: 'sem_arquivo' })
            continue
          }
          const normalizado = normalizarNomeOrigem(arquivoNome)
          if (!normalizado) {
            falhas++
            resultados.push({ id: id, status: 'nome_vazio_apos_normalizar', arquivo: arquivoNome })
            continue
          }
          rec.set('nome_origem', normalizado)
          app.save(rec)
          preenchidos++
          resultados.push({ id: id, arquivo: arquivoNome, nome_origem: normalizado })
        } catch (errRec) {
          falhas++
          resultados.push({ id: id, status: 'erro', erro: String(errRec) })
          console.error('[0394] Falha ao preencher nome_origem do document ' + id + ':', errRec)
        }
      }

      // Se a página veio cheia, continua; senão acabou.
      if (rows.length < perPage) break
      page++
      if (page > 500) break // trava de segurança
    }

    console.log(
      '[0394] Backfill nome_origem concluído: ' +
        processados +
        ' percorrido(s), ' +
        preenchidos +
        ' preenchido(s), ' +
        falhas +
        ' falha(s).',
    )

    // ---------- trilha de auditoria (só DEPOIS de rodar) ----------
    try {
      const sysCol = app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysCol)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Backfill nome_origem nos documents antigos (v' + VERSAO + ')')
      notif.set(
        'mensagem',
        'Backfill concluído: ' +
          preenchidos +
          ' document(s) com nome_origem preenchido a partir do nome do arquivo gravado, ' +
          falhas +
          ' falha(s). Detecta duplicidade na reimportação pelo Importador em Lote.',
      )
      notif.set(
        'detalhe',
        'Hook one-shot 0.0.394 (idempotente pela chave ' +
          CHAVE +
          '; critério de normalização idêntico ao do modal: sem extensão, sem acentos, sem sufixo aleatório do PocketBase).',
      )
      notif.set('lida', true)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'hook_0394_backfill_nome_origem',
        processados: processados,
        preenchidos: preenchidos,
        falhas: falhas,
        data_execucao: new Date().toISOString(),
      })
      app.save(notif)
    } catch (logErr) {
      console.warn('[0394] Falha ao gravar trilha de auditoria:', logErr)
    }
  } catch (err) {
    console.error('[0394] Erro inesperado no backfill de nome_origem:', err)
  }
})

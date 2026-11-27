/// <reference path="../pb_data/types.d.ts" />

/**
 * ONE-SHOT (v0.0.396) — órfãos em documents criados manualmente pelo modal
 * "Novo Documento Digitalizado" para a excluída LIDUINA VERAS DE CARVALHO
 * (CPF 28095508837, excluído id k79rqs5pt9qdd1t, controle 48550).
 *
 * Contexto: o modal (DocumentUploadModal) permitia salvar SEM pessoa vinculada,
 * criando registros em documents com member e cpf_titular vazios. Entre 16:29 e
 * 21:02 de 27/11/2026, o operador Gileno dos Santos criou 8 órfãos:
 *   - 7 cópias do arquivo 28095508837_ade_<sufixo>.pdf
 *   - 1 do arquivo 28095508837_solicitacao_exclusao_campec_<sufixo>.pdf
 *
 * Este bootstrap, IDEMPOTENTE (trilha em system_notifications, tipo 'migracao',
 * chave 'liduina_orfaos_v0.0.396'), faz:
 *   1. Valida o excluído pelo CPF (28095508837).
 *   2. Seleciona os órfãos APENAS por nome de arquivo (arquivo ~ '28095508837_'
 *      && member = '' && cpf_titular = '') — nada fora disso é tocado.
 *   3. Copia UMA cópia de cada arquivo DISTINTO (o mais recente de cada nome
 *      base, ordem -created) para o campo file lista documento_extra da ficha
 *      do excluído, preservando descricao/registrado_por.
 *   4. Salva a ficha e, SOMENTE depois, APAGA os 8 registros órfãos de
 *      documents. Se qualquer cópia/salvamento falhar, nada é apagado.
 *
 * IDEMPOTÊNCIA por ESTADO REAL (mesmo critério do backfill 0394b): no-op se
 * não restar nenhum órfão; arquivos já presentes na lista não são reanexados.
 *
 * PADRÕES JSVM (goja): em hooks toda a lógica INLINE no callback (declarações
 * de nível-topo não são visíveis em callbacks), e.next() na 1ª linha, API de
 * registros (findRecordsByFilter / findRecordById / app.delete), gravação de
 * arquivo BINÁRIA em chunks (toString corrompe PDF/imagem — padrão
 * liduina_oneshot.js / clementino_oneshot.js). Registros em
 * system_notifications exigem campo tipo (aqui 'migracao').
 */

onBootstrap((e) => {
  e.next()

  try {
    const CHAVE = 'liduina_orfaos_v0.0.396'

    // ---- trilha existente (informativa) ----
    let trilhaExiste = false
    try {
      const found = $app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'migracao' && dados_json ~ '" + CHAVE + "'",
        '-created',
        1,
        0,
      )
      if (found && found.length > 0) trilhaExiste = true
    } catch (_) {}

    // ---- órfãos: EXCLUSIVAMENTE os do caso, por nome de arquivo ----
    let orfaos = null
    try {
      orfaos = $app.findRecordsByFilter(
        'documents',
        "arquivo ~ '28095508837_' && member = '' && cpf_titular = ''",
        '-created',
        100,
        0,
      )
    } catch (errQ) {
      console.error('[liduina_orfaos] erro ao listar órfãos em documents: ' + errQ)
      return
    }
    const totalOrfaos = orfaos ? orfaos.length : 0

    if (totalOrfaos === 0) {
      console.log(
        '[liduina_orfaos] nenhum órfão restante' +
          (trilhaExiste ? ' — já concluído (trilha existe)' : ' — nada a fazer') +
          ', pulando',
      )
      return
    }

    // ---- excluída (valida CPF antes de qualquer gravação) ----
    const excluido = $app.findRecordById('excluidos', 'k79rqs5pt9qdd1t')
    const cpf = String(excluido.getString('cpf') || '').trim()
    if (cpf !== '28095508837') {
      throw new Error('excluido k79rqs5pt9qdd1t não é a Liduina (cpf=' + cpf + ')')
    }

    // ---- copia binária de um arquivo de documents em chunks (padrão 0164/0391) ----
    function copiarArquivoOrfao(app, origemRec, filename) {
      try {
        const fsys = app.newFilesystem()
        try {
          const sourceKey = origemRec.baseFilesPath() + '/' + filename
          const reader = fsys.getReader(sourceKey)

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
          if (total <= 0) {
            console.warn('[liduina_orfaos] arquivo vazio/ilegível: ' + filename)
            return null
          }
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
          return fileObj
        } finally {
          try {
            fsys.close()
          } catch (_) {}
        }
      } catch (err) {
        console.warn('[liduina_orfaos] falha ao copiar ' + filename + ': ' + err)
        return null
      }
    }

    // ---- agrupa por nome base distinto (sem sufixo aleatório do PocketBase) ----
    // mantém o MAIS RECENTE de cada grupo (ordem -created do findRecordsByFilter)
    const grupos = {} // base -> record
    const ordemBases = []
    for (let i = 0; i < orfaos.length; i++) {
      const rec = orfaos[i]
      const nomeArquivo = String(rec.getString('arquivo') || '').trim()
      const base = nomeArquivo
        .replace(/\.[^./\\]+$/, '')
        .replace(/_[a-z0-9]{10}$/i, '')
        .toLowerCase()
      if (!grupos[base]) {
        grupos[base] = rec
        ordemBases.push(base)
      }
    }

    // ---- nomes já presentes na lista (idempotência por estado real) ----
    const atuaisStr = String(excluido.getString('documento_extra') || '').trim()
    const nomesAtuais = atuaisStr
      ? atuaisStr.split(',').map(function (s) {
          return s.trim()
        })
      : []

    // ---- copia UMA cópia de cada arquivo DISTINTO ----
    const novosArquivos = []
    const descricoes = []
    const registradores = []
    const copiaDetalhes = []
    let falhasCopias = 0
    for (let g = 0; g < ordemBases.length; g++) {
      const base = ordemBases[g]
      const recFonte = grupos[base]
      const filename = String(recFonte.getString('arquivo') || '').trim()
      if (nomesAtuais.indexOf(filename) !== -1) {
        copiaDetalhes.push({ document_id: recFonte.id, arquivo: filename, status: 'ja_presente' })
        continue
      }
      const descricaoOriginal = String(recFonte.getString('descricao') || '').trim()
      const registradoPor = String(recFonte.getString('registrado_por') || '').trim()
      const fileObj = copiarArquivoOrfao($app, recFonte, filename)
      if (fileObj) {
        novosArquivos.push(fileObj)
        if (descricaoOriginal) descricoes.push(descricaoOriginal)
        if (registradoPor && registradores.indexOf(registradoPor) === -1)
          registradores.push(registradoPor)
        copiaDetalhes.push({ document_id: recFonte.id, arquivo: filename, status: 'copiado' })
      } else {
        falhasCopias++
        copiaDetalhes.push({
          document_id: recFonte.id,
          arquivo: filename,
          status: 'falha_na_copia',
        })
      }
    }

    // ---- salva a ficha (só se TODAS as cópias distintas foram geradas) ----
    let fichaSalva = false
    if (novosArquivos.length > 0 && falhasCopias === 0) {
      try {
        // APPEND no campo lista: nomes já existentes + novos objetos de arquivo
        excluido.set('documento_extra', nomesAtuais.concat(novosArquivos))
        if (descricoes.length > 0) {
          const descAtual = String(excluido.getString('documento_extra_descricao') || '').trim()
          const descNova = descricoes.join(' | ')
          excluido.set(
            'documento_extra_descricao',
            descAtual ? descAtual + ' | ' + descNova : descNova,
          )
        }
        if (registradores.length > 0) {
          excluido.set('documento_extra_registrado_por', registradores.join(', '))
        }
        excluido.set('documento_extra_data', new Date().toISOString().replace('T', ' '))
        $app.save(excluido)
        fichaSalva = true
        console.log(
          '[liduina_orfaos] ficha da excluída salva com ' +
            novosArquivos.length +
            ' novo(s) arquivo(s) em documento_extra',
        )
      } catch (saveErr) {
        console.error('[liduina_orfaos] falha ao salvar excluído: ' + saveErr)
      }
    } else if (novosArquivos.length === 0 && falhasCopias === 0) {
      // todos os arquivos distintos já estão na ficha — pode apagar os órfãos
      fichaSalva = true
    }

    // ---- APAGA os órfãos SOMENTE depois de copiar/salvar com sucesso ----
    let apagados = 0
    let falhasExclusao = 0
    if (fichaSalva) {
      for (let i = 0; i < orfaos.length; i++) {
        try {
          $app.delete(orfaos[i])
          apagados++
        } catch (errDel) {
          falhasExclusao++
          console.error('[liduina_orfaos] falha ao apagar document ' + orfaos[i].id + ': ' + errDel)
        }
      }
    } else {
      console.error(
        '[liduina_orfaos] ' +
          falhasCopias +
          ' cópia(s) falharam ou salvamento não ocorreu — nenhum órfão apagado (reexecuta no próximo boot)',
      )
    }

    console.log(
      '[liduina_orfaos] conclusão: ' +
        novosArquivos.length +
        ' arquivo(s) distinto(s) copiado(s) para documento_extra da Liduina, ' +
        apagados +
        ' órfão(s) apagado(s), ' +
        falhasCopias +
        ' falha(s) de cópia, ' +
        falhasExclusao +
        ' falha(s) de exclusão.',
    )

    // ---- trilha de auditoria (gravada sempre por último) ----
    try {
      const col = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(col)
      notif.set('tipo', 'migracao')
      notif.set('titulo', 'Correção órfãos documents — caso Liduina (v0.0.396)')
      notif.set(
        'mensagem',
        fichaSalva && falhasExclusao === 0
          ? novosArquivos.length +
              ' arquivo(s) distinto(s) copiado(s) para documento_extra da ficha da excluída e ' +
              apagados +
              ' registro(s) órfão(s) apagado(s) de documents.'
          : 'Executado com pendências: ' +
              falhasCopias +
              ' falha(s) de cópia, ' +
              falhasExclusao +
              ' falha(s) de exclusão — reexecuta no próximo boot.',
      )
      notif.set(
        'detalhe',
        'Hook one-shot 0.0.396 (chave ' +
          CHAVE +
          '): órfãos criados pelo modal manual entre 16:29 e 21:02 de 27/11 (7× 28095508837_ade, 1× 28095508837_solicitacao_exclusao_campec), registrados por Gileno dos Santos. Copia UMA cópia de cada arquivo DISTINTO para excluidos.documento_extra e apaga os órfãos. Idempotente por estado real.',
      )
      notif.set('link', '/excluidos')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set('dados_json', {
        chave_idempotencia: CHAVE,
        origem_entidade: 'documents',
        registro_id: 'k79rqs5pt9qdd1t',
        estagio: 'migracao',
        total_orfaos: totalOrfaos,
        copiados: novosArquivos.length,
        apagados: apagados,
        falhas_copia: falhasCopias,
        falhas_exclusao: falhasExclusao,
        copias: copiaDetalhes,
        data_execucao: new Date().toISOString(),
      })
      $app.save(notif)
      console.log('[liduina_orfaos] trilha gravada')
    } catch (errTrilha) {
      console.warn('[liduina_orfaos] erro ao gravar trilha: ' + errTrilha)
    }
  } catch (err) {
    console.error('[liduina_orfaos] ERRO no bootstrap: ' + err)
  }
})

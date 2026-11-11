/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook 0136 — REPROCESSO RETROATIVO (one-shot) das Fichas de Adesão / Recadastramento
 * arquivadas, com o endereço corrigido da versão 0.0.248.
 *
 * Por que existe: a migration 0135 contém a MESMA lógica de regeneração, mas roda no
 * contexto de migrations goja, onde $filesystem.fileFromBytes e new Record(...) não
 * funcionam — cada ficha caía no catch interno silencioso, sem marcador e sem arquivo.
 * Aqui o código roda no contexto de hook (onBootstrap), onde essas APIs comprovadamente
 * funcionam (ex.: adhesion_archive_documents.js).
 *
 * IDEMPOTÊNCIA:
 *  - Por ficha: chave 'fichas_endereco_0135_<docId>' em system_notifications (dados_json),
 *    gravada ANTES da substituição do arquivo. Fichas já marcadas são puladas.
 *  - Mestra: a execução inteira é pulada se existir a chave 'reprocess_fichas_0136_concluido'.
 *
 * Regras do reprocesso (mesmas da 0135):
 *  - documents: tipo 'Ficha de Adesão' ou 'Ficha de Recadastramento' com descricao
 *    contendo "(Pedido: " — anexos legados ("Importado em lote") NUNCA são tocados.
 *  - Preserva o registro original (id, member, cpf_titular, tipo, data_documento,
 *    registrado_por); substitui APENAS o campo 'arquivo', mantendo o filename base
 *    (sufixo _xxxxxxxx.pdf quando existir).
 *  - Endereço completo filtrando campos vazios, "Não informado" se nada houver.
 */

onBootstrap((e) => {
  e.next()
  try {
    const app = $app

    const CHAVE_MESTRA = 'reprocess_fichas_0136_concluido'

    function getStr(rec, campo) {
      try {
        const v = rec.getString(campo)
        return v ? String(v).trim() : ''
      } catch (_) {
        return ''
      }
    }

    function buildEnderecoCompleto(req, memberRec) {
      function g(rec, campo) {
        return rec ? getStr(rec, campo) : ''
      }
      const endereco = g(req, 'endereco') || g(memberRec, 'endereco')
      const numero = g(req, 'numero') || g(memberRec, 'numero')
      const compl = g(req, 'compl') || g(memberRec, 'compl')
      const bairro = g(req, 'bairro') || g(memberRec, 'bairro')
      const cidade = g(req, 'cidade') || g(memberRec, 'cidade')
      const estado = g(req, 'estado') || g(memberRec, 'estado')
      const cep = g(req, 'cep') || g(memberRec, 'cep')

      // Mesma lógica corrigida da 0.0.248 (adhesionPdfService.ts):
      const parts = []
      if (endereco) {
        parts.push(numero ? endereco + ', ' + numero : endereco)
        if (compl) parts.push(compl)
        if (bairro) parts.push(bairro)
      }
      const cidadeUf = [cidade, estado].filter(Boolean).join('/')
      if (cidadeUf) parts.push(cidadeUf)
      if (cep) parts.push('CEP ' + cep)
      return parts.length > 0 ? parts.join(', ') : 'Não informado'
    }

    function formatCpfBr(cpf) {
      if (!cpf) return ''
      const c = String(cpf).replace(/\D/g, '')
      if (c.length !== 11) return cpf
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function formatDateBr(isoStr) {
      if (!isoStr) return '—'
      try {
        const raw = String(isoStr).split('T')[0].split(' ')[0]
        const parts = raw.split('-')
        if (parts.length === 3) return parts[2] + '/' + parts[1] + '/' + parts[0]
        return isoStr
      } catch (_) {
        return isoStr
      }
    }

    function escapePdf(s) {
      if (!s) return '—'
      const clean = String(s)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
      return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    }

    function getCategoriaNome(cat) {
      const c = parseInt(cat, 10)
      switch (c) {
        case 1:
          return 'CB/SD (Cabos e Soldados)'
        case 2:
          return 'SGT (Sargentos)'
        case 3:
          return 'SUB TEN (Subtenentes)'
        case 4:
          return 'OFICIAIS'
        case 5:
          return 'PENSIONISTAS'
        case 6:
          return 'CIVIS'
        case 7:
          return 'BENEMERITOS'
        case 10:
          return 'ASSOCIADOS'
        default:
          return 'Categoria ' + (cat || 'Geral')
      }
    }

    function getFormaPagtoNome(fp) {
      const f = parseInt(fp, 10)
      switch (f) {
        case 1:
          return 'Holerite (Desconto em Folha)'
        case 2:
          return 'Debito Automatico em Conta'
        case 3:
          return 'Boleto Bancario'
        case 4:
          return 'Cartao de Credito'
        case 5:
          return 'PIX / Pagamento Direto'
        default:
          return 'Mensalidade Padrao'
      }
    }

    function getParentescoNome(p) {
      switch (String(p).toUpperCase()) {
        case 'C':
          return 'Conjuge'
        case 'F':
          return 'Filho(a)'
        case 'E':
          return 'Enteado(a)'
        case 'P':
          return 'Pai / Mae'
        case 'M':
          return 'Menor sob Guarda'
        case 'T':
          return 'Tutelado(a)'
        default:
          return 'Dependente'
      }
    }

    function buildFullPdf(streamContent) {
      const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
      const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
      const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
      const obj3 =
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n'
      const obj4 =
        '4 0 obj\n<< /Length ' +
        streamContent.length +
        ' >>\nstream\n' +
        streamContent +
        '\nendstream\nendobj\n'
      const obj5 =
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
      const obj6 =
        '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'

      const offsets = [0]
      let cur = header.length
      offsets.push(cur)
      cur += obj1.length
      offsets.push(cur)
      cur += obj2.length
      offsets.push(cur)
      cur += obj3.length
      offsets.push(cur)
      cur += obj4.length
      offsets.push(cur)
      cur += obj5.length
      offsets.push(cur)
      cur += obj6.length

      const xrefOffset = cur
      let xref = 'xref\n0 7\n0000000000 65535 f \n'
      for (let k = 1; k <= 6; k++) {
        xref += String(offsets[k]).padStart(10, '0') + ' 00000 n \n'
      }
      const trailer = 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
      return header + obj1 + obj2 + obj3 + obj4 + obj5 + obj6 + xref + trailer
    }

    function buildFichaStream(opts) {
      const dependentes = opts.dependentes || []
      let stream = ''
      stream += '0.059 0.227 0.302 rg\n35 770 525 45 re f\n'
      stream +=
        'BT\n1 1 1 rg\n/F2 13 Tf\n48 795 Td\n(CAMPEC - ASSOCIACAO DOS POLICIAIS MILITARES) Tj\n'
      stream += '/F1 8 Tf\n0 -14 Td\n(SISTEMA INTEGRADO DE GESTAO - DOCUMENTO OFICIAL) Tj\nET\n'
      stream +=
        '0.94 0.96 0.96 rg\n35 735 525 25 re f\n0.18 0.62 0.42 RG 1.5 w\n35 735 525 25 re S\n'
      stream +=
        'BT\n0.06 0.37 0.27 rg\n/F2 10.5 Tf\n48 743 Td\n(' + escapePdf(opts.title) + ') Tj\n'
      stream +=
        '0.2 0.25 0.3 rg\n/F1 7.5 Tf\n210 0 Td\n(Status: APROVADA   Aprovado em: ' +
        escapePdf(opts.dataAprovacaoStr) +
        '   Protocolo: ' +
        escapePdf(opts.reqId) +
        ') Tj\nET\n'

      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 715 Td\n(1. DADOS CADASTRAIS DO TITULAR) Tj\nET\n'
      stream +=
        '0.98 0.98 0.98 rg\n35 605 525 102 re f\n0.85 0.85 0.85 RG 0.5 w\n35 605 525 102 re S\n'
      stream +=
        'BT\n0.15 0.15 0.15 rg\n/F1 8 Tf\n45 690 Td\n(Nome: ' +
        escapePdf(opts.nome) +
        '   |   CPF: ' +
        escapePdf(formatCpfBr(opts.cpf)) +
        '   |   Nascimento: ' +
        escapePdf(formatDateBr(opts.dtanasc)) +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Telefone / WhatsApp: ' +
        escapePdf(opts.tel) +
        '   |   E-mail: ' +
        escapePdf(opts.email) +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Categoria: ' +
        escapePdf(getCategoriaNome(opts.cat)) +
        '   |   Direito ao Seguro: ' +
        (opts.direitoSeguro === 'N' ? 'Nao' : 'Sim') +
        ') Tj\n'
      stream +=
        '0 -15 Td\n(Forma de Pagamento: ' + escapePdf(getFormaPagtoNome(opts.forma)) + ') Tj\n'
      stream += '0 -15 Td\n(Endereco: ' + escapePdf(opts.end) + ') Tj\nET\n'

      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 585 Td\n(2. DEPENDENTES E BENEFICIARIOS (' +
        dependentes.length +
        ')) Tj\nET\n'
      const depBoxH = Math.max(50, Math.min(180, dependentes.length * 20 + 20))
      const depBoxY = 575 - depBoxH
      stream +=
        '0.98 0.98 0.98 rg\n35 ' +
        depBoxY +
        ' 525 ' +
        depBoxH +
        ' re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        depBoxY +
        ' 525 ' +
        depBoxH +
        ' re S\n'
      stream += 'BT\n0.2 0.2 0.2 rg\n/F1 8 Tf\n45 ' + (575 - 16) + ' Td\n'
      if (dependentes.length === 0) {
        stream += '(Nenhum dependente cadastrado.) Tj\n'
      } else {
        for (let d = 0; d < dependentes.length; d++) {
          const dep = dependentes[d] || {}
          const depDesc =
            '• ' +
            escapePdf(dep.nome || 'Dependente') +
            '  -  Grau: ' +
            escapePdf(getParentescoNome(dep.grau_parentesco)) +
            '  -  Situacao: ' +
            (dep.situacao === 'B' ? 'Beneficiario' : 'Dependente') +
            (dep.cpf_dep ? '  (CPF: ' + escapePdf(formatCpfBr(dep.cpf_dep)) + ')' : '') +
            (dep.data_nascimento || dep.dtanasc
              ? '  Nasc: ' + escapePdf(formatDateBr(dep.data_nascimento || dep.dtanasc))
              : '')
          if (d === 0) {
            stream += '(' + depDesc + ') Tj\n'
          } else {
            stream += '0 -16 Td\n(' + depDesc + ') Tj\n'
          }
        }
      }
      stream += 'ET\n'

      const sec3Y = depBoxY - 25
      stream +=
        'BT\n0.06 0.23 0.3 rg\n/F2 9.5 Tf\n35 ' +
        sec3Y +
        ' Td\n(3. REGISTRO DE APROVACAO E CIENCIA) Tj\nET\n'
      const sec3BoxY = sec3Y - 80
      stream +=
        '0.98 0.98 0.98 rg\n35 ' +
        sec3BoxY +
        ' 525 72 re f\n0.85 0.85 0.85 RG 0.5 w\n35 ' +
        sec3BoxY +
        ' 525 72 re S\n'
      stream += 'BT\n0.2 0.2 0.2 rg\n/F1 7.5 Tf\n45 ' + (sec3Y - 18) + ' Td\n'
      stream +=
        '(Associado ciente e de acordo com o Estatuto Social e Regimento Interno da CAMPEC.) Tj\n'
      stream +=
        '0 -13 Td\n(Status da Solicitacao: APROVADA   -   Protocolo Interno: ' +
        escapePdf(opts.reqId) +
        ') Tj\n'
      stream += '0 -13 Td\n(Aprovador Responsavel: ' + escapePdf(opts.approver) + ') Tj\n'
      stream +=
        '0 -13 Td\n(Data e Hora do Registro: ' + escapePdf(opts.dataAprovacaoStr) + ') Tj\nET\n'

      const signY = sec3BoxY - 55
      stream +=
        '0.4 0.4 0.4 RG 0.5 w\n65 ' +
        (signY + 18) +
        ' 180 0.5 re S\n335 ' +
        (signY + 18) +
        ' 180 0.5 re S\n'
      stream +=
        'BT\n0.2 0.2 0.2 rg\n/F2 8 Tf\n65 ' +
        (signY + 8) +
        ' Td\n(' +
        escapePdf(opts.nome) +
        ') Tj\n'
      stream += '/F1 7 Tf\n0 -10 Td\n(Assinatura do Associado / Titular) Tj\n'
      stream += '/F2 8 Tf\n270 10 Td\n(' + escapePdf(opts.approver) + ') Tj\n'
      stream += '/F1 7 Tf\n0 -10 Td\n(CAMPEC - Diretoria / Secretaria) Tj\nET\n'

      stream +=
        'BT\n0.5 0.5 0.5 rg\n/F1 6.5 Tf\n110 35 Td\n(Documento oficial gerado e arquivado eletronicamente pelo Sistema de Gestao da CAMPEC.) Tj\nET\n'
      return stream
    }

    // ---------- execução ----------

    // Idempotência mestra: se a chave concluída já existe, não faz nada.
    let jaConcluido = false
    try {
      const done = app.findRecordsByFilter(
        'system_notifications',
        "tipo = 'email_aprovacao' && dados_json ~ '" + CHAVE_MESTRA + "'",
        '-created',
        1,
        0,
      )
      if (done && done.length > 0) {
        jaConcluido = true
      }
    } catch (chkErr) {
      console.error('[0136] Erro ao checar chave mestra de idempotência:', chkErr)
    }

    if (jaConcluido) {
      console.log('[0136] Reprocesso retroativo já concluído em execução anterior — pulando.')
      return
    }

    // 1. Localiza TODAS as fichas de origem do sistema (descricao contém "(Pedido: ")
    let fichas = []
    try {
      fichas = app.findRecordsByFilter(
        'documents',
        "(tipo = 'Ficha de Adesão' || tipo = 'Ficha de Recadastramento') && descricao ~ '(Pedido: '",
        '-created',
        250,
        0,
      )
    } catch (qErr) {
      console.error('[0136] Erro ao buscar fichas arquivadas:', qErr)
      return
    }

    const sysCol = app.findCollectionByNameOrId('system_notifications')
    let regeneradas = 0
    let puladas = 0
    let falhas = 0
    const detalhes = []

    for (let i = 0; i < fichas.length; i++) {
      const ficha = fichas[i]
      const docId = ficha.id
      const chave = 'fichas_endereco_0135_' + docId

      // idempotência por ficha: já marcada => pulada
      let jaFeito = false
      try {
        const existing = app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'email_aprovacao' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) jaFeito = true
      } catch (_) {}

      if (jaFeito) {
        puladas++
        detalhes.push({ docId: docId, status: 'ja_reprocessada' })
        continue
      }

      // extrai o protocolo do pedido da descricao: "... (Pedido: <id>)"
      const desc = getStr(ficha, 'descricao')
      const m = desc.match(/\(Pedido:\s*([a-zA-Z0-9]+)\)/)
      const reqId = m ? m[1] : ''
      if (!reqId) {
        puladas++
        detalhes.push({ docId: docId, status: 'sem_pedido_na_descricao' })
        continue
      }

      try {
        const req = app.findRecordById('adhesion_requests', reqId)

        // resolve o associado vinculado (mesma resolução do hook de arquivamento)
        let memberRec = null
        try {
          const fichaMember = getStr(ficha, 'member')
          if (fichaMember) memberRec = app.findRecordById('members', fichaMember)
        } catch (_) {}
        if (!memberRec) {
          try {
            memberRec = app.findFirstRecordByData('members', 'cpf', req.getString('cpf'))
          } catch (_) {}
        }

        const cpf = req.getString('cpf') || ficha.getString('cpf_titular')
        const isAdesao = req.getString('modo') === 'adesao'
        const title = isAdesao ? 'FICHA DE ADESAO' : 'FICHA DE ATUALIZACAO CADASTRAL'
        const approver =
          req.getString('decidido_por') ||
          getStr(ficha, 'registrado_por') ||
          'Administrador do Sistema'
        const decisaoData =
          req.getString('data_decisao') ||
          getStr(ficha, 'data_documento') ||
          new Date().toISOString()
        const dataAprovacaoStr = formatDateBr(decisaoData)

        const nome = req.getString('nome') || (memberRec ? memberRec.getString('nome') : '')
        const dtanasc = getStr(req, 'dtanasc') || (memberRec ? getStr(memberRec, 'dtanasc') : '')
        const tel = getStr(req, 'telefone') || (memberRec ? getStr(memberRec, 'telefone') : '')
        const email = getStr(req, 'email') || (memberRec ? getStr(memberRec, 'email') : '')
        const cat = req.getInt('categoria') || (memberRec ? memberRec.getInt('categoria') : 6)
        const forma =
          req.getInt('formadesconto') || (memberRec ? memberRec.getInt('formadesconto') : 3)
        const direitoSeguro =
          getStr(req, 'direito_seguro') || (memberRec ? getStr(memberRec, 'direito_seguro') : 'S')
        const end = buildEnderecoCompleto(req, memberRec)

        let dependentes = []
        try {
          const rawJson = req.getString('dependentes_json')
          if (rawJson) dependentes = JSON.parse(rawJson) || []
        } catch (_) {
          dependentes = []
        }

        const stream = buildFichaStream({
          title: title,
          dataAprovacaoStr: dataAprovacaoStr,
          reqId: reqId,
          nome: nome,
          cpf: cpf,
          dtanasc: dtanasc,
          tel: tel,
          email: email,
          cat: cat,
          forma: forma,
          direitoSeguro: direitoSeguro,
          end: end,
          dependentes: dependentes,
          approver: approver,
        })
        const pdfFull = buildFullPdf(stream)

        // preserva o nome original do arquivo (mesmo filename base, mesmo registro)
        const arquivoAtual = getStr(ficha, 'arquivo')
        const mSuffix = arquivoAtual.match(/_[a-z0-9]{8,}\.pdf$/i)
        const fileName = mSuffix
          ? arquivoAtual
          : (isAdesao ? 'ficha_adesao_' : 'ficha_recadastramento_') + cpf + '_' + reqId + '.pdf'

        const fileObj = $filesystem.fileFromBytes(pdfFull, fileName)

        // grava o marcador de idempotência ANTES da substituição do arquivo
        try {
          const notif = new Record(sysCol)
          notif.set('tipo', 'email_aprovacao')
          notif.set('titulo', 'Reprocesso retroativo de ficha (endereço corrigido 0.0.248)')
          notif.set(
            'mensagem',
            'Ficha regenerada com endereço completo: ' + nome + ' (Pedido: ' + reqId + ').',
          )
          notif.set(
            'detalhe',
            'Reprocesso retroativo hook 0136 — PDF da ficha substituído no registro ' +
              docId +
              ' com a lógica corrigida de montagem de endereço.',
          )
          notif.set('lida', true)
          notif.set('destinatario_perfil', 'admin')
          notif.set('dados_json', {
            chave_idempotencia: chave,
            origem_entidade: 'hook_0136_reprocesso_fichas',
            document_id: docId,
            pedido: reqId,
            cpf: cpf,
            endereco_novo: end,
            arquivo: fileName,
            data_execucao: new Date().toISOString(),
          })
          app.save(notif)
        } catch (logErr) {
          console.warn('[0136] Falha ao gravar marcador de ' + docId + ':', logErr)
        }

        ficha.set('arquivo', fileObj)
        app.save(ficha)

        regeneradas++
        detalhes.push({
          docId: docId,
          pedido: reqId,
          nome: nome,
          endereco: end,
          status: 'regenerada',
        })
      } catch (itemErr) {
        falhas++
        detalhes.push({
          docId: docId,
          pedido: reqId,
          status: 'erro',
          erro: (itemErr && itemErr.message) || String(itemErr),
        })
        console.error('[0136] Falha ao regenerar ficha ' + docId + ':', itemErr)
      }
    }

    console.log(
      '[0136] Reprocesso retroativo concluído: ' +
        regeneradas +
        ' regeneradas, ' +
        puladas +
        ' puladas, ' +
        falhas +
        ' falhas. Total de fichas de origem do sistema: ' +
        fichas.length,
    )
    try {
      console.log('[0136] Detalhes: ' + JSON.stringify(detalhes))
    } catch (_) {}

    // grava a chave mestra APENAS quando não houve falhas — falhas podem ser
    // retomadas no próximo boot (fichas já regeneradas são puladas pelo marcador).
    if (falhas === 0) {
      try {
        const master = new Record(sysCol)
        master.set('tipo', 'email_aprovacao')
        master.set('titulo', 'Reprocesso retroativo 0136 concluído')
        master.set(
          'mensagem',
          'Reprocesso retroativo das fichas (endereço 0.0.248) concluído: ' +
            regeneradas +
            ' regeneradas, ' +
            puladas +
            ' puladas, ' +
            falhas +
            ' falhas.',
        )
        master.set('detalhe', 'Chave mestra de idempotência do hook 0136.')
        master.set('lida', true)
        master.set('destinatario_perfil', 'admin')
        master.set('dados_json', {
          chave_idempotencia: CHAVE_MESTRA,
          origem_entidade: 'hook_0136_reprocesso_fichas',
          total_fichas: fichas.length,
          regeneradas: regeneradas,
          puladas: puladas,
          falhas: falhas,
          data_execucao: new Date().toISOString(),
        })
        app.save(master)
      } catch (mErr) {
        console.warn('[0136] Falha ao gravar chave mestra de idempotência:', mErr)
      }
    }
  } catch (err) {
    console.error('[0136] Erro no bootstrap do reprocesso:', err)
  }
})

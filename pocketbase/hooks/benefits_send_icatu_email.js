routerAdd(
  'POST',
  '/backend/v1/benefits/send-icatu-email',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, error: 'Acesso não autorizado.' })
    }

    const reqInfo = e.requestInfo()
    const body = (reqInfo && reqInfo.body) || {}
    const requestId = String(body.requestId || '').trim()
    const targetEmail = String(body.targetEmail || '').trim() || 'katya.checkpointseguros@gmail.com'

    if (!requestId) {
      return e.json(400, { success: false, error: 'requestId é obrigatório.' })
    }

    let request = null
    try {
      request = $app.findFirstRecordByData('benefit_requests', 'id', requestId)
    } catch (err) {
      return e.json(404, { success: false, error: 'Solicitação de benefício não encontrada.' })
    }

    // Carregar dados da solicitação
    const memberNome = request.getString('member_nome') || 'Associado Titular'
    const memberCpf = request.getString('member_cpf') || ''
    const dataFato = request.getString('data_fato') || ''
    const memberTelefone = request.getString('member_telefone') || ''
    const memberEmail = request.getString('member_email') || ''
    const memberEndereco = request.getString('member_endereco') || ''
    const dataFalecimento = request.getString('data_falecimento') || dataFato

    let icatuDados = {}
    try {
      const rawJson = request.get('icatu_dados_json')
      if (typeof rawJson === 'string') {
        icatuDados = JSON.parse(rawJson || '{}')
      } else if (rawJson && typeof rawJson === 'object') {
        icatuDados = rawJson
      }
    } catch (_) {
      icatuDados = {}
    }

    const sinistro = (icatuDados && icatuDados.sinistro) || {}
    const herdeiros = (icatuDados && icatuDados.herdeiros) || {}
    const pagamento = (icatuDados && icatuDados.pagamento) || {}

    // Formatar dados dos herdeiros
    let herdeirosHtml = ''
    const listaHerdeiros = Array.isArray(herdeiros.herdeiros) ? herdeiros.herdeiros : []
    if (listaHerdeiros.length > 0) {
      herdeirosHtml +=
        '<table style="width:100%; border-collapse:collapse; margin-top:8px; font-size:12px;">' +
        '<thead><tr style="background:#f1f5f9; text-align:left;"><th style="padding:6px; border:1px solid #cbd5e1;">Nome</th><th style="padding:6px; border:1px solid #cbd5e1;">Parentesco/Afinidade</th><th style="padding:6px; border:1px solid #cbd5e1;">Data Nasc.</th></tr></thead><tbody>'
      for (let i = 0; i < listaHerdeiros.length; i++) {
        const h = listaHerdeiros[i] || {}
        herdeirosHtml +=
          '<tr>' +
          '<td style="padding:6px; border:1px solid #cbd5e1;">' +
          (h.nome || '-') +
          '</td>' +
          '<td style="padding:6px; border:1px solid #cbd5e1;">' +
          (h.parentesco || '-') +
          '</td>' +
          '<td style="padding:6px; border:1px solid #cbd5e1;">' +
          (h.dataNascimento || '-') +
          '</td>' +
          '</tr>'
      }
      herdeirosHtml += '</tbody></table>'
    } else {
      herdeirosHtml =
        '<p style="color:#64748b; font-size:12px; margin:4px 0;">Nenhum herdeiro adicional listado.</p>'
    }

    // Gerar links diretos para os documentos anexados (RG do solicitante e Certidão de Óbito)
    const docSolicitanteName = request.getString('doc_solicitante') || ''
    const docObitoName = request.getString('doc_obito') || ''

    let docsHtml = ''
    if (docSolicitanteName) {
      docsHtml +=
        '<p style="margin:4px 0; font-size:12px;"><strong>&bull; Doc. Solicitante (com foto):</strong> Anexado no sistema SACCAMPEC (' +
        docSolicitanteName +
        ')</p>'
    }
    if (docObitoName) {
      docsHtml +=
        '<p style="margin:4px 0; font-size:12px;"><strong>&bull; Certidão de Óbito do Titular:</strong> Anexada no sistema SACCAMPEC (' +
        docObitoName +
        ')</p>'
    }

    const emailSubject =
      '[SACCAMPEC/ICATU] Solicitação de Auxílio Funeral do Titular — ' +
      memberNome +
      ' (CPF: ' +
      memberCpf +
      ')'

    const htmlBody =
      '<div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b; max-width: 750px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden;">' +
      '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 20px; text-align: center;">' +
      '    <h2 style="margin: 0; font-size: 20px;">SACCAMPEC &bull; Notificação à Seguradora Icatu</h2>' +
      '    <p style="margin: 5px 0 0; font-size: 13px; color: #a7f3d0;">Solicitação de Cobertura de Auxílio Funeral do Titular</p>' +
      '  </div>' +
      '  <div style="padding: 24px;">' +
      '    <p style="font-size: 14px;">Prezada Katya / Checkpoint Seguros (Icatu Seguros),</p>' +
      '    <p style="font-size: 13px;">' +
      '      Encaminhamos pelo sistema <strong>SACCAMPEC</strong> os formulários preenchidos e a documentação referente à solicitação de <strong>Auxílio Funeral do Associado Titular</strong> (Protocolo: <code>' +
      request.id +
      '</code>).' +
      '    </p>' +
      '    ' +
      '    <!-- DADOS DO TITULAR -->' +
      '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 16px 0;">' +
      '      <h3 style="margin: 0 0 10px; font-size: 14px; color: #0F3A4D; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">1. DADOS DO PARTICIPANTE / SEGURADO TITULAR</h3>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Nome Completo:</strong> ' +
      memberNome +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>CPF:</strong> ' +
      memberCpf +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Data de Nascimento:</strong> ' +
      (request.getString('member_dtanasc') || 'Não informada') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Endereço:</strong> ' +
      (memberEndereco || 'Não informado') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Telefone / Celular:</strong> ' +
      (memberTelefone || '-') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>E-mail:</strong> ' +
      (memberEmail || '-') +
      '</p>' +
      '    </div>' +
      '    ' +
      '    <!-- FORMULÁRIO 1: AVISO DE SINISTRO -->' +
      '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 16px 0;">' +
      '      <h3 style="margin: 0 0 10px; font-size: 14px; color: #0F3A4D; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">FORMULÁRIO 1: AVISO DE SINISTRO (ICATU)</h3>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Cobertura Acionada:</strong> ' +
      (sinistro.cobertura || 'Morte Natural') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Data da Ocorrência / Falecimento:</strong> ' +
      (sinistro.dataOcorrencia || dataFalecimento) +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Solicitante:</strong> ' +
      (sinistro.solicitanteNome || '—') +
      ' (CPF: ' +
      (sinistro.solicitanteCpf || '—') +
      ') - Parentesco: ' +
      (sinistro.solicitanteParentesco || '—') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Contatos Solicitante:</strong> Tel: ' +
      (sinistro.solicitanteTelefone || sinistro.solicitanteCelular || '—') +
      ' | E-mail: ' +
      (sinistro.solicitanteEmail || '—') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Descrição da Ocorrência:</strong> ' +
      (sinistro.descricaoOcorrencia || request.getString('descricao_fato') || '—') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Intervenção Policial:</strong> ' +
      (sinistro.houveIntervencaoPolicial
        ? 'Sim (' + (sinistro.intervencaoTipo || 'Sim') + ')'
        : 'Não') +
      ' | <strong>Inquérito:</strong> ' +
      (sinistro.houveInqueritoPolicial
        ? 'Sim (' + (sinistro.inqueritoDelegacia || 'Sim') + ')'
        : 'Não') +
      '</p>' +
      '    </div>' +
      '    ' +
      '    <!-- FORMULÁRIO 2: DECLARAÇÃO DE HERDEIROS LEGAIS -->' +
      '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 16px 0;">' +
      '      <h3 style="margin: 0 0 10px; font-size: 14px; color: #0F3A4D; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">FORMULÁRIO 2: DECLARAÇÃO DE HERDEIROS LEGAIS (ICATU)</h3>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Estado Civil do Segurado:</strong> ' +
      (herdeiros.estadoCivil || '—') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Deixou Companheiro(a):</strong> ' +
      (herdeiros.deixouCompanheiro
        ? 'Sim (' +
          (herdeiros.nomeConjugeCompanheiro || '') +
          ' - Início: ' +
          (herdeiros.dataInicioUniao || '') +
          ')'
        : 'Não') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Deixou Bens Particulares:</strong> ' +
      (herdeiros.deixouBensParticulares ? 'Sim' : 'Não') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Deixou Filhos:</strong> ' +
      (herdeiros.deixouFilhos
        ? 'Sim (Quantidade: ' + (herdeiros.quantidadeFilhos || '—') + ')'
        : 'Não') +
      ' | <strong>Mãe Viva:</strong> ' +
      (herdeiros.deixouMaeViva ? 'Sim' : 'Não') +
      ' | <strong>Pai Vivo:</strong> ' +
      (herdeiros.deixouPaiVivo ? 'Sim' : 'Não') +
      '</p>' +
      '      <p style="margin: 8px 0 2px; font-size: 12px; font-weight:bold;">Herdeiros Legais Identificados:</p>' +
      herdeirosHtml +
      '      <p style="margin: 8px 0 2px; font-size: 12px;"><strong>Responsável pelas Informações:</strong> ' +
      (herdeiros.responsavelNome || sinistro.solicitanteNome || '—') +
      ' (CPF: ' +
      (herdeiros.responsavelCpf || sinistro.solicitanteCpf || '—') +
      ' | Parentesco: ' +
      (herdeiros.responsavelParentesco || '—') +
      ')</p>' +
      '    </div>' +
      '    ' +
      '    <!-- FORMULÁRIO 3: AUTORIZAÇÃO DE PAGAMENTO PESSOA FÍSICA -->' +
      '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 16px 0;">' +
      '      <h3 style="margin: 0 0 10px; font-size: 14px; color: #0F3A4D; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">FORMULÁRIO 3: AUTORIZAÇÃO DE PAGAMENTO PF (ICATU)</h3>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Beneficiário para Crédito:</strong> ' +
      (pagamento.beneficiarioNome || sinistro.solicitanteNome || '—') +
      ' (Afinidade/Parentesco: ' +
      (pagamento.beneficiarioAfinidade || '—') +
      ')</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Banco:</strong> ' +
      (pagamento.bancoNumeroNome || request.getString('banco') || '—') +
      ' | <strong>Agência:</strong> ' +
      (pagamento.agenciaDigito || request.getString('agencia') || '—') +
      ' | <strong>Conta:</strong> ' +
      (pagamento.contaNumeroDv ||
        request.getString('conta') + '-' + request.getString('dgconta') ||
        '—') +
      ' (' +
      (pagamento.tipoConta === 'poupanca' ? 'Poupança' : 'Conta Corrente') +
      ')</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Chave PIX Cadastrada:</strong> ' +
      (request.getString('chave_pix') || 'Não informada') +
      '</p>' +
      '      <p style="margin: 3px 0; font-size: 12px;"><strong>Endereço do Beneficiário:</strong> ' +
      (pagamento.endereco
        ? pagamento.endereco +
          ', ' +
          (pagamento.numero || 'S/N') +
          ' - ' +
          (pagamento.bairro || '') +
          ' - ' +
          (pagamento.cidade || '') +
          '/' +
          (pagamento.uf || '') +
          ' - CEP: ' +
          (pagamento.cep || '')
        : memberEndereco || '—') +
      '</p>' +
      '    </div>' +
      '    ' +
      '    <!-- DOCUMENTAÇÃO ANEXA -->' +
      '    <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 14px; margin: 16px 0;">' +
      '      <h3 style="margin: 0 0 8px; font-size: 14px; color: #166534;">DOCUMENTAÇÃO E ANEXOS (COM MARCA D\'ÁGUA SACCAMPEC)</h3>' +
      docsHtml +
      '      <p style="margin: 8px 0 0; font-size: 11px; color: #15803d;">' +
      "        Os documentos foram anexados exclusivamente por captura de foto com carimbo/marca d'água institucional antifraude SACCAMPEC e estão devidamente arquivados na pasta do associado." +
      '      </p>' +
      '    </div>' +
      '    ' +
      '    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #cbd5e1; font-size: 12px; color: #64748b; text-align: center;">' +
      '      SACCAMPEC &bull; Associação Beneficente dos Policiais Militares &bull; E-mail oficial: saccampec@gmail.com &bull; Protocolo: ' +
      request.id +
      '    </div>' +
      '  </div>' +
      '</div>'

    let sendSuccess = false
    let logMessage = ''

    // Sincronizar configurações do SMTP se presentes em variáveis de ambiente
    try {
      const smtpHelper = require(`${__hooks}/smtp_service.js`)
      if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
        smtpHelper.ensureSmtpSettings()
      }
    } catch (_) {}

    try {
      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'SACCAMPEC - Associação Beneficente'

      const mailMessage = new MailerMessage({
        from: {
          address: senderAddress,
          name: senderName,
        },
        to: [{ address: targetEmail }],
        subject: emailSubject,
        html: htmlBody,
      })

      $app.newMailClient().send(mailMessage)
      sendSuccess = true
      logMessage = 'E-mail enviado com sucesso para ' + targetEmail
      console.log('[Icatu Email Send]', logMessage)
    } catch (sendErr) {
      sendSuccess = false
      logMessage = 'Falha no envio de e-mail: ' + (sendErr.message || String(sendErr))
      console.error('[Icatu Email Error]', logMessage)
    }

    // Gravar status do envio no registro de benefit_requests
    try {
      request.set('email_enviado_seguradora', sendSuccess)
      request.set('email_destinatario', targetEmail)
      request.set('email_enviado_em', new Date().toISOString())
      request.set('email_log', logMessage)
      $app.save(request)
    } catch (saveErr) {
      console.error('[Icatu Save Error]', saveErr.message || String(saveErr))
    }

    return e.json(200, {
      success: sendSuccess,
      message: logMessage,
      targetEmail: targetEmail,
      requestId: requestId,
    })
  },
  $apis.requireAuth(),
)

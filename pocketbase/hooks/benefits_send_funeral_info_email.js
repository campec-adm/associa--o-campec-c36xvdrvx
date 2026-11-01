routerAdd(
  'POST',
  '/backend/v1/benefits/send-funeral-info-email',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, error: 'Acesso não autorizado.' })
    }

    const reqInfo = e.requestInfo()
    const body = (reqInfo && reqInfo.body) || {}
    const targetEmail = String(body.targetEmail || '')
      .trim()
      .toLowerCase()
    const memberName = String(body.memberName || '').trim() // apenas opcional para contexto interno de log
    const memberCpf = String(body.memberCpf || '').trim()

    if (!targetEmail || targetEmail.indexOf('@') <= 0) {
      return e.json(400, {
        success: false,
        error: 'Informe um endereço de e-mail válido para envio.',
      })
    }

    const meta = $app.settings().meta || {}
    const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
    const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'

    // Obter URL pública base
    let siteUrl = $os.getenv('SITE_URL') || ''
    if (!siteUrl) {
      // Fallback para o host atual ou goskip
      try {
        const host = e.request.header.get('Host') || ''
        const proto = e.request.header.get('X-Forwarded-Proto') || 'https'
        if (host) {
          siteUrl = proto + '://' + host
        }
      } catch (_) {}
    }
    if (!siteUrl) {
      siteUrl = 'https://gestao-de-associacao-423e7.goskip.app'
    }
    // Remover barra final se houver
    siteUrl = siteUrl.replace(/\/+$/, '')
    const publicFuneralUrl = siteUrl + '/auxilio-funeral'

    const emailSubject =
      'Orientações sobre o Auxílio Funeral do Titular — SACCAMPEC / Icatu Seguros'

    const emailHtml =
      '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
      '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
      '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; Associação Beneficente</div>' +
      '    <h2 style="margin: 0; font-size: 21px; font-weight: bold; color: #ffffff;">Orientações: Auxílio Funeral do Titular</h2>' +
      '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Seguradora Icatu Seguros &bull; Informações para Familiares e Solicitantes</p>' +
      '  </div>' +
      '  <div style="padding: 26px 24px;">' +
      '    <p style="font-size: 14px; margin-top: 0;">Olá,</p>' +
      '    <p style="font-size: 13.5px; color: #334155; line-height: 1.6;">' +
      '      Conforme solicitado no atendimento da <strong>SACCAMPEC</strong>, disponibilizamos o link de acesso à página pública exclusiva de orientações detalhadas sobre o <strong>Auxílio Funeral do Titular</strong> (Icatu Seguros).' +
      '    </p>' +
      '    <div style="background-color: #f0fdfa; border: 1.5px solid #99f6e4; border-radius: 8px; padding: 18px; margin: 20px 0;">' +
      '      <h3 style="margin: 0 0 10px 0; font-size: 14px; color: #115e59;">Conteúdo da Página Pública:</h3>' +
      '      <ul style="margin: 0; padding-left: 20px; font-size: 12.5px; color: #134e4a; line-height: 1.55;">' +
      '        <li><strong>Ordem legal de beneficiários:</strong> Regras do Artigo 792 do Código Civil e beneficiários indicados;</li>' +
      '        <li><strong>Como acionar:</strong> Prazos de até 60 dias úteis e contato direto com a corretora credenciada (Katya &bull; Checkpoint Seguros);</li>' +
      '        <li><strong>Formulários Icatu:</strong> Relação dos 3 formulários originais obrigatórios e orientações de retirada/emissão pré-preenchida no balcão;</li>' +
      '        <li><strong>Rol de documentos:</strong> Checklist completo de cópias simples do falecido e dos beneficiários (com aviso sobre reconhecimento de firma exclusivo na Declaração de Herdeiros).</li>' +
      '      </ul>' +
      '    </div>' +
      '    <div style="text-align: center; margin: 28px 0;">' +
      '      <a href="' +
      publicFuneralUrl +
      '" target="_blank" style="background-color: #0F3A4D; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-size: 14px; font-weight: bold; display: inline-block; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">' +
      '        Acessar Página de Orientações do Auxílio Funeral &rarr;' +
      '      </a>' +
      '    </div>' +
      '    <p style="font-size: 12px; color: #64748b; line-height: 1.5;">' +
      '      Ou copie e cole o seguinte link no seu navegador:<br>' +
      '      <a href="' +
      publicFuneralUrl +
      '" style="color: #0f766e; word-break: break-all;">' +
      publicFuneralUrl +
      '</a>' +
      '    </p>' +
      '    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 11.5px; color: #64748b; line-height: 1.5;">' +
      '      <strong>Importante:</strong> Esta página é informativa e pública, não contendo dados cadastrais privados do associado. Para verificar quem consta formalmente indicado como beneficiário no cadastro da associação, o interessado deve contatar o balcão de atendimento da SACCAMPEC.' +
      '    </div>' +
      '  </div>' +
      '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px; text-align: center; font-size: 11px; color: #94a3b8;">' +
      '    SACCAMPEC &bull; E-mail oficial: saccampec@gmail.com &bull; Atendimento seg a sex das 8h30 às 17h' +
      '  </div>' +
      '</div>'

    let sendSuccess = false
    let logMessage = ''
    let isSmtpUnconfigured = false

    // Sincronizar configurações do SMTP se presentes em variáveis de ambiente
    try {
      const smtpHelper = require(`${__hooks}/smtp_service.js`)
      if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
        smtpHelper.ensureSmtpSettings()
      }
    } catch (_) {}

    try {
      const mailMessage = new MailerMessage({
        from: {
          address: senderAddress,
          name: senderName,
        },
        to: [{ address: targetEmail }],
        subject: emailSubject,
        html: emailHtml,
      })

      $app.newMailClient().send(mailMessage)
      sendSuccess = true
      logMessage =
        'E-mail com orientações do Auxílio Funeral enviado com sucesso para ' + targetEmail
      console.log('[Funeral Email Send]', logMessage)
    } catch (sendErr) {
      sendSuccess = false
      const errStr = sendErr ? sendErr.message || String(sendErr) : 'Erro desconhecido'
      logMessage = 'Falha no envio de e-mail (SMTP/servidor): ' + errStr
      console.warn('[Funeral Email Send Warning]', logMessage)

      // Identificar erro de SMTP não configurado
      const hasHost = Boolean($os.getenv('SMTP_HOST'))
      const hasUser = Boolean($os.getenv('SMTP_USER'))
      const hasPass = Boolean($os.getenv('SMTP_PASS'))
      if (!hasHost || !hasUser || !hasPass) {
        isSmtpUnconfigured = true
      } else if (
        errStr.indexOf('connection refused') >= 0 ||
        errStr.indexOf('no such host') >= 0 ||
        errStr.indexOf('unconfigured') >= 0
      ) {
        isSmtpUnconfigured = true
      }
    }

    // Registrar o envio em system_notifications como histórico/log de e-mail para o sistema
    try {
      const operName =
        authRecord.getString('nome_completo') ||
        authRecord.getString('name') ||
        authRecord.getString('email') ||
        'Atendente'
      const statusDesc = sendSuccess
        ? 'Enviado com sucesso'
        : isSmtpUnconfigured
          ? 'Pendente: servidor SMTP não configurado (saccampec@gmail.com)'
          : 'Falha no envio: ' + logMessage

      $app.save(
        new Record($app.findCollectionByNameOrId('system_notifications'), {
          tipo: 'email_auxilio_funeral',
          titulo: 'Envio de Link do Auxílio Funeral por E-mail',
          mensagem:
            'Link de orientações do Auxílio Funeral para ' + targetEmail + ' (' + statusDesc + ').',
          detalhe:
            'Destinatário: ' +
            targetEmail +
            ' | Operador: ' +
            operName +
            (memberName ? ' | Associado em consulta: ' + memberName : '') +
            (memberCpf ? ' (CPF: ' + memberCpf + ')' : ''),
          link: '/auxilio-funeral',
          lida: true, // log informativo, não bloqueia sino
          destinatario_perfil: 'admin',
          dados_json: {
            tipo_envio: 'auxilio_funeral_link',
            target_email: targetEmail,
            operador_id: authRecord.id,
            operador_nome: operName,
            member_nome: memberName,
            member_cpf: memberCpf,
            enviado: sendSuccess,
            smtp_configurado: !isSmtpUnconfigured,
            log_servidor: logMessage,
            public_url: publicFuneralUrl,
            data_envio: new Date().toISOString(),
          },
        }),
      )
    } catch (logErr) {
      console.warn('[Funeral Email Log Error]', logErr)
    }

    if (sendSuccess) {
      return e.json(200, {
        success: true,
        message: 'E-mail enviado com sucesso para ' + targetEmail + '.',
        publicUrl: publicFuneralUrl,
        targetEmail: targetEmail,
      })
    }

    // Retorno gracioso quando SMTP ainda não estiver configurado ou falhar
    return e.json(200, {
      success: false,
      isSmtpUnconfigured: isSmtpUnconfigured,
      message: isSmtpUnconfigured
        ? 'O envio foi registrado no sistema, porém o servidor SMTP do e-mail oficial (saccampec@gmail.com) ainda não está configurado. O envio automático será realizado assim que o SMTP for ativado nas configurações da associação.'
        : 'Não foi possível entregar o e-mail no momento (' +
          logMessage +
          '). Você pode copiar o link público diretamente.',
      detail: logMessage,
      publicUrl: publicFuneralUrl,
      targetEmail: targetEmail,
    })
  },
  $apis.requireAuth(),
)

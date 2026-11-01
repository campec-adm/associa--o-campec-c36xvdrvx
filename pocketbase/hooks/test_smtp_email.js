/**
 * Rota para envio de e-mail de teste ou validação de SMTP oficial da associação.
 * Pode ser invocada para testar o envio para saccampec@gmail.com ou outro endereço.
 */

routerAdd(
  'POST',
  '/backend/v1/email/test-smtp',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, error: 'Acesso não autorizado.' })
    }

    const reqInfo = e.requestInfo()
    const body = (reqInfo && reqInfo.body) || {}
    const targetEmail = String(body.targetEmail || 'saccampec@gmail.com')
      .trim()
      .toLowerCase()

    const host = $os.getenv('SMTP_HOST') || ''
    const port = parseInt($os.getenv('SMTP_PORT') || '0', 10) || 465
    const user = $os.getenv('SMTP_USER') || ''
    const pass = $os.getenv('SMTP_PASS') || ''

    if (!host || !user || !pass) {
      return e.json(400, {
        success: false,
        error:
          'Variáveis de ambiente SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS) não estão configuradas.',
        envDetected: {
          hasHost: Boolean(host),
          hasPort: Boolean(port),
          hasUser: Boolean(user),
          hasPass: Boolean(pass),
        },
      })
    }

    // Sincronizar configurações do app
    try {
      const settings = $app.settings()
      let changed = false
      if (!settings.smtp || typeof settings.smtp !== 'object') {
        settings.smtp = {}
      }
      if (settings.smtp.enabled !== true) {
        settings.smtp.enabled = true
        changed = true
      }
      if (settings.smtp.host !== host) {
        settings.smtp.host = host
        changed = true
      }
      if (settings.smtp.port !== port) {
        settings.smtp.port = port
        changed = true
      }
      if (settings.smtp.username !== user) {
        settings.smtp.username = user
        changed = true
      }
      if (settings.smtp.password !== pass) {
        settings.smtp.password = pass
        changed = true
      }
      const isTls = port === 465
      if (settings.smtp.tls !== isTls) {
        settings.smtp.tls = isTls
        changed = true
      }
      if (settings.meta && settings.meta.senderAddress !== user) {
        settings.meta.senderAddress = user
        changed = true
      }

      if (changed) {
        $app.save(settings)
        console.log('[SMTP Test] Configurações de SMTP do app sincronizadas:', {
          host: host,
          port: port,
          user: user,
          tls: isTls,
        })
      }
    } catch (saveErr) {
      console.warn('[SMTP Test] Falha ao sincronizar settings:', saveErr)
    }

    const emailSubject = 'Teste de Envio de E-mail via SMTP Gmail — SACCAMPEC'
    const nowStr = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const emailHtml =
      '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden;">' +
      '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 20px; text-align: center;">' +
      '    <h2 style="margin: 0; font-size: 20px;">SACCAMPEC &bull; Teste de E-mail SMTP</h2>' +
      '    <p style="margin: 4px 0 0; font-size: 13px; color: #5eead4;">Servidor de Envio Oficial: Gmail (smtp.gmail.com:465)</p>' +
      '  </div>' +
      '  <div style="padding: 24px;">' +
      '    <p style="font-size: 14px; margin-top: 0;">Olá, equipe SACCAMPEC!</p>' +
      '    <p style="font-size: 13px; color: #334155;">' +
      '      Este é um <strong>e-mail de validação e teste</strong> disparado pelo sistema de Gestão da Associação para comprovar que o envio de e-mails via SMTP do Gmail da associação está operando corretamente.' +
      '    </p>' +
      '    <div style="background-color: #f0fdf4; border: 1px solid #86efac; border-radius: 6px; padding: 14px; margin: 18px 0; font-size: 12.5px;">' +
      '      <p style="margin: 0 0 6px 0; font-weight: bold; color: #166534;">Configurações Validadas:</p>' +
      '      <ul style="margin: 0; padding-left: 20px; color: #14532d;">' +
      '        <li><strong>Servidor (Host):</strong> ' +
      host +
      '</li>' +
      '        <li><strong>Porta / Segurança:</strong> ' +
      port +
      ' (SSL/TLS direto)</li>' +
      '        <li><strong>Usuário / Remetente:</strong> ' +
      user +
      '</li>' +
      '        <li><strong>Status da Conexão:</strong> Autenticado com sucesso via senha de aplicativo</li>' +
      '        <li><strong>Data/Hora do Teste:</strong> ' +
      nowStr +
      '</li>' +
      '      </ul>' +
      '    </div>' +
      '    <p style="font-size: 12.5px; color: #475569;">' +
      '      Os hooks de backend (Auxílio Funeral / Orientações públicas, Confirmação de Agenda com arquivo .ics e Notificações à seguradora Icatu) agora enviam mensagens reais por este canal oficial.' +
      '    </p>' +
      '    <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; text-align: center;">' +
      '      SACCAMPEC &bull; Associação Beneficente dos Policiais Militares &bull; saccampec@gmail.com' +
      '    </div>' +
      '  </div>' +
      '</div>'

    try {
      const mailMessage = new MailerMessage({
        from: {
          address: user,
          name: 'SACCAMPEC — Associação Beneficente',
        },
        to: [{ address: targetEmail }],
        subject: emailSubject,
        html: emailHtml,
      })

      $app.newMailClient().send(mailMessage)
      console.log('[SMTP Test] E-mail de teste enviado com sucesso para:', targetEmail)

      return e.json(200, {
        success: true,
        message: 'E-mail de teste enviado com sucesso para ' + targetEmail + ' via SMTP do Gmail.',
        targetEmail: targetEmail,
        host: host,
        port: port,
        user: user,
      })
    } catch (sendErr) {
      const errMsg = sendErr ? sendErr.message || String(sendErr) : 'Erro desconhecido'
      console.error('[SMTP Test Error]', errMsg)
      return e.json(500, {
        success: false,
        error: 'Falha ao enviar e-mail via SMTP: ' + errMsg,
      })
    }
  },
  $apis.requireAuth(),
)

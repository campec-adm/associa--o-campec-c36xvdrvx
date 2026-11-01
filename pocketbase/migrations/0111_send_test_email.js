/**
 * Migration 0111: Dispara e-mail de teste para saccampec@gmail.com para validar a conexão SMTP.
 */

migrate(
  (app) => {
    const host = $os.getenv('SMTP_HOST') || ''
    const user = $os.getenv('SMTP_USER') || ''
    const pass = $os.getenv('SMTP_PASS') || ''

    if (!host || !user || !pass) {
      console.log('[Migration 0111] SMTP não configurado no ambiente, pulando envio de teste.')
      return
    }

    try {
      const mailClient = app.newMailClient()
      const nowStr = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
      const mailMessage = new MailerMessage({
        from: {
          address: user,
          name: 'SACCAMPEC — Associação Beneficente',
        },
        to: [{ address: 'saccampec@gmail.com' }],
        subject: 'Validação de Envio de E-mail via SMTP Gmail — SACCAMPEC',
        html:
          '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden;">' +
          '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 20px; text-align: center;">' +
          '    <h2 style="margin: 0; font-size: 20px;">SACCAMPEC &bull; Validação de E-mail SMTP</h2>' +
          '    <p style="margin: 4px 0 0; font-size: 13px; color: #5eead4;">Servidor de Envio Oficial: Gmail (smtp.gmail.com:465 SSL)</p>' +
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
          '        <li><strong>Porta / Segurança:</strong> 465 (SSL/TLS)</li>' +
          '        <li><strong>Usuário / Remetente:</strong> ' +
          user +
          '</li>' +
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
          '</div>',
      })

      mailClient.send(mailMessage)
      console.log('[Migration 0111] E-mail de teste enviado com sucesso para saccampec@gmail.com')
    } catch (err) {
      console.warn('[Migration 0111 Warning] Erro no envio de e-mail de teste:', err)
    }
  },
  (app) => {},
)

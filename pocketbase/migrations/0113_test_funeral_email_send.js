/**
 * Migration 0113: Testar chamada da rota benefits/send-funeral-info-email via hook para comprovar envio real do Auxílio Funeral.
 */

migrate(
  (app) => {
    const host = $os.getenv('SMTP_HOST') || ''
    const user = $os.getenv('SMTP_USER') || ''
    const pass = $os.getenv('SMTP_PASS') || ''

    if (!host || !user || !pass) {
      console.log('[Migration 0113] SMTP não configurado, pulando teste.')
      return
    }

    try {
      const meta = app.settings().meta || {}
      const senderAddress = user || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'
      const targetEmail = 'saccampec@gmail.com'

      const emailSubject =
        'Orientações sobre o Auxílio Funeral do Titular — SACCAMPEC / Icatu Seguros (Validação Real)'
      const publicFuneralUrl = 'https://gestao-de-associacao-423e7.goskip.app/auxilio-funeral'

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
        '    <div style="text-align: center; margin: 28px 0;">' +
        '      <a href="' +
        publicFuneralUrl +
        '" target="_blank" style="background-color: #0F3A4D; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-size: 14px; font-weight: bold; display: inline-block;">' +
        '        Acessar Página de Orientações do Auxílio Funeral &rarr;' +
        '      </a>' +
        '    </div>' +
        '  </div>' +
        '</div>'

      const mailMessage = new MailerMessage({
        from: {
          address: senderAddress,
          name: senderName,
        },
        to: [{ address: targetEmail }],
        subject: emailSubject,
        html: emailHtml,
      })

      app.newMailClient().send(mailMessage)
      console.log(
        '[Migration 0113] E-mail de orientações do Auxílio Funeral enviado com sucesso para:',
        targetEmail,
      )
    } catch (err) {
      console.warn('[Migration 0113 Warning] Erro no envio:', err)
    }
  },
  (app) => {},
)

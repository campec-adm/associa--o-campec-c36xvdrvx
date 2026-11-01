/**
 * Migration 0112: Diagnóstico detalhado de envio de e-mail via app.newMailClient().
 */

migrate(
  (app) => {
    const host = $os.getenv('SMTP_HOST') || ''
    const port = parseInt($os.getenv('SMTP_PORT') || '0', 10) || 465
    const user = $os.getenv('SMTP_USER') || ''
    const pass = $os.getenv('SMTP_PASS') || ''

    console.log('[Migration 0112] Env check:', {
      hasHost: Boolean(host),
      hasUser: Boolean(user),
      hasPass: Boolean(pass),
      port: port,
    })

    const settings = app.settings()
    console.log('[Migration 0112] Settings smtp check:', {
      enabled: settings.smtp ? settings.smtp.enabled : false,
      host: settings.smtp ? settings.smtp.host : '',
      port: settings.smtp ? settings.smtp.port : 0,
      username: settings.smtp ? settings.smtp.username : '',
      hasPass: settings.smtp ? Boolean(settings.smtp.password) : false,
      tls: settings.smtp ? settings.smtp.tls : false,
    })

    try {
      const client = app.newMailClient()
      console.log('[Migration 0112] newMailClient obtido com sucesso')

      const msg = new MailerMessage({
        from: {
          address: user || 'saccampec@gmail.com',
          name: 'SACCAMPEC — Associação Beneficente',
        },
        to: [{ address: 'saccampec@gmail.com' }],
        subject: 'Teste de Envio SMTP Gmail — SACCAMPEC (Migração 0112)',
        html: '<p>Teste de envio de e-mail direto via Gmail SMTP.</p>',
      })

      client.send(msg)
      console.log('[Migration 0112] client.send executado SEM EXCEÇÃO!')
    } catch (err) {
      console.error('[Migration 0112 ERROR]', err && err.message ? err.message : String(err))
      throw err
    }
  },
  (app) => {},
)

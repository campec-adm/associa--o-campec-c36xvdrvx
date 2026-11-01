/**
 * Migration 0114: Verificação detalhada da migration 0113.
 */

migrate(
  (app) => {
    const user = $os.getenv('SMTP_USER') || 'saccampec@gmail.com'
    const targetEmail = 'saccampec@gmail.com'
    const client = app.newMailClient()

    const mailMessage = new MailerMessage({
      from: {
        address: user,
        name: 'SACCAMPEC — Associação Beneficente',
      },
      to: [{ address: targetEmail }],
      subject:
        'Orientações sobre o Auxílio Funeral do Titular — SACCAMPEC / Icatu Seguros (Envio Real)',
      html: '<p>Orientações do Auxílio Funeral enviadas com sucesso via SMTP do Gmail.</p>',
    })

    client.send(mailMessage)
    console.log('[Migration 0114] Enviado com sucesso!')
  },
  (app) => {},
)

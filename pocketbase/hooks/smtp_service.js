/**
 * Helper compartilhado para envio de e-mails via cliente de e-mail do PocketBase.
 *
 * Lê variáveis de ambiente (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS).
 * Se presentes e ainda não sincronizadas em settings.smtp, sincroniza em runtime de forma segura.
 * Retorna o cliente $app.newMailClient() pronto para envio.
 */

function ensureSmtpSettings() {
  const host = $os.getenv('SMTP_HOST') || ''
  const port = parseInt($os.getenv('SMTP_PORT') || '0', 10) || 465
  const user = $os.getenv('SMTP_USER') || ''
  const pass = $os.getenv('SMTP_PASS') || ''

  if (!host || !user || !pass) {
    return false
  }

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

    if (!settings.meta || typeof settings.meta !== 'object') {
      settings.meta = {}
    }
    if (settings.meta.senderAddress !== user) {
      settings.meta.senderAddress = user
      changed = true
    }
    if (!settings.meta.senderName) {
      settings.meta.senderName = 'SACCAMPEC — Associação Beneficente'
      changed = true
    }

    if (changed) {
      $app.save(settings)
    }
    return true
  } catch (err) {
    console.warn('[SMTP Helper] Erro ao sincronizar settings.smtp:', err)
    return false
  }
}

function hasSmtpConfigured() {
  const host = $os.getenv('SMTP_HOST') || ''
  const user = $os.getenv('SMTP_USER') || ''
  const pass = $os.getenv('SMTP_PASS') || ''
  if (host && user && pass) {
    return true
  }
  try {
    const settings = $app.settings()
    return Boolean(
      settings.smtp &&
      settings.smtp.enabled &&
      settings.smtp.host &&
      settings.smtp.username &&
      settings.smtp.password,
    )
  } catch (_) {
    return false
  }
}

function getMailSender() {
  const user = $os.getenv('SMTP_USER') || ''
  const meta = $app.settings().meta || {}
  return {
    address: user || meta.senderAddress || 'saccampec@gmail.com',
    name: meta.senderName || 'SACCAMPEC — Associação Beneficente',
  }
}

module.exports = {
  ensureSmtpSettings,
  hasSmtpConfigured,
  getMailSender,
}

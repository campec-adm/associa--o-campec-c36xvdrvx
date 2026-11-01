/**
 * Migration 0110: Configura parâmetros SMTP e remetente padrão do sistema com base nas variáveis de ambiente.
 * Executa de forma segura e idempotente sem hardcoding de segredos.
 */

migrate(
  (app) => {
    const host = $os.getenv('SMTP_HOST') || ''
    const port = parseInt($os.getenv('SMTP_PORT') || '0', 10) || 465
    const user = $os.getenv('SMTP_USER') || ''
    const pass = $os.getenv('SMTP_PASS') || ''

    try {
      const settings = app.settings()
      if (!settings.smtp || typeof settings.smtp !== 'object') {
        settings.smtp = {}
      }

      if (host && user && pass) {
        settings.smtp.enabled = true
        settings.smtp.host = host
        settings.smtp.port = port
        settings.smtp.username = user
        settings.smtp.password = pass
        settings.smtp.tls = port === 465
      }

      if (!settings.meta || typeof settings.meta !== 'object') {
        settings.meta = {}
      }
      settings.meta.senderName = 'SACCAMPEC — Associação Beneficente'
      if (user) {
        settings.meta.senderAddress = user
      }

      app.save(settings)
      console.log('[Migration 0110] Configurações de SMTP e Meta salvas no PocketBase com sucesso.')
    } catch (err) {
      console.warn('[Migration 0110 Warning] Erro ao salvar configurações de SMTP:', err)
    }
  },
  (app) => {
    // Rollback opcional
  },
)

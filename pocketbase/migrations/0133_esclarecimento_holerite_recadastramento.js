/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0133 — Envio único (one-shot) de e-mail de esclarecimento para 3
 * recadastramentos aprovados em 06/11 que receberam indevidamente o banner do
 * Holerite ("Autorizar o Desconto em folha em 24 hs" / SOU.SP.GOV.BR).
 *
 * Reutiliza o mesmo mecanismo de envio dos hooks de aprovação
 * (pocketbase/hooks/approvals_send_email.js): sincronização de settings.smtp a
 * partir dos secrets SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS + envio com
 * app.newMailClient().send(new MailerMessage({...})).
 *
 * IDEMPOTÊNCIA: antes de enviar, verifica em system_notifications se já existe
 * registro com a chave única do destinatário (dados_json ~ chave). Se existir,
 * não reenvia — o e-mail é enviado apenas uma vez, mesmo em replay da migration
 * ou reinicialização do backend.
 */

migrate(
  (app) => {
    const DESTINATARIOS = [
      { email: 'orlandodeassis44@gmail.com', nome: 'Orlando Francisco de Assis' },
      { email: 'desideramara@gmail.com', nome: 'Orlando Francisco de Assis' },
      { email: 'melgoesribeiro@gmail.com', nome: 'Jair Marta Goes' },
    ]

    const ASSUNTO = 'CAMPEC – Esclarecimento sobre autorização de desconto em folha'

    function buildHtml(nome) {
      return (
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">CAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Esclarecimento sobre Desconto em Folha</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Nenhuma providência é necessária</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; margin-bottom: 16px;">Esclarecimento &bull; Atualização de Cadastro</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>, sua atualização de cadastro na CAMPEC foi aprovada.</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Ignore a mensagem anterior que mencionava <em>"Autorizar o Desconto em folha em 24 hs"</em> e os passos no aplicativo SOU.SP.GOV.BR: esse aviso se aplica apenas a novas adesões e não era necessário no seu caso, pois se trata de atualização/recadastramento — seu desconto em folha permanece como está, sem nenhuma ação sua.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px; color: #065f46; font-weight: bold;">' +
        '      Nenhuma providência é necessária.' +
        '    </div>' +
        '    <p style="font-size: 14px; color: #0f172a; margin: 12px 0 0 0;">Atenciosamente,<br><strong>Associação CAMPEC</strong></p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>CAMPEC — Associação Beneficente</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'
      )
    }

    // Sincroniza settings.smtp a partir dos secrets (espelha smtp_service.js dos hooks).
    try {
      const host = $os.getenv('SMTP_HOST') || ''
      const port = parseInt($os.getenv('SMTP_PORT') || '0', 10) || 465
      const user = $os.getenv('SMTP_USER') || ''
      const pass = $os.getenv('SMTP_PASS') || ''
      if (host && user && pass) {
        const settings = app.settings()
        let changed = false
        if (!settings.smtp || typeof settings.smtp !== 'object') {
          settings.smtp = {}
          changed = true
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
          changed = true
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
          app.save(settings)
        }
      }
    } catch (smtpErr) {
      console.warn('[Email Esclarecimento] Erro ao sincronizar settings.smtp:', smtpErr)
    }

    let meta = {}
    try {
      meta = app.settings().meta || {}
    } catch (_) {}
    const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
    const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'

    for (let i = 0; i < DESTINATARIOS.length; i++) {
      const dest = DESTINATARIOS[i]
      const chave = 'esclarecimento_holerite_recadastramento_20261106_' + dest.email

      // Idempotência: pula se a chave já foi registrada por envio anterior.
      // A gravação do registro de idempotência é feita ANTES do envio, de modo que
      // mesmo um erro de SMTP não provoca reenvio automático em nova execução.
      let jaEnviado = false
      try {
        const existing = app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'email_aprovacao' && dados_json ~ '" + chave + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          jaEnviado = true
          console.log('[Email Esclarecimento] Já enviado anteriormente: ' + chave)
        }
      } catch (_) {}

      if (jaEnviado) continue

      let sendSuccess = false
      let notifId = ''
      let logMsg = ''

      // Grava ANTES o marcador de idempotência (enviado=false), para não reenviar
      // em caso de falha: o registro permanece e a migration vira no-op em replays.
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'email_aprovacao')
        notif.set('titulo', ASSUNTO)
        notif.set('mensagem', 'E-mail de esclarecimento para ' + dest.email + ' (processando).')
        notif.set(
          'detalhe',
          'Envio único de correção: recadastramento aprovado em 06/11 que recebeu indevidamente o aviso do Holerite. Destinatário: ' +
            dest.nome +
            ' <' +
            dest.email +
            '>',
        )
        notif.set('lida', true)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chave,
          origem_entidade: 'migration_0133_esclarecimento',
          target_email: dest.email,
          target_nome: dest.nome,
          assunto: ASSUNTO,
          enviado: false,
          log_servidor: 'Processando envio único (migration 0133).',
          data_envio: new Date().toISOString(),
        })
        app.save(notif)
        notifId = notif.id
      } catch (logErr) {
        console.warn('[Email Esclarecimento Log Save Error]', logErr)
      }

      try {
        const mail = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: dest.email.trim().toLowerCase() }],
          subject: ASSUNTO,
          html: buildHtml(dest.nome),
        })
        app.newMailClient().send(mail)
        sendSuccess = true
        logMsg = 'E-mail de esclarecimento enviado com sucesso para ' + dest.email
        console.log('[Email Esclarecimento Sent]', logMsg)
      } catch (err) {
        sendSuccess = false
        logMsg = 'Falha no envio de e-mail: ' + (err ? err.message || String(err) : '')
        console.warn('[Email Esclarecimento Error]', logMsg)
      }

      if (notifId) {
        try {
          const notif = app.findRecordById('system_notifications', notifId)
          notif.set(
            'mensagem',
            'E-mail de esclarecimento para ' +
              dest.email +
              ' (' +
              (sendSuccess ? 'Enviado' : 'Falha') +
              ').',
          )
          const dados = notif.get('dados_json') || {}
          dados.enviado = sendSuccess
          dados.log_servidor = logMsg
          dados.data_envio = new Date().toISOString()
          notif.set('dados_json', dados)
          app.save(notif)
        } catch (updErr) {
          console.warn('[Email Esclarecimento Log Update Error]', updErr)
        }
      }
    }
  },
  (app) => {
    // down: nada a reverter — o envio de e-mail não é desfeito.
  },
)

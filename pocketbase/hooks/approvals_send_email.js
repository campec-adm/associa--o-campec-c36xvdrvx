/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook centralizado para envio automático de e-mails ao solicitante nas mudanças de estágio:
 * 1. Coleção 'adhesion_requests':
 *    - Triagem concluída (status 'revisada'): "Adesão registrada — em análise"
 *    - 1ª Aprovação (status 'aprovada_1'): "Adesão aprovada — aguarde o boleto de adesão"
 *    - Homologação final (status 'aprovada'): "Adesão confirmada — bem-vindo à associação" (ou atualização homologada)
 *    - Registro inicial de atualização cadastral (modo 'recadastramento' e status 'pendente'): "Atualização registrada — em análise"
 *    - Indeferimento em qualquer etapa (status 'rejeitada'): "Pedido indeferido" + motivo registrado
 *
 * 2. Coleção 'benefit_requests':
 *    - Triagem concluída (triagem_status 'aprovada' e status 'pendente'): "Requerimento recebido — em análise"
 *    - 1ª Aprovação (aprovacao1_status 'aprovada' e status 'pendente'): "Benefício deferido — aguarde o pagamento"
 *    - Homologação / 2ª Aprovação (status 'aprovada'): "Benefício concedido"
 *    - Indeferimento em qualquer etapa (status 'rejeitada'): "Pedido indeferido" + motivo registrado
 *
 * REGRAS CRÍTICAS:
 * - Fallback gracioso: se o solicitante não tem e-mail no formulário, não gera erro nem interrompe o fluxo.
 * - Se o SMTP falhar, registra no histórico / system_notifications sem bloquear a aprovação.
 * - Idempotência estrita: cada envio grava uma chave única em system_notifications (com dados_json.chave_idempotencia)
 *   impedindo envios duplicados se a mesma etapa for reprocessada.
 * - NOTA JSVM POCKETBASE: Callbacks rodam em VMs isoladas. TODAS as funções helpers são inline
 *   dentro do escopo de cada callback para evitar ReferenceError.
 */

// -----------------------------------------------------------------------------
// 1. ADHESION_REQUESTS: Hook onRecordAfterCreateSuccess
// Dispara e-mail de "Atualização registrada — em análise" quando o pedido é criado
// no modo 'recadastramento' (origem formulário balcão ou Portal do Associado).
// -----------------------------------------------------------------------------
onRecordAfterCreateSuccess((e) => {
  try {
    const current = e.record
    const modo = current.getString('modo')
    const email = current.getString('email')
    const nome = current.getString('nome') || 'Associado(a)'
    const cpf = current.getString('cpf') || ''
    const reqId = current.id

    function formatCpf(val) {
      if (!val) return ''
      const c = String(val).replace(/\D/g, '')
      if (c.length !== 11) return val
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function sendMail(destEmail, destNome, subject, htmlBody, chaveIdemp, estagioNome) {
      if (!destEmail || typeof destEmail !== 'string' || destEmail.indexOf('@') <= 0) {
        console.log('[Email Create] Sem e-mail para ' + reqId + '. Ignorado.')
        return
      }

      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'email_aprovacao' && dados_json ~ '" + chaveIdemp + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Email Create] Já enviado anteriormente: ' + chaveIdemp)
          return
        }
      } catch (_) {}

      try {
        const smtpHelper = require(`${__hooks}/smtp_service.js`)
        if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
          smtpHelper.ensureSmtpSettings()
        }
      } catch (_) {}

      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'

      let sendSuccess = false
      let logMsg = ''

      try {
        const mail = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: destEmail.trim().toLowerCase() }],
          subject: subject,
          html: htmlBody,
        })
        $app.newMailClient().send(mail)
        sendSuccess = true
        logMsg = 'E-mail enviado com sucesso para ' + destEmail
        console.log('[Email Create Sent]', logMsg, 'Chave:', chaveIdemp)
      } catch (err) {
        sendSuccess = false
        logMsg = 'Falha no envio de e-mail: ' + (err ? err.message || String(err) : '')
        console.warn('[Email Create Error]', logMsg)
      }

      try {
        const sysCol = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'email_aprovacao')
        notif.set('titulo', subject)
        notif.set(
          'mensagem',
          'E-mail para ' + destEmail + ' (' + (sendSuccess ? 'Enviado' : 'Falha') + ').',
        )
        notif.set(
          'detalhe',
          'Destinatário: ' +
            destNome +
            ' <' +
            destEmail +
            '>' +
            (cpf ? ' | CPF: ' + formatCpf(cpf) : '') +
            ' | Estágio: ' +
            estagioNome,
        )
        notif.set('link', '/adesoes?ficha=' + reqId)
        notif.set('lida', true)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chaveIdemp,
          origem_entidade: 'adhesion_requests',
          registro_id: reqId,
          estagio: estagioNome,
          target_email: destEmail,
          target_nome: destNome,
          target_cpf: cpf,
          assunto: subject,
          enviado: sendSuccess,
          log_servidor: logMsg,
          data_envio: new Date().toISOString(),
        })
        $app.save(notif)
      } catch (logErr) {
        console.warn('[Email Create Log Save Error]', logErr)
      }
    }

    if (modo === 'recadastramento' && current.getString('status') === 'pendente') {
      const chave = 'adhesion_' + reqId + '_atualizacao_registrada'
      const assunto = 'Atualização registrada — em análise'
      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Atualização Cadastral Registrada</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Sua solicitação está em análise pela equipe da SACCAMPEC</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; margin-bottom: 16px;">Atualização Cadastral &bull; Em Análise</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Informamos que sua solicitação de atualização cadastral foi registrada com sucesso em nosso sistema e encaminhada para conferência documental pela equipe da secretaria da SACCAMPEC.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo da Solicitação:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>CPF do Titular:</strong> ' +
        formatCpf(cpf) +
        '</p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Data de Registro:</strong> ' +
        new Date().toLocaleDateString('pt-BR') +
        '</p>' +
        '      <p style="margin: 0;"><strong>Próxima etapa:</strong> Revisão dos documentos e dados cadastrais pela equipe de atendimento.</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Se você tiver alguma dúvida sobre esta etapa ou precisar apresentar documentos complementares, favor contatar a secretaria da associação através do e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'atualizacao_registrada')
    }
  } catch (err) {
    console.warn('[Adhesion Create Hook Error]', err)
  }
  e.next()
}, 'adhesion_requests')

// -----------------------------------------------------------------------------
// 2. ADHESION_REQUESTS: Hook onRecordAfterUpdateSuccess
// Monitora transições de status da fila /adesoes:
// - status 'revisada': "Adesão registrada — em análise" (ou atualização revisada)
// - status 'aprovada_1': "Adesão aprovada — aguarde o boleto de adesão"
// - status 'aprovada': "Adesão confirmada — bem-vindo à associação" (ou atualização confirmada)
// - status 'rejeitada': "Pedido indeferido" + motivo registrado
// -----------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const currentStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    if (currentStatus === prevStatus) {
      e.next()
      return
    }

    const modo = current.getString('modo')
    const isAdesao = modo === 'adesao'
    const email = current.getString('email')
    const nome = current.getString('nome') || 'Associado(a)'
    const cpf = current.getString('cpf') || ''
    const reqId = current.id
    const formaDesconto = current.getInt('formadesconto')
    const isHolerite = formaDesconto === 1
    const motivoRejeicao =
      current.getString('motivo_rejeicao') || 'Documentação não aprovada ou dados inconsistentes'

    function formatCpf(val) {
      if (!val) return ''
      const c = String(val).replace(/\D/g, '')
      if (c.length !== 11) return val
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function sendMail(destEmail, destNome, subject, htmlBody, chaveIdemp, estagioNome, copyEmail) {
      if (!destEmail || typeof destEmail !== 'string' || destEmail.indexOf('@') <= 0) {
        console.log('[Email Adhesion Update] Sem e-mail para ' + reqId + '. Ignorado.')
        return
      }

      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'email_aprovacao' && dados_json ~ '" + chaveIdemp + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Email Adhesion Update] Já enviado anteriormente: ' + chaveIdemp)
          return
        }
      } catch (_) {}

      try {
        const smtpHelper = require(`${__hooks}/smtp_service.js`)
        if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
          smtpHelper.ensureSmtpSettings()
        }
      } catch (_) {}

      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'

      let sendSuccess = false
      let logMsg = ''

      try {
        const mail = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: destEmail.trim().toLowerCase() }],
          subject: subject,
          html: htmlBody,
        })
        if (copyEmail && typeof copyEmail === 'string' && copyEmail.indexOf('@') > 0) {
          mail.cc = [{ address: copyEmail.trim().toLowerCase() }]
        }
        $app.newMailClient().send(mail)
        sendSuccess = true
        logMsg =
          'E-mail enviado com sucesso para ' +
          destEmail +
          (copyEmail ? ' (CC: ' + copyEmail + ')' : '')
        console.log('[Email Adhesion Update Sent]', logMsg, 'Chave:', chaveIdemp)
      } catch (err) {
        sendSuccess = false
        logMsg = 'Falha no envio de e-mail: ' + (err ? err.message || String(err) : '')
        console.warn('[Email Adhesion Update Error]', logMsg)
      }

      try {
        const sysCol = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'email_aprovacao')
        notif.set('titulo', subject)
        notif.set(
          'mensagem',
          'E-mail para ' + destEmail + ' (' + (sendSuccess ? 'Enviado' : 'Falha') + ').',
        )
        notif.set(
          'detalhe',
          'Destinatário: ' +
            destNome +
            ' <' +
            destEmail +
            '>' +
            (copyEmail ? ' (CC: ' + copyEmail + ')' : '') +
            (cpf ? ' | CPF: ' + formatCpf(cpf) : '') +
            ' | Estágio: ' +
            estagioNome,
        )
        notif.set('link', '/adesoes?ficha=' + reqId)
        notif.set('lida', true)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chaveIdemp,
          origem_entidade: 'adhesion_requests',
          registro_id: reqId,
          estagio: estagioNome,
          target_email: destEmail,
          target_nome: destNome,
          target_cpf: cpf,
          copy_email: copyEmail || null,
          forma_desconto: formaDesconto,
          assunto: subject,
          enviado: sendSuccess,
          log_servidor: logMsg,
          data_envio: new Date().toISOString(),
        })
        $app.save(notif)
      } catch (logErr) {
        console.warn('[Email Adhesion Update Log Save Error]', logErr)
      }
    }

    // CASO A: Triagem documental concluída (status 'revisada')
    if (currentStatus === 'revisada') {
      const chave = 'adhesion_' + reqId + '_revisada'
      const assunto = isAdesao
        ? 'Adesão registrada — em análise'
        : 'Atualização registrada — em análise'
      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">' +
        (isAdesao ? 'Adesão Registrada — Em Análise' : 'Atualização Registrada — Em Análise') +
        '</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Triagem documental realizada com sucesso</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #faf5ff; color: #6b21a8; border: 1px solid #e9d5ff; margin-bottom: 16px;">' +
        (isAdesao ? 'Adesão &bull; Triagem Concluída' : 'Atualização &bull; Triagem Concluída') +
        '</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        (isAdesao
          ? 'Informamos que a triagem documental da sua proposta de adesão foi concluída com sucesso pela secretaria da SACCAMPEC. Sua ficha segue agora para a primeira aprovação da diretoria.'
          : 'Informamos que a conferência documental da sua atualização cadastral foi concluída com sucesso. O pedido segue para a primeira aprovação da diretoria.') +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>CPF:</strong> ' +
        formatCpf(cpf) +
        '</p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Tipo de Pedido:</strong> ' +
        (isAdesao ? 'Nova Adesão ao Quadro Associativo' : 'Atualização Cadastral') +
        '</p>' +
        (current.getString('revisado_por')
          ? '      <p style="margin: 0 0 6px 0;"><strong>Revisado por:</strong> ' +
            current.getString('revisado_por') +
            '</p>'
          : '') +
        '      <p style="margin: 0;"><strong>Próxima etapa:</strong> 1ª Aprovação técnica pela diretoria/analista.</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Dúvidas ou esclarecimentos: entre em contato com a secretaria pelo e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'revisada')
    }

    // CASO B: 1ª Aprovação (status 'aprovada_1')
    else if (currentStatus === 'aprovada_1') {
      const chave = 'adhesion_' + reqId + '_aprovada_1'
      const assunto = isAdesao
        ? 'Adesão aprovada — aguarde o boleto de adesão'
        : 'Atualização deferida — aguardando homologação final'
      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">' +
        (isAdesao
          ? 'Adesão Aprovada — Aguarde o Boleto de Adesão'
          : 'Atualização Deferida na 1ª Aprovação') +
        '</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Análise cadastral preliminar concluída favoravelmente</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #fffbeb; color: #92400e; border: 1px solid #fde68a; margin-bottom: 16px;">' +
        (isAdesao ? '1ª Aprovação &bull; Adesão Aprovada' : '1ª Aprovação &bull; Deferida') +
        '</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        (isAdesao
          ? 'Temos a satisfação de comunicar que sua proposta de filiação recebeu a <strong>1ª aprovação</strong> pela equipe de analistas da SACCAMPEC. Sua ficha agora aguarda a homologação final da diretoria, momento em que será emitido o boleto de adesão correspondente.'
          : 'Comunicamos que sua atualização cadastral recebeu a <strong>1ª aprovação</strong> técnica da diretoria da SACCAMPEC e aguarda homologação final do administrador para consolidação no cadastro.') +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>CPF:</strong> ' +
        formatCpf(cpf) +
        '</p>' +
        (current.getString('aprovacao1_por')
          ? '      <p style="margin: 0 0 6px 0;"><strong>Aprovador Técnico:</strong> ' +
            current.getString('aprovacao1_por') +
            '</p>'
          : '') +
        '      <p style="margin: 0;"><strong>Orientações:</strong> ' +
        (isAdesao
          ? 'Assim que a homologação final for concluída, você receberá a confirmação definitiva e as instruções para pagamento do boleto de adesão.'
          : 'Aguarde a homologação final para que as novas informações entrem formalmente em vigor.') +
        '</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Em caso de dúvidas, contate nossa secretaria pelo e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'aprovada_1')
    }

    // CASO C: Homologação definitiva (status 'aprovada')
    else if (currentStatus === 'aprovada') {
      const chave = 'adhesion_' + reqId + '_homologada'
      const assunto = isAdesao
        ? 'Adesão confirmada — bem-vindo à associação'
        : 'Atualizações Registradas — Cadastro Atualizado'

      // Se for ADESÃO NOVA com pagamento via HOLERITE (formadesconto = 1),
      // incluir bloco de aviso com 5 passos e enviar cópia para gileno@campec.com.br.
      // Em ATUALIZAÇÃO de cadastro (modo 'recadastramento'), o e-mail segue como Boleto:
      // sem banner e sem cópia — mesmo que a forma de pagamento seja Holerite.
      const isHoleriteAviso = isAdesao && isHolerite
      const copyRecipient = isHoleriteAviso ? 'gileno@campec.com.br' : null

      let holeriteBannerHtml = ''
      if (isHoleriteAviso) {
        holeriteBannerHtml =
          '    <div style="background-color: #fefce8; border: 2px solid #ca8a04; border-radius: 8px; padding: 18px 20px; margin: 0 0 22px 0; color: #713f12;">' +
          '      <div style="display: flex; align-items: center; margin-bottom: 8px;">' +
          '        <span style="font-size: 16px; font-weight: bold; color: #854d0e; text-transform: uppercase; letter-spacing: 0.5px;">Aviso Importante — Desconto em Folha</span>' +
          '      </div>' +
          '      <p style="font-size: 14px; font-weight: bold; color: #854d0e; margin: 0 0 10px 0;">' +
          '        Autorizar o Desconto em folha em 24 hs.' +
          '      </p>' +
          '      <p style="font-size: 13px; font-weight: bold; color: #713f12; margin: 0 0 8px 0;">' +
          '        Passos para Aprovação:' +
          '      </p>' +
          '      <ol style="margin: 0; padding-left: 20px; font-size: 13px; line-height: 1.6; color: #713f12;">' +
          '        <li style="margin-bottom: 4px;">Acesse o aplicativo SOU.SP.GOV.BR com seus dados de acesso padrão.</li>' +
          '        <li style="margin-bottom: 4px;">Vá até o menu Serviços e selecione a opção Consignação.</li>' +
          '        <li style="margin-bottom: 4px;">Clique em Aprovar Consignação e escolha o vínculo da SPPREV.</li>' +
          '        <li style="margin-bottom: 4px;">Verifique as informações do desconto enviado pela associação ou entidade e clique em Autorizo.</li>' +
          '        <li style="margin-bottom: 0;">Realize o redirecionamento para o sistema GOV.BR para concluir a biometria facial e finalizar a segurança do processo.</li>' +
          '      </ol>' +
          '    </div>'
      }

      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">' +
        (isAdesao
          ? 'Adesão Confirmada — Bem-vindo à Associação'
          : 'Atualizações Registradas com Sucesso') +
        '</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">' +
        (isAdesao
          ? 'Filiação oficializada no quadro de associados da SACCAMPEC'
          : 'Novos dados consolidados em seu cadastro oficial') +
        '</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        holeriteBannerHtml +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; margin-bottom: 16px;">' +
        (isAdesao ? 'Adesão Homologada &bull; Bem-vindo!' : 'Cadastro Atualizado com Sucesso') +
        '</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        (isAdesao
          ? 'É com grande alegria que comunicamos a <strong>homologação definitiva da sua filiação</strong> à SACCAMPEC. A partir de agora, você e seus dependentes/beneficiários fazem parte da nossa família associativa e podem usufruir de todos os benefícios estatutários, serviços e convênios disponibilizados.'
          : 'Informamos que a <strong>homologação final da sua atualização cadastral</strong> foi concluída com sucesso. Os dados atualizados já constam no cadastro oficial da associação e sua ficha foi arquivada em sua pasta eletrônica.') +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo Oficial:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Associado Titular:</strong> ' +
        nome +
        ' (CPF: ' +
        formatCpf(cpf) +
        ')</p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Data de Homologação:</strong> ' +
        new Date().toLocaleDateString('pt-BR') +
        '</p>' +
        '      <p style="margin: 0;"><strong>Ficha Oficial:</strong> O documento comprobatório em PDF foi devidamente arquivado na pasta de documentos do associado.</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Para acessar seus comprovantes, agendar atendimentos ou requerer benefícios, consulte o balcão da secretaria ou acesse o Portal do Associado. Conte sempre com a SACCAMPEC!' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'aprovada', copyRecipient)
    }

    // CASO D: Indeferimento em qualquer etapa (status 'rejeitada')
    else if (currentStatus === 'rejeitada') {
      const chave = 'adhesion_' + reqId + '_rejeitada'
      const assunto = 'Pedido indeferido'
      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Pedido Indeferido</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">Informações sobre a decisão da secretaria/diretoria</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #fff1f2; color: #9f1239; border: 1px solid #fecdd3; margin-bottom: 16px;">Pedido Indeferido</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Informamos que sua solicitação de ' +
        (isAdesao ? 'adesão' : 'atualização cadastral') +
        ' não pôde ser aprovada neste momento após análise pela equipe da SACCAMPEC.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>CPF:</strong> ' +
        formatCpf(cpf) +
        '</p>' +
        '      <p style="margin: 0 0 8px 0; color: #991b1b;"><strong>Motivo do Indeferimento:</strong></p>' +
        '      <div style="background: #ffffff; border: 1px solid #fecdd3; border-radius: 6px; padding: 10px; color: #7f1d1d; font-style: italic;">' +
        motivoRejeicao +
        '      </div>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Caso deseje regularizar pendências documentais ou solicitar esclarecimentos sobre o motivo registrado, favor contatar o balcão da associação pelo e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'rejeitada')
    }
  } catch (err) {
    console.warn('[Adhesion Update Hook Error]', err)
  }
  e.next()
}, 'adhesion_requests')

// -----------------------------------------------------------------------------
// 3. BENEFIT_REQUESTS: Hook onRecordAfterUpdateSuccess
// Monitora o fluxo do Requerimento de Benefícios:
// - Triagem aprovada (triagem_status 'aprovada' e status 'pendente'): "Requerimento recebido — em análise"
// - 1ª Aprovação (aprovacao1_status 'aprovada' e status 'pendente'): "Benefício deferido — aguarde o pagamento"
// - Homologação / 2ª Aprovação (status 'aprovada'): "Benefício concedido"
// - Indeferimento em qualquer etapa (status 'rejeitada'): "Pedido indeferido" + motivo registrado
// -----------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  try {
    const current = e.record
    const original = current.original()
    const reqId = current.id
    const tipo = current.getString('tipo')

    let tipoNome = 'Benefício'
    if (tipo === 'funeral_conjuge') tipoNome = 'Auxílio Funeral do Cônjuge'
    else if (tipo === 'natalidade') tipoNome = 'Auxílio Natalidade'
    else if (tipo === 'solidariedade') tipoNome = 'Auxílio Solidariedade'
    else if (tipo === 'funeral_titular') tipoNome = 'Auxílio Funeral do Titular'

    const nome = current.getString('member_nome') || 'Associado(a)'
    const cpf = current.getString('member_cpf') || ''
    let email = current.getString('member_email')

    if (!email || email.indexOf('@') <= 0) {
      try {
        const memberId = current.getString('member')
        if (memberId) {
          const mRec = $app.findFirstRecordByData('members', 'id', memberId)
          if (mRec) email = mRec.getString('email')
        } else if (cpf) {
          const cleanCpf = cpf.replace(/\D/g, '')
          const mRec = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
          if (mRec) email = mRec.getString('email')
        }
      } catch (_) {}
    }

    const currentStatus = current.getString('status')
    const prevStatus = original ? original.getString('status') : ''

    const currentTriagem = current.getString('triagem_status')
    const prevTriagem = original ? original.getString('triagem_status') : ''

    const currentAprov1 = current.getString('aprovacao1_status')
    const prevAprov1 = original ? original.getString('aprovacao1_status') : ''

    const motivoDecisao =
      current.getString('motivo_decisao') ||
      current.getString('aprovacao1_observacao') ||
      current.getString('aprovacao2_observacao') ||
      current.getString('triagem_pendencias') ||
      'Critérios estatutários não atendidos'

    function formatCpf(val) {
      if (!val) return ''
      const c = String(val).replace(/\D/g, '')
      if (c.length !== 11) return val
      return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    }

    function formatCurrency(val) {
      const num = Number(val) || 0
      return 'R$ ' + num.toFixed(2).replace('.', ',')
    }

    function sendMail(destEmail, destNome, subject, htmlBody, chaveIdemp, estagioNome) {
      if (!destEmail || typeof destEmail !== 'string' || destEmail.indexOf('@') <= 0) {
        console.log('[Email Benefit Update] Sem e-mail para ' + reqId + '. Ignorado.')
        return
      }

      try {
        const existing = $app.findRecordsByFilter(
          'system_notifications',
          "tipo = 'email_aprovacao' && dados_json ~ '" + chaveIdemp + "'",
          '-created',
          1,
          0,
        )
        if (existing && existing.length > 0) {
          console.log('[Email Benefit Update] Já enviado anteriormente: ' + chaveIdemp)
          return
        }
      } catch (_) {}

      try {
        const smtpHelper = require(`${__hooks}/smtp_service.js`)
        if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
          smtpHelper.ensureSmtpSettings()
        }
      } catch (_) {}

      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'SACCAMPEC — Associação Beneficente'

      let sendSuccess = false
      let logMsg = ''

      try {
        const mail = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: destEmail.trim().toLowerCase() }],
          subject: subject,
          html: htmlBody,
        })
        $app.newMailClient().send(mail)
        sendSuccess = true
        logMsg = 'E-mail enviado com sucesso para ' + destEmail
        console.log('[Email Benefit Update Sent]', logMsg, 'Chave:', chaveIdemp)
      } catch (err) {
        sendSuccess = false
        logMsg = 'Falha no envio de e-mail: ' + (err ? err.message || String(err) : '')
        console.warn('[Email Benefit Update Error]', logMsg)
      }

      try {
        const sysCol = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(sysCol)
        notif.set('tipo', 'email_aprovacao')
        notif.set('titulo', subject)
        notif.set(
          'mensagem',
          'E-mail para ' + destEmail + ' (' + (sendSuccess ? 'Enviado' : 'Falha') + ').',
        )
        notif.set(
          'detalhe',
          'Destinatário: ' +
            destNome +
            ' <' +
            destEmail +
            '>' +
            (cpf ? ' | CPF: ' + formatCpf(cpf) : '') +
            ' | Estágio: ' +
            estagioNome,
        )
        notif.set('link', '/beneficios?req=' + reqId)
        notif.set('lida', true)
        notif.set('destinatario_perfil', 'admin')
        notif.set('dados_json', {
          chave_idempotencia: chaveIdemp,
          origem_entidade: 'benefit_requests',
          registro_id: reqId,
          estagio: estagioNome,
          target_email: destEmail,
          target_nome: destNome,
          target_cpf: cpf,
          assunto: subject,
          enviado: sendSuccess,
          log_servidor: logMsg,
          data_envio: new Date().toISOString(),
        })
        $app.save(notif)
      } catch (logErr) {
        console.warn('[Email Benefit Update Log Save Error]', logErr)
      }
    }

    // CASO 1: Indeferimento em qualquer etapa (status 'rejeitada')
    if (currentStatus === 'rejeitada' && prevStatus !== 'rejeitada') {
      const chave = 'benefit_' + reqId + '_rejeitada'
      const assunto = 'Pedido indeferido'
      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Pedido Indeferido</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">' +
        tipoNome +
        ' — Informações sobre a decisão</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #fff1f2; color: #9f1239; border: 1px solid #fecdd3; margin-bottom: 16px;">Requerimento Indeferido</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Informamos que o seu requerimento de <strong>' +
        tipoNome +
        '</strong> foi analisado pela diretoria da SACCAMPEC e, com base nas normas estatutárias vigentes, foi indeferido.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Benefício Solicitado:</strong> ' +
        tipoNome +
        '</p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>CPF do Associado:</strong> ' +
        formatCpf(cpf) +
        '</p>' +
        '      <p style="margin: 0 0 8px 0; color: #991b1b;"><strong>Motivo do Indeferimento:</strong></p>' +
        '      <div style="background: #ffffff; border: 1px solid #fecdd3; border-radius: 6px; padding: 10px; color: #7f1d1d; font-style: italic;">' +
        motivoDecisao +
        '      </div>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Para esclarecimentos adicionais sobre as regras estatutárias ou recurso, favor contatar o balcão de atendimento pelo e-mail oficial <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'rejeitada')
      e.next()
      return
    }

    // CASO 2: Homologação / 2ª Aprovação concluída (status 'aprovada')
    if (currentStatus === 'aprovada' && prevStatus !== 'aprovada') {
      const chave = 'benefit_' + reqId + '_concedido'
      const assunto = 'Benefício concedido'
      const valorFinal =
        Number(current.getFloat('valor_aprovado')) ||
        Number(current.getFloat('valor_solicitado')) ||
        0

      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Benefício Concedido</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">' +
        tipoNome +
        ' — Homologação da Diretoria Concluída</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; margin-bottom: 16px;">Benefício Homologado &bull; Concedido</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Temos a satisfação de informar que o seu requerimento de <strong>' +
        tipoNome +
        '</strong> foi <strong>homologado e concedido</strong> pela Diretoria da SACCAMPEC. A ordem de pagamento foi formalmente encaminhada à Tesouraria.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Benefício Concedido:</strong> ' +
        tipoNome +
        '</p>' +
        (valorFinal > 0
          ? '      <p style="margin: 0 0 6px 0;"><strong>Valor Concedido:</strong> <span style="font-size: 15px; color: #047857; font-weight: bold;">' +
            formatCurrency(valorFinal) +
            '</span></p>'
          : '') +
        '      <p style="margin: 0 0 6px 0;"><strong>Status Atual:</strong> Ordem de pagamento na Tesouraria (liberação bancária via PIX / Conta cadastrada)</p>' +
        '      <p style="margin: 0;"><strong>Arquivamento:</strong> A documentação probatória foi devidamente arquivada na pasta digital do associado.</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      A SACCAMPEC reafirma seu compromisso de apoio e assistência aos associados e seus familiares. O crédito será efetuado conforme os dados bancários ou chave PIX informados no requerimento.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'concedido')
      e.next()
      return
    }

    // CASO 3: 1ª Aprovação (aprovacao1_status transitou para 'aprovada' e status 'pendente')
    if (currentAprov1 === 'aprovada' && prevAprov1 !== 'aprovada' && currentStatus === 'pendente') {
      const chave = 'benefit_' + reqId + '_aprovada_1'
      const assunto = 'Benefício deferido — aguarde o pagamento'
      const valorAprovado = Number(current.getFloat('valor_aprovado')) || 0

      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Benefício Deferido — Aguarde o Pagamento</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">' +
        tipoNome +
        ' — 1ª Aprovação da Diretoria Concluída</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #fffbeb; color: #92400e; border: 1px solid #fde68a; margin-bottom: 16px;">1ª Aprovação &bull; Benefício Deferido</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Comunicamos que o seu requerimento de <strong>' +
        tipoNome +
        '</strong> foi <strong>deferido na 1ª aprovação</strong> pela Diretoria da SACCAMPEC com fixação do valor correspondente. O processo segue agora para homologação final e liberação de pagamento.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Benefício:</strong> ' +
        tipoNome +
        '</p>' +
        (valorAprovado > 0
          ? '      <p style="margin: 0 0 6px 0;"><strong>Valor Deferido:</strong> <strong style="color: #b45309;">' +
            formatCurrency(valorAprovado) +
            '</strong></p>'
          : '') +
        (current.getString('aprovacao1_diretor_nome')
          ? '      <p style="margin: 0 0 6px 0;"><strong>Diretor Aprovador:</strong> ' +
            current.getString('aprovacao1_diretor_nome') +
            '</p>'
          : '') +
        '      <p style="margin: 0;"><strong>Próxima etapa:</strong> 2ª Aprovação / Homologação final pela Diretoria para encaminhamento do crédito.</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Dúvidas: contate nossa equipe pelo e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'deferido_aguarde_pagamento')
      e.next()
      return
    }

    // CASO 4: Triagem documental aprovada (triagem_status transitou para 'aprovada' e status 'pendente')
    if (
      currentTriagem === 'aprovada' &&
      prevTriagem !== 'aprovada' &&
      currentStatus === 'pendente'
    ) {
      const chave = 'benefit_' + reqId + '_triagem_concluida'
      const assunto = 'Requerimento recebido — em análise'

      const html =
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">' +
        '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 24px 20px; text-align: center;">' +
        '    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #5eead4; margin-bottom: 4px; font-weight: bold;">SACCAMPEC &bull; ASSOCIAÇÃO BENEFICENTE</div>' +
        '    <h2 style="margin: 0; font-size: 20px; font-weight: bold; color: #ffffff;">Requerimento Recebido — Em Análise</h2>' +
        '    <p style="margin: 6px 0 0; font-size: 13px; color: #ccfbf1;">' +
        tipoNome +
        ' — Documentos Conferidos com Sucesso</p>' +
        '  </div>' +
        '  <div style="padding: 26px 24px;">' +
        '    <div style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11.5px; font-weight: bold; background-color: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; margin-bottom: 16px;">Triagem Concluída &bull; Em Análise</div>' +
        '    <p style="font-size: 14px; margin-top: 0; color: #0f172a;">Prezado(a) <strong>' +
        nome +
        '</strong>,</p>' +
        '    <p style="font-size: 13.5px; color: #334155; line-height: 1.65; margin: 12px 0;">' +
        '      Informamos que a conferência dos documentos e dos prazos regulamentares do seu requerimento de <strong>' +
        tipoNome +
        '</strong> foi concluída pela secretaria. Sua solicitação encontra-se regular e foi enviada para deliberação da Diretoria.' +
        '    </p>' +
        '    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">' +
        '      <p style="margin: 0 0 6px 0;"><strong>Protocolo:</strong> <code>' +
        reqId +
        '</code></p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Benefício:</strong> ' +
        tipoNome +
        '</p>' +
        '      <p style="margin: 0 0 6px 0;"><strong>Associado Titular:</strong> ' +
        nome +
        ' (CPF: ' +
        formatCpf(cpf) +
        ')</p>' +
        (current.getString('triagem_realizada_por')
          ? '      <p style="margin: 0 0 6px 0;"><strong>Triagem realizada por:</strong> ' +
            current.getString('triagem_realizada_por') +
            '</p>'
          : '') +
        '      <p style="margin: 0;"><strong>Próxima etapa:</strong> Análise de deferimento e fixação do valor pela Diretoria (1ª Aprovação).</p>' +
        '    </div>' +
        '    <p style="font-size: 12.5px; color: #64748b; margin-top: 20px; line-height: 1.5;">' +
        '      Dúvidas: contate nossa equipe pelo e-mail <strong>saccampec@gmail.com</strong>.' +
        '    </p>' +
        '  </div>' +
        '  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">' +
        '    <strong>SACCAMPEC — Associação Beneficente dos Policiais Militares</strong><br>' +
        '    E-mail oficial: saccampec@gmail.com &bull; Horário de atendimento: Segunda a Sexta, das 8h30 às 17h' +
        '  </div>' +
        '</div>'

      sendMail(email, nome, assunto, html, chave, 'triagem_concluida')
      e.next()
      return
    }
  } catch (err) {
    console.warn('[Benefit Update Hook Error]', err)
  }
  e.next()
}, 'benefit_requests')

routerAdd(
  'POST',
  '/backend/v1/agenda/send-confirmation',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { success: false, error: 'Acesso não autorizado.' })
    }

    const reqInfo = e.requestInfo()
    const body = (reqInfo && reqInfo.body) || {}
    const appointmentId = String(body.appointmentId || '').trim()

    if (!appointmentId) {
      return e.json(400, { success: false, error: 'appointmentId é obrigatório.' })
    }

    let appointment = null
    try {
      appointment = $app.findFirstRecordByData('appointments', 'id', appointmentId)
    } catch (err) {
      return e.json(404, { success: false, error: 'Agendamento não encontrado.' })
    }

    // Carregar serviço / profissional
    let serviceRecord = null
    const serviceId = appointment.getString('service')
    if (serviceId) {
      try {
        serviceRecord = $app.findFirstRecordByData('services', 'id', serviceId)
      } catch (_) {}
    }

    // Carregar membro se associado
    let memberRecord = null
    const memberId = appointment.getString('member')
    const cpfCliente = appointment.getString('cpf_cliente')
    if (memberId) {
      try {
        memberRecord = $app.findFirstRecordByData('members', 'id', memberId)
      } catch (_) {}
    }
    // Fallback por CPF caso o ID não tenha retornado ou não esteja vinculado
    if (!memberRecord && cpfCliente) {
      try {
        const cleanCpf = cpfCliente.replace(/\D/g, '')
        memberRecord = $app.findFirstRecordByData('members', 'cpf', cleanCpf)
      } catch (_) {}
    }

    // Se ainda não tiver e-mail ou telefone e for não-sócio, tentar buscar na non_members
    let nonMemberRecord = null
    if (cpfCliente) {
      try {
        const cleanCpf = cpfCliente.replace(/\D/g, '')
        nonMemberRecord = $app.findFirstRecordByData('non_members', 'cpf', cleanCpf)
      } catch (_) {}
    }

    const nomeAgendado =
      appointment.getString('nome_cliente') ||
      (memberRecord ? memberRecord.getString('nome') : '') ||
      (nonMemberRecord ? nonMemberRecord.getString('nome') : '') ||
      'Interessado'
    const emailAgendado =
      appointment.getString('email_cliente') ||
      (memberRecord ? memberRecord.getString('email') : '') ||
      (nonMemberRecord ? nonMemberRecord.getString('email') : '') ||
      ''
    const telefoneAgendado =
      appointment.getString('telefone_cliente') ||
      (memberRecord ? memberRecord.getString('telefone') : '') ||
      (nonMemberRecord ? nonMemberRecord.getString('telefone') : '') ||
      ''

    // Se o agendamento não tinha salvo email_cliente ou telefone_cliente e agora encontramos, atualizar o registro
    if (
      (!appointment.getString('email_cliente') && emailAgendado) ||
      (!appointment.getString('telefone_cliente') && telefoneAgendado)
    ) {
      try {
        if (!appointment.getString('email_cliente') && emailAgendado) {
          appointment.set('email_cliente', emailAgendado)
        }
        if (!appointment.getString('telefone_cliente') && telefoneAgendado) {
          appointment.set('telefone_cliente', telefoneAgendado)
        }
        $app.save(appointment)
      } catch (_) {}
    }
    const profissionalNome = serviceRecord ? serviceRecord.getString('prestador') : 'Profissional'
    const servicoTipo = serviceRecord ? serviceRecord.getString('tipo') : 'Atendimento'
    const emailProfissional = serviceRecord ? serviceRecord.getString('email') : ''

    const dataHoraIso = appointment.getString('data_hora') // ex: 2026-10-05 09:00:00.000Z ou 2026-10-05T09:00:00.000Z
    const d = new Date(dataHoraIso)

    // Formatar data e hora legível (horário agendado no fuso America/Sao_Paulo)
    const pad = (n) => (n < 10 ? '0' + n : String(n))
    const ano = d.getUTCFullYear()
    const mes = pad(d.getUTCMonth() + 1)
    const dia = pad(d.getUTCDate())
    const hora = pad(d.getUTCHours())
    const min = pad(d.getUTCMinutes())
    const dataFormatada = dia + '/' + mes + '/' + ano
    const horaFormatada = hora + ':' + min

    // Calcular data final (1 hora de duração por padrão)
    const dEnd = new Date(d.getTime() + 60 * 60 * 1000)
    const anoEnd = dEnd.getUTCFullYear()
    const mesEnd = pad(dEnd.getUTCMonth() + 1)
    const diaEnd = pad(dEnd.getUTCDate())
    const horaEnd = pad(dEnd.getUTCHours())
    const minEnd = pad(dEnd.getUTCMinutes())

    // Formato com TZID para o fuso America/Sao_Paulo (sem 'Z' no final para indicar horário local do TZID)
    const dtStartLocal = String(ano) + mes + dia + 'T' + hora + min + '00'
    const dtEndLocal = String(anoEnd) + mesEnd + diaEnd + 'T' + horaEnd + minEnd + '00'
    const nowUtc = new Date()
    const dtStamp =
      String(nowUtc.getUTCFullYear()) +
      pad(nowUtc.getUTCMonth() + 1) +
      pad(nowUtc.getUTCDate()) +
      'T' +
      pad(nowUtc.getUTCHours()) +
      pad(nowUtc.getUTCMinutes()) +
      '00Z'

    const uid = 'agenda-' + appointment.id + '@saccampec.org.br'
    const summary = 'Atendimento ' + servicoTipo.toUpperCase() + ' - ' + profissionalNome
    const description =
      'Agendamento confirmado na CAMPEC.\\nProfissional: ' +
      profissionalNome +
      '\\nInteressado: ' +
      nomeAgendado +
      '\\nData: ' +
      dataFormatada +
      ' às ' +
      horaFormatada +
      'h.'
    const location = 'Sede da CAMPEC - Associação Beneficente'

    // Limpar campos para evitar caracteres que quebrem RFC 5545
    const safeSummary = summary.replace(/[\r\n]+/g, ' ')
    const safeLocation = location.replace(/[\r\n]+/g, ' ')
    const safeAttendeeEmail = emailAgendado.replace(/[\r\n]+/g, '').trim()
    const safeAttendeeName = nomeAgendado.replace(/[";\r\n]+/g, ' ').trim()

    // Conteúdo .ics padrão RFC 5545 com bloco VTIMEZONE America/Sao_Paulo canônico
    // Garante que Google Agenda, Outlook e Apple Calendar atribuam exatamente o horário local correto
    const icsContent = [
      'BEGIN:VCALENDAR',
      'PRODID:-//CAMPEC//Agenda de Servicos//PT-BR',
      'VERSION:2.0',
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VTIMEZONE',
      'TZID:America/Sao_Paulo',
      'TZURL:http://tzurl.org/zoneinfo-outlook/America/Sao_Paulo',
      'X-LIC-LOCATION:America/Sao_Paulo',
      'BEGIN:STANDARD',
      'TZOFFSETFROM:-0300',
      'TZOFFSETTO:-0300',
      'TZNAME:BRT',
      'DTSTART:19700101T000000',
      'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'UID:' + uid,
      'DTSTAMP:' + dtStamp,
      'DTSTART;TZID=America/Sao_Paulo:' + dtStartLocal,
      'DTEND;TZID=America/Sao_Paulo:' + dtEndLocal,
      'SUMMARY:' + safeSummary,
      'DESCRIPTION:' + description,
      'LOCATION:' + safeLocation,
      'ORGANIZER;CN=CAMPEC:mailto:saccampec@gmail.com',
      'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=' +
        safeAttendeeName +
        ':mailto:' +
        safeAttendeeEmail,
      'STATUS:CONFIRMED',
      'SEQUENCE:0',
      'TRANSP:OPAQUE',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')

    // Destinatário principal é o PROFISSIONAL do serviço.
    // Cópia (CC) ao agendado caso tenha e-mail informado (não sócios podem não ter e-mail).
    // Se o profissional não tiver e-mail cadastrado mas o agendado tiver, fallback enviando ao agendado.
    const hasEmailProfissional = Boolean(emailProfissional && emailProfissional.indexOf('@') > 0)
    const hasEmailAgendado = Boolean(emailAgendado && emailAgendado.indexOf('@') > 0)

    let primaryRecipient = ''
    let copyRecipient = ''

    if (hasEmailProfissional) {
      primaryRecipient = emailProfissional.trim()
      if (hasEmailAgendado && emailAgendado.trim() !== primaryRecipient) {
        copyRecipient = emailAgendado.trim()
      }
    } else if (hasEmailAgendado) {
      primaryRecipient = emailAgendado.trim()
    }

    if (!primaryRecipient) {
      const msgSemEmail =
        'Agendamento registrado, mas nenhum e-mail disponível (profissional e agendado sem e-mail cadastrado).'
      console.warn('[Agenda Send]', msgSemEmail)
      try {
        appointment.set('email_enviado', false)
        appointment.set('email_log', msgSemEmail)
        $app.save(appointment)
      } catch (_) {}

      return e.json(200, {
        success: false,
        warning: msgSemEmail,
        icsContent: icsContent,
        filename: 'convite-agendamento.ics',
      })
    }

    // Montar corpo HTML da notificação com os dados completos do agendamento
    const htmlBody =
      '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">' +
      '  <div style="background-color: #0F3A4D; color: #ffffff; padding: 20px; text-align: center;">' +
      '    <h2 style="margin: 0; font-size: 20px;">CAMPEC - Confirmação de Agendamento</h2>' +
      '    <p style="margin: 5px 0 0; font-size: 13px; color: #a7f3d0;">Associação Beneficente dos Policiais Militares</p>' +
      '  </div>' +
      '  <div style="padding: 24px;">' +
      '    <p>Olá, <strong>' +
      (hasEmailProfissional ? profissionalNome : nomeAgendado) +
      '</strong>!</p>' +
      '    <p>Novo horário de atendimento registrado na CAMPEC. Seguem os detalhes:</p>' +
      '    <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 16px; margin: 20px 0;">' +
      '      <p style="margin: 0 0 8px;"><strong>Serviço:</strong> ' +
      servicoTipo.toUpperCase() +
      '</p>' +
      '      <p style="margin: 0 0 8px;"><strong>Profissional:</strong> ' +
      profissionalNome +
      '</p>' +
      '      <p style="margin: 0 0 8px;"><strong>Agendado / Interessado:</strong> ' +
      nomeAgendado +
      (telefoneAgendado ? ' (Tel: ' + telefoneAgendado + ')' : '') +
      '</p>' +
      (emailAgendado
        ? '      <p style="margin: 0 0 8px;"><strong>E-mail do Agendado:</strong> ' +
          emailAgendado +
          '</p>'
        : '') +
      '      <p style="margin: 0 0 8px;"><strong>Data:</strong> ' +
      dataFormatada +
      '</p>' +
      '      <p style="margin: 0 0 8px;"><strong>Horário:</strong> ' +
      horaFormatada +
      'h</p>' +
      '      <p style="margin: 0;"><strong>Local:</strong> ' +
      location +
      '</p>' +
      '    </div>' +
      '    <p style="font-size: 13px; color: #4b5563;">' +
      '      Um convite de calendário está anexado nesta mensagem (.ics formato canônico RFC 5545). Você pode adicioná-lo diretamente à sua agenda (Google Agenda, Outlook ou Apple Calendar) abrindo o arquivo anexo.' +
      '    </p>' +
      '    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280; text-align: center;">' +
      '      Dúvidas ou remarcações: entre em contato pelo e-mail oficial saccampec@gmail.com ou com a secretaria da CAMPEC.' +
      '    </div>' +
      '  </div>' +
      '</div>'

    let sendSuccess = false
    let logMessage = ''
    let attachmentFile = null
    let attachmentReader = null
    let attachStatus = 'pending'

    // Sincronizar configurações do SMTP se presentes em variáveis de ambiente
    try {
      const smtpHelper = require(`${__hooks}/smtp_service.js`)
      if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
        smtpHelper.ensureSmtpSettings()
      }
    } catch (_) {}

    try {
      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'CAMPEC - Associação'
      const attachmentFileName = 'convite-agendamento.ics'

      console.log(
        '[Agenda Send] Destinatário principal (profissional):',
        primaryRecipient,
        copyRecipient ? '(CC agendado: ' + copyRecipient + ')' : '(sem CC de agendado)',
        'icsContent length:',
        icsContent.length,
      )

      const mailMessage = new MailerMessage({
        from: {
          address: senderAddress,
          name: senderName,
        },
        to: [{ address: primaryRecipient }],
        subject:
          'Confirmação de Agendamento: ' + servicoTipo.toUpperCase() + ' - ' + profissionalNome,
        html: htmlBody,
        attachments: {},
      })

      // Adicionar cópia (CC) para o agendado quando tiver e-mail informado
      if (copyRecipient) {
        mailMessage.cc = [{ address: copyRecipient }]
      }

      // Adicionar anexo .ics de calendário
      try {
        console.log(
          '[Agenda Attach] Tentando $filesystem.fileFromBytes com nome:',
          attachmentFileName,
        )
        attachmentFile = $filesystem.fileFromBytes(icsContent, attachmentFileName)
        const isFileValid = Boolean(attachmentFile)
        const fileNameVal = isFileValid ? attachmentFile.name : 'null'
        const fileSizeVal = isFileValid ? attachmentFile.size : 0
        const hasReaderField = Boolean(isFileValid && attachmentFile.reader)
        const hasOpenMethod = Boolean(
          hasReaderField && typeof attachmentFile.reader.open === 'function',
        )

        console.log(
          '[Agenda Attach] isFileValid=' +
            isFileValid +
            ' name=' +
            fileNameVal +
            ' size=' +
            fileSizeVal +
            ' hasReaderField=' +
            hasReaderField +
            ' hasOpenMethod=' +
            hasOpenMethod,
        )

        if (hasOpenMethod) {
          attachmentReader = attachmentFile.reader.open()
          const isReaderValid = Boolean(attachmentReader)
          console.log('[Agenda Attach] reader aberto com sucesso:', isReaderValid)
          if (isReaderValid) {
            mailMessage.attachments[attachmentFileName] = attachmentReader
            attachStatus = 'attached_ok'
          } else {
            attachStatus = 'failed_reader_null'
            console.error('[Agenda Attach Error] reader.open() retornou nulo ou falso')
          }
        } else {
          attachStatus = 'failed_no_reader'
          console.error('[Agenda Attach Error] attachmentFile ou reader.open não disponível')
        }
      } catch (attachErr) {
        attachStatus = 'failed_exception: ' + (attachErr.message || String(attachErr))
        console.error('[Agenda Attach Error]', attachStatus)
      }

      console.log(
        '[Agenda Send] Chamando $app.newMailClient().send() para:',
        primaryRecipient,
        'attachments:',
        Object.keys(mailMessage.attachments || {}),
        'attachStatus:',
        attachStatus,
      )

      try {
        $app.newMailClient().send(mailMessage)
        console.log('[Agenda Send] E-mail enviado com sucesso com anexo .ics!')
        sendSuccess = true
      } catch (sendMailErr) {
        console.error('[Agenda Send Error com anexo]', sendMailErr.message || String(sendMailErr))

        // Se falhar com anexo, tentar fallback de envio sem anexo para garantir entrega textual
        if (mailMessage.attachments && Object.keys(mailMessage.attachments).length > 0) {
          console.warn(
            '[Agenda Send Fallback] Tentando reenvio sem anexo para garantir entrega textual...',
          )
          // Fechar reader anterior se aberto
          if (attachmentReader && typeof attachmentReader.close === 'function') {
            try {
              attachmentReader.close()
              attachmentReader = null
            } catch (_) {}
          }
          mailMessage.attachments = {}
          $app.newMailClient().send(mailMessage)
          sendSuccess = true
          attachStatus =
            'fallback_sent_without_attachment: ' + (sendMailErr.message || String(sendMailErr))
          console.warn(
            '[Agenda Send Fallback] E-mail textual enviado com sucesso (sem anexo). Motivo anexo:',
            sendMailErr.message,
          )
        } else {
          throw sendMailErr
        }
      }

      const attachSuffix =
        attachStatus === 'attached_ok'
          ? ' com convite .ics anexado'
          : ' (aviso de anexo: ' + attachStatus + ')'

      if (copyRecipient) {
        logMessage =
          'E-mail' +
          attachSuffix +
          ' enviado para o profissional ' +
          primaryRecipient +
          ' (com cópia para ' +
          copyRecipient +
          ')'
      } else {
        logMessage =
          'E-mail' +
          attachSuffix +
          ' enviado para o profissional ' +
          primaryRecipient +
          ' (agendado sem e-mail cadastrado)'
      }
    } catch (err) {
      sendSuccess = false
      logMessage = 'Erro no envio de e-mail (SMTP/servidor): ' + (err.message || String(err))
      console.error('[Agenda Email Error]', logMessage)
    } finally {
      if (attachmentReader && typeof attachmentReader.close === 'function') {
        try {
          attachmentReader.close()
        } catch (_) {}
      }
    }

    // Atualizar registro com status do envio
    try {
      appointment.set('email_enviado', sendSuccess)
      appointment.set('email_log', logMessage)
      $app.save(appointment)
    } catch (saveErr) {
      console.error('[Agenda Save Error]', saveErr.message || String(saveErr))
    }

    return e.json(200, {
      success: sendSuccess,
      message: logMessage,
      icsContent: icsContent,
      filename: 'convite-agendamento.ics',
      attachStatus: attachStatus,
    })
  },
  $apis.requireAuth(),
)

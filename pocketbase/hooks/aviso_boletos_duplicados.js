/// <reference path="../pb_data/types.d.ts" />

/**
 * =====================================================================
 * 0.0.429 — Aviso por e-mail sobre boletos duplicados (dezembro/2026)
 *
 * POST /backend/v1/mensalidades/email-boletos-duplicados
 *
 * Envia o aviso oficial (texto EXATO aprovado pela diretoria, assinado
 * CAMPEC) para todos os associados cuja mensalidade de dez/2026 é por
 * boleto — o mesmo filtro dos 272 CPFs da reconciliação: payments de
 * mes_referencia ~ '2026-12' com forma_cobranca = 'boleto'.
 *
 * Regras:
 *  - envia só para quem tem e-mail preenchido; os sem e-mail voltam
 *    listados por nome/CPF na resposta (e na trilha);
 *  - envio em lote com pausa entre e-mails (não estourar o SMTP);
 *  - envio ÚNICO por CPF: cada CPF já enviado fica gravado no app_counters
 *    chave 'aviso_boletos_dup_2026-12_<cpf>' (valor 1) — clique repetido
 *    NÃO remete de novo (idempotência);
 *  - resultado na trilha system_notifications (tipo 'aviso_boletos_dup').
 *
 * Padrões: auth igual à Agenda (requireAuth), guarda admin/diretoria
 * inline (JSVM: helper de outro arquivo não é visível no pool de VM) e
 * envio via smtp_service.js / $app.newMailClient().
 * =====================================================================
 */

routerAdd(
  'POST',
  '/backend/v1/mensalidades/email-boletos-duplicados',
  (e) => {
    const TAG = '[Aviso Boletos Dup]'
    try {
      // ---- 0. Guarda: autenticado + admin/diretoria/superuser ----
      const auth = e.auth
      if (!auth) {
        return e.json(401, {
          success: false,
          error: 'Acesso não autorizado. Faça login para continuar.',
        })
      }
      let isSuperuser = false
      if (typeof e.hasSuperuserAuth === 'function') {
        try {
          isSuperuser = !!e.hasSuperuserAuth()
        } catch (_) {
          isSuperuser = false
        }
      }
      const perfil = String(auth.getString('perfil') || '').trim()
      let isDiretoria = false
      if (!isSuperuser && perfil !== 'admin') {
        // Diretoria = membro da diretoria em mandato ativo (mesma regra da
        // tela: isUserDiretoriaOrAdmin usa o CPF do usuário logado).
        const cpfUsuario = String(auth.getString('member_cpf') || '').replace(/\D/g, '')
        if (cpfUsuario) {
          try {
            const recs = $app.findRecordsByFilter(
              'diretoria',
              "cpf ~ '" + cpfUsuario + "' || cpf = '" + cpfUsuario + "'",
              '',
              1,
              0,
            )
            // mandato ativo: sem data_fim
            let ativo = false
            for (let d = 0; d < recs.length; d++) {
              if (!String(recs[d].getString('data_fim') || '').trim()) {
                ativo = true
                break
              }
            }
            isDiretoria = ativo
          } catch (errDir) {
            console.warn(TAG + ' checagem diretoria falhou: ' + errDir)
            isDiretoria = false
          }
        }
      }
      if (!isSuperuser && perfil !== 'admin' && !isDiretoria) {
        return e.json(403, {
          success: false,
          error: 'Permissão negada. Esta operação exige perfil admin ou diretoria.',
        })
      }

      // ---- 1. Destinatários: payments 2026-12 forma boleto ----
      const CHAVE_BASE = 'aviso_boletos_dup_2026-12_'
      const PAUSA_MS = 350

      const pagamentos = $app.findRecordsByFilter(
        'payments',
        "mes_referencia ~ '2026-12' && forma_cobranca = 'boleto'",
        '-created',
        0,
        0,
      )

      // Agrupar por CPF (um envio por associado, mesmo com mais de um boleto)
      const porCpf = {}
      const semMember = []
      for (let i = 0; i < pagamentos.length; i++) {
        const p = pagamentos[i]
        const memberId = String(p.getString('member') || '')
        let nome = ''
        let email = ''
        let cpf = ''
        if (memberId) {
          try {
            const m = $app.findRecordById('members', memberId)
            nome = String(m.getString('nome') || '').trim()
            email = String(m.getString('email') || '').trim()
            cpf = String(m.getString('cpf') || '').trim()
          } catch (_) {}
        }
        if (!cpf) {
          semMember.push({ nome: nome || '(sem nome)', cpf: '' })
          continue
        }
        const cpfLimpo = cpf.replace(/\D/g, '')
        if (!cpfLimpo) {
          semMember.push({ nome: nome || '(sem nome)', cpf: '' })
          continue
        }
        if (!porCpf[cpfLimpo]) {
          porCpf[cpfLimpo] = { nome: nome, email: email }
        } else {
          if (!porCpf[cpfLimpo].nome) porCpf[cpfLimpo].nome = nome
          if (!porCpf[cpfLimpo].email) porCpf[cpfLimpo].email = email
        }
      }

      const cpfs = Object.keys(porCpf)
      // Quem já recebeu (idempotência por CPF)
      const jaEnviados = []
      const pendentes = []
      for (let c = 0; c < cpfs.length; c++) {
        const cpfLimpo = cpfs[c]
        let ja = false
        try {
          const rec = $app.findFirstRecordByFilter(
            'app_counters',
            "chave = '" + CHAVE_BASE + cpfLimpo + "'",
          )
          ja = !!rec && (rec.getInt('valor') || 0) > 0
        } catch (_) {
          ja = false
        }
        if (ja) jaEnviados.push(cpfLimpo)
        else pendentes.push(cpfLimpo)
      }

      const comEmail = []
      const semEmail = []
      for (let p = 0; p < pendentes.length; p++) {
        const cpfLimpo = pendentes[p]
        const info = porCpf[cpfLimpo]
        if (info.email && info.email.indexOf('@') > 0) comEmail.push(cpfLimpo)
        else semEmail.push({ nome: info.nome || '(sem nome)', cpf: cpfLimpo })
      }

      // ---- 2. Confirmação: dry-run quando body.confirmar != true ----
      const reqInfo = e.requestInfo()
      const body = (reqInfo && reqInfo.body) || {}
      const confirmar = body.confirmar === true

      if (!confirmar) {
        console.log(
          TAG +
            ' pré-visualização: total_cpfs=' +
            cpfs.length +
            ' a_enviar=' +
            comEmail.length +
            ' ja_enviados=' +
            jaEnviados.length +
            ' sem_email=' +
            semEmail.length +
            ' sem_member=' +
            semMember.length,
        )
        return e.json(200, {
          success: true,
          modo: 'pre-visualizacao',
          total_boletos: pagamentos.length,
          total_cpfs: cpfs.length,
          a_enviar: comEmail.length,
          ja_enviados: jaEnviados.length,
          sem_email: semEmail,
          sem_member: semMember,
        })
      }

      // ---- 3. Envio em lote com pausa ----
      // Sincronizar configurações do SMTP se presentes (padrão da Agenda:
      // require/ensureSmtpSettings em try/catch NÃO fatal — o require pode
      // lançar "Invalid module" no JSVM e não deve bloquear o envio, que é
      // feito direto via $app.newMailClient().send(MailerMessage)).
      try {
        const smtpHelper = require(`${__hooks}/smtp_service.js`)
        if (smtpHelper && typeof smtpHelper.ensureSmtpSettings === 'function') {
          smtpHelper.ensureSmtpSettings()
        }
      } catch (errSmtpInit) {
        console.warn(TAG + ' smtp_service indisponível (seguindo sem ele): ' + errSmtpInit)
      }

      const meta = $app.settings().meta || {}
      const senderAddress = $os.getenv('SMTP_USER') || meta.senderAddress || 'saccampec@gmail.com'
      const senderName = meta.senderName || 'CAMPEC — Associação Beneficente'

      const ASSUNTO = 'Aviso — boletos duplicados (dezembro)'
      const LINHAS = [
        'Em razão de mudança de sistema, alguns boletos foram enviados duplicados. Peço que, caso recebam dois boletos, desconsiderem um deles ou entrem em contato com a Campec (11) 2221-3535. Pedimos desculpas e estamos trabalhando para solucionar esse inconveniente. Boas Festas!',
      ]
      const htmlBody =
        '<div style="font-family: Arial, sans-serif; font-size: 14px; color: #1f2937; line-height: 1.6;">' +
        '<p style="margin: 0 0 12px;">' +
        LINHAS[0] +
        '</p>' +
        '<p style="margin: 0; font-weight: bold;">Campec</p>' +
        '</div>'

      let enviados = 0
      let falhas = 0
      const falhaDetalhe = []
      const agoraEnviados = []

      const collCounters = $app.findCollectionByNameOrId('app_counters')
      for (let i = 0; i < comEmail.length; i++) {
        const cpfLimpo = comEmail[i]
        const info = porCpf[cpfLimpo]
        let ok = false
        let erro = ''
        try {
          const msg = new MailerMessage({
            from: { address: senderAddress, name: senderName },
            to: [{ address: info.email.trim() }],
            subject: ASSUNTO,
            html: htmlBody,
          })
          $app.newMailClient().send(msg)
          ok = true
        } catch (errSend) {
          erro = String(errSend && errSend.message ? errSend.message : errSend)
          console.error(TAG + ' falha envio ' + cpfLimpo + ': ' + erro)
        }
        if (ok) {
          enviados++
          agoraEnviados.push(cpfLimpo)
          // Flag de envio único por CPF (idempotência)
          try {
            let flagRec = null
            try {
              flagRec = $app.findFirstRecordByFilter(
                'app_counters',
                "chave = '" + CHAVE_BASE + cpfLimpo + "'",
              )
            } catch (_) {
              flagRec = null
            }
            if (flagRec) {
              flagRec.set('valor', 1)
              $app.save(flagRec)
            } else {
              const novo = new Record(collCounters)
              novo.set('chave', CHAVE_BASE + cpfLimpo)
              novo.set('valor', 1)
              $app.save(novo)
            }
          } catch (errFlag) {
            console.error(TAG + ' falha ao gravar flag ' + cpfLimpo + ': ' + errFlag)
          }
        } else {
          falhas++
          falhaDetalhe.push({ cpf: cpfLimpo, nome: info.nome || '', erro: erro })
        }
        if (i < comEmail.length - 1) {
          try {
            if (typeof sleep === 'function') sleep(PAUSA_MS)
          } catch (_) {}
        }
      }

      // ---- 4. Trilha em system_notifications ----
      try {
        const collNotif = $app.findCollectionByNameOrId('system_notifications')
        const notif = new Record(collNotif)
        notif.set('tipo', 'aviso_boletos_dup')
        notif.set('titulo', 'Aviso — boletos duplicados (dezembro)')
        notif.set(
          'mensagem',
          'Disparo de aviso de boletos duplicados: ' +
            enviados +
            ' enviado(s), ' +
            semEmail.length +
            ' sem e-mail, ' +
            falhas +
            ' falha(s).',
        )
        notif.set(
          'dados_json',
          JSON.stringify({
            competencia: '2026-12',
            enviados: enviados,
            sem_email: semEmail,
            falhas: falhaDetalhe,
            ja_enviados_antes: jaEnviados.length,
            total_cpfs: cpfs.length,
          }),
        )
        notif.set('destinatario_perfil', 'admin')
        $app.save(notif)
      } catch (errNotif) {
        console.error(TAG + ' falha ao gravar trilha: ' + errNotif)
      }

      console.log(
        TAG +
          ' disparo concluído: ' +
          enviados +
          ' enviado(s), ' +
          semEmail.length +
          ' sem e-mail, ' +
          falhas +
          ' falha(s), ' +
          jaEnviados.length +
          ' já enviados antes.',
      )

      return e.json(200, {
        success: true,
        modo: 'disparo',
        enviados: enviados,
        sem_email: semEmail,
        falhas: falhaDetalhe,
        ja_enviados_antes: jaEnviados.length,
        total_cpfs: cpfs.length,
      })
    } catch (err) {
      console.error(TAG + ' erro fatal: ' + err)
      return e.json(500, {
        success: false,
        error: String(err && err.message ? err.message : err),
      })
    }
  },
  $apis.requireAuth(),
)

// pocketbase/hooks/aviso_boletos_dup_oneshot_preview.js — 0.0.435 (verificação, auto-remove)
//
// ONESHOT DE VERIFICAÇÃO (só leitura): replica EXATAMENTE a computação da
// pré-visualização da rota POST /backend/v1/mensalidades/email-boletos-duplicados
// (pocketbase/hooks/aviso_boletos_duplicados.js, bloco até confirmar != true):
// mesmo filtro (payments mes_referencia ~ '2026-12' && forma_cobranca = 'boleto'),
// mesmo agrupamento por CPF, mesma checagem de idempotência (app_counters
// 'aviso_boletos_dup_2026-12_<cpf>'), mesma separação com/sem e-mail.
// NÃO envia e-mail, NÃO grava flag, NÃO grava trilha — só console.log e
// cronRemove de si (padrão Raissa). Rodo 1x e some do agendador.

cronAdd('aviso_dup_preview', '*/5 * * * *', () => {
  const TAG = '[Aviso Boletos Dup/preview oneshot]'
  try {
    const CHAVE_BASE = 'aviso_boletos_dup_2026-12_'

    const pagamentos = $app.findRecordsByFilter(
      'payments',
      "mes_referencia ~ '2026-12' && forma_cobranca = 'boleto'",
      '-created',
      0,
      0,
    )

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

    console.log(
      TAG +
        ' RESULTADO: total_boletos=' +
        pagamentos.length +
        ' total_cpfs=' +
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
    if (semEmail.length > 0) {
      console.log(
        TAG +
          ' sem_email lista: ' +
          semEmail
            .map(function (x) {
              return x.nome + ' (' + (x.cpf || 'sem cpf') + ')'
            })
            .join(' | '),
      )
    }
  } catch (err) {
    console.error(TAG + ' erro: ' + err)
  } finally {
    try {
      cronRemove('aviso_dup_preview')
    } catch (_) {}
  }
})

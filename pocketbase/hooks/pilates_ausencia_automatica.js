/// <reference path="../pb_data/types.d.ts" />

// Ausência automática no Controle do Pilates (v0.0.355):
// ao terminar o horário de uma aula (2ª-6ª, HORÁRIO DO BRASIL), cada matrícula
// ativa do slot sem NENHUM registro em pilates_presencas naquele dia (presença
// por acesso OU manual) é gravado como AUSENTE no histórico de frequência
// (pilates_presencas origem='falta_auto'), sem ação manual de ninguém.
//
// CORREÇÃO DE FUSO (v0.0.355): o servidor roda em UTC (3h à frente do Brasil).
// "agora", "hoje" e o dia da semana são derivados do horário do Brasil
// (UTC-3, offset fixo em minutos, sem Intl — o JSVM não tem fuso IANA).
// Antes disto, o primeiro acesso da manhã (~08:00 BRT = 11:00 UTC) via o dia
// como já encerrado e gravava falta_auto de aulas que nem tinham começado.
//
// Outras correções (v0.0.355):
// - removido o campo inexistente 'member_dpf' da gravação (gerava erro/ruído);
// - antes de gravar falta_auto, o aluno é considerado presente se existir
//   QUALQUER registro origem='acesso' ou 'manual' dele naquele dia (qualquer
//   slot) — quem bateu o 🎫 não ganha falta, nem quando o acesso acontece
//   depois de um falta_auto gravado (limpeza abaixo remove a falta indevida);
// - nunca grava falta se a aula AINDA não terminou no horário do Brasil
//   (durante a aula o aluno fica 'Aguardando' na tela /pilates).
//
// Disparo (sem cron novo):
// - onRecordAfterCreateSuccess de access_logs (na primeira entrada de alguém
//   no dia) verifica as aulas de slots anteriores que já terminaram;
// - onRecordAfterUpdateSuccess de pilates_matriculas (qualquer atualização de
//   matrícula, ex. presença marcada manualmente na tela /pilates) idem;
// - idempotente: nunca grava falta duplicada para o mesmo dia/slot/matricula
//   (checa existência de qualquer registro do dia antes de gravar).
//
// Regras:
// - valem presenças por origem 'acesso', 'manual' e 'falta_manual' — falta
//   manual do atendente NÃO é sobrescrita;
// - faltas só contam a partir do created da matrícula (igual contagem mensal);
// - nunca grava falta com data futura ou fora de 2ª-6ª.
//
// NOTA CRÍTICA DO JSVM: callbacks rodam em VM pool separada — TODAS as funções
// e variáveis auxiliares vivem DENTRO do callback, sem declarações de topo.

onRecordAfterCreateSuccess((e) => {
  const app = $app
  e.next()

  // ---- helpers inline (sem referências de topo) ----

  // Offset fixo do Brasil (UTC-3) em minutos.
  var FUSO_BRT_MIN = -180

  // "Agora" no horário do Brasil, a partir do relógio UTC do servidor.
  function agoraBRT() {
    return new Date(Date.now() + FUSO_BRT_MIN * 60000)
  }

  // AAAA-MM-DD de um Date deslocado (usar SEMPRE com agoraBRT()).
  function dataISO(d) {
    return (
      d.getUTCFullYear() +
      '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getUTCDate()).padStart(2, '0')
    )
  }

  // Dia da semana (0=dom..6=sab) de um Date deslocado.
  function dowISO(d) {
    return d.getUTCDay()
  }

  function minutosDe(hhmm) {
    const m = String(hhmm || '').match(/(\d{2}):(\d{2})/)
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1
  }

  // Faixas horárias 2ª-6ª (id, início, fim) — espelham PILATES_SLOTS.
  const FAIXAS = [
    ['0740', '07:40', '08:30'],
    ['0840', '08:40', '09:30'],
    ['0940', '09:40', '10:30'],
    ['1040', '10:40', '11:30'],
    ['1140', '11:40', '12:30'],
    ['1240', '12:40', '13:30'],
    ['1340', '13:40', '14:30'],
    ['1440', '14:40', '15:30'],
    ['1540', '15:40', '16:30'],
  ]

  // ---- lógica principal (compartilhada pelos dois callbacks) ----
  function processar() {
    try {
      const agora = agoraBRT()
      const hoje = dataISO(agora)
      const dow = dowISO(agora)
      if (dow < 1 || dow > 5) return

      // Minutos desde a meia-noite NO HORÁRIO DO BRASIL.
      const agoraMin = agora.getUTCHours() * 60 + agora.getUTCMinutes()

      // Slots que JÁ TERMINARAM hoje (no horário do Brasil). Durante a aula
      // (antes do fim) o aluno permanece 'Aguardando' na tela — não é ausente.
      const slotsEncerrados = []
      for (let i = 0; i < FAIXAS.length; i++) {
        if (minutosDe(FAIXAS[i][2]) < agoraMin) slotsEncerrados.push(FAIXAS[i][0])
      }
      if (slotsEncerrados.length === 0) return

      // Matrículas ativas dos slots encerrados.
      const colMat = app.findCollectionByNameOrId('pilates_matriculas')
      const filtroSlots = slotsEncerrados.map(function (s) {
        return "slot = '" + s + "'"
      })
      const mats = app.findRecordsByFilter(
        colMat,
        "status = 'ativo' && dia_semana = {:dow} && (" + filtroSlots.join(' || ') + ')',
        '',
        0,
        0,
        { dow: dow },
      )
      if (mats.length === 0) return

      // Todas as presenças/faltas registradas hoje (qualquer slot/origem).
      let presencasHoje = []
      try {
        const colPres = app.findCollectionByNameOrId('pilates_presencas')
        presencasHoje = app.findRecordsByFilter(colPres, 'data = {:data}', '', 0, 0, {
          data: hoje,
        })
      } catch (err) {
        console.log('[pilates_ausencia] Falha ao listar presenças de hoje:', err)
        return
      }

      // Por matrícula: tem QUALQUER registro hoje (não grava falta duplicada)?
      // Por CPF: tem presença de acesso/manual no dia (qualquer slot)? O aluno
      // que bateu o 🎫 (ou tem 🖊️) não ganha falta automática.
      const temRegistroMat = {}
      const presenteCpf = {}
      for (let i = 0; i < presencasHoje.length; i++) {
        const p = presencasHoje[i]
        const mat = String(p.getString('matricula') || '')
        const cpf = String(p.getString('member_cpf') || '')
        const origem = String(p.getString('origem') || '')
        if (mat) temRegistroMat[mat] = true
        if (cpf && (origem === 'acesso' || origem === 'manual')) presenteCpf[cpf] = true
      }
      // Presença por matrícula (só acesso/manual) — usada para limpar falta_auto.
      const presencaMat = {}
      for (let i = 0; i < presencasHoje.length; i++) {
        const p = presencasHoje[i]
        const origem = String(p.getString('origem') || '')
        if (origem !== 'acesso' && origem !== 'manual') continue
        const mat = String(p.getString('matricula') || '')
        if (mat) presencaMat[mat] = true
      }
      // 🎫 também vale pelo access_logs (destino Pilates, dia inteiro — qualquer
      // hora confirma, mesmo fora da faixa de aula).
      try {
        const destCol = app.findCollectionByNameOrId('access_destinations')
        const dests = app.findRecordsByFilter(destCol, "descricao ~ 'pilates'", '', 0, 0)
        const parts = ["codigo ~ 'pilates'"]
        for (let i = 0; i < dests.length; i++) {
          const cod = String(dests[i].getString('codigo') || '').replace(/'/g, "''")
          if (cod) parts.push("codigo = '" + cod + "'")
        }
        const logsCol = app.findCollectionByNameOrId('access_logs')
        const logsHoje = app.findRecordsByFilter(
          logsCol,
          '(' +
            parts.join(' || ') +
            ") && dataEntrada >= '" +
            hoje +
            " 00:00:00' && dataEntrada <= '" +
            hoje +
            " 23:59:59'",
          '',
          0,
          0,
        )
        for (let i = 0; i < logsHoje.length; i++) {
          const cpfLog = String(logsHoje[i].getString('cpf') || '')
          if (cpfLog) presenteCpf[cpfLog] = true
        }
      } catch (errLogs) {
        console.log('[pilates_ausencia] Falha ao consultar access_logs de hoje:', errLogs)
      }
      // Limpeza: falta_auto cujo aluno DEPOIS registrou acesso/manual no dia
      // (🎫/🖊️ valem o dia inteiro — a falta gravada antes vira indevida).
      for (let i = 0; i < presencasHoje.length; i++) {
        const p = presencasHoje[i]
        if (String(p.getString('origem') || '') !== 'falta_auto') continue
        const cpfP = String(p.getString('member_cpf') || '')
        const matP = String(p.getString('matricula') || '')
        if ((cpfP && presenteCpf[cpfP]) || (matP && presencaMat[matP])) {
          try {
            app.delete(p)
            console.log('[pilates_ausencia] falta_auto indevida removida: ' + p.id)
          } catch (errDel) {
            console.log('[pilates_ausencia] Falha ao limpar falta_auto ' + p.id + ':', errDel)
          }
        }
      }

      let gravadas = 0
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i]
        const slot = String(m.getString('slot') || '')
        // Faltas só contam a partir da matrícula no horário.
        const createdDia = String(m.getString('created') || '').slice(0, 10)
        if (createdDia && createdDia > hoje) continue
        if (temRegistroMat[m.id]) continue
        // Presente por acesso/manual no dia (qualquer slot) → sem falta.
        const cpf = String(m.getString('member_cpf') || '')
        if (cpf && presenteCpf[cpf]) continue
        try {
          const colPres2 = app.findCollectionByNameOrId('pilates_presencas')
          const falta = new Record(colPres2)
          falta.set('matricula', m.id)
          falta.set('member', m.getString('member'))
          falta.set('member_cpf', cpf)
          falta.set('data', hoje)
          falta.set('slot', slot)
          falta.set('origem', 'falta_auto')
          falta.set('access_log', '')
          falta.set('hora', '')
          app.save(falta)
          gravadas++
        } catch (err) {
          console.log('[pilates_ausencia] Falha ao gravar ausência ' + m.id + ':', err)
        }
      }
      if (gravadas > 0) {
        console.log(
          '[pilates_ausencia] ' + gravadas + ' ausência(s) automática(s) em ' + hoje + ' (BRT)',
        )
      }
    } catch (err) {
      console.log('[pilates_ausencia] Erro no hook de ausência automática:', err)
    }
  }

  processar()
}, 'access_logs')

// Idêntico, disparado quando uma MATRÍCULA é criada ou atualizada (ex. tela
// /pilates marca presença manual, ou matrícula nova) — cobre dias sem NENHUMA
// entrada no /acesso e mantém a idempotência (nunca duplica falta).
onRecordAfterUpdateSuccess((e) => {
  const app = $app
  e.next()

  var FUSO_BRT_MIN = -180

  function agoraBRT() {
    return new Date(Date.now() + FUSO_BRT_MIN * 60000)
  }

  function dataISO(d) {
    return (
      d.getUTCFullYear() +
      '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getUTCDate()).padStart(2, '0')
    )
  }

  function dowISO(d) {
    return d.getUTCDay()
  }

  function minutosDe(hhmm) {
    const m = String(hhmm || '').match(/(\d{2}):(\d{2})/)
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1
  }

  const FAIXAS = [
    ['0740', '07:40', '08:30'],
    ['0840', '08:40', '09:30'],
    ['0940', '09:40', '10:30'],
    ['1040', '10:40', '11:30'],
    ['1140', '11:40', '12:30'],
    ['1240', '12:40', '13:30'],
    ['1340', '13:40', '14:30'],
    ['1440', '14:40', '15:30'],
    ['1540', '15:40', '16:30'],
  ]

  try {
    const agora = agoraBRT()
    const hoje = dataISO(agora)
    const dow = dowISO(agora)
    if (dow < 1 || dow > 5) return

    const agoraMin = agora.getUTCHours() * 60 + agora.getUTCMinutes()

    const slotsEncerrados = []
    for (let i = 0; i < FAIXAS.length; i++) {
      if (minutosDe(FAIXAS[i][2]) < agoraMin) slotsEncerrados.push(FAIXAS[i][0])
    }
    if (slotsEncerrados.length === 0) return

    const colMat = app.findCollectionByNameOrId('pilates_matriculas')
    const filtroSlots = slotsEncerrados.map(function (s) {
      return "slot = '" + s + "'"
    })
    const mats = app.findRecordsByFilter(
      colMat,
      "status = 'ativo' && dia_semana = {:dow} && (" + filtroSlots.join(' || ') + ')',
      '',
      0,
      0,
      { dow: dow },
    )
    if (mats.length === 0) return

    let presencasHoje = []
    try {
      const colPres = app.findCollectionByNameOrId('pilates_presencas')
      presencasHoje = app.findRecordsByFilter(colPres, 'data = {:data}', '', 0, 0, {
        data: hoje,
      })
    } catch (err) {
      console.log('[pilates_ausencia] Falha ao listar presenças de hoje:', err)
      return
    }

    const temRegistroMat = {}
    const presenteCpf = {}
    const presencaMat = {}
    for (let i = 0; i < presencasHoje.length; i++) {
      const p = presencasHoje[i]
      const mat = String(p.getString('matricula') || '')
      const cpf = String(p.getString('member_cpf') || '')
      const origem = String(p.getString('origem') || '')
      if (mat) temRegistroMat[mat] = true
      if (cpf && (origem === 'acesso' || origem === 'manual')) presenteCpf[cpf] = true
      if (mat && (origem === 'acesso' || origem === 'manual')) presencaMat[mat] = true
    }
    // 🎫 também vale pelo access_logs (destino Pilates, dia inteiro).
    try {
      const destCol = app.findCollectionByNameOrId('access_destinations')
      const dests = app.findRecordsByFilter(destCol, "descricao ~ 'pilates'", '', 0, 0)
      const parts = ["codigo ~ 'pilates'"]
      for (let i = 0; i < dests.length; i++) {
        const cod = String(dests[i].getString('codigo') || '').replace(/'/g, "''")
        if (cod) parts.push("codigo = '" + cod + "'")
      }
      const logsCol = app.findCollectionByNameOrId('access_logs')
      const logsHoje = app.findRecordsByFilter(
        logsCol,
        '(' +
          parts.join(' || ') +
          ") && dataEntrada >= '" +
          hoje +
          " 00:00:00' && dataEntrada <= '" +
          hoje +
          " 23:59:59'",
        '',
        0,
        0,
      )
      for (let i = 0; i < logsHoje.length; i++) {
        const cpfLog = String(logsHoje[i].getString('cpf') || '')
        if (cpfLog) presenteCpf[cpfLog] = true
      }
    } catch (errLogs) {
      console.log('[pilates_ausencia] Falha ao consultar access_logs de hoje:', errLogs)
    }
    // Limpeza: falta_auto cujo aluno DEPOIS registrou acesso/manual no dia.
    for (let i = 0; i < presencasHoje.length; i++) {
      const p = presencasHoje[i]
      if (String(p.getString('origem') || '') !== 'falta_auto') continue
      const cpfP = String(p.getString('member_cpf') || '')
      const matP = String(p.getString('matricula') || '')
      if ((cpfP && presenteCpf[cpfP]) || (matP && presencaMat[matP])) {
        try {
          app.delete(p)
          console.log('[pilates_ausencia] falta_auto indevida removida: ' + p.id)
        } catch (errDel) {
          console.log('[pilates_ausencia] Falha ao limpar falta_auto ' + p.id + ':', errDel)
        }
      }
    }

    let gravadas = 0
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]
      const slot = String(m.getString('slot') || '')
      const createdDia = String(m.getString('created') || '').slice(0, 10)
      if (createdDia && createdDia > hoje) continue
      if (temRegistroMat[m.id]) continue
      const cpf = String(m.getString('member_cpf') || '')
      if (cpf && presenteCpf[cpf]) continue
      try {
        const colPres2 = app.findCollectionByNameOrId('pilates_presencas')
        const falta = new Record(colPres2)
        falta.set('matricula', m.id)
        falta.set('member', m.getString('member'))
        falta.set('member_cpf', cpf)
        falta.set('data', hoje)
        falta.set('slot', slot)
        falta.set('origem', 'falta_auto')
        falta.set('access_log', '')
        falta.set('hora', '')
        app.save(falta)
        gravadas++
      } catch (err) {
        console.log('[pilates_ausencia] Falha ao gravar ausência ' + m.id + ':', err)
      }
    }
    if (gravadas > 0) {
      console.log(
        '[pilates_ausencia] ' + gravadas + ' ausência(s) automática(s) em ' + hoje + ' (BRT)',
      )
    }
  } catch (err) {
    console.log('[pilates_ausencia] Erro no hook de ausência automática (update):', err)
  }
}, 'pilates_matriculas')

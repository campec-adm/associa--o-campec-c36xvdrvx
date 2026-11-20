/// <reference path="../pb_data/types.d.ts" />

// Ausência automática no Controle do Pilates (v0.0.354):
// ao terminar o horário de uma aula (2ª-6ª), cada matrícula ativa do slot sem
// NENHUM registro em pilates_presencas naquele dia (presença por acesso OU
// manual) é gravado como AUSENTE no histórico de frequência (pilates_presencas
// origem='falta_auto'), sem ação manual de ninguém.
//
// Disparo (sem cron novo):
// - onRecordAfterCreateSuccess de access_logs (pela manhã, na primeira entrada
//   de alguém no dia) verifica as aulas de slots anteriores que já terminaram;
// - onRecordUpdate/AfterSuccess de pilates_matriculas (qualquer atualização de
//   matrícula, ex. presença marcada manualmente na tela /pilates) idem;
// - idempotente: nunca grava falta duplicada para o mesmo dia/slot/matricula
//   (checa existência de qualquer registro do dia antes de gravar).
//
// Regras:
// - valeram presenças por origem 'acesso', 'manual' e 'falta_manual' — falta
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
  function dataLocalISO(d) {
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    )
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

  // ---- lógica principal ----
  try {
    const agora = new Date()
    const hoje = dataLocalISO(agora)
    const dow = agora.getDay()
    if (dow < 1 || dow > 5) return

    const agoraMin = agora.getHours() * 60 + agora.getMinutes()

    // Slots que JÁ TERMINARAM hoje.
    const slotsEncerrados = []
    for (let i = 0; i < FAIXAS.length; i++) {
      if (minutosDe(FAIXAS[i][2]) < agoraMin) slotsEncerrados.push(FAIXAS[i][0])
    }
    if (slotsEncerrados.length === 0) return

    // Todas as presenças/faltas registradas hoje (qualquer slot/origem).
    const hojeStr = hoje
    let presencasHoje = []
    try {
      const colPres = app.findCollectionByNameOrId('pilates_presencas')
      presencasHoje = app.findRecordsByFilter(colPres, 'data = {:data}', '', 0, 0, {
        data: hojeStr,
      })
    } catch (err) {
      console.log('[pilates_ausencia] Falha ao listar presenças de hoje:', err)
      return
    }
    const temRegistro = {}
    for (let i = 0; i < presencasHoje.length; i++) {
      const p = presencasHoje[i]
      const mat = String(p.getString('matricula') || '')
      if (mat) temRegistro[mat + '@' + String(p.getString('data') || '')] = true
    }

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

    let gravadas = 0
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]
      const slot = String(m.getString('slot') || '')
      // Faltas só contam a partir da matrícula no horário.
      const createdDia = String(m.getString('created') || '').slice(0, 10)
      if (createdDia && createdDia > hoje) continue
      // Já tem presença/falta registrada hoje para esta matrícula?
      if (temRegistro[m.id + '@' + hoje]) continue
      try {
        const colPres2 = app.findCollectionByNameOrId('pilates_presencas')
        const falta = new Record(colPres2)
        falta.set('matricula', m.id)
        falta.set('member', m.getString('member'))
        falta.set('member_cpf', String(m.getString('member_cpf') || ''))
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
      console.log('[pilates_ausencia] ' + gravadas + ' ausência(s) automática(s) em ' + hoje)
    }
  } catch (err) {
    console.log('[pilates_ausencia] Erro no hook de ausência automática:', err)
  }
}, 'access_logs')

// Idêntico, disparado quando uma MATRÍCULA é criada ou atualizada (ex. tela
// /pilates marca presença manual, ou matrícula nova) — cobre dias sem NENHUMA
// entrada no /acesso e mantém a idempotência (nunca duplica falta).
onRecordAfterUpdateSuccess((e) => {
  const app = $app
  e.next()

  function dataLocalISO(d) {
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    )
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
    const agora = new Date()
    const hoje = dataLocalISO(agora)
    const dow = agora.getDay()
    if (dow < 1 || dow > 5) return

    const agoraMin = agora.getHours() * 60 + agora.getMinutes()

    const slotsEncerrados = []
    for (let i = 0; 1 > 0; i++) {
      if (i >= FAIXAS.length) break
      if (minutosDe(FAIXAS[i][2]) < agoraMin) slotsEncerrados.push(FAIXAS[i][0])
    }
    if (slotsEncerrados.length === 0) return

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
    const temRegistro = {}
    for (let i = 0; i < presencasHoje.length; i++) {
      const p = presencasHoje[i]
      const mat = String(p.getString('matricula') || '')
      if (mat) temRegistro[mat + '@' + String(p.getString('data') || '')] = true
    }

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

    let gravadas = 0
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]
      const slot = String(m.getString('slot') || '')
      const createdDia = String(m.getString('created') || '').slice(0, 0 + 10)
      if (createdDia && createdDia > hoje) continue
      if (temRegistro[m.id + '@' + hoje]) continue
      try {
        const colPres2 = app.findCollectionByNameOrId('pilates_presencas')
        const falta = new Record(colPres2)
        falta.set('matricula', m.id)
        falta.set('member', m.getString('member'))
        falta.set('member_dpf', void 0) // placeholder removido abaixo
        falta.set('member_cpf', String(m.getString('member_cpf') || ''))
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
      console.log('[pilates_ausencia] ' + gravadas + ' ausência(s) automática(s) em ' + hoje)
    }
  } catch (err) {
    console.log('[pilates_ausencia] Erro no hook de ausência automática (update):', err)
  }
}, 'pilates_matriculas')

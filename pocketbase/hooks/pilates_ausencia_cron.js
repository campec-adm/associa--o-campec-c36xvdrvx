/// <reference path="../pb_data/types.d.ts" />

// Cron de ausência automática no Controle do Pilates (v0.0.356):
// a cada 15 minutos verifica os slots de aula que JÁ TERMINARAM no horário do
// Brasil (UTC-3 fixo, sem Intl) e grava ausência automática (pilates_presencas
// origem='falta_auto') para cada matrícula ativa sem NENHUM registro no dia.
//
// COMPLEMENTA o hook pilates_ausencia_automatica.js (disparado por eventos de
// access_logs/pilates_matriculas): este cron garante o disparo mesmo em dias
// sem NENHUM acesso registrado nem nenhuma alteração de matrícula — antes,
// se ninguém passasse no /acesso, a ausência nunca era gravada ao fim do slot.
//
// ARMADILHA DO JSVM: callbacks rodam em pool de VM separada — NENHUMA função
// top-level do arquivo do hook é visível aqui. TODA a lógica vive DENTRO do
// callback do cron (duplicada inline), respeitando a lógica do hook original:
// - presente = QUALQUER registro origem='acesso' ou 'manual' no dia (🎫/🖊️
//   valem o DIA INTEIRO, qualquer slot);
// - só grava falta_auto se o FIM do slot já passou no horário do Brasil
//   (durante a aula o aluno fica 'Aguardando' na tela /pilates);
// - idempotente: nunca duplica (temRegistroMat por matricula+data) e limpa
//   falta_auto indevida se o aluno DEPOIS registrou acesso/manual;
// - sem o campo inexistente member_dpf.
cronAdd('pilates_ausencia_automatica', '*/15 * * * *', () => {
  try {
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

    const app = $app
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
      console.log('[pilates_ausencia_cron] Falha ao listar presenças de hoje:', err)
      return
    }

    // Por matrícula: tem QUALQUER registro hoje (não grava falta duplicada)?
    // Por CPF: tem presença de acesso/manual no dia (qualquer slot)? O aluno
    // que bateu o 🎫 (ou tem 🖊️) não ganha falta automática.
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
      console.log('[pilates_ausencia_cron] Falha ao consultar access_logs de hoje:', errLogs)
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
          console.log('[pilates_ausencia_cron] falta_auto indevida removida: ' + p.id)
        } catch (errDel) {
          console.log('[pilates_ausencia_cron] Falha ao limpar falta_auto ' + p.id + ':', errDel)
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
        console.log('[pilates_ausencia_cron] Falha ao gravar ausência ' + m.id + ':', err)
      }
    }
    if (gravadas > 0) {
      console.log(
        '[pilates_ausencia_cron] ' + gravadas + ' ausência(s) automática(s) em ' + hoje + ' (BRT)',
      )
    }
  } catch (err) {
    console.log('[pilates_ausencia_cron] Erro no cron de ausência automática:', err)
  }
})

/// <reference path="../pb_data/types.d.ts" />

// Presença automática no Controle do Pilates:
// ao criar uma ENTRADA em access_logs com destino Pilates (access_destinations
// com descricao contendo 'PILATES'), casa a hora de chegada com a faixa horária
// da aula (ex.: 08:45 → turma 08:40-09:30) e grava pilates_presencas.
//
// Regras:
// - somente entradas (horaEntrada preenchido);
// - só gera presença se o dia for 2ª-6ª e a hora cair em alguma faixa;
// - fora de qualquer faixa, grava aviso em system_notifications para confirmação
//   manual em Controle do Pilates;
// - procura matrícula ativa do CPF naquele dia + slot; sem matrícula, grava a
//   presença com matrícula vazia (exibida em /pilates como entrada sem matrícula);
// - idempotente: um access_log gera no máximo uma presença.
//
// NOTA CRÍTICA DO JSVM: callbacks rodam em VM pool separada — TODAS as funções
// e variáveis auxiliares vivem DENTRO do callback, sem declarações de topo.

onRecordAfterCreateSuccess((e) => {
  const log = e.record
  const app = $app

  // ---- helpers inline (sem referências de topo) ----
  function hhmmDeDataHora(v) {
    const m = String(v || '').match(/(\d{2}):(\d{2})/)
    return m ? m[1] + ':' + m[2] : ''
  }

  function dataLocalISO(d) {
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    )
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

  function slotDaHora(hhmm) {
    const m = String(hhmm || '').match(/(\d{2}):(\d{2})/)
    if (!m) return null
    const min = Number(m[1]) * 60 + Number(m[2])
    for (let i = 0; i < FAIXAS.length; i++) {
      const f = FAIXAS[i]
      const ini = Number(f[1].slice(0, 2)) * 60 + Number(f[1].slice(3))
      const fim = Number(f[2].slice(0, 2)) * 60 + Number(f[2].slice(3))
      if (min >= ini && min <= fim) return f[0]
    }
    return null
  }

  function notificarAviso(titulo, texto) {
    try {
      const col = app.findCollectionByNameOrId('system_notifications')
      const n = new Record(col)
      n.set('tipo', 'pilates_presenca')
      n.set('titulo', titulo)
      n.set('mensagem', texto)
      n.set('lida', false)
      n.set('destinatario_perfil', '')
      n.set('dados_json', JSON.stringify({ origem: 'pilates' }))
      app.save(n)
    } catch (err) {
      console.log('[pilates_presenca] Falha ao registrar aviso:', err)
    }
  }

  // ---- lógica principal ----
  try {
    const codigo = String(log.getString('codigo') || '')
      .trim()
      .toUpperCase()
    if (!codigo) {
      e.next()
      return
    }

    // Destino é Pilates? (código 'PILATES' direto ou descricao do destino contém 'pilates')
    let ehPilates = codigo.indexOf('PILATES') >= 0
    if (!ehPilates) {
      try {
        const destCol = app.findCollectionByNameOrId('access_destinations')
        const dest = app.findRecordsByFilter(destCol, 'codigo = {:codigo}', '', 1, 0, {
          codigo: codigo,
        })
        if (
          dest.length > 0 &&
          String(dest[0].getString('descricao') || '')
            .toLowerCase()
            .indexOf('pilates') >= 0
        ) {
          ehPilates = true
        }
      } catch (err) {
        // coleção pode não existir
      }
    }
    if (!ehPilates) {
      e.next()
      return
    }

    const dataEntrada = String(log.getString('dataEntrada') || '').slice(0, 10)
    const horaEntrada = hhmmDeDataHora(log.getString('horaEntrada') || '')
    const slot = slotDaHora(horaEntrada)

    if (!slot) {
      notificarAviso(
        'Pilates: presença não confirmada',
        'Entrada com destino Pilates às ' +
          (horaEntrada || '—') +
          ' fora da faixa de aula. Confirmar presença manualmente em Controle do Pilates.',
      )
      e.next()
      return
    }

    // Dia da semana (0=dom..6=sab): só 2ª a 6ª têm aula.
    const dataRef = dataEntrada ? new Date(dataEntrada + 'T12:00:00') : new Date()
    const dow = dataRef.getDay()
    if (dow < 1 || dow > 5) {
      e.next()
      return
    }

    const cpf = String(log.getString('cpf') || '')

    // Idempotência: este access_log já gerou presença?
    try {
      const colPresCheck = app.findCollectionByNameOrId('pilates_presencas')
      const existentes = app.findRecordsByFilter(colPresCheck, 'access_log = {:alid}', '', 1, 0, {
        alid: log.id,
      })
      if (existentes.length > 0) {
        e.next()
        return
      }
    } catch (err) {
      // segue — coleção pode estar sendo criada agora
    }

    // Matrícula ativa do CPF naquele dia + slot
    let matriculaId = ''
    let memberId = ''
    try {
      const matCol = app.findCollectionByNameOrId('pilates_matriculas')
      const filtroCpf = cpf ? 'member_cpf = {:cpf} && ' : ''
      const mats = app.findRecordsByFilter(matCol, filtroCpf + "status = 'ativo'", '', 50, 0, {
        cpf: cpf,
      })
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i]
        if (Number(m.getNumber('dia_semana')) !== dow) continue
        if (String(m.getString('slot') || '') !== slot) continue
        matriculaId = m.id
        memberId = m.getString('member')
        break
      }
    } catch (err) {
      console.log('[pilates_presenca] Falha ao buscar matrícula:', err)
    }

    const colPres = app.findCollectionByNameOrId('pilates_presencas')
    const pres = new Record(colPres)
    pres.set('matricula', matriculaId)
    pres.set('member', memberId)
    pres.set('member_cpf', cpf)
    pres.set('data', dataEntrada || dataLocalISO(new Date()))
    pres.set('slot', slot)
    pres.set('origem', 'acesso')
    pres.set('access_log', log.id)
    pres.set('hora', horaEntrada)
    app.save(pres)

    e.next()
  } catch (err) {
    console.log('[pilates_presenca] Erro no hook de presença:', err)
    e.next()
  }
}, 'access_logs')

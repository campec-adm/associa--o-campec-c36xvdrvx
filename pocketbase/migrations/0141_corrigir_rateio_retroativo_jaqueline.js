/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0141 — Corrige a alocação do pagamento Asaas de R$ 836,02 (21/10/2026)
 * da associada Jaqueline Missio Martins (controle 52042, CPF 45674771898).
 *
 * Decisão do usuário: o pagamento quitou RETROATIVAMENTE 10/2026 a 04/2026 a
 * R$ 105,00 cada e 03/2026 a R$ 96,00 (total R$ 831,00). Sobram R$ 5,02, anotados
 * como divergência para decisão da diretoria (nenhum lançamento é criado para
 * esse valor). 11/2026 NÃO foi pago e fica pendente. Nenhuma competência de
 * 12/2026 em diante pode ficar como paga.
 *
 * Regras seguidas:
 * - NENHUM registro é apagado. Apenas reapontados (mes_referencia/valor/status),
 *   marcados como duplicado=true ou criados um lançamento pendente faltante.
 * - Idempotente: os registros são localizados por ID conhecido e os valores são
 *   sempre regravados com o mesmo conteúdo; observações só recebem o texto se
 *   ele ainda não estiver lá; o pendente de 11/2026 só é criado se não existir.
 * - Helpers reimplementados inline (migrations goja não têm $app/require).
 */

const MEMBER_ID = 'jnl9cgsvtt2szxf'
const CPF = '45674771898'
const NOME = 'JAQUELINE MISSIO MARTINS'
const DATA_PGTO = '2026-10-21 00:00:00.000Z'
const OBS_RATEIO =
  'Rateio corrigido — quitação retroativa 10/2026 a 03/2026 (pagamento Asaas R$ 836,02 em 21/10/2026)'
const OBS_DIVERGENCIA = 'Divergência de R$ 5,02 para decisão da diretoria'
const OBS_NAO_CONTAR_10_2026 =
  'Não contar — competência 10/2026 já coberta pelo rateio corrigido do pagamento Asaas de 21/10/2026'
const OBS_NAO_CONTAR_FUTURO =
  'Não contar — pagamento futuro inexistente (decisão do usuário: não há pagamentos antecipados)'

// Registros do rateio errado, com a competência real e o valor pago.
const RATEIOS = [
  { id: 'yiwlb6venqsypge', mes: '2026-10-01', valor: 105 }, // era 11/2026
  { id: 'd4jhz2r2s4x3bvs', mes: '2026-09-01', valor: 105 }, // era 12/2026
  { id: 'gw5bwi33rlpiby4', mes: '2026-08-01', valor: 105 }, // era 01/2027
  { id: 'zmstqoijmy17br9', mes: '2026-07-01', valor: 105 }, // era 02/2027
  { id: 'w8n0f50qp8g8bsj', mes: '2026-06-01', valor: 105 }, // era 03/2027
  { id: 'zjt31iha2d2zvz4', mes: '2026-05-01', valor: 105 }, // era 04/2027
  { id: '6cx6fwjbb9rlh1i', mes: '2026-04-01', valor: 105 }, // era 05/2027
  { id: 'cgka6892b1zy06i', mes: '2026-03-01', valor: 96, divergencia: true }, // era 06/2027
]

// Arquivo mensal de 10/2026 que não deve mais contar (coberto pelo rateio).
const ID_REGISTRO_10_2026_DUPLICADO = 'jx5gadvtcm3l5wr'

function findPaymentById(app, id) {
  try {
    return app.findRecordById('payments', id)
  } catch (_) {
    return null
  }
}

function appendObs(rec, texto) {
  const obs = rec.getString('observacao') || ''
  if (obs.indexOf(texto) === -1) {
    rec.set('observacao', obs ? obs + ' | ' + texto : texto)
  }
}

function findByMemberOrCpf(app, filtroExtra) {
  try {
    return app.findRecordsByFilter(
      'payments',
      "(member = '" + MEMBER_ID + "' || cpf = '" + CPF + "') && " + filtroExtra,
      '',
      0,
      0,
    )
  } catch (_) {
    return []
  }
}

migrate(
  (app) => {
    // 1. Reapontar os 8 registros do rateio para as competências reais.
    let referencia = null
    for (let i = 0; i < RATEIOS.length; i++) {
      const r = RATEIOS[i]
      const rec = findPaymentById(app, r.id)
      if (!rec) {
        console.log('Migration 0141: registro ' + r.id + ' não encontrado — ignorado')
        continue
      }
      if (!referencia) referencia = rec
      rec.set('mes_referencia', r.mes + ' 00:00:00.000Z')
      rec.set('valor', r.valor)
      rec.set('valor_total_pago', r.valor)
      rec.set('status', 'pago')
      rec.set('data_pagamento', DATA_PGTO)
      let obs = OBS_RATEIO
      if (r.divergencia) obs += '. ' + OBS_DIVERGENCIA
      rec.set('observacao', obs)
      app.save(rec)
    }

    // 2. Registro mensal de 10/2026 não conta mais (coberto pelo rateio).
    const dup10 = findPaymentById(app, ID_REGISTRO_10_2026_DUPLICADO)
    if (dup10) {
      dup10.set('duplicado', true)
      appendObs(dup10, OBS_NAO_CONTAR_10_2026)
      app.save(dup10)
    }

    // 3. Garantir lançamento PENDENTE de 11/2026 (sem duplicar).
    const existentes11 = findByMemberOrCpf(app, "mes_referencia ~ '2026-11' && duplicado != true")
    if (existentes11.length > 0) {
      const p11 = existentes11[0]
      p11.set('status', 'pendente')
      p11.set('data_pagamento', '')
      app.save(p11)
      console.log('Migration 0141: 11/2026 existente marcado como pendente: ' + p11.id)
    } else {
      const col = app.findCollectionByNameOrId('payments')
      const novo = new Record(col)
      novo.set('member', MEMBER_ID)
      novo.set('cpf', referencia ? referencia.getString('cpf') || CPF : CPF)
      novo.set('nome', referencia ? referencia.getString('nome') || NOME : NOME)
      novo.set('mes_referencia', '2026-11-01 00:00:00.000Z')
      novo.set('valor', 105)
      novo.set('desconto', 0)
      novo.set('status', 'pendente')
      novo.set('forma_cobranca', 'boleto')
      novo.set(
        'observacao',
        'Lançamento regular de mensalidade 11/2026 — não pago no Asaas de 21/10/2026',
      )
      app.save(novo)
      console.log('Migration 0141: 11/2026 criado como pendente: ' + novo.id)
    }

    // 4. Nenhuma competência 12/2026+ pode ficar como paga.
    const futuros = findByMemberOrCpf(
      app,
      "mes_referencia >= '2026-12-01 00:00:00.000Z' && status = 'pago' && duplicado != true",
    )
    for (let i = 0; i < futuros.length; i++) {
      const f = futuros[i]
      f.set('duplicado', true)
      appendObs(f, OBS_NAO_CONTAR_FUTURO)
      app.save(f)
      console.log('Migration 0141: competência futura marcada como não contar: ' + f.id)
    }

    console.log('Migration 0141: correção de alocação da Jaqueline concluída')
  },
  (app) => {
    // Rollback: no-op. Os ajustes são correções de dados já validadas; nada foi apagado.
    console.log('Migration 0141 rollback: no-op (correção de dados sem exclusões)')
  },
)

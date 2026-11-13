/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0147 — Marcar como duplicadas as baixas automáticas Asaas de
 * competência 2026-10 creditadas com data_pagamento em setembro/2026.
 *
 * Contexto: associados que pagaram o mês 09/2026 (baixado via importação,
 * origem 99, competência 2026-09) tiveram o MESMO pagamento creditado uma
 * segunda vez pelo sync/webhook Asaas em 27/10, criando competência 2026-10
 * como PAGA. Com um único dinheiro o sistema mostrava 09 E 10 pagos.
 *
 * Correção pontual de dados: marca `duplicado = true` e `status = 'pendente'`
 * nos registros de competência 2026-10 dos CPFs afetados (lista literal abaixo,
 * extraída do CSV de auditoria audita102026). FORA da lista (pagamentos
 * agrupados legítimos): Bernabe Rodrigues (09201807872) e Jeronimo Souza de
 * Oliveira (74181092887).
 *
 * Idempotente: só atinge registros com duplicado = false.
 */

migrate(
  (app) => {
    const cpfsAfetados = [
      '06624813806', // Maria de Fatima Ramos Vaz
      '07290465830', // Inacia Fatima Abate de Oliveira Cor
      '09982665820', // Claudia Cristina dos Santos Ferreira
      '11404263896', // Vera Lúcia da Silva Marques
      '12767282800', // Andrea Cristina dos Santos Schuchman
      '13272034803', // Marcos Aurelio Costa Santos
      '13605508871', // Maria Jose Neves Domingos Pereira
      '32539461859', // Regis Makoto Hosokawa
      '36002003800', // Josue Venancio
      '37095756805', // Bruna Fernezlian Badra Tesinho
      '76956857804', // Luiz Carlos Rissato
    ]

    let marcados = 0
    for (let i = 0; i < cpfsAfetados.length; i++) {
      let recs = []
      try {
        recs = app.findRecordsByFilter(
          'payments',
          "cpf = '" +
            cpfsAfetados[i] +
            "' && mes_referencia ~ '2026-10' && status = 'pago' && duplicado != true",
          '-created',
          10,
          0,
        )
      } catch (e) {
        console.error('Migration 0147: erro ao buscar payments do CPF ' + cpfsAfetados[i], e)
        continue
      }
      for (let j = 0; j < recs.length; j++) {
        const rec = recs[j]
        rec.set('duplicado', true)
        rec.set('status', 'pendente')
        const obs = rec.getString('observacao') || ''
        if (obs.indexOf('REGISTRO DUPLICADO') === -1) {
          rec.set(
            'observacao',
            (obs ? obs + ' | ' : '') +
              'REGISTRO DUPLICADO - não contar: mesmo pagamento já baixado na competência 2026-09 via importação (Migration 0147)',
          )
        }
        try {
          app.save(rec)
          marcados++
        } catch (e2) {
          console.error(
            'Migration 0147: erro ao salvar payment ' + rec.id + ' do CPF ' + cpfsAfetados[i],
            e2,
          )
        }
      }
    }

    console.log('Migration 0147: ' + marcados + ' registro(s) de 2026-10 marcados como duplicados')
  },
  (app) => {
    // Rollback: apenas desmarca os CPFs conhecidos (não restaura o status pago
    // original — a baixa duplicada era justamente o erro).
    const cpfsAfetados = [
      '06624813806',
      '07290465830',
      '09982665820',
      '11404263896',
      '12767282800',
      '13272034803',
      '13605508871',
      '32539461859',
      '36002003800',
      '37095756805',
      '76956857804',
    ]
    for (let i = 0; i < cpfsAfetados.length; i++) {
      let recs = []
      try {
        recs = app.findRecordsByFilter(
          'payments',
          "cpf = '" + cpfsAfetados[i] + "' && mes_referencia ~ '2026-10' && duplicado = true",
          '-created',
          10,
          0,
        )
      } catch (_) {
        continue
      }
      for (let j = 0; j < recs.length; j++) {
        recs[j].set('duplicado', false)
        app.save(recs[j])
      }
    }
  },
)

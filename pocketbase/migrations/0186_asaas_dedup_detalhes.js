/// <reference path="../pb_data/types.d.ts" />
/**
 * 0.0.419 — Coleção `asaas_dedup_detalhes`: CACHE local dos detalhes das
 * cobranças canceladas pela deduplicação Asaas (trilha asaas_dedup_2026-12,
 * system_notifications ids 5uo8sxw2wopopv1 e 893ezool7su1rjc).
 *
 * Objetivo: o relatório "Duplicados Cancelados (Asaas)" (/financeiro) consulta
 * ESTA coleção em vez do Asaas — a conta já teve a cota 429 queimada por
 * excesso de chamadas, então cada id só é buscado na API uma única vez
 * (estratégia idêntica à do hook asaas_dedup_relatorio.js, que faz o upsert).
 *
 * Escrita SOMENTE por hooks ($app.save ignora API rules); leitura para
 * usuários autenticados. Estrutural: cada cópia/restauração recria vazia.
 */
migrate(
  (app) => {
    const exists = (() => {
      try {
        app.findCollectionByNameOrId('asaas_dedup_detalhes')
        return true
      } catch (e) {
        return false
      }
    })()
    if (exists) {
      console.log('asaas_dedup_detalhes já existe — migrando sem recriar')
      return
    }

    const collection = new Collection({
      name: 'asaas_dedup_detalhes',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'cobranca_id', type: 'text', required: true, min: 3, max: 60 },
        { name: 'competencia', type: 'text', max: 10 },
        { name: 'nome', type: 'text', max: 200 },
        { name: 'cpf_cnpj', type: 'text', max: 20 },
        { name: 'valor', type: 'number' },
        { name: 'vencimento', type: 'text', max: 10 },
        { name: 'status_asaas', type: 'text', max: 40 },
        { name: 'data_criacao', type: 'text', max: 30 },
        { name: 'dados_json', type: 'json' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_asaas_dedup_detalhes_cobranca ON asaas_dedup_detalhes (cobranca_id)',
      ],
    })
    app.save(collection)

    console.log('coleção asaas_dedup_detalhes criada (cache do relatório de duplicados cancelados)')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('asaas_dedup_detalhes')
      app.delete(col)
    } catch (e) {
      // já removida
    }
  },
)

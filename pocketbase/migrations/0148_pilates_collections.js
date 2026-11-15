// Migration 0148 — Coleções do módulo Controle do Pilates (VERSÃO CORRIGIDA).
//
// Ordem OBRIGATÓRIA: primeiro cria pilates_matriculas, depois pilates_presencas
// (que referencia matriculas), depois pilates_espera — os campos relation usam o
// ID resolvido da coleção (ex.: members.id), nunca o nome em texto, pois a
// validação do PocketBase exige a coleção já existente.
//
// pilates_matriculas: vínculo sócio × dia da semana (1..5) × faixa horária (slot),
//   com status ativo/perdeu/inativo e contagem de faltas do mês.
// pilates_presencas: presença (origem 'acesso' via hook do /acesso, 'manual' ou
//   'falta_manual'), derivada de access_logs com destino Pilates.
// pilates_espera: lista de espera POR horário (fila em ordem de entrada).
// Seed idempotente: destino 'PILATES' em access_destinations (para o /acesso).
//
// Convenção do projeto (goja): NÃO existem $app, require nem __hooks dentro da
// migration — usa-se o parâmetro `app` da migrate() e helpers inline.
//
// Regras de acesso: mesmas dos demais módulos internos (admin/analista/atendente).

migrate(
  (app) => {
    const regra =
      "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'analista' || @request.auth.perfil = 'atendente')"

    // 1) pilates_matriculas — criada PRIMEIRO (as presenças referenciam seu id).
    let matCol = null
    try {
      matCol = app.findCollectionByNameOrId('pilates_matriculas')
    } catch (_) {
      matCol = null
    }
    if (!matCol) {
      matCol = new Collection({
        name: 'pilates_matriculas',
        type: 'base',
        listRule: regra,
        viewRule: regra,
        createRule: regra,
        updateRule: regra,
        deleteRule: regra,
        fields: [
          {
            name: 'member',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('members').id,
            maxSelect: 1,
            required: true,
          },
          { name: 'member_nome', type: 'text' },
          { name: 'member_cpf', type: 'text' },
          { name: 'dia_semana', type: 'number' },
          { name: 'slot', type: 'text' },
          {
            name: 'status',
            type: 'select',
            values: ['ativo', 'perdeu', 'inativo'],
            maxSelect: 1,
            required: true,
          },
          { name: 'faltas_mes', type: 'number' },
          { name: 'faltas_mes_ref', type: 'text' },
          { name: 'data_perda', type: 'text' },
          { name: 'observacao', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_pilates_matriculas_slot ON pilates_matriculas (dia_semana, slot)',
          'CREATE INDEX idx_pilates_matriculas_member ON pilates_matriculas (member)',
          "CREATE UNIQUE INDEX idx_pilates_matriculas_unico ON pilates_matriculas (member, dia_semana, slot) WHERE status = 'ativo'",
        ],
      })
      app.save(matCol)
      matCol = app.findCollectionByNameOrId('pilates_matriculas')
    }

    // 2) pilates_presencas — DEPOIS de matriculas (relation → matCol.id).
    try {
      app.findCollectionByNameOrId('pilates_presencas')
    } catch (_) {
      const presCol = new Collection({
        name: 'pilates_presencas',
        type: 'base',
        listRule: regra,
        viewRule: regra,
        createRule: regra,
        updateRule: regra,
        deleteRule: regra,
        fields: [
          {
            name: 'matricula',
            type: 'relation',
            collectionId: matCol.id,
            maxSelect: 1,
          },
          {
            name: 'member',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('members').id,
            maxSelect: 1,
          },
          { name: 'member_cpf', type: 'text' },
          { name: 'data', type: 'text' },
          { name: 'slot', type: 'text' },
          {
            name: 'origem',
            type: 'select',
            values: ['acesso', 'manual', 'falta_manual'],
            maxSelect: 1,
          },
          { name: 'access_log', type: 'text' },
          { name: 'hora', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_pilates_presencas_data ON pilates_presencas (data, slot)',
          'CREATE INDEX idx_pilates_presencas_matricula ON pilates_presencas (matricula)',
          'CREATE INDEX idx_pilates_presencas_log ON pilates_presencas (access_log)',
        ],
      })
      app.save(presCol)
    }

    // 3) pilates_espera — fila por dia/horário.
    try {
      app.findCollectionByNameOrId('pilates_espera')
    } catch (_) {
      const espCol = new Collection({
        name: 'pilates_espera',
        type: 'base',
        listRule: regra,
        viewRule: regra,
        createRule: regra,
        updateRule: regra,
        deleteRule: regra,
        fields: [
          {
            name: 'member',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('members').id,
            maxSelect: 1,
            required: true,
          },
          { name: 'member_nome', type: 'text' },
          { name: 'member_cpf', type: 'text' },
          { name: 'dia_semana', type: 'number' },
          { name: 'slot', type: 'text' },
          {
            name: 'status',
            type: 'select',
            values: ['aguardando', 'promovido', 'desistente'],
            maxSelect: 1,
            required: true,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_pilates_espera_slot ON pilates_espera (dia_semana, slot, status)',
        ],
      })
      app.save(espCol)
    }

    // 4) Seed idempotente do destino 'PILATES' em access_destinations.
    //    Na base real o destino já existe (ex.: codigo '2', descricao 'PILATES'),
    //    então o seed só roda quando NENHUM destino de Pilates existir.
    try {
      const destCol = app.findCollectionByNameOrId('access_destinations')
      let jaTem = []
      try {
        jaTem = app.findRecordsByFilter(
          destCol,
          "descricao ~ 'PILATES' || codigo = 'PILATES'",
          '',
          1,
          0,
        )
      } catch (_) {
        jaTem = []
      }
      if (jaTem.length === 0) {
        const rec = new Record(destCol)
        rec.set('codigo', 'PILATES')
        rec.set('descricao', 'Pilates')
        rec.set('agenda', true)
        rec.set('operador', 'Sistema (migration 0148)')
        rec.set('dataCadastro', new Date().toISOString().replace('T', ' ').slice(0, 19) + '.000Z')
        app.save(rec)
      }
    } catch (err) {
      console.warn('[0148] Seed do destino PILATES ignorado: ' + err)
    }
  },
  (app) => {
    for (const nome of ['pilates_espera', 'pilates_presencas', 'pilates_matriculas']) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        if (col) app.delete(col)
      } catch (_) {}
    }
    // Remove apenas seed criado com codigo 'PILATES' (não toca nos destinos reais).
    try {
      const destCol = app.findCollectionByNameOrId('access_destinations')
      const seeds = app.findRecordsByFilter(destCol, "codigo = 'PILATES'", '', 0, 0)
      for (const s of seeds) app.delete(s)
    } catch (_) {}
  },
)

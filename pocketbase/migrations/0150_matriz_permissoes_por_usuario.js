/// <reference path="../pb_data/types.d.ts" />
// 0150: Matriz de Permissões — acesso aos menus POR USUÁRIO (não mais por perfil).
// Cria a coleção user_menu_permissions (um registro por usuário, campo JSON "menus"
// com as chaves de menu liberadas — ver src/lib/menuPermissions.ts) e SEMEA a
// configuração inicial refletindo o comportamento atual do sistema, para que
// ninguém perca acesso ao salvar pela primeira vez.
//
// Migration idempotente: roda em banco vazio (replay) e no banco real sem duplicar.
// Em migrations goja NÃO existem $app/require/__hooks — usar o parâmetro `app`.

migrate(
  (app) => {
    // 1) Garante a coleção (cria se não existir)
    let col = null
    try {
      col = app.findCollectionByNameOrId('user_menu_permissions')
    } catch (_) {
      col = null
    }

    if (!col) {
      col = new Collection({
        name: 'user_menu_permissions',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.perfil = 'admin'",
        fields: [
          {
            name: 'user',
            type: 'relation',
            required: true,
            collectionId: '_pb_users_auth_',
            cascadeDelete: true,
            maxSelect: 1,
          },
          { name: 'menus', type: 'json', maxSize: 2000000 },
          { name: 'updated_by', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_user_menu_permissions_user ON user_menu_permissions (user)',
        ],
      })
      app.save(col)
      col = app.findCollectionByNameOrId('user_menu_permissions')
    }

    // 2) SEMEA inicial: para cada usuário de sistema existente, cria o registro
    //    com o comportamento ATUAL (menus derivados do perfil), para que ninguém
    //    perca acesso ao salvar pela primeira vez.
    const users = app.findRecordsByFilter('users', 'usuario_sistema = true', '-created', 0, 0)

    const seedMenus = (perfil) => {
      const menus = []
      const add = (k) => {
        if (menus.indexOf(k) === -1) menus.push(k)
      }

      const todos = [
        'inicio',
        'area-associado',
        'associados',
        'excluidos',
        'agenda',
        'servicos',
        'pilates',
        'acesso',
        'beneficios',
        'mensalidades',
        'adesoes',
        'dependentes',
        'documentos',
        'diretoria',
        'funcionarios',
        'juridico',
        'financeiro-geral',
        'financeiro-bancos',
        'financeiro-contas',
        'financeiro-despesas',
        'financeiro-recorrentes',
        'financeiro-categorias',
        'financeiro-balancete',
        'usuarios',
        'motivos-exclusao',
        'perfis',
        'exportacao',
        'importacao',
        'relatorio-carga-mensalidades',
        'relatorio-historico-importacoes',
      ]
      const isAdmin = perfil === 'admin'
      const isAtendente = perfil === 'atendente'
      const isProfissional = perfil === 'profissional'
      const isAnalista = perfil === 'analista'

      for (const k of todos) {
        if (isAdmin) {
          add(k)
          continue
        }
        if (isAtendente) {
          // atendente NÃO tem acesso ao grupo Administração (regra mantida)
          if (['diretoria', 'funcionarios', 'juridico'].indexOf(k) !== -1) continue
          add(k)
          continue
        }
        if (isAnalista) {
          // analista: tudo menos retaguarda
          if (
            [
              'usuarios',
              'motivos-exclusao',
              'perfis',
              'exportacao',
              'importacao',
              'relatorio-carga-mensalidades',
              'relatorio-historico-importacoes',
            ].indexOf(k) !== -1
          )
            continue
          add(k)
          continue
        }
        if (isProfissional) {
          if (k === 'agenda' || k === 'servicos' || k === 'juridico') add(k)
          continue
        }
      }
      return menus
    }

    for (const u of users) {
      const userId = u.id
      // Idempotência: já existe registro para este usuário?
      const existing = app.findRecordsByFilter(
        'user_menu_permissions',
        "user = '" + userId + "'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) continue

      const rec = new Record(col)
      rec.set('user', userId)
      rec.set('menus', seedMenus(u.get('perfil')))
      rec.set('updated_by', 'seed-migration-0150')
      app.save(rec)
    }
  },
  (app) => {
    // down: remove a coleção criada
    try {
      const col = app.findCollectionByNameOrId('user_menu_permissions')
      app.delete(col)
    } catch (_) {
      // nada a fazer
    }
  },
)

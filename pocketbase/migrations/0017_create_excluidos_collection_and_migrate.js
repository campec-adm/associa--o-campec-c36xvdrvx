migrate(
  (app) => {
    // 1. Criar a nova coleção `excluidos`, espelhando a estrutura de `members`
    //    + campos de controle: motivo, data_exclusao, operador
    const excluidos = new Collection({
      name: 'excluidos',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'controle', type: 'number', required: false, onlyInt: true },
        { name: 'categoria', type: 'number', required: false, onlyInt: true },
        { name: 'cpf', type: 'text', required: false },
        { name: 'nome', type: 'text', required: true },
        { name: 'dtanasc', type: 'date', required: false },
        { name: 'endereco', type: 'text', required: false },
        { name: 'numero', type: 'text', required: false },
        { name: 'bairro', type: 'text', required: false },
        { name: 'compl', type: 'text', required: false },
        { name: 'cidade', type: 'text', required: false },
        { name: 'estado', type: 'text', required: false },
        { name: 'cep', type: 'text', required: false },
        { name: 'telefone', type: 'text', required: false },
        { name: 'email', type: 'text', required: false },
        { name: 'formadesconto', type: 'number', required: false, onlyInt: true },
        { name: 'banco', type: 'text', required: false },
        { name: 'agencia', type: 'text', required: false },
        { name: 'dgagen', type: 'text', required: false },
        { name: 'conta', type: 'text', required: false },
        { name: 'dgconta', type: 'text', required: false },
        { name: 'valormensal', type: 'number', required: false },
        { name: 'adesao', type: 'date', required: false },
        // Campos de controle da exclusão
        { name: 'motivo', type: 'text', required: false },
        { name: 'data_exclusao', type: 'date', required: false },
        { name: 'operador', type: 'text', required: false },
        // Campos de histórico original
        { name: 'data_inclusao', type: 'date', required: false },
        { name: 'usuario_inclusao', type: 'text', required: false },
        { name: 'usuario_alteracao', type: 'text', required: false },
        { name: 'data_alteracao', type: 'date', required: false },
        { name: 'direito_seguro', type: 'text', required: false },
        { name: 'NUAvebcSCC', type: 'text', required: false },
        { name: 'NumCtrlConsigrio', type: 'text', required: false },
        { name: 'captacao', type: 'text', required: false },
        {
          name: 'vinculo',
          type: 'select',
          required: false,
          values: ['associado', 'funcionario', 'diretoria'],
          maxSelect: 1,
        },
        { name: 'usuario_sistema', type: 'bool', required: false },
        {
          name: 'perfil',
          type: 'select',
          required: false,
          values: ['atendente', 'analista', 'admin'],
          maxSelect: 1,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_excluidos_cpf ON excluidos (cpf) WHERE cpf IS NOT NULL AND cpf != ""',
        'CREATE INDEX idx_excluidos_controle ON excluidos (controle) WHERE controle IS NOT NULL AND controle != 0',
        'CREATE INDEX idx_excluidos_nome ON excluidos (nome)',
        'CREATE INDEX idx_excluidos_motivo ON excluidos (motivo)',
        'CREATE INDEX idx_excluidos_data_exclusao ON excluidos (data_exclusao)',
      ],
    })
    app.save(excluidos)

    // 2. MIGRAÇÃO ÚNICA DOS EXCLUÍDOS ATUAIS DE `members` PARA `excluidos`
    const insertSql = `
      INSERT OR REPLACE INTO excluidos (
        id, controle, categoria, cpf, nome, dtanasc, endereco, numero, bairro,
        compl, cidade, estado, cep, telefone, email, formadesconto, banco,
        agencia, dgagen, conta, dgconta, valormensal, adesao, motivo,
        data_exclusao, operador, data_inclusao, usuario_inclusao, usuario_alteracao,
        data_alteracao, direito_seguro, NUAvebcSCC, NumCtrlConsigrio, captacao,
        vinculo, usuario_sistema, perfil, created, updated
      )
      SELECT
        id, controle, categoria, cpf, nome, dtanasc, endereco, numero, bairro,
        compl, cidade, estado, cep, telefone, email, formadesconto, banco,
        agencia, dgagen, conta, dgconta, valormensal, adesao,
        COALESCE(motivo_exclusao, '') AS motivo,
        data_exclusao,
        COALESCE(usuario_alteracao, usuario_inclusao, 'migracao_sistema') AS operador,
        data_inclusao, usuario_inclusao, usuario_alteracao,
        data_alteracao, direito_seguro, NUAvebcSCC, NumCtrlConsigrio, captacao,
        vinculo, usuario_sistema, perfil, created, updated
      FROM members
      WHERE (data_exclusao IS NOT NULL AND data_exclusao != '')
         OR (motivo_exclusao IS NOT NULL AND motivo_exclusao != '');
    `
    const insertRes = app.db().newQuery(insertSql).execute()
    const rowsAffected =
      insertRes && typeof insertRes.rowsAffected === 'function' ? insertRes.rowsAffected() : 0
    console.log('[Migration 0017] Registros copiados para excluidos:', rowsAffected)

    // Remover os registros migrados de `members`
    const deleteSql = `
      DELETE FROM members
      WHERE (data_exclusao IS NOT NULL AND data_exclusao != '')
         OR (motivo_exclusao IS NOT NULL AND motivo_exclusao != '');
    `
    const deleteRes = app.db().newQuery(deleteSql).execute()
    const rowsDeleted =
      deleteRes && typeof deleteRes.rowsAffected === 'function' ? deleteRes.rowsAffected() : 0
    console.log('[Migration 0017] Registros removidos de members:', rowsDeleted)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('excluidos'))
    } catch (_) {}
  },
)

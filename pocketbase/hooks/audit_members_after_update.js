// Auditoria de alterações em members
onRecordAfterUpdateSuccess((e) => {
  const original = e.record.original()
  const current = e.record
  const memberId = current.id
  const auditCol = $app.findCollectionByNameOrId('member_audit_log')

  const fieldsToCheck = [
    'nome',
    'cpf',
    'dtanasc',
    'endereco',
    'numero',
    'bairro',
    'compl',
    'cidade',
    'estado',
    'cep',
    'telefone',
    'email',
    'valormensal',
    'banco',
    'agencia',
    'dgagen',
    'conta',
    'dgconta',
    'formadesconto',
    'vinculo',
    'categoria',
    'usuario_sistema',
    'perfil',
    'direito_seguro',
    'motivo_exclusao',
    'data_exclusao',
  ]

  for (let i = 0; i < fieldsToCheck.length; i++) {
    const field = fieldsToCheck[i]
    const oldVal = String(original.get(field) || '')
    const newVal = String(current.get(field) || '')

    if (oldVal !== newVal) {
      const log = new Record(auditCol)
      log.set('member', memberId)
      log.set('campo', field)
      log.set('valor_antigo', oldVal)
      log.set('valor_novo', newVal)
      log.set('usuario', current.getString('usuario_alteracao') || 'Sistema')
      log.set('data', new Date().toISOString())
      $app.save(log)
    }
  }

  e.next()
}, 'members')

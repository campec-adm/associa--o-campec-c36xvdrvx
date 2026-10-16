// pocketbase/hooks/generate_payments.js
// Rotina centralizada de geração de mensalidades (usada pelo endpoint HTTP manual e pelo cron job automático)

/**
 * Executa a rotina de geração de mensalidades para o mês de referência.
 * @param {Object} options
 * @param {string} [options.mesReferencia] - Data ISO ou formato YYYY-MM / YYYY-MM-DD (padrão: mês corrente em UTC/SP)
 * @param {string} [options.formaCobrancaFallback] - 'holerite' | 'debito' | 'boleto'
 * @param {string} [options.memberId] - Opcional, para gerar de um membro específico
 * @param {string} [options.operador] - Nome do operador registrado (ex.: 'sistema (automático)' ou nome do usuário)
 * @param {boolean} [options.notificarAdmin] - Se deve criar notificação em system_notifications para admin
 */
function executarGeracaoMensalidades(options) {
  options = options || {}
  const fallbackForma = options.formaCobrancaFallback || 'holerite'
  const memberId = options.memberId || null
  const operadorNome = options.operador || 'sistema (automático)'
  const notificarAdmin = options.notificarAdmin !== false

  // Determinar mês de referência
  let d
  if (options.mesReferencia) {
    d = new Date(options.mesReferencia)
  } else {
    // Se não fornecido, calcular para o dia 1º do mês corrente (respeitando fuso de SP UTC-3)
    const nowUtc = new Date()
    const spOffsetMs = -3 * 60 * 60 * 1000
    const nowSp = new Date(nowUtc.getTime() + spOffsetMs)
    d = new Date(Date.UTC(nowSp.getUTCFullYear(), nowSp.getUTCMonth(), 1, 0, 0, 0, 0))
  }

  const ano = d.getUTCFullYear()
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0')
  const refDateStr = ano + '-' + mes + '-01 00:00:00.000Z'
  const mesFormatado = mes + '/' + ano

  console.log(
    '[Mensalidades] Iniciando geração para ' +
      mesFormatado +
      ' | Operador: ' +
      operadorNome +
      ' | MemberId: ' +
      (memberId || 'todos'),
  )

  const paymentsCol = $app.findCollectionByNameOrId('payments')

  // Filtro de associados: somente ativos (members é 100% ativa, vínculo associado)
  // Membros com vínculo funcionário ou diretoria têm isenção estatutária
  let filter = "vinculo = 'associado'"
  if (memberId) {
    filter += " && id = '" + memberId.replace(/'/g, '') + "'"
  }

  // Buscar todos os associados elegíveis em lotes paginados
  let eligibleMembers = []
  let page = 0
  const pageSize = 500
  while (true) {
    const batch = $app.findRecordsByFilter('members', filter, 'nome', pageSize, page * pageSize)
    if (!batch || batch.length === 0) break
    eligibleMembers = eligibleMembers.concat(batch)
    if (batch.length < pageSize) break
    page++
  }

  let createdCount = 0
  let skippedCount = 0
  let totalValor = 0

  for (let i = 0; i < eligibleMembers.length; i++) {
    const m = eligibleMembers[i]
    const mid = m.id

    // Verificar se já existe mensalidade para este associado neste mês de referência (idempotência)
    const checkFilter = "member = '" + mid + "' && mes_referencia ~ '" + ano + '-' + mes + "'"
    let existing = []
    try {
      existing = $app.findRecordsByFilter('payments', checkFilter, '', 1, 0)
    } catch (_) {}

    if (existing && existing.length > 0) {
      skippedCount++
      continue
    }

    // Mapear forma de cobrança a partir da forma de desconto do cadastro do associado:
    // 1 -> holerite, 2 -> debito, 3 -> boleto
    let formaAssociado = fallbackForma
    const fd = m.getInt('formadesconto')
    if (fd === 1) {
      formaAssociado = 'holerite'
    } else if (fd === 2) {
      formaAssociado = 'debito'
    } else if (fd === 3) {
      formaAssociado = 'boleto'
    }

    const valorMensal = m.getFloat('valormensal') || 105.0

    const payment = new Record(paymentsCol)
    payment.set('member', mid)
    payment.set('mes_referencia', refDateStr)
    payment.set('valor', valorMensal)
    payment.set('desconto', 0)
    payment.set('status', 'pendente')
    payment.set('forma_cobranca', formaAssociado)
    payment.set('origem', 'lote')
    payment.set('operador', operadorNome)
    payment.set(
      'observacao',
      operadorNome === 'sistema (automático)'
        ? 'Gerado automaticamente pelo sistema (automação mensal)'
        : 'Gerado manualmente em lote por ' + operadorNome,
    )

    $app.save(payment)
    createdCount++
    totalValor += valorMensal
  }

  console.log(
    '[Mensalidades] Geração concluída para ' +
      mesFormatado +
      ': ' +
      createdCount +
      ' criadas, ' +
      skippedCount +
      ' puladas de ' +
      eligibleMembers.length +
      ' elegíveis. Total: R$ ' +
      totalValor.toFixed(2),
  )

  // Notificar no sino os usuários admin com o resumo
  if (notificarAdmin) {
    try {
      const sysNotifCol = $app.findCollectionByNameOrId('system_notifications')
      const notif = new Record(sysNotifCol)
      notif.set('tipo', 'automacao_mensalidade')
      notif.set(
        'titulo',
        'Automação mensal: ' + createdCount + ' mensalidades criadas para ' + mesFormatado,
      )
      let msg =
        'A geração automática de mensalidades para ' +
        mesFormatado +
        ' concluiu com ' +
        createdCount +
        ' lançamentos criados'
      if (skippedCount > 0) {
        msg += ' e ' + skippedCount + ' associados pulados (já possuíam lançamento prévio).'
      } else {
        msg += ' (todos os associados ativos foram contemplados).'
      }
      notif.set('mensagem', msg)
      notif.set(
        'detalhe',
        'Operador: ' +
          operadorNome +
          ' • Total: R$ ' +
          totalValor.toFixed(2) +
          ' • Elegíveis: ' +
          eligibleMembers.length,
      )
      notif.set('link', '/mensalidades')
      notif.set('lida', false)
      notif.set('destinatario_perfil', 'admin')
      notif.set(
        'dados_json',
        JSON.stringify({
          mes_referencia: refDateStr,
          mes_formatado: mesFormatado,
          created: createdCount,
          skipped: skippedCount,
          total_eligible: eligibleMembers.length,
          total_valor: totalValor,
          operador: operadorNome,
        }),
      )
      $app.save(notif)
    } catch (errNotif) {
      console.warn('[Mensalidades] Falha ao registrar notificação no sistema:', errNotif)
    }
  }

  return {
    success: true,
    created: createdCount,
    skipped: skippedCount,
    total_eligible: eligibleMembers.length,
    mes_referencia: refDateStr,
    operador: operadorNome,
  }
}

// 1. Cron Job: Todo dia 1º do mês às 06:00 (horário de Brasília / São Paulo, ~09:00 UTC)
// Executado com cronAdd no pb_hooks
cronAdd('automacao_mensal_mensalidades', '0 9 1 * *', () => {
  console.log(
    '[Cron] Iniciando job agendado de automação mensal de mensalidades (dia 1º do mês)...',
  )
  try {
    const result = executarGeracaoMensalidades({
      operador: 'sistema (automático)',
      notificarAdmin: true,
    })
    console.log('[Cron] Job de mensalidades finalizado com sucesso:', JSON.stringify(result))
  } catch (err) {
    console.error('[Cron] Erro fatal no job de mensalidades:', err)
  }
})

// 2. Rota custom para geração manual (botão "Gerar Mensalidades" ou teste de automação)
routerAdd(
  'POST',
  '/backend/v1/mensalidades/gerar',
  (e) => {
    const body = e.requestInfo().body || {}
    const mesReferencia = body.mes_referencia // e.g. "2026-10-01" ou timestamp ISO
    const formaCobranca = body.forma_cobranca || 'holerite'
    const memberId = body.member_id // opcional

    if (!mesReferencia) {
      return e.json(400, { message: 'O campo mes_referencia é obrigatório.' })
    }

    // Identificar operador autenticado
    let operadorNome = 'sistema'
    const authRecord = e.auth
    if (authRecord) {
      operadorNome =
        authRecord.getString('nome_completo') ||
        authRecord.getString('name') ||
        authRecord.email ||
        'Administrador'
    }

    try {
      const result = executarGeracaoMensalidades({
        mesReferencia: mesReferencia,
        formaCobrancaFallback: formaCobranca,
        memberId: memberId,
        operador: operadorNome,
        notificarAdmin: true,
      })

      return e.json(200, result)
    } catch (err) {
      console.error('[Mensalidades] Erro na rota de geração:', err)
      return e.json(500, {
        success: false,
        message: 'Erro ao gerar mensalidades: ' + (err.message || String(err)),
      })
    }
  },
  $apis.requireAuth(),
)

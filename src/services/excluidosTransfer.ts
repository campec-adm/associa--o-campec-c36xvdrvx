import pb from '@/lib/pocketbase/client'
import { Excluido, Member } from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'

/**
 * Transferência de associado para a coleção de excluídos:
 * 1. Tenta chamar o endpoint de backend transacional `/backend/v1/members/excluir`.
 * 2. Se o endpoint não responder, realiza a sequência create-then-delete segura:
 *    cria em `excluidos` e SOMENTE APÓS sucesso remove de `members`.
 *    Se o create falhar, NÃO remove de members e lança o erro.
 *    Se o DELETE de members falhar, a cópia criada em `excluidos` é APAGADA antes de
 *    propagar o erro (evita duplicado quando o operador tenta de novo).
 *
 * v0.0.463 — REGRA: a cópia em excluidos é SEMPRE um registro NOVO (create puro).
 * Nunca buscar/reaproveitar/reatualizar registro existente por controle ou CPF.
 * Caso real 7471 (16/12/2026): a exclusão do JURANDIR CORREA LEITE reutilizou o
 * registro arquivado de EDUARDO APARECIDO VALENCIO (controle 7471 reaproveitado),
 * corrompendo a ficha do Eduardo e perdendo a do Jurandir. Registros legados com
 * mesmo controle podem coexistir em excluidos; cada exclusão gera a sua ficha.
 */
export async function transferMemberToExcluidos(params: {
  member: Member
  motivo: string
  dataExclusao: string
  operador: string
  verificacoesExclusao?: string
  solicitacaoId?: string
}): Promise<{ excluidoId: string }> {
  const { member, motivo, dataExclusao, operador, verificacoesExclusao, solicitacaoId } = params

  if (!member || !member.id) {
    throw new Error('Associado inválido para exclusão.')
  }
  if (!motivo.trim()) {
    throw new Error('O motivo da exclusão é obrigatório.')
  }

  // 1. Tenta endpoint atômico do backend
  try {
    const res = await pb.send<{ success: boolean; excluidoId: string; error?: string }>(
      '/backend/v1/members/excluir',
      {
        method: 'POST',
        body: {
          memberId: member.id,
          motivo: motivo.trim(),
          data_exclusao: dataExclusao,
          verificacoes_exclusao: verificacoesExclusao || '',
          solicitacao_id: solicitacaoId || '',
        },
      },
    )
    if (res && res.success) {
      return { excluidoId: res.excluidoId }
    }
    if (res && res.error) {
      throw new Error(res.error)
    }
  } catch (backendErr: unknown) {
    // Se o backend retornou mensagem de validação (ex: associado não encontrado), propaga
    const errMsg = backendErr instanceof Error ? backendErr.message : String(backendErr)
    if (errMsg.includes('Associado não encontrado') || errMsg.includes('não autorizado')) {
      throw backendErr
    }
    console.warn(
      '[transferMemberToExcluidos] Endpoint dedicado falhou ou não respondeu, usando fallback create-then-delete:',
      backendErr,
    )
  }

  // 2. Fallback seguro create-then-delete (SEMPRE create — sem upsert por controle/CPF)
  const cleanCpf = member.cpf ? normalizeCpf(member.cpf) : ''
  const cleanControle = member.controle ? Number(member.controle) : undefined

  let formattedDate = dataExclusao.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(formattedDate)) {
    formattedDate = `${formattedDate} 00:00:00.000Z`
  } else if (!formattedDate) {
    formattedDate = new Date().toISOString()
  }

  const excluidoPayload: Partial<Excluido> = {
    controle: cleanControle,
    categoria: member.categoria,
    cpf: cleanCpf,
    nome: member.nome?.trim().toUpperCase() || '',
    dtanasc: member.dtanasc,
    endereco: member.endereco,
    numero: member.numero,
    bairro: member.bairro,
    compl: member.compl,
    cidade: member.cidade,
    estado: member.estado,
    cep: member.cep,
    telefone: member.telefone,
    email: member.email,
    formadesconto: member.formadesconto,
    banco: member.banco,
    agencia: member.agencia,
    dgagen: member.dgagen,
    conta: member.conta,
    dgconta: member.dgconta,
    valormensal: member.valormensal,
    adesao: member.adesao,
    motivo: motivo.trim(),
    data_exclusao: formattedDate,
    operador: operador || 'Sistema',
    data_inclusao: member.data_inclusao,
    usuario_inclusao: member.usuario_inclusao,
    usuario_alteracao: member.usuario_alteracao,
    data_alteracao: member.data_alteracao,
    direito_seguro: member.direito_seguro,
    NUAvebcSCC: member.NUAvebcSCC,
    NumCtrlConsigrio: member.NumCtrlConsigrio,
    captacao: member.captacao,
    vinculo: member.vinculo,
    usuario_sistema: member.usuario_sistema,
    perfil: member.perfil,
    verificacoes_exclusao: verificacoesExclusao || '',
    solicitacao_id: solicitacaoId || '',
  }

  // ETAPA 1: criar na coleção excluidos — SEMPRE registro novo
  const createdRecord = await pb.collection('excluidos').create<Excluido>(excluidoPayload)

  // Se houver solicitacaoId, marcar como atendida no fallback
  if (solicitacaoId) {
    try {
      await pb.collection('solicitacoes_exclusao').update(solicitacaoId, {
        status: 'atendida',
        atendido_por: operador || 'Sistema',
        atendido_em: new Date().toISOString(),
        excluido_id: createdRecord.id,
      })
    } catch (solicErr) {
      console.warn(
        '[transferMemberToExcluidos] Falha ao marcar solicitacao como atendida:',
        solicErr,
      )
    }
  }

  // ETAPA 2: SOMENTE APÓS SUCESSO DO CREATE, remover da coleção members.
  // Se o delete falhar, APAGAR a cópia criada para não deixar duplicado —
  // o operador pode tentar de novo sem gerar segundo registro.
  try {
    await pb.collection('members').delete(member.id)
  } catch (deleteErr) {
    const msgReal =
      deleteErr instanceof Error
        ? deleteErr.message
        : JSON.stringify(deleteErr) || String(deleteErr)
    console.error(
      'Falha ao remover associado de members após salvar em excluidos (erro real:',
      msgReal + ')',
    )
    if (createdRecord?.id) {
      try {
        await pb.collection('excluidos').delete(createdRecord.id)
        console.warn(
          '[transferMemberToExcluidos] Cópia em excluidos (id=' +
            createdRecord.id +
            ') APAGADA porque o delete de members falhou — sem duplicado.',
        )
      } catch (rollbackErr) {
        console.error(
          '[transferMemberToExcluidos] Falha ao apagar cópia em excluidos após delete falho:',
          rollbackErr,
        )
      }
    }
    throw new Error(
      'Não foi possível remover o associado da base ativa (members). Nenhum registro foi criado em excluídos. Erro: ' +
        msgReal,
    )
  }

  return { excluidoId: createdRecord.id }
}

/**
 * Reversão atômica de exclusão (readmissão do associado):
 * 1. Tenta chamar o endpoint de backend transacional `/backend/v1/excluidos/reverter`.
 * 2. Se o endpoint retornar erro de rede/rota, executa fallback transacional create-then-delete:
 *    copia de volta para `members` e, SOMENTE APÓS sucesso, remove de `excluidos`.
 */
export async function revertExclusao(params: {
  excluidoId: string
  operadorNome?: string
}): Promise<{ memberId: string }> {
  const { excluidoId, operadorNome } = params

  if (!excluidoId) {
    throw new Error('ID do registro de excluído é obrigatório.')
  }

  // 1. Tentar endpoint dedicado atômico no backend
  try {
    const res = await pb.send<{ success: boolean; memberId: string; error?: string }>(
      '/backend/v1/excluidos/reverter',
      {
        method: 'POST',
        body: {
          excluidoId,
        },
      },
    )
    if (res && res.success) {
      return { memberId: res.memberId }
    }
    if (res && res.error) {
      throw new Error(res.error)
    }
  } catch (backendErr: unknown) {
    const errMsg = backendErr instanceof Error ? backendErr.message : String(backendErr)
    // Se o backend retornou mensagem de conflito ou regra de negócio, propaga imediatamente
    if (
      errMsg.includes('Já existe um associado') ||
      errMsg.includes('não autorizado') ||
      errMsg.includes('não encontrado')
    ) {
      throw backendErr
    }
    console.warn(
      '[revertExclusao] Endpoint dedicado falhou ou não respondeu, usando fallback create-then-delete:',
      backendErr,
    )
  }

  // 2. Fallback create-then-delete no cliente
  const exc = await pb.collection('excluidos').getOne<Excluido>(excluidoId)
  if (!exc) {
    throw new Error('Registro de excluído não localizado.')
  }

  // Verificar se já existe associado ativo com o mesmo CPF
  if (exc.cpf) {
    const cleanCpf = normalizeCpf(exc.cpf)
    try {
      const existing = await pb.collection('members').getFirstListItem(`cpf = '${cleanCpf}'`)
      if (existing) {
        throw new Error(`Já existe associado ativo com este CPF (${cleanCpf}).`)
      }
    } catch (checkErr: unknown) {
      const msg = checkErr instanceof Error ? checkErr.message : String(checkErr)
      if (msg.includes('Já existe')) throw checkErr
    }
  }

  const nowIso = new Date().toISOString()
  const operador = operadorNome || 'Sistema'

  const memberPayload: Partial<Member> = {
    controle: exc.controle,
    categoria: exc.categoria,
    cpf: exc.cpf,
    nome: exc.nome,
    dtanasc: exc.dtanasc,
    endereco: exc.endereco,
    numero: exc.numero,
    bairro: exc.bairro,
    compl: exc.compl,
    cidade: exc.cidade,
    estado: exc.estado,
    cep: exc.cep,
    telefone: exc.telefone,
    email: exc.email,
    formadesconto: exc.formadesconto,
    banco: exc.banco,
    agencia: exc.agencia,
    dgagen: exc.dgagen,
    conta: exc.conta,
    dgconta: exc.dgconta,
    valormensal: exc.valormensal,
    adesao: exc.adesao,
    motivo_exclusao: '',
    data_exclusao: '',
    data_inclusao: exc.data_inclusao || nowIso,
    usuario_inclusao: exc.usuario_inclusao || operador,
    usuario_alteracao: `${operador} (Reversão de Exclusão)`,
    data_alteracao: nowIso,
    direito_seguro: exc.direito_seguro,
    NUAvebcSCC: exc.NUAvebcSCC,
    NumCtrlConsigrio: exc.NumCtrlConsigrio,
    captacao: exc.captacao,
    vinculo: exc.vinculo || 'associado',
    usuario_sistema: exc.usuario_sistema,
    perfil: exc.perfil,
  }

  // ETAPA 1: Recriar em members
  const restoredMember = await pb.collection('members').create<Member>(memberPayload)

  // ETAPA 2: SOMENTE APÓS SUCESSO, remover de excluidos
  try {
    await pb.collection('excluidos').delete(exc.id)
  } catch (delErr) {
    console.error('Falha ao remover de excluidos após restauração em members:', delErr)
    throw new Error(
      'Associado foi reintegrado ao quadro ativo, mas ocorreu falha ao remover o registro histórico da base de excluídos.',
    )
  }

  return { memberId: restoredMember.id }
}

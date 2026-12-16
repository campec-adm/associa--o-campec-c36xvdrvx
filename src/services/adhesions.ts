import pb from '@/lib/pocketbase/client'
import { AdhesionRequest, Member, AdhesionDependentItem } from '@/types/association'
import { normalizeCpf, normalizeControle, normalizeNameComparable } from '@/lib/cpf'
import { createDependent, updateDependent, getDependentsByMemberCpf } from '@/services/dependents'
import { Dependent } from '@/types/association'
import { createMember, updateMember } from '@/services/members'
import { toPublicBackendUrl } from '@/lib/publicUrls'

import { createSystemNotification, resolveSystemNotifications } from '@/services/notifications'

export interface CheckCpfResponse {
  status: 'new_applicant' | 'existing_member' | 'excluded_member' | 'pending_analysis'
  mode?: 'adesao' | 'recadastramento'
  origin?: 'members' | 'excluidos' | 'novo'
  cpf?: string
  message?: string
  requestId?: string
  created?: string
  member?: Partial<Member>
  dependents?: AdhesionDependentItem[]
}

export interface SubmitAdhesionInput {
  modo: 'adesao' | 'recadastramento'
  cpf: string
  nome: string
  dtanasc?: string
  telefone?: string
  email?: string
  categoria?: number
  endereco?: string
  numero?: string
  compl?: string
  bairro?: string
  cidade?: string
  estado?: string
  cep?: string
  formadesconto?: number
  banco?: string
  agencia?: string
  dgagen?: string
  conta?: string
  dgconta?: string
  dependentes: AdhesionDependentItem[]
  declaracao_maior_70: boolean
  declaracao_estatuto: boolean
  direito_seguro?: string
  /** Valor mensal vigente a gravar no cadastro (padrão 105; editável no balcão) */
  valormensal?: number
  assinaturaFile?: File | Blob
  documentoFotoFile?: File
  selfieDocumentoFile?: File
}

/**
 * Consulta status do CPF para adesão ou recadastramento
 */
export async function checkCpfAdhesion(cpf: string): Promise<CheckCpfResponse> {
  const cleanCpf = normalizeCpf(cpf)
  if (!cleanCpf || cleanCpf.length < 11) {
    throw new Error('CPF inválido ou incompleto.')
  }

  const res = await pb.send<CheckCpfResponse>('/backend/v1/adhesions/check-cpf', {
    method: 'GET',
    query: { cpf: cleanCpf },
  })

  return res
}

/**
 * Envia o formulário público como FormData (multipart) em uma única requisição,
 * evitando problemas de rate limit do PocketBase.
 */
export async function submitAdhesionRequest(input: SubmitAdhesionInput): Promise<AdhesionRequest> {
  const cleanCpf = normalizeCpf(input.cpf)
  const formData = new FormData()

  formData.append('modo', input.modo)
  formData.append('status', 'pendente')
  formData.append('cpf', cleanCpf)
  formData.append('nome', input.nome.trim().toUpperCase())

  if (input.dtanasc) formData.append('dtanasc', input.dtanasc)
  if (input.telefone) formData.append('telefone', input.telefone)
  if (input.email) formData.append('email', input.email.trim().toLowerCase())
  if (input.categoria) formData.append('categoria', String(input.categoria))

  if (input.endereco) formData.append('endereco', input.endereco.trim())
  if (input.numero) formData.append('numero', input.numero.trim())
  if (input.compl) formData.append('compl', input.compl.trim())
  if (input.bairro) formData.append('bairro', input.bairro.trim())
  if (input.cidade) formData.append('cidade', input.cidade.trim())
  if (input.estado) formData.append('estado', input.estado.trim().toUpperCase())
  if (input.cep) formData.append('cep', input.cep.trim())

  if (input.formadesconto) formData.append('formadesconto', String(input.formadesconto))
  if (input.formadesconto === 2) {
    if (input.banco) formData.append('banco', input.banco.trim())
    if (input.agencia) formData.append('agencia', input.agencia.trim())
    if (input.dgagen) formData.append('dgagen', input.dgagen.trim())
    if (input.conta) formData.append('conta', input.conta.trim())
    if (input.dgconta) formData.append('dgconta', input.dgconta.trim())
  }

  formData.append('dependentes_json', JSON.stringify(input.dependentes || []))
  formData.append('declaracao_maior_70', String(input.declaracao_maior_70))
  formData.append('declaracao_estatuto', String(input.declaracao_estatuto))
  if (input.direito_seguro) {
    formData.append('direito_seguro', input.direito_seguro)
  }
  formData.append('data_preenchimento', new Date().toISOString())

  if (input.assinaturaFile) {
    formData.append('assinatura_arquivo', input.assinaturaFile, `assinatura_${cleanCpf}.png`)
  }
  if (input.documentoFotoFile) {
    formData.append('documento_foto', input.documentoFotoFile)
  }
  if (input.selfieDocumentoFile) {
    formData.append('selfie_documento', input.selfieDocumentoFile)
  }

  const created = await pb.collection('adhesion_requests').create<AdhesionRequest>(formData)

  // Notificar Atendentes e Admin sobre nova ficha pendente de revisão
  try {
    const modoNome = input.modo === 'adesao' ? 'Nova Adesão' : 'Atualização Cadastral'
    await createSystemNotification({
      tipo: 'adhesion',
      titulo: `${modoNome} — ${input.nome.trim().toUpperCase()}`,
      mensagem: `Nova ficha enviada pelo associado. Aguardando conferência e revisão documental da Atendente.`,
      detalhe: `CPF: ${cleanCpf}`,
      link: `/adesoes?ficha=${created.id}`,
      destinatario_perfil: 'atendente',
      registro_id: created.id,
      estagio: 'pendente',
    })
  } catch (notifErr) {
    console.warn('Erro ao criar notificação de nova ficha:', notifErr)
  }

  return created
}

/**
 * Retorna URL de um arquivo da adhesion_request
 */
export function getAdhesionFileUrl(record: AdhesionRequest, filename?: string): string {
  if (!filename) return ''
  // Deve retornar SEMPRE uma URL absoluta da origem real do backend (abrível em nova aba).
  // Se algo sair relativo, o roteador da SPA interpretaria como rota interna (erro 404).
  return toPublicBackendUrl(pb.files.getURL(record, filename))
}

export interface GetAdhesionsParams {
  page?: number
  perPage?: number
  search?: string
  status?: string
  modo?: string
  sort?: string
}

/**
 * Lista candidaturas na fila interna (admin / analista)
 */
export async function getAdhesionRequests({
  page = 1,
  perPage = 20,
  search = '',
  status = 'todos',
  modo = 'todos',
  sort = '-created',
}: GetAdhesionsParams = {}) {
  const filters: string[] = []

  if (search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    const digits = s.replace(/\D/g, '')
    if (digits.length >= 3) {
      filters.push(`(nome ~ '${s}' || cpf ~ '${digits}' || email ~ '${s}')`)
    } else {
      filters.push(`(nome ~ '${s}' || email ~ '${s}')`)
    }
  }

  if (status && status !== 'todos') {
    filters.push(`status = '${status}'`)
  }

  if (modo && modo !== 'todos') {
    filters.push(`modo = '${modo}'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('adhesion_requests').getList<AdhesionRequest>(page, perPage, {
    filter,
    sort,
  })
}

/**
 * Busca detalhe de uma candidatura
 */
export async function getAdhesionRequestById(id: string): Promise<AdhesionRequest> {
  return await pb.collection('adhesion_requests').getOne<AdhesionRequest>(id)
}

/**
 * Estágio 1: Revisão pelo atendente.
 * Valida documentos e avança para 'revisada', notificando analistas e admins para a 1ª aprovação.
 * NENHUM registro de member, dependent ou document é criado/modificado nesta etapa.
 */
export async function reviewAdhesionRequest(
  id: string,
  userName: string,
  observacao?: string,
): Promise<AdhesionRequest> {
  // 1. Resolver notificações anteriores do estágio 'pendente' (limpa sino da atendente)
  await resolveSystemNotifications({
    registroId: id,
    estagio: 'pendente',
    tipo: 'adhesion',
  })

  // 2. Atualizar ficha para status 'revisada'
  const updated = await pb.collection('adhesion_requests').update<AdhesionRequest>(id, {
    status: 'revisada',
    revisado_por: userName,
    data_revisao: new Date().toISOString(),
    revisao_observacao: (observacao || '').trim(),
  })

  // 3. Criar notificação do próximo estágio para os Analistas e Administradores (1ª Aprovação)
  try {
    const modoNome = updated.modo === 'adesao' ? 'Adesão' : 'Atualização'
    await createSystemNotification({
      tipo: 'adhesion',
      titulo: `1ª Aprovação: ${modoNome} — ${updated.nome}`,
      mensagem: `Ficha revisada por ${userName}. Aguardando análise e 1ª Aprovação técnica (Analista/Admin).`,
      detalhe: `Revisado por ${userName}`,
      link: `/adesoes?ficha=${updated.id}`,
      destinatario_perfil: 'analista',
      registro_id: updated.id,
      estagio: 'revisada',
    })
  } catch (notifErr) {
    console.warn('Erro ao notificar 1ª aprovação de adesão:', notifErr)
  }

  return updated
}

/**
 * Estágio 2: 1ª Aprovação por analista ou admin.
 * Registra a aprovação técnica e avança para 'aprovada_1', notificando admins/analistas para homologação.
 * NENHUM registro de member, dependent ou document é criado/modificado nesta etapa.
 */
export async function approveFirstStageAdhesion(
  id: string,
  userName: string,
  observacao?: string,
): Promise<AdhesionRequest> {
  // 1. Resolver notificações anteriores do estágio 'revisada' (limpa sino do analista)
  await resolveSystemNotifications({
    registroId: id,
    estagio: 'revisada',
    tipo: 'adhesion',
  })

  // 2. Atualizar ficha para status 'aprovada_1'
  const updated = await pb.collection('adhesion_requests').update<AdhesionRequest>(id, {
    status: 'aprovada_1',
    aprovacao1_status: 'aprovada',
    aprovacao1_por: userName,
    aprovacao1_data: new Date().toISOString(),
    aprovacao1_observacao: (observacao || '').trim(),
  })

  // 3. Criar notificação para Administrador para Homologação Final (2ª Aprovação)
  // + cópia ESPELHADA para o Analista (0.0.458), que também homologa (padrão 0.0.454).
  try {
    const modoNome = updated.modo === 'adesao' ? 'Adesão' : 'Atualização'
    await createSystemNotification({
      tipo: 'adhesion',
      titulo: `Homologação: ${modoNome} — ${updated.nome}`,
      mensagem: `1ª Aprovação emitida por ${userName}. Aguardando homologação definitiva (Administrador/Analista).`,
      detalhe: `1ª Aprovação por ${userName}`,
      link: `/adesoes?ficha=${updated.id}`,
      destinatario_perfil: 'admin',
      registro_id: updated.id,
      estagio: 'aprovada_1',
    })
    await createSystemNotification({
      tipo: 'adhesion',
      titulo: `Homologação: ${modoNome} — ${updated.nome}`,
      mensagem: `1ª Aprovação emitida por ${userName}. Aguardando homologação definitiva (Analista/Admin).`,
      detalhe: `1ª Aprovação por ${userName}`,
      link: `/adesoes?ficha=${updated.id}`,
      destinatario_perfil: 'analista',
      registro_id: updated.id,
      estagio: 'aprovada_1',
    })
  } catch (notifErr) {
    console.warn('Erro ao notificar homologação de adesão:', notifErr)
  }

  return updated
}

/**
 * Estágio 3: 2ª Aprovação / Homologação (perfis Admin ou Analista).
 * ÚNICA etapa que grava no banco:
 * - Se modo === 'adesao': cria novo registro em `members` (ou se reingresso de excluído, remove de `excluidos` e cria/reintegra em `members`)
 * - Se modo === 'recadastramento': atualiza o associado existente (preservando o direito_seguro adquirido)
 * - Cria dependentes/beneficiários na tabela `dependents`
 * - Gera a Ficha em PDF e arquiva na pasta `documents` do associado
 * - Atualiza o status da candidatura para 'aprovada' com auditoria da 2ª aprovação
 */
export async function approveAdhesionRequest(
  request: AdhesionRequest,
  userName: string,
  observacao?: string,
  valormensal?: number,
): Promise<{ memberId: string; billingError?: string }> {
  const cleanCpf = normalizeCpf(request.cpf)

  // 1. Definir regra do direito_seguro:
  // - Em nova adesão: o valor gravado na adesão (ou calculado a partir de dtanasc se ausente) flui para o cadastro.
  // - Em recadastramento / associado existente: NUNCA alterar ou recalcular o direito_seguro do associado (direito adquirido).
  let direitoSeguro = request.direito_seguro || 'S'
  if (request.modo === 'adesao') {
    if (request.direito_seguro === 'S' || request.direito_seguro === 'N') {
      direitoSeguro = request.direito_seguro
    } else if (request.dtanasc) {
      const birthDate = new Date(request.dtanasc)
      const today = new Date()
      let age = today.getFullYear() - birthDate.getFullYear()
      const m = today.getMonth() - birthDate.getMonth()
      if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        age--
      }
      direitoSeguro = age >= 70 ? 'N' : 'S'
    }
  }

  // 2. Preparar dados para salvar em members
  const memberData: Partial<Member> = {
    cpf: cleanCpf,
    nome: request.nome.trim().toUpperCase(),
    dtanasc: request.dtanasc,
    telefone: request.telefone,
    email: request.email ? request.email.trim().toLowerCase() : '',
    categoria: request.categoria || 6,
    endereco: request.endereco,
    numero: request.numero,
    compl: request.compl,
    bairro: request.bairro,
    cidade: request.cidade,
    estado: request.estado,
    cep: request.cep,
    formadesconto: request.formadesconto || 3,
    vinculo: 'associado',
    // Valor mensal vigente no cadastro do novo associado (editável no balcão
    // pelo cadastro; não altera o valor da cobrança, que é gerado à parte).
    valormensal:
      valormensal && valormensal > 0
        ? valormensal
        : request.valormensal && request.valormensal > 0
          ? request.valormensal
          : 105,
  }

  // Ficha pública de adesão nunca concede acesso de sistema por padrão
  if (request.modo === 'adesao') {
    memberData.usuario_sistema = false
    memberData.perfil = undefined
    memberData.direito_seguro = direitoSeguro
  }
  // No caso de recadastramento, NÃO definimos memberData.direito_seguro, mantendo o valor existente intocado no banco!
  if (request.formadesconto === 2) {
    memberData.banco = request.banco
    memberData.agencia = request.agencia
    memberData.dgagen = request.dgagen
    memberData.conta = request.conta
    memberData.dgconta = request.dgconta
  }

  let finalMemberId = ''

  // Buscar se o associado já existe
  let existingMember: Member | null = null
  try {
    existingMember = await pb.collection('members').getFirstListItem<Member>(`cpf ~ '${cleanCpf}'`)
  } catch (_) {
    // Não existe
  }

  if (existingMember) {
    memberData.usuario_alteracao = userName
    memberData.data_alteracao = new Date().toISOString()
    // Associado já existente com valor próprio (ex: R$ 96 legado ou acima por
    // opção de seguro): NUNCA sobrescrever o valormensal adquirido.
    if ((existingMember.valormensal ?? 0) > 0) {
      delete memberData.valormensal
    }
    // Se for adesão mesmo existindo member, atualiza mantendo o direito_seguro da adesão
    const updated = await updateMember(existingMember.id, memberData)
    finalMemberId = updated.id
  } else {
    // Se for nova adesão de associado que estava em excluidos, remover da coleção excluidos
    try {
      const excluidoRec = await pb.collection('excluidos').getFirstListItem(`cpf ~ '${cleanCpf}'`)
      if (excluidoRec) {
        if (excluidoRec.controle && !memberData.controle) {
          memberData.controle = excluidoRec.controle
        }
        await pb.collection('excluidos').delete(excluidoRec.id)
      }
    } catch (_) {
      // Não estava em excluidos, segue fluxo normal
    }

    memberData.adesao = new Date().toISOString()
    memberData.data_inclusao = new Date().toISOString()
    memberData.usuario_inclusao = userName
    const created = await createMember(memberData)
    finalMemberId = created.id
  }

  // 3. Gravar Dependentes/Beneficiários vinculados com LÓGICA UPSERT:
  // Para cada dependente da ficha:
  // - Buscar dependente existente do MESMO associado por CPF do dependente (se preenchido e válido com 11 dígitos);
  // - Se o dependente não tiver CPF ou não encontrar por CPF: buscar por nome (sem acentos, sem maiúsc/minúsc, sem espaços extras);
  // - Encontrando -> ATUALIZA os campos do registro existente (não duplica);
  // - Não encontrando -> CADASTRA novo registro.
  if (request.dependentes_json && Array.isArray(request.dependentes_json)) {
    // Buscar dependentes já vinculados ao associado na base
    let existingDepsForMember: Dependent[] = []
    try {
      existingDepsForMember = await getDependentsByMemberCpf(cleanCpf)
    } catch (fetchDepsErr) {
      console.warn('Falha ao consultar dependentes existentes do titular:', fetchDepsErr)
    }

    // Mapa para rastrear dependentes já processados nesta mesma homologação e evitar duplicatas dentro da mesma ficha
    const processedDepIds = new Set<string>()

    for (const dep of request.dependentes_json) {
      if (dep.nome && dep.nome.trim()) {
        const rawDate = dep.data_nascimento || dep.dtanasc || ''
        const dateIso = rawDate
          ? rawDate.includes('T')
            ? rawDate
            : `${rawDate.split(' ')[0]} 00:00:00.000Z`
          : undefined

        const depCpfClean = dep.cpf_dep ? normalizeCpf(dep.cpf_dep) : ''
        const depNameComp = normalizeNameComparable(dep.nome)

        // 1. Procurar por CPF do dependente
        let matchedDep: Dependent | undefined
        if (depCpfClean && depCpfClean.length === 11) {
          matchedDep = existingDepsForMember.find((existing) => {
            if (processedDepIds.has(existing.id)) return false
            const existingCpf = normalizeCpf(existing.cpf_dep)
            return existingCpf && existingCpf === depCpfClean
          })
        }

        // 2. Se não encontrou por CPF (ou sem CPF), procurar por nome normalizado
        if (!matchedDep && depNameComp) {
          matchedDep = existingDepsForMember.find((existing) => {
            if (processedDepIds.has(existing.id)) return false
            const existingNameComp = normalizeNameComparable(existing.nome)
            return existingNameComp === depNameComp
          })
        }

        const payload: Partial<Dependent> = {
          cpf_titular: cleanCpf,
          cpf_dep: depCpfClean,
          nome: dep.nome.trim().toUpperCase(),
          data_nascimento: dateIso,
          grau_parentesco: dep.grau_parentesco || 'O',
          situacao: dep.situacao || 'D',
          email: dep.email ? dep.email.trim() : '',
          telefone: dep.telefone ? dep.telefone.trim() : '',
        }

        try {
          if (matchedDep) {
            // ATUALIZA dependente existente
            const updated = await updateDependent(matchedDep.id, payload)
            processedDepIds.add(updated.id)
            // Atualizar no array local para próximas iterações
            const idx = existingDepsForMember.findIndex((d) => d.id === matchedDep!.id)
            if (idx >= 0) existingDepsForMember[idx] = updated
          } else {
            // CADASTRA novo dependente
            const created = await createDependent(payload)
            processedDepIds.add(created.id)
            existingDepsForMember.push(created)
          }
        } catch (depErr) {
          console.warn('Erro ao processar dependente (upsert) na homologação:', depErr)
        }
      }
    }
  }

  // 4. Atualizar o registro da solicitação para aprovada (com auditoria de 2ª aprovação / homologação)
  const decisionDateIso = new Date().toISOString()
  const updatedRequest = await pb
    .collection('adhesion_requests')
    .update<AdhesionRequest>(request.id, {
      status: 'aprovada',
      decidido_por: userName,
      data_decisao: decisionDateIso,
      aprovacao2_status: 'aprovada',
      aprovacao2_por: userName,
      aprovacao2_data: decisionDateIso,
      aprovacao2_observacao: (observacao || '').trim(),
    })

  // 4.1. Resolver todas as notificações ativas desta ficha no sino
  await resolveSystemNotifications({
    registroId: request.id,
    tipo: 'adhesion',
  })

  // 5. (Arquivamento da ficha é responsabilidade do hook server-side no CREATE — snapshot imutável do envio)

  // 6. FRENTE 1: Processar Regra da Adesão (vigente a partir de 01/11/2026, não retroativa)
  // Se adesão do dia 1 ao 15 -> gera lançamento da competência de adesão e boleto imediato no Asaas (venc. 3 dias)
  // Se dia 16 em diante -> nenhuma cobrança no mês M; primeira competência é M+1
  if (request.modo === 'adesao' && finalMemberId) {
    try {
      await pb.send('/backend/v1/adhesions/process-adhesion-billing', {
        method: 'POST',
        body: { member_id: finalMemberId },
      })
    } catch (billErr) {
      // FALHA NUNCA MAIS SILENCIOSA (0.0.452):
      // - surfaced para a tela via return (aviso em destaque no modal de homologação)
      // - notificação no sino (system_notifications) para diretoria/admin,
      //   para que a cobrança de adesão pendente seja reprocessada manualmente.
      const msgErro =
        billErr && typeof (billErr as { message?: unknown }).message === 'string'
          ? (billErr as { message: string }).message
          : 'Erro desconhecido'
      console.error('FALHA ao processar cobrança imediata de adesão:', billErr)
      try {
        await createSystemNotification({
          tipo: 'adhesion',
          titulo: `Cobrança de Adesão FALHOU — ${request.nome}`,
          mensagem: `O boleto de adesão NÃO foi gerado no Asaas (falha na chamada de cobrança após a homologação). Reprocessar em /adesoes ou aguardar regeneração. Erro: ${msgErro}`,
          detalhe: `Homologação por ${userName} em ${new Date().toLocaleString('pt-BR')}`,
          link: `/adesoes?ficha=${request.id}`,
          destinatario_perfil: 'diretoria',
          registro_id: request.id,
          estagio: 'cobranca_falhou',
          dados_json: {
            member_id: finalMemberId,
            acao: 'reprocessar_cobranca_adesao',
          },
        })
      } catch (notifErr) {
        console.error('Falha ao criar notificação de cobrança de adesão falhada:', notifErr)
      }
      return { memberId: finalMemberId, billingError: msgErro }
    }
  }

  return { memberId: finalMemberId, billingError: undefined }
}

/**
 * Rejeita uma candidatura com justificativa obrigatória
 */
export async function rejectAdhesionRequest(
  id: string,
  motivo: string,
  userName: string,
): Promise<AdhesionRequest> {
  if (!motivo.trim()) {
    throw new Error('O motivo da rejeição é obrigatório.')
  }

  // 1. Resolver todas as notificações ativas desta ficha no sino de quem estava analisando
  await resolveSystemNotifications({
    registroId: id,
    tipo: 'adhesion',
  })

  const updated = await pb.collection('adhesion_requests').update<AdhesionRequest>(id, {
    status: 'rejeitada',
    motivo_rejeicao: motivo.trim(),
    decidido_por: userName,
    data_decisao: new Date().toISOString(),
  })

  // 2. Notificar Atendente e Admin sobre a rejeição para ciência
  try {
    const modoNome = updated.modo === 'adesao' ? 'Adesão' : 'Atualização'
    await createSystemNotification({
      tipo: 'adhesion',
      titulo: `Ficha Rejeitada: ${modoNome} — ${updated.nome}`,
      mensagem: `Rejeitada por ${userName}. Motivo: ${motivo.trim()}`,
      detalhe: `Rejeição em ${new Date().toLocaleDateString('pt-BR')}`,
      link: `/adesoes?ficha=${updated.id}`,
      destinatario_perfil: 'atendente',
      registro_id: updated.id,
      estagio: 'rejeitada',
    })
  } catch (notifErr) {
    console.warn('Erro ao notificar rejeição de adesão:', notifErr)
  }

  return updated
}

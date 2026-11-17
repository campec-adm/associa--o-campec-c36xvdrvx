import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'
import { ServiceItem, ProfessionalSchedule, BenefitRequestTipo } from '@/types/association'
import { validateBenefitDeadlines } from '@/services/benefitRequests'
import { applyWatermarkToImageFile } from '@/lib/watermark'

export interface PortalIdentificarResponse {
  success: boolean
  member?: {
    id: string
    nome: string
    cpf: string
    categoria: number
    adesao?: string
    telefone?: string
    email?: string
  }
  adimplencia?: {
    isAdimplente: boolean
    atrasadosCount: number
    pendentesCount: number
  }
  error?: string
}

export interface PortalAgendarInput {
  cpf: string
  serviceId: string
  dataHora: string
  observacao?: string
  telefone?: string
  email?: string
}

export interface PortalAgendarResponse {
  success: boolean
  message?: string
  appointmentId?: string
  error?: string
}

export interface PortalHorariosDisponiveisResponse {
  success: boolean
  data: string
  serviceId: string
  prestador: string
  tipo: string
  gradeDoDia?: string[]
  horariosDisponiveis: string[]
  ocupados?: string[]
  bloqueados?: string[]
  motivo?: string
  error?: string
}

export interface PortalBenefitInput {
  tipo: BenefitRequestTipo
  memberId: string
  memberCpf: string
  memberNome: string
  memberAdesao?: string
  dataFato: string
  descricaoFato?: string
  valorSolicitado?: number
  // Funeral cônjuge
  nomeConjuge?: string
  cpfConjuge?: string
  dataFalecimento?: string
  // Natalidade
  nomeFilho?: string
  nomeMae?: string
  dataNascimentoFilho?: string
  // Solidariedade
  tipoOcorrencia?: string
  numeroBoletim?: string
  // Dados bancários / PIX para recebimento do auxílio
  banco?: string
  agencia?: string
  conta?: string
  dgconta?: string
  chavePix?: string
  tipoChavePix?: string
  // Documentos anexados
  docSolicitante?: File
  docObito?: File
  docCasamentoUniao?: File
  docNascimento?: File
  docBoletimOcorrencia?: File
  docOutros?: File[]
  assinaturaFile?: File | Blob
}

export interface PortalAtualizacaoCadastralInput {
  cpf: string
  nome: string
  dtanasc?: string
  telefone?: string
  email?: string
  categoria?: number
  valormensal?: number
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
  dependentes?: Array<{
    nome: string
    data_nascimento?: string
    cpf_dep?: string
    grau_parentesco?: string
    situacao?: string
    telefone?: string
    email?: string
  }>
  assinaturaFile?: File | Blob
  documentoFotoFile?: File
  selfieDocumentoFile?: File
}

/**
 * 1. Identificação segura por CPF e Data de Nascimento
 * Chama o endpoint POST /backend/v1/portal/identificar
 */
export async function identificarAssociadoPortal(
  cpf: string,
  dtanasc: string,
): Promise<PortalIdentificarResponse> {
  const cleanCpf = normalizeCpf(cpf)
  if (!cleanCpf || cleanCpf.length !== 11) {
    throw new Error('Informe um CPF válido com 11 dígitos.')
  }
  if (!dtanasc) {
    throw new Error('Informe a data de nascimento.')
  }

  try {
    const res = await pb.send<PortalIdentificarResponse>('/backend/v1/portal/identificar', {
      method: 'POST',
      body: {
        cpf: cleanCpf,
        dtanasc: dtanasc.trim(),
      },
    })
    return res
  } catch (err: unknown) {
    const message =
      (err as { response?: { error?: string }; message?: string })?.response?.error ||
      (err as { message?: string })?.message ||
      'Dados não conferem com nenhum associado ativo.'
    throw new Error(message)
  }
}

/**
 * 2. Buscar serviços disponíveis para agendamento (leitura pública)
 */
export async function getPortalServices(): Promise<ServiceItem[]> {
  try {
    return await pb.collection('services').getFullList<ServiceItem>({
      sort: 'tipo,prestador',
    })
  } catch (err) {
    console.warn('Falha ao buscar serviços:', err)
    return []
  }
}

/**
 * 3. Buscar horários configurados dos profissionais (leitura pública)
 */
export async function getPortalProfessionalSchedules(): Promise<ProfessionalSchedule[]> {
  try {
    return await pb.collection('professional_schedules').getFullList<ProfessionalSchedule>({
      filter: 'ativo = true',
    })
  } catch (err) {
    console.warn('Falha ao buscar agendas de profissionais:', err)
    return []
  }
}

/**
 * 3.1 Consultar horários disponíveis do dia chamando GET /backend/v1/portal/horarios-disponiveis
 * Exclui reservas existentes e bloqueios do profissional
 */
export async function getPortalHorariosDisponiveis(
  serviceId: string,
  dataStr: string,
): Promise<PortalHorariosDisponiveisResponse> {
  if (!serviceId || !dataStr) {
    return {
      success: false,
      data: dataStr,
      serviceId,
      prestador: '',
      tipo: '',
      horariosDisponiveis: [],
      error: 'Serviço e data são obrigatórios.',
    }
  }

  try {
    const res = await pb.send<PortalHorariosDisponiveisResponse>(
      `/backend/v1/portal/horarios-disponiveis?serviceId=${encodeURIComponent(serviceId)}&data=${encodeURIComponent(dataStr)}`,
      { method: 'GET' },
    )
    return res
  } catch (err: unknown) {
    console.warn('[Portal Horários Disponíveis] Erro ao consultar backend:', err)
    const message =
      (err as { response?: { error?: string }; message?: string })?.response?.error ||
      (err as { message?: string })?.message ||
      'Não foi possível consultar os horários disponíveis.'
    return {
      success: false,
      data: dataStr,
      serviceId,
      prestador: '',
      tipo: '',
      horariosDisponiveis: [],
      error: message,
    }
  }
}

/**
 * 4. Agendar serviço pelo portal chamando POST /backend/v1/portal/agendar
 * Grava na fila de atendimentos com origem "Portal"
 */
export async function agendarServicoPortal(
  input: PortalAgendarInput,
): Promise<PortalAgendarResponse> {
  const cleanCpf = normalizeCpf(input.cpf)
  if (!cleanCpf || !input.serviceId || !input.dataHora) {
    throw new Error('Preencha todos os campos obrigatórios do agendamento.')
  }

  try {
    const res = await pb.send<PortalAgendarResponse>('/backend/v1/portal/agendar', {
      method: 'POST',
      body: {
        cpf: cleanCpf,
        serviceId: input.serviceId,
        dataHora: input.dataHora,
        observacao: input.observacao || '',
        telefone: input.telefone || '',
        email: input.email || '',
      },
    })
    return res
  } catch (err: unknown) {
    const message =
      (err as { response?: { error?: string }; message?: string })?.response?.error ||
      (err as { message?: string })?.message ||
      'Não foi possível confirmar o agendamento. Tente novamente mais tarde.'
    throw new Error(message)
  }
}

/**
 * 5. Requerer benefício pelo portal público
 * Envia para benefit_requests com origem "Portal" (via observações / metadados e solicitado_por)
 */
export async function submitBenefitPortal(input: PortalBenefitInput) {
  const cleanCpf = normalizeCpf(input.memberCpf)
  if (!cleanCpf) throw new Error('CPF é obrigatório.')

  // Validação de prazos (180 dias carência, 12 meses / 30 dias prescrição)
  const deadlineCheck = validateBenefitDeadlines(input.tipo, input.memberAdesao, input.dataFato)
  if (!deadlineCheck.isValid) {
    throw new Error(deadlineCheck.errors.join(' | '))
  }

  // Validação estrita de documentos
  if (!input.docSolicitante) {
    throw new Error('Foto do documento de identificação (RG/CNH) é obrigatória.')
  }
  if (!input.assinaturaFile) {
    throw new Error('Assinatura do solicitante é obrigatória.')
  }

  if (input.tipo === 'funeral_conjuge') {
    if (!input.docObito) throw new Error('Certidão de Óbito é obrigatória.')
    if (!input.docCasamentoUniao) {
      throw new Error('Certidão de Casamento ou Declaração de União Estável é obrigatória.')
    }
  } else if (input.tipo === 'natalidade') {
    if (!input.docNascimento) throw new Error('Certidão de Nascimento é obrigatória.')
  } else if (input.tipo === 'solidariedade') {
    if (!input.docBoletimOcorrencia) {
      throw new Error('Boletim de Ocorrência Policial (B.O.) ou Laudo Oficial é obrigatório.')
    }
  }

  // Preparar FormData com marca d'água nos documentos se forem imagens
  const formData = new FormData()
  formData.append('tipo', input.tipo)
  formData.append('status', 'pendente')
  if (input.memberId) formData.append('member', input.memberId)
  formData.append('member_cpf', cleanCpf)
  formData.append('member_nome', input.memberNome.trim().toUpperCase())
  if (input.memberAdesao) formData.append('member_adesao', input.memberAdesao)

  // Metadados de origem "Portal"
  formData.append('solicitado_por', 'Portal do Associado')

  const descOrigem = input.descricaoFato
    ? `[Origem: Portal] ${input.descricaoFato}`
    : '[Origem: Portal] Requerimento enviado pelo Portal do Associado'
  formData.append('descricao_fato', descOrigem)

  formData.append('data_fato', input.dataFato)
  if (input.valorSolicitado && !isNaN(input.valorSolicitado)) {
    formData.append('valor_solicitado', String(input.valorSolicitado))
  }

  // Dados bancários / PIX
  if (input.banco) formData.append('banco', input.banco.trim())
  if (input.agencia) formData.append('agencia', input.agencia.trim())
  if (input.conta) formData.append('conta', input.conta.trim())
  if (input.dgconta) formData.append('dgconta', input.dgconta.trim())
  if (input.chavePix) formData.append('chave_pix', input.chavePix.trim())
  if (input.tipoChavePix) formData.append('tipo_chave_pix', input.tipoChavePix)

  // Campos específicos de cada benefício
  if (input.nomeConjuge) formData.append('nome_conjuge', input.nomeConjuge.trim())
  if (input.cpfConjuge) formData.append('cpf_conjuge', normalizeCpf(input.cpfConjuge))
  if (input.dataFalecimento) formData.append('data_falecimento', input.dataFalecimento)

  if (input.nomeFilho) formData.append('nome_filho', input.nomeFilho.trim())
  if (input.nomeMae) formData.append('nome_mae', input.nomeMae.trim())
  if (input.dataNascimentoFilho) {
    formData.append('data_nascimento_filho', input.dataNascimentoFilho)
  }

  if (input.tipoOcorrencia) formData.append('tipo_ocorrencia', input.tipoOcorrencia.trim())
  if (input.numeroBoletim) formData.append('numero_boletim', input.numeroBoletim.trim())

  // Auditoria de prazos
  formData.append('carencia_dias_cumpridos', String(deadlineCheck.carenciaDiasCumpridos))
  formData.append('carencia_valida', String(deadlineCheck.carenciaOk))
  formData.append('prescricao_dias_decorridos', String(deadlineCheck.prescricaoDiasDecorridos))
  formData.append('prescricao_valida', String(deadlineCheck.prescricaoOk))

  // Marca d'água nos arquivos de imagem
  const applyWm = async (file?: File): Promise<File | undefined> => {
    if (!file) return undefined
    if (file.type.startsWith('image/')) {
      try {
        return await applyWatermarkToImageFile(file, {
          customText: `Uso exclusivo SACCAMPEC · Requerimento de Benefícios (Portal) · ${new Date().toLocaleDateString('pt-BR')}`,
        })
      } catch {
        return file
      }
    }
    return file
  }

  const docSol = await applyWm(input.docSolicitante)
  if (docSol) formData.append('doc_solicitante', docSol)

  const docOb = await applyWm(input.docObito)
  if (docOb) formData.append('doc_obito', docOb)

  const docCas = await applyWm(input.docCasamentoUniao)
  if (docCas) formData.append('doc_casamento_uniao', docCas)

  const docNasc = await applyWm(input.docNascimento)
  if (docNasc) formData.append('doc_nascimento', docNasc)

  const docBo = await applyWm(input.docBoletimOcorrencia)
  if (docBo) formData.append('doc_boletim_ocorrencia', docBo)

  if (input.docOutros && input.docOutros.length > 0) {
    for (const f of input.docOutros) {
      const wmF = await applyWm(f)
      if (wmF) formData.append('doc_outros', wmF)
    }
  }

  if (input.assinaturaFile) {
    formData.append(
      'assinatura_solicitante',
      input.assinaturaFile,
      `assinatura_${cleanCpf}_portal.png`,
    )
  }

  const created = await pb.collection('benefit_requests').create(formData)

  // Notificação para o sino da atendente
  try {
    const notifCol = pb.collection('system_notifications')
    await notifCol.create({
      tipo: 'benefit',
      titulo: `Novo Benefício (Portal) — ${input.memberNome.trim().toUpperCase()}`,
      mensagem: `Requerimento protocolado pelo Portal do Associado. Aguardando triagem.`,
      detalhe: `CPF: ${cleanCpf}`,
      link: `/beneficios?req=${created.id}`,
      destinatario_perfil: 'atendente',
      registro_id: created.id,
      estagio: 'triagem',
    })
  } catch {
    /* intentionally ignored */
  }

  return created
}

/**
 * 6. Solicitar atualização cadastral pelo portal público
 * Cria registro em adhesion_requests (modo: 'recadastramento') com origem "Portal"
 */
export async function submitAtualizacaoCadastralPortal(input: PortalAtualizacaoCadastralInput) {
  const cleanCpf = normalizeCpf(input.cpf)
  if (!cleanCpf || cleanCpf.length !== 11) {
    throw new Error('CPF inválido.')
  }
  if (!input.nome.trim()) {
    throw new Error('Nome é obrigatório.')
  }

  const formData = new FormData()
  formData.append('modo', 'recadastramento')
  formData.append('status', 'pendente')
  formData.append('cpf', cleanCpf)
  formData.append('nome', input.nome.trim().toUpperCase())

  if (input.dtanasc) formData.append('dtanasc', input.dtanasc)
  if (input.telefone) formData.append('telefone', input.telefone.trim())
  if (input.email) formData.append('email', input.email.trim().toLowerCase())
  if (input.categoria) formData.append('categoria', String(input.categoria))

  if (input.endereco) formData.append('endereco', input.endereco.trim())
  if (input.numero) formData.append('numero', input.numero.trim())
  if (input.compl) {
    formData.append('compl', `[Origem: Portal] ${input.compl.trim()}`)
  } else {
    formData.append('compl', '[Origem: Portal]')
  }
  if (input.bairro) formData.append('bairro', input.bairro.trim())
  if (input.cidade) formData.append('cidade', input.cidade.trim())
  if (input.estado) formData.append('estado', input.estado.trim().toUpperCase())
  if (input.cep) formData.append('cep', input.cep.trim())

  if (input.formadesconto) formData.append('formadesconto', String(input.formadesconto))
  // Direito adquirido: preservar o valormensal JÁ gravado no associado em members
  // (modo recadastramento não recalcula valor). Sem isto, o PocketBase grava o
  // padrão 0 e a retaguarda vê 0 na conferência da ficha.
  if (input.valormensal !== undefined) {
    formData.append('valormensal', String(input.valormensal))
  }
  if (input.banco) formData.append('banco', input.banco.trim())
  if (input.agencia) formData.append('agencia', input.agencia.trim())
  if (input.dgagen) formData.append('dgagen', input.dgagen.trim())
  if (input.conta) formData.append('conta', input.conta.trim())
  if (input.dgconta) formData.append('dgconta', input.dgconta.trim())

  formData.append('dependentes_json', JSON.stringify(input.dependentes || []))
  formData.append('declaracao_estatuto', 'true')
  formData.append('data_preenchimento', new Date().toISOString())

  if (input.assinaturaFile) {
    formData.append('assinatura_arquivo', input.assinaturaFile, `assinatura_portal_${cleanCpf}.png`)
  }
  if (input.documentoFotoFile) {
    formData.append('documento_foto', input.documentoFotoFile)
  }
  if (input.selfieDocumentoFile) {
    formData.append('selfie_documento', input.selfieDocumentoFile)
  }

  const created = await pb.collection('adhesion_requests').create(formData)

  // Notificar Atendentes no sino
  try {
    const notifCol = pb.collection('system_notifications')
    await notifCol.create({
      tipo: 'adhesion',
      titulo: `Atualização Cadastral (Portal) — ${input.nome.trim().toUpperCase()}`,
      mensagem: `Solicitação de atualização cadastral enviada pelo Portal do Associado.`,
      detalhe: `CPF: ${cleanCpf}`,
      link: `/adesoes?ficha=${created.id}`,
      destinatario_perfil: 'atendente',
      registro_id: created.id,
      estagio: 'pendente',
    })
  } catch {
    /* intentionally ignored */
  }

  return created
}

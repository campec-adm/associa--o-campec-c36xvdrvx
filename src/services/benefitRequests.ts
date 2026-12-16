import pb from '@/lib/pocketbase/client'
import {
  BenefitRequest,
  BenefitRequestTipo,
  BenefitRequestStatus,
  BenefitTriagemStatus,
  AssociationDocument,
} from '@/types/association'
import { normalizeCpf } from '@/lib/cpf'
import { applyWatermarkToImageFile } from '@/lib/watermark'
import { toPublicBackendUrl } from '@/lib/publicUrls'
import { createSystemNotification, resolveSystemNotifications } from '@/services/notifications'

export interface DeadlinesValidationResult {
  carenciaOk: boolean
  carenciaDiasCumpridos: number
  carenciaDiasExigidos: number
  carenciaDataLimite: Date | null
  prescricaoOk: boolean
  prescricaoDiasDecorridos: number
  prescricaoLimiteDiasOuMeses: string
  prescricaoDataLimite: Date | null
  isValid: boolean
  errors: string[]
}

/**
 * Dados cadastrais oficiais da SACCAMPEC para formulários impressos e cabeçalhos oficiais.
 */
export const SACCAMPEC_INFO = {
  nome: 'SACCAMPEC — ASSOCIAÇÃO BENEFICENTE DOS POLICIAIS MILITARES',
  sigla: 'SACCAMPEC',
  subtitulo: 'Entidade de Assistência Social e Benefícios sem Fins Lucrativos',
  cnpj: '12.345.678/0001-90',
  endereco: 'Rua das Palmeiras, 150 - Centro',
  cidadeUf: 'São Paulo - SP',
  cep: '01000-000',
  telefone: '(11) 3222-1000',
  whatsapp: '(11) 98765-4321',
  email: 'contato@saccampec.com.br',
  logoUrl: '/logo-campec.png',
}

/**
 * Nomes e metadados dos tipos de auxílio
 */
export const BENEFIT_TYPE_LABELS: Record<
  BenefitRequestTipo,
  {
    tituloOficial: string
    nomeCurto: string
    descricao: string
    documentosExigidos: string[]
    prazoPrescricaoDesc: string
  }
> = {
  funeral_conjuge: {
    tituloOficial: 'REQUERIMENTO DE AUXÍLIO FUNERAL DO CÔNJUGE',
    nomeCurto: 'Auxílio Funeral do Cônjuge',
    descricao:
      'Benefício assistencial aos custos e amparo funeral pelo falecimento de cônjuge ou companheiro(a) em união estável.',
    documentosExigidos: [
      'Documento de identificação do titular (com foto)',
      'Certidão de Óbito do cônjuge',
      'Certidão de Casamento ou Declaração de União Estável',
    ],
    prazoPrescricaoDesc: '12 meses a contar da data de falecimento',
  },
  natalidade: {
    tituloOficial: 'REQUERIMENTO DE AUXÍLIO NATALIDADE',
    nomeCurto: 'Auxílio Natalidade',
    descricao:
      'Benefício pecuniário de comemoração e amparo pelo nascimento de filho(a) de associado titular.',
    documentosExigidos: [
      'Documento de identificação do titular (com foto)',
      'Certidão de Nascimento da criança',
    ],
    prazoPrescricaoDesc: '12 meses a contar da data do nascimento',
  },
  solidariedade: {
    tituloOficial: 'REQUERIMENTO DE AUXÍLIO SOLIDARIEDADE',
    nomeCurto: 'Auxílio Solidariedade',
    descricao:
      'Amparo financeiro emergencial e solidário para situações extraordinárias, sinistros ou perdas comprovadas.',
    documentosExigidos: [
      'Documento de identificação do titular (com foto)',
      'Boletim de Ocorrência Policial (B.O.) ou Laudo Oficial',
    ],
    prazoPrescricaoDesc: '30 dias a contar da data do fato/ocorrência',
  },
  funeral_titular: {
    tituloOficial: 'COMUNICADO DE FALECIMENTO DO TITULAR — EXCLUSÃO DO QUADRO PENDENTE',
    nomeCurto: 'Auxílio Funeral do Titular',
    descricao:
      'Registro do falecimento para exclusão do quadro associativo e disponibilização dos 3 formulários Icatu (Aviso de Sinistro, Declaração de Herdeiros Legais e Autorização de Pagamento PF) para preenchimento pelo solicitante e envio à seguradora.',
    documentosExigidos: [
      'Documentos e formulários são de responsabilidade exclusiva do solicitante junto à corretora',
    ],
    prazoPrescricaoDesc: '12 meses a contar da data de falecimento',
  },
}

/**
 * Validador estrito de prazos estatutários:
 * 1. CARÊNCIA: 180 dias contados da DATA DE ADESÃO do associado.
 *    O fato gerador deve ocorrer APÓS cumprir os 180 dias de filiação.
 * 2. PRESCRIÇÃO:
 *    - Funeral do cônjuge e Natalidade: até 12 meses (365 dias) a contar do fato.
 *    - Solidariedade: até 30 dias a contar da data do fato.
 */
export function validateBenefitDeadlines(
  tipo: BenefitRequestTipo,
  dataAdesaoStr?: string | null,
  dataFatoStr?: string | null,
  dataSolicitacao: Date = new Date(),
): DeadlinesValidationResult {
  const errors: string[] = []

  if (!dataFatoStr) {
    return {
      carenciaOk: false,
      carenciaDiasCumpridos: 0,
      carenciaDiasExigidos: 180,
      carenciaDataLimite: null,
      prescricaoOk: false,
      prescricaoDiasDecorridos: 0,
      prescricaoLimiteDiasOuMeses: tipo === 'solidariedade' ? '30 dias' : '12 meses',
      prescricaoDataLimite: null,
      isValid: false,
      errors: ['Data do fato não informada.'],
    }
  }

  // Parse das datas zerando hora para comparação em dias corridos
  const [fAno, fMes, fDia] = dataFatoStr.split('-').map(Number)
  const dataFato = new Date(fAno, (fMes || 1) - 1, fDia || 1, 0, 0, 0, 0)

  const hoje = new Date(
    dataSolicitacao.getFullYear(),
    dataSolicitacao.getMonth(),
    dataSolicitacao.getDate(),
    0,
    0,
    0,
    0,
  )

  // 1. CARÊNCIA (180 dias da adesão)
  let carenciaOk = true
  let carenciaDiasCumpridos = 0
  let carenciaDataLimite: Date | null = null

  if (!dataAdesaoStr) {
    carenciaOk = false
    errors.push(
      'Data de adesão do associado não cadastrada no sistema. Não é possível verificar o cumprimento da carência de 180 dias.',
    )
  } else {
    const [aAno, aMes, aDia] = dataAdesaoStr.split('-').map(Number)
    const dataAdesao = new Date(aAno, (aMes || 1) - 1, aDia || 1, 0, 0, 0, 0)

    // Data em que completou a carência: adesão + 180 dias
    carenciaDataLimite = new Date(dataAdesao.getTime() + 180 * 24 * 60 * 60 * 1000)

    const diffMs = dataFato.getTime() - dataAdesao.getTime()
    carenciaDiasCumpridos = Math.floor(diffMs / (1000 * 60 * 60 * 24))

    if (carenciaDiasCumpridos < 180) {
      carenciaOk = false
      const carenciaFormatada = carenciaDataLimite.toLocaleDateString('pt-BR')
      errors.push(
        `CARÊNCIA NÃO CUMPRIDA: O fato ocorreu com apenas ${carenciaDiasCumpridos} dia(s) de filiação. O estatuto exige 180 dias de carência a contar da data de adesão (carência seria cumprida somente em ${carenciaFormatada}).`,
      )
    }
  }

  // 2. PRESCRIÇÃO DA SOLICITAÇÃO DO FATO
  let prescricaoOk = true
  const diffPrescricaoMs = hoje.getTime() - dataFato.getTime()
  const prescricaoDiasDecorridos = Math.max(0, Math.floor(diffPrescricaoMs / (1000 * 60 * 60 * 24)))

  let prescricaoDataLimite: Date | null = null
  let limiteDesc = ''

  if (tipo === 'solidariedade') {
    limiteDesc = '30 dias'
    prescricaoDataLimite = new Date(dataFato.getTime() + 30 * 24 * 60 * 60 * 1000)
    if (prescricaoDiasDecorridos > 30) {
      prescricaoOk = false
      const limiteFormatado = prescricaoDataLimite.toLocaleDateString('pt-BR')
      errors.push(
        `PRESCRIÇÃO ULTRAPASSADA: O auxílio solidariedade prescreve em 30 dias contados da data do fato (${prescricaoDiasDecorridos} dias decorridos). Prazo limite expirou em ${limiteFormatado}.`,
      )
    }
  } else {
    // 12 meses (data do fato + 1 ano)
    limiteDesc = '12 meses'
    prescricaoDataLimite = new Date(dataFato)
    prescricaoDataLimite.setFullYear(prescricaoDataLimite.getFullYear() + 1)

    // Tolerância em dias para ano bissexto: se ultrapassou a data limite calculada
    if (hoje.getTime() > prescricaoDataLimite.getTime()) {
      prescricaoOk = false
      const limiteFormatado = prescricaoDataLimite.toLocaleDateString('pt-BR')
      errors.push(
        `PRESCRIÇÃO ULTRAPASSADA: O benefício prescreve em 12 meses da data do fato (${prescricaoDiasDecorridos} dias decorridos). Prazo limite expirou em ${limiteFormatado}.`,
      )
    }
  }

  if (dataFato.getTime() > hoje.getTime()) {
    errors.push('A data do fato não pode ser uma data futura.')
  }

  return {
    carenciaOk,
    carenciaDiasCumpridos,
    carenciaDiasExigidos: 180,
    carenciaDataLimite,
    prescricaoOk,
    prescricaoDiasDecorridos,
    prescricaoLimiteDiasOuMeses: limiteDesc,
    prescricaoDataLimite,
    isValid: carenciaOk && prescricaoOk && errors.length === 0,
    errors,
  }
}

export interface SubmitBenefitRequestInput {
  tipo: BenefitRequestTipo
  memberId?: string
  member_cpf: string
  member_nome: string
  member_adesao?: string
  member_rg?: string
  member_dtanasc?: string
  member_telefone?: string
  member_email?: string
  member_endereco?: string
  member_categoria?: number

  // Bancários / PIX
  banco?: string
  agencia?: string
  conta?: string
  dgconta?: string
  chave_pix?: string
  tipo_chave_pix?: string

  // Fato
  data_fato: string
  valor_solicitado?: number
  descricao_fato?: string

  // Específicos
  nome_conjuge?: string
  cpf_conjuge?: string
  data_falecimento?: string
  nome_filho?: string
  nome_mae?: string
  data_nascimento_filho?: string
  tipo_ocorrencia?: string
  numero_boletim?: string

  // Icatu payload
  icatu_dados_json?: Record<string, unknown>
  target_email?: string

  // Documentos (arquivos File já prontos, marca d'água aplicada se foto)
  doc_solicitante?: File
  doc_obito?: File
  doc_casamento_uniao?: File
  doc_nascimento?: File
  doc_boletim_ocorrencia?: File
  doc_outros?: File[]

  // Assinatura desenhada do associado solicitante (obrigatória)
  assinatura_solicitante?: File

  solicitado_por?: string

  // Origem do pedido: 'portal' (padrão) ou 'balcao' (entrada manual pelo atendente)
  origem?: 'portal' | 'balcao'
  // Nome do usuário logado que registrou o pedido no balcão
  registrado_por?: string
}

/**
 * Cria uma nova solicitação de benefício com upload de documentos e auditoria de carência/prescrição
 */
export async function submitBenefitRequest(
  input: SubmitBenefitRequestInput,
): Promise<BenefitRequest> {
  const cleanCpf = normalizeCpf(input.member_cpf)
  if (!cleanCpf) throw new Error('CPF do associado titular é obrigatório.')

  // Validação estrita de prazos no momento do envio
  const deadlineCheck = validateBenefitDeadlines(input.tipo, input.member_adesao, input.data_fato)

  if (!deadlineCheck.isValid) {
    throw new Error(deadlineCheck.errors.join(' | '))
  }

  // Validação estrita de documentos obrigatórios por foto (apenas para os outros auxílios).
  // No Funeral do Titular, conforme nova regra de negócio, não salvamos formulários nem documentos:
  // os documentos são de responsabilidade exclusiva do solicitante junto à corretora.
  if (input.tipo !== 'funeral_titular') {
    if (!input.doc_solicitante) {
      throw new Error(
        'Foto do documento de identificação do solicitante (RG/CPF com foto) é obrigatória.',
      )
    }

    // No balcão o formulário de PAPEL já vem assinado — a assinatura desenhada é exigida só no portal.
    if (!input.assinatura_solicitante && input.origem !== 'balcao') {
      throw new Error('A assinatura do solicitante é obrigatória para envio do requerimento.')
    }

    if (input.tipo === 'funeral_conjuge') {
      if (!input.doc_obito) {
        throw new Error('Foto da Certidão de Óbito do cônjuge é obrigatória.')
      }
      if (!input.doc_casamento_uniao) {
        throw new Error(
          'Foto da Certidão de Casamento ou Declaração de União Estável é obrigatória.',
        )
      }
    } else if (input.tipo === 'natalidade') {
      if (!input.doc_nascimento) {
        throw new Error('Foto da Certidão de Nascimento da criança é obrigatória.')
      }
    } else if (input.tipo === 'solidariedade') {
      if (!input.doc_boletim_ocorrencia) {
        throw new Error(
          'Foto do Boletim de Ocorrência Policial (B.O.) ou Laudo Oficial é obrigatória.',
        )
      }
    }
  }

  const statusInicial = input.tipo === 'funeral_titular' ? 'registrado_falecimento' : 'pendente'

  const formData = new FormData()
  formData.append('tipo', input.tipo)
  formData.append('status', statusInicial)
  if (input.memberId) formData.append('member', input.memberId)
  formData.append('member_cpf', cleanCpf)
  formData.append('member_nome', input.member_nome)
  if (input.member_adesao) formData.append('member_adesao', input.member_adesao)
  if (input.member_rg) formData.append('member_rg', input.member_rg)
  if (input.member_dtanasc) formData.append('member_dtanasc', input.member_dtanasc)
  if (input.member_telefone) formData.append('member_telefone', input.member_telefone)
  if (input.member_email) formData.append('member_email', input.member_email)
  if (input.member_endereco) formData.append('member_endereco', input.member_endereco)
  if (input.member_categoria !== undefined) {
    formData.append('member_categoria', String(input.member_categoria))
  }

  if (input.banco) formData.append('banco', input.banco)
  if (input.agencia) formData.append('agencia', input.agencia)
  if (input.conta) formData.append('conta', input.conta)
  if (input.dgconta) formData.append('dgconta', input.dgconta)
  if (input.chave_pix) formData.append('chave_pix', input.chave_pix)
  if (input.tipo_chave_pix) formData.append('tipo_chave_pix', input.tipo_chave_pix)

  formData.append('data_fato', input.data_fato)
  if (input.valor_solicitado !== undefined && !isNaN(input.valor_solicitado)) {
    formData.append('valor_solicitado', String(input.valor_solicitado))
  }
  if (input.descricao_fato) formData.append('descricao_fato', input.descricao_fato)

  if (input.nome_conjuge) formData.append('nome_conjuge', input.nome_conjuge)
  if (input.cpf_conjuge) formData.append('cpf_conjuge', normalizeCpf(input.cpf_conjuge))
  if (input.data_falecimento) formData.append('data_falecimento', input.data_falecimento)

  if (input.nome_filho) formData.append('nome_filho', input.nome_filho)
  if (input.nome_mae) formData.append('nome_mae', input.nome_mae)
  if (input.data_nascimento_filho) {
    formData.append('data_nascimento_filho', input.data_nascimento_filho)
  }

  if (input.tipo_ocorrencia) formData.append('tipo_ocorrencia', input.tipo_ocorrencia)
  if (input.numero_boletim) formData.append('numero_boletim', input.numero_boletim)

  if (input.icatu_dados_json) {
    formData.append('icatu_dados_json', JSON.stringify(input.icatu_dados_json))
  }

  // Auditoria de prazos
  formData.append('carencia_dias_cumpridos', String(deadlineCheck.carenciaDiasCumpridos))
  formData.append('carencia_valida', String(deadlineCheck.carenciaOk))
  formData.append('prescricao_dias_decorridos', String(deadlineCheck.prescricaoDiasDecorridos))
  formData.append('prescricao_valida', String(deadlineCheck.prescricaoOk))

  if (input.solicitado_por) formData.append('solicitado_por', input.solicitado_por)
  formData.append('origem', input.origem === 'balcao' ? 'balcao' : 'portal')
  if (input.registrado_por) formData.append('registrado_por', input.registrado_por)

  // Documentos anexados
  if (input.doc_solicitante) formData.append('doc_solicitante', input.doc_solicitante)
  if (input.doc_obito) formData.append('doc_obito', input.doc_obito)
  if (input.doc_casamento_uniao) {
    formData.append('doc_casamento_uniao', input.doc_casamento_uniao)
  }
  if (input.doc_nascimento) formData.append('doc_nascimento', input.doc_nascimento)
  if (input.doc_boletim_ocorrencia) {
    formData.append('doc_boletim_ocorrencia', input.doc_boletim_ocorrencia)
  }
  if (input.doc_outros && input.doc_outros.length > 0) {
    for (const f of input.doc_outros) {
      formData.append('doc_outros', f)
    }
  }

  if (input.assinatura_solicitante) {
    formData.append('assinatura_solicitante', input.assinatura_solicitante)
  }

  const createdRecord = await pb.collection('benefit_requests').create<BenefitRequest>(formData)

  // Nota: No Funeral do Titular não há mais envio automático de e-mail para a corretora pelo sistema.
  // O solicitante baixa os formulários e procura diretamente a corretora.
  if (input.tipo !== 'funeral_titular') {
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[input.tipo]?.nomeCurto || 'Benefício'
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `${tipoNome} — ${input.member_nome}`,
        mensagem: `Novo requerimento recebido. Aguardando triagem documental pelo Atendente.`,
        detalhe: `Solicitado em ${new Date().toLocaleDateString('pt-BR')}`,
        link: `/beneficios?req=${createdRecord.id}`,
        destinatario_perfil: 'atendente',
        registro_id: createdRecord.id,
        estagio: 'triagem',
      })
    } catch (notifErr) {
      console.warn('Erro ao notificar novo requerimento de benefício:', notifErr)
    }
  }

  return createdRecord
}

/**
 * Dispara reenvio manual de e-mail com os formulários Icatu
 */
export async function sendIcatuEmail(
  requestId: string,
  targetEmail = 'katya.checkpointseguros@gmail.com',
) {
  return await pb.send<{
    success: boolean
    message: string
    targetEmail: string
    requestId: string
  }>('/backend/v1/benefits/send-icatu-email', {
    method: 'POST',
    body: {
      requestId,
      targetEmail,
    },
  })
}

/**
 * Busca detalhe de uma solicitação de benefício por ID
 */
export async function getBenefitRequestById(id: string): Promise<BenefitRequest> {
  return await pb.collection('benefit_requests').getOne<BenefitRequest>(id, {
    expand: 'member',
  })
}

/**
 * Consulta solicitações de benefício com paginação e filtros
 */
export async function getBenefitRequests(params?: {
  page?: number
  perPage?: number
  status?: BenefitRequestStatus | 'todos'
  tipo?: BenefitRequestTipo | 'todos'
  cpf?: string
  search?: string
}) {
  const page = params?.page || 1
  const perPage = params?.perPage || 30
  const filters: string[] = []

  if (params?.status && params.status !== 'todos') {
    filters.push(`status = '${params.status}'`)
  }
  if (params?.tipo && params.tipo !== 'todos') {
    filters.push(`tipo = '${params.tipo}'`)
  }
  if (params?.cpf) {
    const norm = normalizeCpf(params.cpf)
    if (norm) filters.push(`member_cpf ~ '${norm}'`)
  }
  if (params?.search) {
    const s = params.search.replace(/'/g, "\\'")
    filters.push(`(member_nome ~ '${s}' || member_cpf ~ '${s}' || descricao_fato ~ '${s}')`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('benefit_requests').getList<BenefitRequest>(page, perPage, {
    filter,
    sort: '-created',
    expand: 'member',
  })
}

/**
 * Busca URL de arquivo da solicitação
 */
export function getBenefitRequestFileUrl(
  req: BenefitRequest,
  filename?: string,
  download = false,
): string {
  if (!filename) return ''
  const rawUrl = pb.files.getURL(req as unknown as Record<string, unknown>, filename, {
    download: download ? true : undefined,
  })
  // Deve retornar SEMPRE uma URL absoluta da origem real do backend (abrível em nova aba).
  // Se algo sair relativo, o roteador da SPA interpretaria como rota interna (erro 404).
  return toPublicBackendUrl(rawUrl)
}

/**
 * Aprova solicitação de benefício e arquiva os documentos na pasta 'documents' do associado.
 */
export async function approveBenefitRequest(
  request: BenefitRequest,
  decididoPor?: string,
): Promise<{ success: boolean; archivedDocsCount: number }> {
  let archivedCount = 0

  // 1. Arquivamento na pasta de documentos do associado
  try {
    const docsToArchive: Array<{
      filename: string
      descricao: string
    }> = []

    const labelInfo = BENEFIT_TYPE_LABELS[request.tipo]
    const ano = new Date(request.data_fato).getFullYear()
    const prefixo = `Benefício: ${labelInfo.nomeCurto} (${ano})`

    if (request.doc_solicitante) {
      docsToArchive.push({
        filename: request.doc_solicitante,
        descricao: `${prefixo} — Documento de Identificação do Titular`,
      })
    }
    if (request.doc_obito) {
      docsToArchive.push({
        filename: request.doc_obito,
        descricao: `${prefixo} — Certidão de Óbito`,
      })
    }
    if (request.doc_casamento_uniao) {
      docsToArchive.push({
        filename: request.doc_casamento_uniao,
        descricao: `${prefixo} — Certidão de Casamento ou União Estável`,
      })
    }
    if (request.doc_nascimento) {
      docsToArchive.push({
        filename: request.doc_nascimento,
        descricao: `${prefixo} — Certidão de Nascimento`,
      })
    }
    if (request.doc_boletim_ocorrencia) {
      docsToArchive.push({
        filename: request.doc_boletim_ocorrencia,
        descricao: `${prefixo} — Boletim de Ocorrência Policial`,
      })
    }
    if (Array.isArray(request.doc_outros)) {
      request.doc_outros.forEach((f, idx) => {
        if (f) {
          docsToArchive.push({
            filename: f,
            descricao: `${prefixo} — Anexo Complementar #${idx + 1}`,
          })
        }
      })
    }

    // Copia cada arquivo baixando o blob e enviando para a collection 'documents'
    for (const item of docsToArchive) {
      try {
        const fileUrl = getBenefitRequestFileUrl(request, item.filename, false)
        if (!fileUrl) continue

        const response = await fetch(fileUrl)
        if (!response.ok) continue
        const blob = await response.blob()

        // Determina nome limpo
        const originalName = item.filename.includes('_')
          ? item.filename.split('_').slice(1).join('_') || item.filename
          : item.filename
        const fileObj = new File([blob], originalName, { type: blob.type })

        const docFormData = new FormData()
        if (request.member) docFormData.append('member', request.member)
        docFormData.append('cpf_titular', normalizeCpf(request.member_cpf))
        docFormData.append('tipo', 'Pedido de Benefício')
        docFormData.append('arquivo', fileObj)
        docFormData.append('descricao', item.descricao)
        docFormData.append('data_documento', request.data_fato)
        docFormData.append('registrado_por', decididoPor || 'Sistema / Aprovação Benefício')

        await pb.collection('documents').create<AssociationDocument>(docFormData)
        archivedCount++
      } catch (docErr) {
        console.warn(`Falha ao arquivar anexo ${item.filename} na pasta de documentos:`, docErr)
      }
    }
  } catch (archiveErr) {
    console.error('Erro durante arquivamento dos documentos:', archiveErr)
  }

  // 2. Atualiza a solicitação para 'aprovada'
  await pb.collection('benefit_requests').update(request.id, {
    status: 'aprovada',
    decidido_por: decididoPor || 'Operador',
    data_decisao: new Date().toISOString(),
    arquivado_documentos: true,
    arquivado_em: new Date().toISOString(),
  })

  // 2.1. Resolver todas as notificações ativas deste requerimento
  await resolveSystemNotifications({
    registroId: request.id,
    tipo: 'benefit',
  })

  return { success: true, archivedDocsCount: archivedCount }
}

export interface DiretorAprovadorInput {
  cpf: string
  nome: string
  cargo?: string
}

export interface Aprovacao1Input {
  requestId: string
  resultado: 'aprovada' | 'reprovada'
  diretor: DiretorAprovadorInput
  valorAprovado: number
  observacao?: string
}

export interface Aprovacao2Input {
  requestId: string
  resultado: 'aprovada' | 'reprovada'
  diretor: DiretorAprovadorInput
  observacao?: string
}

/**
 * Registra a 1ª Aprovação (qualquer diretor):
 * - Se aprovada: grava status='aprovada', data, diretor, observação e DEFINE/EDITA o valor aprovado.
 *   O requerimento continua com status global 'pendente', pronto para a 2ª aprovação.
 * - Se reprovada: encerra o requerimento (status='rejeitada', motivo_decisao=observacao).
 */
export async function registrarPrimeiraAprovacao(input: Aprovacao1Input): Promise<BenefitRequest> {
  const normCpf = normalizeCpf(input.diretor.cpf)
  const isAprovada = input.resultado === 'aprovada'

  const data: Record<string, unknown> = {
    aprovacao1_status: input.resultado,
    aprovacao1_diretor_cpf: normCpf,
    aprovacao1_diretor_nome: input.diretor.nome,
    aprovacao1_diretor_cargo: input.diretor.cargo || 'Diretor',
    aprovacao1_data: new Date().toISOString(),
    aprovacao1_observacao: input.observacao || '',
    valor_aprovado: Number(input.valorAprovado) || 0,
  }

  if (!isAprovada) {
    // Reprovação na 1ª aprovação encerra o pedido
    data.status = 'rejeitada'
    data.motivo_decisao = input.observacao || 'Reprovado na 1ª Aprovação da Diretoria'
    data.decidido_por = `${input.diretor.nome} (${input.diretor.cargo || 'Diretor'})`
    data.data_decisao = new Date().toISOString()
  }

  // 1. Resolver notificações anteriores deste requerimento para o estágio que estava aguardando 1ª aprovação
  // (limpa do sino do diretor/admin que recebeu o alerta da 1ª aprovação ou pendências anteriores)
  await resolveSystemNotifications({
    registroId: input.requestId,
    estagio: 'aprovacao1',
    tipo: 'benefit',
  })
  await resolveSystemNotifications({
    registroId: input.requestId,
    estagio: 'triagem',
    tipo: 'benefit',
  })

  const updated = await pb
    .collection('benefit_requests')
    .update<BenefitRequest>(input.requestId, data)

  if (isAprovada) {
    // Notificar Diretoria e Admin para a 2ª Aprovação / Homologação
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
      const valorFmt = (Number(input.valorAprovado) || 0).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      })
      // Alerta para Diretoria e Admin com o próximo estágio
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `2ª Aprovação: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `1ª Aprovação concluída por ${input.diretor.nome} com valor de ${valorFmt}. Aguardando 2ª Aprovação / Homologação (Diretoria/Admin/Analista).`,
        detalhe: `1ª Aprov: ${input.diretor.nome}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'admin',
        registro_id: updated.id,
        estagio: 'aprovacao2',
      })
      // 0.0.460: o Analista também analisa e aprova — espelha o alerta para ele
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `2ª Aprovação: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `1ª Aprovação concluída por ${input.diretor.nome} com valor de ${valorFmt}. Aguardando 2ª Aprovação / Homologação (Diretoria/Admin/Analista).`,
        detalhe: `1ª Aprov: ${input.diretor.nome}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'analista',
        registro_id: updated.id,
        estagio: 'aprovacao2',
      })
    } catch (notifErr) {
      console.warn('Erro ao notificar 2ª aprovação de benefício:', notifErr)
    }
  } else {
    // Se reprovada na 1ª aprovação, limpa todas as notificações ativas deste requerimento
    await resolveSystemNotifications({
      registroId: input.requestId,
      tipo: 'benefit',
    })

    // E notifica Atendente e Diretoria sobre a rejeição
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `Requerimento Reprovado: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Reprovado na 1ª Aprovação por ${input.diretor.nome}. Motivo: ${input.observacao || 'Critérios estatutários não atendidos'}.`,
        detalhe: `Reprovado por ${input.diretor.nome}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'atendente',
        registro_id: updated.id,
        estagio: 'rejeitada',
      })
    } catch (notifErr) {
      console.warn('Erro ao notificar reprovação na 1ª aprovação:', notifErr)
    }
  }

  return updated
}

/**
 * Registra a 2ª Aprovação (qualquer diretor, pode ser o mesmo da 1ª):
 * - Se aprovada: grava status='aprovada', data, diretor, observação.
 *   Dispara o arquivamento oficial dos documentos na pasta do associado,
 *   cria a solicitação de pagamento na collection benefit_payments com o valor_aprovado
 *   definido na 1ª aprovação, e marca status='aprovada'.
 * - Se reprovada: encerra o requerimento (status='rejeitada', motivo_decisao=observacao).
 */
export async function registrarSegundaAprovacao(
  request: BenefitRequest,
  input: Aprovacao2Input,
): Promise<{ request: BenefitRequest; archivedDocsCount: number; paymentId?: string }> {
  const normCpf = normalizeCpf(input.diretor.cpf)
  const isAprovada = input.resultado === 'aprovada'
  const aprovador2Ident = `${input.diretor.nome} (${input.diretor.cargo || 'Diretor'})`

  if (!isAprovada) {
    // Resolver todas as notificações ativas deste benefício (sai do sino de quem estava analisando)
    await resolveSystemNotifications({
      registroId: request.id,
      tipo: 'benefit',
    })

    const updated = await pb.collection('benefit_requests').update<BenefitRequest>(request.id, {
      aprovacao2_status: 'reprovada',
      aprovacao2_diretor_cpf: normCpf,
      aprovacao2_diretor_nome: input.diretor.nome,
      aprovacao2_diretor_cargo: input.diretor.cargo || 'Diretor',
      aprovacao2_data: new Date().toISOString(),
      aprovacao2_observacao: input.observacao || '',
      status: 'rejeitada',
      motivo_decisao: input.observacao || 'Reprovado na 2ª Aprovação da Diretoria',
      decidido_por: aprovador2Ident,
      data_decisao: new Date().toISOString(),
    })

    // Notificar Atendente sobre a reprovação final para orientação do associado
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `Requerimento Reprovado: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Reprovado na 2ª Aprovação (Homologação) por ${input.diretor.nome}. Motivo: ${input.observacao || 'Critérios estatutários não atendidos'}.`,
        detalhe: `Reprovado por ${input.diretor.nome}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'atendente',
        registro_id: updated.id,
        estagio: 'rejeitada',
      })
    } catch (notifErr) {
      console.warn('Erro ao notificar reprovação na 2ª aprovação:', notifErr)
    }

    return { request: updated, archivedDocsCount: 0 }
  }

  // 1. Arquivar documentos na pasta documents do associado
  let archivedCount = 0
  try {
    const docsToArchive: Array<{
      filename: string
      descricao: string
    }> = []

    const labelInfo = BENEFIT_TYPE_LABELS[request.tipo]
    const ano = new Date(request.data_fato).getFullYear()
    const prefixo = `Benefício: ${labelInfo.nomeCurto} (${ano})`

    if (request.doc_solicitante) {
      docsToArchive.push({
        filename: request.doc_solicitante,
        descricao: `${prefixo} — Documento de Identificação do Titular`,
      })
    }
    if (request.doc_obito) {
      docsToArchive.push({
        filename: request.doc_obito,
        descricao: `${prefixo} — Certidão de Óbito`,
      })
    }
    if (request.doc_casamento_uniao) {
      docsToArchive.push({
        filename: request.doc_casamento_uniao,
        descricao: `${prefixo} — Certidão de Casamento ou União Estável`,
      })
    }
    if (request.doc_nascimento) {
      docsToArchive.push({
        filename: request.doc_nascimento,
        descricao: `${prefixo} — Certidão de Nascimento`,
      })
    }
    if (request.doc_boletim_ocorrencia) {
      docsToArchive.push({
        filename: request.doc_boletim_ocorrencia,
        descricao: `${prefixo} — Boletim de Ocorrência Policial`,
      })
    }
    if (Array.isArray(request.doc_outros)) {
      request.doc_outros.forEach((f, idx) => {
        if (f) {
          docsToArchive.push({
            filename: f,
            descricao: `${prefixo} — Anexo Complementar #${idx + 1}`,
          })
        }
      })
    }

    for (const item of docsToArchive) {
      try {
        const fileUrl = getBenefitRequestFileUrl(request, item.filename, false)
        if (!fileUrl) continue

        const response = await fetch(fileUrl)
        if (!response.ok) continue
        const blob = await response.blob()

        const originalName = item.filename.includes('_')
          ? item.filename.split('_').slice(1).join('_') || item.filename
          : item.filename
        const fileObj = new File([blob], originalName, { type: blob.type })

        const docFormData = new FormData()
        if (request.member) docFormData.append('member', request.member)
        docFormData.append('cpf_titular', normalizeCpf(request.member_cpf))
        docFormData.append('tipo', 'Pedido de Benefício')
        docFormData.append('arquivo', fileObj)
        docFormData.append('descricao', item.descricao)
        docFormData.append('data_documento', request.data_fato)
        docFormData.append('registrado_por', `Aprovação Diretoria (${aprovador2Ident})`)

        await pb.collection('documents').create<AssociationDocument>(docFormData)
        archivedCount++
      } catch (docErr) {
        console.warn(`Falha ao arquivar anexo ${item.filename} na pasta de documentos:`, docErr)
      }
    }
  } catch (archiveErr) {
    console.error('Erro durante arquivamento dos documentos na 2ª aprovação:', archiveErr)
  }

  // 2. Atualizar o requerimento com 2ª aprovação concluída e status='aprovada'
  const finalUpdated = await pb.collection('benefit_requests').update<BenefitRequest>(request.id, {
    aprovacao2_status: 'aprovada',
    aprovacao2_diretor_cpf: normCpf,
    aprovacao2_diretor_nome: input.diretor.nome,
    aprovacao2_diretor_cargo: input.diretor.cargo || 'Diretor',
    aprovacao2_data: new Date().toISOString(),
    aprovacao2_observacao: input.observacao || '',
    status: 'aprovada',
    decidido_por: `1ª: ${request.aprovacao1_diretor_nome || 'Diretor'} | 2ª: ${input.diretor.nome}`,
    data_decisao: new Date().toISOString(),
    arquivado_documentos: true,
    arquivado_em: new Date().toISOString(),
  })

  // 2.1. Resolver todas as notificações ativas deste requerimento de benefício
  await resolveSystemNotifications({
    registroId: request.id,
    tipo: 'benefit',
  })

  // 3. Criar registro de pagamento na Tesouraria com o valor_aprovado
  let paymentId: string | undefined
  try {
    // Usar o valor aprovado atualizado retornado pelo update do requerimento (ou o da request recebida)
    const valorFinal =
      Number(finalUpdated.valor_aprovado) ||
      Number(request.valor_aprovado) ||
      Number(request.valor_solicitado) ||
      0
    const paymentRecord = await pb.collection('benefit_payments').create({
      benefit_request: request.id,
      member: request.member || undefined,
      member_cpf: normalizeCpf(request.member_cpf),
      member_nome: request.member_nome,
      benefit_type: request.tipo,
      valor: valorFinal,
      banco: request.banco || '',
      agencia: request.agencia || '',
      conta: request.conta || '',
      dgconta: request.dgconta || '',
      chave_pix: request.chave_pix || '',
      tipo_chave_pix: request.tipo_chave_pix || '',
      status: 'aguardando',
      aprovado_por: `1ª: ${request.aprovacao1_diretor_nome || 'Diretor'} | 2ª: ${input.diretor.nome}`,
      aprovado_em: new Date().toISOString(),
    })
    paymentId = paymentRecord.id
  } catch (payErr) {
    console.error('Erro ao gerar pagamento da Tesouraria após 2ª aprovação:', payErr)
  }

  return { request: finalUpdated, archivedDocsCount: archivedCount, paymentId }
}

/**
 * Rejeita uma solicitação de benefício informando o motivo
 */
export async function rejectBenefitRequest(
  requestId: string,
  motivo: string,
  decididoPor?: string,
): Promise<BenefitRequest> {
  // Resolver notificações ativas deste requerimento
  await resolveSystemNotifications({
    registroId: requestId,
    tipo: 'benefit',
  })

  const updated = await pb.collection('benefit_requests').update<BenefitRequest>(requestId, {
    status: 'rejeitada',
    motivo_decisao: motivo,
    decidido_por: decididoPor || 'Operador',
    data_decisao: new Date().toISOString(),
  })

  // Notificar Atendente sobre o indeferimento para atendimento/orientação do associado
  try {
    const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
    await createSystemNotification({
      tipo: 'benefit',
      titulo: `Requerimento Rejeitado: ${tipoNome} — ${updated.member_nome}`,
      mensagem: `Rejeitado por ${decididoPor || 'Operador'}. Motivo: ${motivo.trim()}`,
      detalhe: `Rejeitado em ${new Date().toLocaleDateString('pt-BR')}`,
      link: `/beneficios?req=${updated.id}`,
      destinatario_perfil: 'atendente',
      registro_id: updated.id,
      estagio: 'rejeitada',
    })
  } catch (notifErr) {
    console.warn('Erro ao notificar rejeição de benefício:', notifErr)
  }

  return updated
}

export interface RegisterTriagemInput {
  requestId: string
  resultado: 'aprovada' | 'reprovada'
  realizadaPor: string
  pendencias?: string
  checklist: Record<string, boolean | string>
}

/**
 * Registra a triagem do requerimento feita pelo perfil Atendente:
 * "Triagem aprovada — pronto para aprovação" ou "Triagem reprovada" com lista de pendências.
 */
export async function registerBenefitTriagem(input: RegisterTriagemInput): Promise<BenefitRequest> {
  // 1. Resolver notificações anteriores do estágio de triagem (limpa sino do atendente que concluiu a tarefa)
  await resolveSystemNotifications({
    registroId: input.requestId,
    estagio: 'triagem',
    tipo: 'benefit',
  })

  const data: Record<string, unknown> = {
    triagem_status: input.resultado,
    triagem_realizada_por: input.realizadaPor,
    triagem_data: new Date().toISOString(),
    triagem_pendencias: input.resultado === 'reprovada' ? input.pendencias || '' : '',
    triagem_checklist_json: input.checklist,
  }

  const updated = await pb
    .collection('benefit_requests')
    .update<BenefitRequest>(input.requestId, data)

  // 2. Se a triagem foi aprovada:
  // - A tarefa do atendente está concluída (já saiu do sino do atendente).
  // - Cria notificação para a Diretoria (e Admin) para a 1ª Aprovação.
  if (input.resultado === 'aprovada') {
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `1ª Aprovação: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Triagem concluída por ${input.realizadaPor}. Requerimento pronto para 1ª Aprovação e definição de valor pela Diretoria.`,
        detalhe: `Triagem OK por ${input.realizadaPor}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'diretoria',
        registro_id: updated.id,
        estagio: 'aprovacao1',
      })
      // 0.0.460: o Analista também analisa e aprova — espelha o alerta para ele
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `1ª Aprovação: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Triagem concluída por ${input.realizadaPor}. Requerimento pronto para 1ª Aprovação (Diretoria/Analista).`,
        detalhe: `Triagem OK por ${input.realizadaPor}`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'analista',
        registro_id: updated.id,
        estagio: 'aprovacao1',
      })
    } catch (notifErr) {
      console.warn('Erro ao criar notificação de 1ª aprovação para diretoria/analista:', notifErr)
    }
  } else {
    // Triagem reprovada: alerta para o Atendente sanear e Diretoria acompanhar
    try {
      const tipoNome = BENEFIT_TYPE_LABELS[updated.tipo]?.nomeCurto || 'Benefício'
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `Pendência na Triagem: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Triagem reprovada por ${input.realizadaPor}. Pendências: ${input.pendencias || 'Documentos inconsistentes'}`,
        detalhe: `Triagem pendente de correção`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'atendente',
        registro_id: updated.id,
        estagio: 'triagem_reprovada',
      })
      // 0.0.460: o Analista também é alertado — ele analisa e aprova como a diretoria
      await createSystemNotification({
        tipo: 'benefit',
        titulo: `Pendência na Triagem: ${tipoNome} — ${updated.member_nome}`,
        mensagem: `Triagem reprovada por ${input.realizadaPor}. Pendências: ${input.pendencias || 'Documentos inconsistentes'}`,
        detalhe: `Triagem pendente de correção`,
        link: `/beneficios?req=${updated.id}`,
        destinatario_perfil: 'analista',
        registro_id: updated.id,
        estagio: 'triagem_reprovada',
      })
    } catch (notifErr) {
      console.warn('Erro ao notificar triagem reprovada:', notifErr)
    }
  }

  return updated
}

/**
 * Prepara um arquivo de imagem aplicando a marca d'água oficial SACCAMPEC
 */
export async function processDocumentWatermark(file: File): Promise<File> {
  if (file.type.startsWith('image/')) {
    return await applyWatermarkToImageFile(file, {
      customText: `Uso exclusivo SACCAMPEC · Requerimento de Benefícios · ${new Date().toLocaleDateString('pt-BR')}`,
    })
  }
  return file
}

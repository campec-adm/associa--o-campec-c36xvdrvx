export type VinculoType = 'associado' | 'funcionario' | 'diretoria' | 'isencao_adm'
export type PerfilType = 'atendente' | 'analista' | 'admin' | 'profissional' | (string & {})
export type PaymentStatus = 'pago' | 'pendente' | 'atrasado' | 'estornado'
export type PaymentMethod = 'holerite' | 'boleto' | 'debito' | 'cartao' | 'dinheiro'
export type ServiceType = 'advogado' | 'pilates' | 'massagista' | 'outros'
export type AppointmentStatus = 'agendado' | 'realizado' | 'cancelado' | 'bloqueado'
export type BenefitStatus = 'ativo' | 'inativo'

export interface ExclusionReason {
  id: string
  controle?: number
  codigo: string
  descricao: string
  created: string
  updated: string
}

export interface ProfileRecord {
  id: string
  nome: string
  codigo?: string
  descricao?: string
  created: string
  updated: string
}

export interface User {
  id: string
  email: string
  name?: string
  nome_completo?: string
  perfil?: PerfilType
  usuario_sistema?: boolean
  must_change_password?: boolean
  avatar?: string
  member_id?: string
  member_cpf?: string
  member_nome?: string
  service_id?: string
  created: string
  updated: string
}

export interface Member {
  id: string
  controle?: number
  categoria?: number
  cpf?: string
  nome: string
  dtanasc?: string
  endereco?: string
  numero?: string
  bairro?: string
  compl?: string
  cidade?: string
  estado?: string
  cep?: string
  telefone?: string
  email?: string
  formadesconto?: number
  banco?: string
  agencia?: string
  dgagen?: string
  conta?: string
  dgconta?: string
  valormensal?: number
  adesao?: string
  motivo_exclusao?: string
  data_exclusao?: string
  data_inclusao?: string
  usuario_inclusao?: string
  usuario_alteracao?: string
  data_alteracao?: string
  direito_seguro?: string
  NUAvebcSCC?: string
  NumCtrlConsigrio?: string
  captacao?: string
  vinculo?: VinculoType
  usuario_sistema?: boolean
  perfil?: PerfilType
  verificacoes_exclusao?: string
  created: string
  updated: string
}

export type SolicitacaoExclusaoStatus =
  | 'pendente'
  | 'atendida'
  | 'recusada'
  | 'em_revisao'
  | 'aprovada_1'
  | 'aprovada_2'

export interface SolicitacaoExclusao {
  id: string
  member?: string
  member_cpf: string
  member_nome: string
  member_controle?: number
  motivo: string
  observacoes?: string
  status: SolicitacaoExclusaoStatus
  verificacoes_resumo?: string
  verificacoes_json?: {
    mensalidadesPendentes: {
      total: number
      valorTotal: number
      atrasadasCount: number
      correnteCount: number
      itens: Array<{
        id: string
        mes_referencia: string
        valor: number
        status: string
      }>
    }
    casosJuridicos: Array<{
      id: string
      numero_processo?: string
      assunto: string
      tipo: string
      status: string
    }>
    temPendenciaMensalidade: boolean
    temPendenciaJuridico: boolean
    dataVerificacao: string
  }
  solicitado_em?: string
  atendido_por?: string
  atendido_em?: string
  motivo_recusa?: string
  excluido_id?: string

  // Estágio 1: Revisão (retaguarda conferência — pendências NÃO bloqueiam)
  revisado_por?: string
  data_revisao?: string
  revisao_observacao?: string

  // Estágio 2: 1ª Aprovação
  aprovacao1_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao1_por?: string
  aprovacao1_data?: string
  aprovacao1_observacao?: string

  // Estágio 3: 2ª Aprovação (habilita efetivação)
  aprovacao2_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao2_por?: string
  aprovacao2_data?: string
  aprovacao2_observacao?: string

  assinatura?: string
  documento?: string
  /** Snapshot PDF da ficha gerado no ENVIO do pedido (hook ficha_exclusao_pdf.js, v0.0.335) */
  ficha_pdf?: string
  ficha_pdf_descricao?: string
  ficha_pdf_gerada_em?: string
  /** Histórico de Aprovações — PDF complementar arquivado a cada aprovação (v0.0.344) */
  historico_pdf?: string
  historico_pdf_dados?: string
  historico_pdf_gerada_em?: string
  created: string
  updated: string
  expand?: {
    member?: Member
  }
}

export interface Excluido {
  id: string
  controle?: number
  categoria?: number
  cpf?: string
  nome: string
  dtanasc?: string
  endereco?: string
  numero?: string
  bairro?: string
  compl?: string
  cidade?: string
  estado?: string
  cep?: string
  telefone?: string
  email?: string
  formadesconto?: number
  banco?: string
  agencia?: string
  dgagen?: string
  conta?: string
  dgconta?: string
  valormensal?: number
  adesao?: string
  motivo?: string
  data_exclusao?: string
  operador?: string
  data_inclusao?: string
  usuario_inclusao?: string
  usuario_alteracao?: string
  data_alteracao?: string
  direito_seguro?: string
  NUAvebcSCC?: string
  NumCtrlConsigrio?: string
  captacao?: string
  vinculo?: VinculoType
  usuario_sistema?: boolean
  perfil?: PerfilType
  verificacoes_exclusao?: string
  verificacoes_resumo?: string
  /** Pedido de exclusão do portal arquivado na ficha (copiado na efetivação) */
  assinatura?: string
  documento?: string
  solicitacao_id?: string
  /** Ficha de Pedido de Exclusão em PDF arquivada — snapshot imutável gerado no ENVIO do pedido (hook ficha_exclusao_pdf.js, v0.0.335) */
  ficha_pdf?: string
  ficha_pdf_descricao?: string
  ficha_pdf_gerada_em?: string
  ficha_pdf_gerada?: boolean
  /**
   * Documentos extras digitalizados arquivados na própria ficha (lista, migration
   * 0166) — importação em lote /documentos, pois `documents` só aponta p/ members.
   */
  documento_extra?: string[]
  documento_extra_descricao?: string
  documento_extra_data?: string
  documento_extra_registrado_por?: string
  created: string
  updated: string
}

export interface Payment {
  id: string
  member?: string
  cpf?: string
  nome?: string
  mes_referencia: string
  valor: number
  desconto?: number
  juros_multa?: number
  valor_total_pago?: number
  status: PaymentStatus
  forma_cobranca: PaymentMethod
  data_pagamento?: string
  observacao?: string
  operador?: string
  asaas_payment_id?: string
  asaas_customer_id?: string
  stripe_session_id?: string
  stripe_payment_intent_id?: string
  stripe_customer_id?: string
  origem?: string
  duplicado?: boolean
  /** Conferência de duplicados: quem e quando agiu (migration 0157) */
  duplicado_conferido_por?: string
  duplicado_conferido_em?: string
  /** Snapshot gravado no ato do estorno (migration 0158/0159): restaura
   *  data/valor no "Desfazer estorno". */
  estorno_snapshot?: {
    status_anterior?: string
    data_pagamento?: string
    valor_total_pago?: number
  } | null
  /** Auditoria do desfazimento de estorno (migration 0160) */
  estorno_desfeito_por?: string
  estorno_desfeito_em?: string
  /** Número sequencial do recibo emitido na baixa manual (ex.: RC-0001) */
  numero_recibo?: string
  created: string
  updated: string
  expand?: {
    member?: Member
  }
}

export interface Benefit {
  id: string
  nome: string
  descricao?: string
  icone?: string
  situacao: BenefitStatus
  created: string
  updated: string
}

export interface MemberBenefit {
  id: string
  member: string
  benefit: string
  data_inicio?: string
  data_fim?: string
  status?: string
  created: string
  updated: string
  expand?: {
    member?: Member
    benefit?: Benefit
  }
}

export interface ServiceItem {
  id: string
  tipo: ServiceType
  prestador: string
  descricao?: string
  dias_semana?: string
  horario?: string
  email?: string
  user_id?: string
  created: string
  updated: string
}

export interface NonMember {
  id: string
  cpf: string
  nome: string
  telefone?: string
  email?: string
  created: string
  updated: string
}

export interface ProfessionalSchedule {
  id: string
  service: string
  dia_semana: number // 0=Dom, 1=Seg, 2=Ter, 3=Qua, 4=Qui, 5=Sex, 6=Sáb
  horarios: string[] // ex: ["09:00", "10:00", "11:00"]
  ativo?: boolean
  created: string
  updated: string
  expand?: {
    service?: ServiceItem
  }
}

export interface Appointment {
  id: string
  service: string
  member?: string
  data_hora: string
  status: AppointmentStatus
  observacao?: string
  tipo_cliente?: 'associado' | 'nao_socio' | 'bloqueio'
  nome_cliente?: string
  cpf_cliente?: string
  telefone_cliente?: string
  email_cliente?: string
  bloqueado?: boolean
  motivo_bloqueio?: string
  bloqueado_por?: string
  email_enviado?: boolean
  email_log?: string
  created: string
  updated: string
  expand?: {
    service?: ServiceItem
    member?: Member
  }
}

export interface MemberAuditLog {
  id: string
  member?: string
  campo: string
  valor_antigo?: string
  valor_novo?: string
  usuario?: string
  data?: string
  created: string
  updated: string
}

export type SituacaoDependente = 'D' | 'B' | 'C'
export type GrauParentesco = 'F' | 'P' | 'M' | 'O' | 'T' | 'E'

export interface Dependent {
  id: string
  controle?: number
  cpf_titular: string
  cpf_dep?: string
  nome: string
  data_nascimento?: string
  grau_parentesco?: GrauParentesco | string
  situacao?: SituacaoDependente | string
  email?: string
  telefone?: string
  created: string
  updated: string
  titular?: Member
}

export type DocumentTipo =
  | 'Ficha de Adesão'
  | 'Ficha de Recadastramento'
  | 'Pedido de Benefício'
  | 'Ficha de Exclusão'
  | 'Outro'

export type DocumentPasta = 'Exclusões' | 'Adesões' | 'Benefícios'

export interface AssociationDocument {
  id: string
  member?: string
  cpf_titular?: string
  tipo: DocumentTipo
  pasta?: DocumentPasta
  registro_vinculado?: string
  nome_origem?: string
  arquivo: string
  descricao?: string
  data_documento?: string
  registrado_por?: string
  created: string
  updated: string
  expand?: {
    member?: Member
  }
}

export type CargoDiretoria =
  | 'presidente'
  | 'vice-presidente'
  | 'secretario'
  | 'tesoureiro'
  | 'conselho-deliberativo'
  | 'conselho-fiscal'

export interface DiretoriaMember {
  id: string
  cpf: string
  cargo: CargoDiretoria
  data_inicio?: string
  data_fim?: string
  registrado_por?: string
  created: string
  updated: string
  // Dados do associado enriquecidos via join lógico pelo CPF
  associado?: Member
}

export type SituacaoEmployee = 'ativo' | 'inativo'

export interface Employee {
  id: string
  member_cpf: string
  matricula?: string
  cargo?: string
  salario?: number
  data_admissao?: string
  situacao: SituacaoEmployee
  observacoes?: string
  created: string
  updated: string
  // Dados do associado enriquecidos via join lógico pelo CPF
  associado?: Member
}

/**
 * Item exibido no Quadro de Funcionários derivado da tabela de Associados (members com vinculo = 'funcionario')
 * com complemento opcional da coleção employees.
 */
export interface EmployeeListItem {
  id: string // ID do member ou ID composto
  memberId: string
  cpf: string
  nome: string
  controle?: number
  endereco?: string
  numero?: string
  compl?: string
  bairro?: string
  cidade?: string
  estado?: string
  cep?: string
  telefone?: string
  email?: string
  formadesconto?: number
  valormensal?: number
  vinculo: VinculoType
  isento: boolean
  data_exclusao?: string
  motivo_exclusao?: string
  data_inclusao?: string
  created: string
  updated: string
  // Complemento funcional (se cadastrado em employees)
  employeeId?: string
  matricula?: string
  cargo?: string
  salario?: number | null
  data_admissao?: string
  situacao?: SituacaoEmployee
  observacoes?: string
  hasEmployeeRecord: boolean
  // Referências completas
  member: Member
  employee?: Employee
}

export type AdhesionModo = 'adesao' | 'recadastramento'
export type AdhesionStatus = 'pendente' | 'revisada' | 'aprovada_1' | 'aprovada' | 'rejeitada'

export interface AdhesionDependentItem {
  id?: string
  nome: string
  cpf_dep?: string
  dtanasc?: string
  data_nascimento?: string
  situacao: SituacaoDependente | string
  grau_parentesco: GrauParentesco | string
  email?: string
  telefone?: string
}

export interface UnmatchedAsaasPayment {
  id: string
  asaas_payment_id: string
  asaas_customer_id?: string
  customer_name?: string
  customer_cpf?: string
  customer_email?: string
  valor?: number
  billing_type?: string
  payment_date?: string
  due_date?: string
  event?: string
  status: 'pendente' | 'conciliado' | 'ignorado'
  motivo?: string
  raw_payload?: Record<string, unknown>
  member_candidato?: string
  description?: string
  payment_conciliado?: string
  conciliado_por?: string
  data_conciliacao?: string
  created: string
  updated: string
  expand?: {
    member_candidato?: Member
    payment_conciliado?: Payment
  }
}

/** Sessão do Portal do Associado (dados retornados pelo /portal/identificar) */
export interface PortalIdentifiedMember {
  id: string
  nome: string
  cpf: string
  categoria: number
  adesao?: string
  telefone?: string
  email?: string
  /** Valor mensal vigente (direito adquirido) — usado na Atualização Cadastral */
  valormensal?: number
}

export interface AdhesionRequest {
  id: string
  modo: AdhesionModo
  status: AdhesionStatus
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
  dependentes_json?: AdhesionDependentItem[]
  declaracao_maior_70?: boolean
  declaracao_estatuto?: boolean
  direito_seguro?: string

  /** Snapshot PDF "como enviado" gerado server-side no ATO DO ENVIO (hook) — imutável */
  ficha_pdf?: string
  ficha_pdf_descricao?: string
  ficha_pdf_gerada_em?: string
  /** Histórico de Aprovações — PDF complementar arquivado a cada aprovação (v0.0.344) */
  historico_pdf?: string
  historico_pdf_dados?: string
  historico_pdf_gerada_em?: string
  /** Valor mensal a gravar no cadastro na homologação (padrão 105; editável no balcão) */
  valormensal?: number
  data_preenchimento?: string
  assinatura_arquivo?: string
  documento_foto?: string
  selfie_documento?: string
  motivo_rejeicao?: string
  decidido_por?: string
  data_decisao?: string

  // Estágio 1: Revisão (atendente)
  revisado_por?: string
  data_revisao?: string
  revisao_observacao?: string

  // Estágio 2: 1ª Aprovação (analista ou admin)
  aprovacao1_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao1_por?: string
  aprovacao1_data?: string
  aprovacao1_observacao?: string

  // Estágio 3: 2ª Aprovação / Homologação (somente admin)
  aprovacao2_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao2_por?: string
  aprovacao2_data?: string
  aprovacao2_observacao?: string

  created: string
  updated: string
}

export type BenefitRequestTipo =
  | 'funeral_conjuge'
  | 'natalidade'
  | 'solidariedade'
  | 'funeral_titular'
export type BenefitRequestStatus = 'pendente' | 'aprovada' | 'rejeitada' | 'registrado_falecimento'
export type BenefitTriagemStatus = 'pendente' | 'aprovada' | 'reprovada'

export interface IcatuSinistroDados {
  cobertura?: string
  solicitanteTipo?: string
  solicitanteNome?: string
  solicitanteCpf?: string
  solicitanteTelefone?: string
  solicitanteCelular?: string
  solicitanteEmail?: string
  solicitanteParentesco?: string
  dataOcorrencia?: string
  descricaoOcorrencia?: string
  houveIntervencaoPolicial?: boolean
  intervencaoTipo?: string
  houveInqueritoPolicial?: boolean
  inqueritoDelegacia?: string
  responsavelNome?: string
  responsavelCpf?: string
  responsavelEmail?: string
  responsavelTelefone?: string
  responsavelParentesco?: string
  local?: string
  dataAssinatura?: string
}

export interface IcatuHerdeiroItem {
  nome: string
  parentesco: string
  dataNascimento: string
}

export interface IcatuHerdeirosDados {
  ramo?: 'Previdência' | 'Vida'
  estadoCivil?: string
  deixouCompanheiro?: boolean
  dataInicioUniao?: string
  nomeConjugeCompanheiro?: string
  deixouBensParticulares?: boolean
  deixouFilhos?: boolean
  quantidadeFilhos?: number | string
  deixouMaeViva?: boolean
  deixouPaiVivo?: boolean
  herdeiros?: IcatuHerdeiroItem[]
  responsavelNome?: string
  responsavelCpf?: string
  responsavelTelefone?: string
  responsavelEmail?: string
  responsavelParentesco?: string
  local?: string
  dataAssinatura?: string
}

export interface IcatuPagamentoDados {
  ramo?: 'Previdência' | 'Vida'
  liberarReservaCertificados?: string
  beneficiarioNome?: string
  beneficiarioDataNasc?: string
  beneficiarioNacionalidade?: string
  beneficiarioResidenteBrasil?: boolean
  beneficiarioEmail?: string
  beneficiarioAfinidade?: string
  endereco?: string
  numero?: string
  complemento?: string
  bairro?: string
  cidade?: string
  uf?: string
  cep?: string
  telefone?: string
  celular?: string
  bancoNumeroNome?: string
  agenciaDigito?: string
  contaNumeroDv?: string
  tipoConta?: 'corrente' | 'poupanca'
  contaExterior?: boolean
  routingNumber?: string
  swiftCode?: string
  paisConta?: string
  moedaCredito?: string
  outrosDadosExterior?: string
  responsavelNome?: string
  responsavelCpf?: string
  responsavelTelefone?: string
  responsavelEmail?: string
  responsavelParentesco?: string
  local?: string
  dataAssinatura?: string
}

export interface IcatuFormsData {
  sinistro: IcatuSinistroDados
  herdeiros: IcatuHerdeirosDados
  pagamento: IcatuPagamentoDados
}

export type BenefitPaymentStatus = 'aguardando' | 'pago'

export interface BenefitPayment {
  id: string
  benefit_request?: string
  member?: string
  member_cpf: string
  member_nome: string
  benefit_type: 'funeral_conjuge' | 'natalidade' | 'solidariedade'
  valor?: number
  banco?: string
  agencia?: string
  conta?: string
  dgconta?: string
  chave_pix?: string
  tipo_chave_pix?: string
  status: BenefitPaymentStatus
  aprovado_por?: string
  aprovado_em?: string
  pago_em?: string
  pago_por?: string
  observacao_pagamento?: string
  comprovante?: string
  created: string
  updated: string
  expand?: {
    benefit_request?: BenefitRequest
    member?: Member
  }
}

export interface BenefitRequest {
  id: string
  tipo: BenefitRequestTipo
  status: BenefitRequestStatus
  member?: string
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

  // Dados do fato
  data_fato: string
  valor_solicitado?: number
  descricao_fato?: string

  // Funeral cônjuge
  nome_conjuge?: string
  cpf_conjuge?: string
  data_falecimento?: string

  // Natalidade
  nome_filho?: string
  nome_mae?: string
  data_nascimento_filho?: string

  // Solidariedade
  tipo_ocorrencia?: string
  numero_boletim?: string

  // Auditoria de prazos
  carencia_dias_cumpridos?: number
  carencia_valida?: boolean
  prescricao_dias_decorridos?: number
  prescricao_valida?: boolean

  // Arquivos
  doc_solicitante?: string
  doc_obito?: string
  doc_casamento_uniao?: string
  doc_nascimento?: string
  doc_boletim_ocorrencia?: string
  doc_outros?: string[]

  // Arquivamento
  arquivado_documentos?: boolean
  arquivado_em?: string

  /** Snapshot PDF "como enviado" gerado server-side no ATO DO ENVIO (hook) — imutável */
  ficha_pdf?: string
  ficha_pdf_descricao?: string
  ficha_pdf_gerada_em?: string
  /** Histórico de Aprovações — PDF complementar arquivado a cada aprovação (v0.0.344) */
  historico_pdf?: string
  historico_pdf_dados?: string
  historico_pdf_gerada_em?: string

  // Dados específicos Icatu (Auxílio Funeral do Titular)
  icatu_dados_json?: IcatuFormsData
  email_enviado_seguradora?: boolean
  email_enviado_em?: string
  email_destinatario?: string
  email_log?: string

  // Triagem realizada pelo perfil Atendente
  triagem_status?: BenefitTriagemStatus
  triagem_realizada_por?: string
  triagem_data?: string
  triagem_pendencias?: string
  triagem_checklist_json?: Record<string, boolean | string>

  // Assinatura desenhada do solicitante (obrigatória no pedido)
  assinatura_solicitante?: string

  // Valor aprovado definido na 1ª Aprovação pelo diretor (o valor_solicitado é a referência inicial)
  valor_aprovado?: number

  // Origem do requerimento: portal (online do associado) ou balcao (entrada manual no balcão)
  origem?: 'portal' | 'balcao'
  // Usuário logado que registrou o pedido manualmente no balcão
  registrado_por?: string

  // 1ª Aprovação (qualquer diretor identificado pelo CPF em 'diretoria')
  aprovacao1_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao1_diretor_cpf?: string
  aprovacao1_diretor_nome?: string
  aprovacao1_diretor_cargo?: string
  aprovacao1_data?: string
  aprovacao1_observacao?: string

  // 2ª Aprovação (qualquer diretor, pode ser o mesmo da 1ª)
  aprovacao2_status?: 'pendente' | 'aprovada' | 'reprovada'
  aprovacao2_diretor_cpf?: string
  aprovacao2_diretor_nome?: string
  aprovacao2_diretor_cargo?: string
  aprovacao2_data?: string
  aprovacao2_observacao?: string

  // Auditoria geral / final
  solicitado_por?: string
  decidido_por?: string
  data_decisao?: string
  motivo_decisao?: string

  created: string
  updated: string

  expand?: {
    member?: Member
  }
}

export type LegalCaseTipo = 'consulta' | 'processo'
export type LegalCaseStatus = 'aberto' | 'acompanhamento' | 'concluido' | 'arquivado'
export type LegalCaseEventTipo = 'atendimento' | 'email'

export interface LegalCaseEvent {
  id: string
  case: string
  tipo: LegalCaseEventTipo
  categoria?: string
  data: string
  descricao: string
  autor?: string
  created: string
  updated: string
  expand?: {
    case?: LegalCase
  }
}

export interface LegalCase {
  id: string
  member?: string
  member_cpf?: string
  member_nome: string
  tipo: LegalCaseTipo
  numero_processo?: string
  assunto: string
  status: LegalCaseStatus
  registrado_por?: string
  criado_a_partir_da_agenda?: boolean
  // Novos campos legados da carga do departamento jurídico
  adverso?: string
  adv_adverso?: string
  comarca?: string
  forum?: string
  vara?: string
  tribunal?: string
  instancia?: string
  pasta_matriz?: string
  status_origem?: string
  data_inclusao_original?: string
  created: string
  updated: string
  expand?: {
    member?: Member
  }
  // Enriquecidos dinamicamente no frontend
  ultimoEvento?: LegalCaseEvent | null
  eventCount?: {
    atendimentos: number
    emails: number
    total: number
  }
}

// ==========================================
// MÓDULO FINANCEIRO (Etapa A: Bancos e Contas)
// ==========================================

export interface Bank {
  id: string
  nome: string
  codigo: string
  created: string
  updated: string
}

export type AccountTipo = 'corrente' | 'virtual' | 'caixa' | 'investimento'

export interface Account {
  id: string
  apelido: string
  banco?: string
  tipo: AccountTipo
  saldo_inicial: number
  data_referencia?: string
  ativa: boolean
  created: string
  updated: string
  expand?: {
    banco?: Bank
  }
}

export type FinanceTransactionTipo = 'entrada' | 'saida'
export type FinanceTransactionOrigem =
  | 'mensalidade'
  | 'transferencia'
  | 'manual'
  | 'extrato'
  | 'despesa'

export type FinanceCategoryTipo = 'receita' | 'despesa' | 'transferencia'

export interface FinanceCategory {
  id: string
  nome: string
  tipo: FinanceCategoryTipo
  descricao?: string
  ativa: boolean
  created: string
  updated: string
}

export interface FinanceSubcategory {
  id: string
  categoria: string
  nome: string
  descricao?: string
  ativa: boolean
  created: string
  updated: string
  expand?: {
    categoria?: FinanceCategory
  }
}

export type ExtratoRevisaoStatus = 'pendente' | 'resolvido' | 'descartado'
export type ExtratoRevisaoMotivo = 'despesa_pendente' | 'incerta' | 'nao_identificada'

export interface ExtratoRevisaoItem {
  id: string
  conta: string
  tipo: 'entrada' | 'saida'
  valor: number
  data: string
  descricao: string
  extrato_fingerprint: string
  status: ExtratoRevisaoStatus
  motivo_revisao: ExtratoRevisaoMotivo
  candidatos_json?: Array<
    | {
        id: string
        nome: string
        cpf: string
        valormensal: number
        score: number
        motivo: string
      }
    | {
        // 0.0.384 — sugestão de despesa recorrente gravada pelo importador
        tipo: 'recorrente'
        id: string
        nome: string
      }
  >
  resolvido_em?: string
  resolvido_por?: string
  detalhes_resolucao?: string
  created: string
  updated: string
  expand?: {
    conta?: Account
  }
}

export type FinanceRecurringTipoValor = 'fixo' | 'variavel'
export type FinanceRecurringPeriodicidade = 'mensal'
export type FinanceTransactionStatusPagamento = 'pendente' | 'pago' | 'cancelado'

export interface FinanceRecurringExpense {
  id: string
  descricao: string
  favorecido?: string
  tipo_valor: FinanceRecurringTipoValor
  valor_base: number
  ultimo_valor_efetivado: number
  conta: string
  categoria_rel?: string
  subcategoria_rel?: string
  dia_vencimento: number
  periodicidade: FinanceRecurringPeriodicidade
  data_inicio: string
  data_fim?: string
  ativa: boolean
  observacao?: string
  created: string
  updated: string
  expand?: {
    conta?: Account
    categoria_rel?: FinanceCategory
    subcategoria_rel?: FinanceSubcategory
  }
}

export interface FinanceTransaction {
  id: string
  conta: string
  tipo: FinanceTransactionTipo
  valor: number
  data: string
  descricao: string
  categoria?: string
  categoria_rel?: string
  subcategoria_rel?: string
  fornecedor?: string
  observacao?: string
  extrato_fingerprint?: string
  origem: FinanceTransactionOrigem
  transferencia_vinculada_id?: string
  mensalidade?: string
  recorrente?: string
  competencia?: string
  status_pagamento?: FinanceTransactionStatusPagamento
  data_pagamento_efetiva?: string
  created: string
  updated: string
  expand?: {
    conta?: Account
    mensalidade?: Payment
    categoria_rel?: FinanceCategory
    subcategoria_rel?: FinanceSubcategory
    recorrente?: FinanceRecurringExpense
  }
}

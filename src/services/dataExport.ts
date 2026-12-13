import pb from '@/lib/pocketbase/client'
import { normalizeCpf } from '@/lib/cpf'

export interface ExportColumnDef {
  field: string
  label: string
  formatter?: (val: unknown, row: Record<string, unknown>) => string
}

export interface ExportFilterConfig {
  id: string
  label: string
  type: 'select' | 'text' | 'competencia'
  options?: { value: string; label: string }[]
  placeholder?: string
}

export interface ExportCollectionConfig {
  id: string
  collectionName: string
  title: string
  description: string
  badgeColor?: string
  columns: ExportColumnDef[]
  filters?: ExportFilterConfig[]
  defaultSort?: string
  // Campo de data usado pelo filtro de competência (mês/ano). Default: 'created'.
  competenciaField?: string
}

// Definição padrão do filtro de competência (Mês + Ano) presente em todos os cards
export const COMPETENCIA_FILTER_DEF: ExportFilterConfig = {
  id: '__competencia',
  label: 'Mês / Ano',
  type: 'competencia',
}

const MESES_PT_BR = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

// Opções de mês (01..12) para o seletor de competência
export const COMPETENCIA_MESES_OPTIONS = MESES_PT_BR.map((nome, idx) => ({
  value: String(idx + 1).padStart(2, '0'),
  label: nome,
}))

// Lista de anos disponíveis (2024 até o ano corrente)
export function getCompetenciaAnosOptions(): { value: string; label: string }[] {
  const anoAtual = new Date().getFullYear()
  const anos: { value: string; label: string }[] = []
  for (let ano = anoAtual; ano >= 2024; ano--) {
    anos.push({ value: String(ano), label: String(ano) })
  }
  return anos
}

// Calcula a faixa "AAAA-MM-01 00:00:00" .. último dia real do mês "23:59:59"
export function getCompetenciaRange(ano: string, mes: string): { start: string; end: string } {
  const year = parseInt(ano, 10)
  const month = parseInt(mes, 10)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, '0')
  const dd = String(lastDay).padStart(2, '0')
  return {
    start: `${ano}-${mm}-01 00:00:00`,
    end: `${ano}-${mm}-${dd} 23:59:59`,
  }
}

// Helpers de formatação
export function formatDate(val: unknown): string {
  if (!val) return ''
  const str = String(val).trim()
  if (!str) return ''
  // Formato ISO: 2026-05-18 ou 2026-05-18 00:00:00.000Z
  const datePart = str.slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const [year, month, day] = datePart.split('-')
    return `${day}/${month}/${year}`
  }
  return str
}

export function formatCompetenciaExport(val: unknown): string {
  if (!val) return ''
  const str = String(val).trim()
  if (!str) return ''
  // Se for ISO YYYY-MM ou YYYY-MM-DD..., retorna MM/AAAA
  const match = str.match(/^(\d{4})[-/](\d{1,2})/)
  if (match) {
    const year = match[1]
    const month = String(parseInt(match[2], 10)).padStart(2, '0')
    return `${month}/${year}`
  }
  return formatDate(val)
}

export function formatDateTime(val: unknown): string {
  if (!val) return ''
  const str = String(val).trim()
  if (!str) return ''
  try {
    const d = new Date(str)
    if (isNaN(d.getTime())) return str
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const year = d.getFullYear()
    const hours = String(d.getHours()).padStart(2, '0')
    const mins = String(d.getMinutes()).padStart(2, '0')
    return `${day}/${month}/${year} ${hours}:${mins}`
  } catch {
    return str
  }
}

export function formatCurrency(val: unknown): string {
  if (val === null || val === undefined || val === '') return ''
  const num = Number(val)
  if (isNaN(num)) return String(val)
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatBoolean(val: unknown): string {
  if (val === true || val === 'true' || val === 1 || val === '1') return 'Sim'
  if (val === false || val === 'false' || val === 0 || val === '0') return 'Não'
  return ''
}

export const EXPORT_COLLECTIONS: ExportCollectionConfig[] = [
  {
    id: 'members',
    collectionName: 'members',
    title: 'Associados (Ativos)',
    description: 'Quadro ativo de associados com dados cadastrais, bancários e contato.',
    defaultSort: 'nome',
    filters: [
      {
        id: 'vinculo',
        label: 'Vínculo',
        type: 'select',
        options: [
          { value: '', label: 'Todos os vínculos' },
          { value: 'associado', label: 'Associado' },
          { value: 'funcionario', label: 'Funcionário' },
          { value: 'diretoria', label: 'Diretoria' },
          { value: 'isencao_adm', label: 'Isenção Adm' },
        ],
      },
      {
        id: 'categoria',
        label: 'Categoria',
        type: 'select',
        options: [
          { value: '', label: 'Todas as categorias' },
          { value: '1', label: '1 - Coronel' },
          { value: '2', label: '2 - Tenente Coronel' },
          { value: '3', label: '3 - Major' },
          { value: '4', label: '4 - Capitão' },
          { value: '5', label: '5 - 1º Tenente' },
          { value: '6', label: '6 - 2º Tenente' },
          { value: '7', label: '7 - Subtenente' },
          { value: '8', label: '8 - 1º Sargento' },
          { value: '9', label: '9 - 2º Sargento' },
          { value: '10', label: '10 - 3º Sargento' },
          { value: '11', label: '11 - Cabo' },
          { value: '12', label: '12 - Soldado' },
          { value: '13', label: '13 - Aluno Oficial' },
          { value: '14', label: '14 - Pensionista' },
          { value: '15', label: '15 - Civil' },
        ],
      },
    ],
    columns: [
      { field: 'controle', label: 'Controle' },
      { field: 'cpf', label: 'CPF' },
      { field: 'nome', label: 'Nome Completo' },
      { field: 'dtanasc', label: 'Data de Nascimento', formatter: formatDate },
      { field: 'categoria', label: 'Categoria' },
      { field: 'vinculo', label: 'Vínculo' },
      { field: 'valormensal', label: 'Valor Mensal (R$)', formatter: formatCurrency },
      { field: 'formadesconto', label: 'Forma Desconto' },
      { field: 'banco', label: 'Banco' },
      { field: 'agencia', label: 'Agência' },
      { field: 'dgagen', label: 'Díg. Agência' },
      { field: 'conta', label: 'Conta' },
      { field: 'dgconta', label: 'Díg. Conta' },
      { field: 'adesao', label: 'Data de Adesão', formatter: formatDate },
      { field: 'telefone', label: 'Telefone' },
      { field: 'email', label: 'E-mail' },
      { field: 'cep', label: 'CEP' },
      { field: 'endereco', label: 'Endereço' },
      { field: 'numero', label: 'Número' },
      { field: 'compl', label: 'Complemento' },
      { field: 'bairro', label: 'Bairro' },
      { field: 'cidade', label: 'Cidade' },
      { field: 'estado', label: 'UF' },
      { field: 'direito_seguro', label: 'Direito a Seguro' },
      { field: 'captacao', label: 'Captação' },
      { field: 'usuario_inclusao', label: 'Usuário Inclusão' },
      { field: 'data_inclusao', label: 'Data Inclusão', formatter: formatDate },
      { field: 'usuario_alteracao', label: 'Usuário Alteração' },
      { field: 'data_alteracao', label: 'Data Alteração', formatter: formatDate },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
      { field: 'updated', label: 'Atualizado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'excluidos',
    collectionName: 'excluidos',
    title: 'Base de Excluídos',
    description: 'Registros de associados desligados, transferidos ou excluídos com histórico.',
    defaultSort: '-data_exclusao',
    // Competência filtra por data_exclusao; registros sem data só aparecem com o filtro vazio.
    competenciaField: 'data_exclusao',
    filters: [
      {
        id: 'motivo',
        label: 'Motivo',
        type: 'text',
        placeholder: 'Filtrar por motivo...',
      },
    ],
    columns: [
      { field: 'controle', label: 'Controle' },
      { field: 'cpf', label: 'CPF' },
      { field: 'nome', label: 'Nome Completo' },
      { field: 'dtanasc', label: 'Data de Nascimento', formatter: formatDate },
      { field: 'categoria', label: 'Categoria' },
      { field: 'motivo', label: 'Motivo da Exclusão' },
      { field: 'data_exclusao', label: 'Data da Exclusão', formatter: formatDate },
      { field: 'operador', label: 'Operador que Excluiu' },
      { field: 'valormensal', label: 'Último Valor Mensal', formatter: formatCurrency },
      { field: 'formadesconto', label: 'Forma Desconto' },
      { field: 'telefone', label: 'Telefone' },
      { field: 'email', label: 'E-mail' },
      { field: 'cidade', label: 'Cidade' },
      { field: 'estado', label: 'UF' },
      { field: 'adesao', label: 'Data Original de Adesão', formatter: formatDate },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'dependents',
    collectionName: 'dependents',
    title: 'Dependentes',
    description: 'Dependentes e beneficiários vinculados aos titulares associados.',
    defaultSort: 'nome',
    filters: [
      {
        id: 'situacao',
        label: 'Situação',
        type: 'select',
        options: [
          { value: '', label: 'Todas as situações' },
          { value: 'D', label: 'D - Dependente' },
          { value: 'B', label: 'B - Beneficiário' },
          { value: 'C', label: 'C - Cônjuge' },
        ],
      },
      {
        id: 'grau_parentesco',
        label: 'Parentesco',
        type: 'select',
        options: [
          { value: '', label: 'Todos os graus' },
          { value: 'F', label: 'F - Filho(a)' },
          { value: 'C', label: 'C - Cônjuge' },
          { value: 'E', label: 'E - Enteado(a)' },
          { value: 'P', label: 'P - Pai/Mãe' },
          { value: 'M', label: 'M - Menor sob Guarda' },
          { value: 'O', label: 'O - Outros' },
          { value: 'T', label: 'T - Tutelado' },
        ],
      },
    ],
    columns: [
      { field: 'controle', label: 'Controle' },
      { field: 'cpf_titular', label: 'CPF do Titular' },
      { field: 'nome', label: 'Nome do Dependente' },
      { field: 'cpf_dep', label: 'CPF do Dependente' },
      { field: 'data_nascimento', label: 'Data de Nascimento', formatter: formatDate },
      { field: 'grau_parentesco', label: 'Grau de Parentesco' },
      { field: 'situacao', label: 'Situação' },
      { field: 'telefone', label: 'Telefone' },
      { field: 'email', label: 'E-mail' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
      { field: 'updated', label: 'Atualizado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'payments',
    collectionName: 'payments',
    title: 'Mensalidades',
    description: 'Lançamentos de cobrança, mensalidades e pagamentos de associados.',
    defaultSort: '-mes_referencia',
    // Competência filtra a competência da mensalidade (mes_referencia), não a data de criação.
    competenciaField: 'mes_referencia',
    filters: [
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: '', label: 'Todos os status' },
          { value: 'pago', label: 'Pago' },
          { value: 'pendente', label: 'Pendente' },
          { value: 'atrasado', label: 'Atrasado' },
        ],
      },
      {
        id: 'forma_cobranca',
        label: 'Forma de Cobrança',
        type: 'select',
        options: [
          { value: '', label: 'Todas as formas' },
          { value: 'holerite', label: 'Holerite' },
          { value: 'boleto', label: 'Boleto' },
          { value: 'debito', label: 'Débito em Conta' },
          { value: 'cartao', label: 'Cartão de Crédito' },
        ],
      },
    ],
    columns: [
      { field: 'cpf', label: 'CPF' },
      { field: 'nome', label: 'Nome' },
      { field: 'id', label: 'ID Lançamento' },
      { field: 'mes_referencia', label: 'Mês de Referência', formatter: formatCompetenciaExport },
      { field: 'valor', label: 'Valor (R$)', formatter: formatCurrency },
      { field: 'desconto', label: 'Desconto (R$)', formatter: formatCurrency },
      { field: 'status', label: 'Status' },
      { field: 'forma_cobranca', label: 'Forma de Cobrança' },
      { field: 'data_pagamento', label: 'Data Pagamento', formatter: formatDate },
      { field: 'origem', label: 'Origem' },
      { field: 'asaas_payment_id', label: 'Asaas ID' },
      { field: 'stripe_session_id', label: 'Stripe Session' },
      { field: 'observacao', label: 'Observação' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'adhesion_requests',
    collectionName: 'adhesion_requests',
    title: 'Solicitações de Adesão',
    description: 'Formulários online de adesão e recadastramento enviados via portal público.',
    defaultSort: '-created',
    filters: [
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: '', label: 'Todos os status' },
          { value: 'pendente', label: 'Pendente' },
          { value: 'aprovada', label: 'Aprovada' },
          { value: 'rejeitada', label: 'Rejeitada' },
        ],
      },
      {
        id: 'modo',
        label: 'Modo',
        type: 'select',
        options: [
          { value: '', label: 'Todos os modos' },
          { value: 'adesao', label: 'Adesão Nova' },
          { value: 'recadastramento', label: 'Recadastramento' },
        ],
      },
    ],
    columns: [
      { field: 'modo', label: 'Modo' },
      { field: 'status', label: 'Status' },
      { field: 'cpf', label: 'CPF' },
      { field: 'nome', label: 'Nome' },
      { field: 'dtanasc', label: 'Data de Nascimento', formatter: formatDate },
      { field: 'telefone', label: 'Telefone' },
      { field: 'email', label: 'E-mail' },
      { field: 'categoria', label: 'Categoria' },
      { field: 'cidade', label: 'Cidade' },
      { field: 'estado', label: 'UF' },
      { field: 'banco', label: 'Banco' },
      { field: 'agencia', label: 'Agência' },
      { field: 'conta', label: 'Conta' },
      { field: 'formadesconto', label: 'Forma Desconto' },
      { field: 'data_preenchimento', label: 'Data de Envio', formatter: formatDateTime },
      { field: 'decidido_por', label: 'Decidido por' },
      { field: 'data_decisao', label: 'Data da Decisão', formatter: formatDate },
      { field: 'motivo_rejeicao', label: 'Motivo Rejeição' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'member_benefits',
    collectionName: 'member_benefits',
    title: 'Benefícios Vinculados',
    description: 'Relação de benefícios concedidos aos associados e seus períodos.',
    defaultSort: '-created',
    filters: [
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: '', label: 'Todos os status' },
          { value: 'ativo', label: 'Ativo' },
          { value: 'suspenso', label: 'Suspenso' },
          { value: 'cancelado', label: 'Cancelado' },
        ],
      },
    ],
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'member', label: 'ID Associado' },
      { field: 'benefit', label: 'ID Benefício' },
      { field: 'data_inicio', label: 'Data Início', formatter: formatDate },
      { field: 'data_fim', label: 'Data Fim', formatter: formatDate },
      { field: 'status', label: 'Status' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'appointments',
    collectionName: 'appointments',
    title: 'Agenda de Serviços',
    description: 'Atendimentos de saúde, jurídico, pilates e outros agendamentos.',
    defaultSort: '-data_hora',
    // Competência filtra pela data/hora do atendimento, não pela data de criação.
    competenciaField: 'data_hora',
    filters: [
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: '', label: 'Todos os status' },
          { value: 'agendado', label: 'Agendado' },
          { value: 'realizado', label: 'Realizado' },
          { value: 'cancelado', label: 'Cancelado' },
        ],
      },
    ],
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'data_hora', label: 'Data / Horário', formatter: formatDateTime },
      { field: 'status', label: 'Status' },
      { field: 'service', label: 'ID Serviço' },
      { field: 'member', label: 'ID Associado' },
      { field: 'observacao', label: 'Observação' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'documents',
    collectionName: 'documents',
    title: 'Documentos Digitalizados',
    description: 'Metadados e referências dos arquivos e termos digitalizados arquivados.',
    defaultSort: '-created',
    filters: [
      {
        id: 'tipo',
        label: 'Tipo',
        type: 'select',
        options: [
          { value: '', label: 'Todos os tipos' },
          { value: 'Ficha de Adesão', label: 'Ficha de Adesão' },
          { value: 'Ficha de Recadastramento', label: 'Ficha de Recadastramento' },
          { value: 'Pedido de Benefício', label: 'Pedido de Benefício' },
          { value: 'Outro', label: 'Outro' },
        ],
      },
    ],
    columns: [
      { field: 'cpf_titular', label: 'CPF Titular' },
      { field: 'nome', label: 'Nome do Titular' },
      { field: 'tipo', label: 'Tipo de Documento' },
      { field: 'descricao', label: 'Descrição' },
      { field: 'arquivo', label: 'Nome do Arquivo' },
      { field: 'data_documento', label: 'Data do Documento', formatter: formatDate },
      { field: 'registrado_por', label: 'Registrado por' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'unmatched_asaas_payments',
    collectionName: 'unmatched_asaas_payments',
    title: 'Fila Não Conciliados Asaas',
    description: 'Pagamentos recebidos via Asaas pendentes de vinculação com associados.',
    defaultSort: '-created',
    // Competência filtra pela data do pagamento no Asaas, não pela data de criação.
    competenciaField: 'payment_date',
    filters: [
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: '', label: 'Todos os status' },
          { value: 'pendente', label: 'Pendente' },
          { value: 'conciliado', label: 'Conciliado' },
          { value: 'ignorado', label: 'Ignorado' },
        ],
      },
    ],
    columns: [
      { field: 'asaas_payment_id', label: 'ID Pagamento Asaas' },
      { field: 'customer_name', label: 'Nome no Asaas' },
      { field: 'customer_cpf', label: 'CPF Informado' },
      { field: 'customer_email', label: 'E-mail' },
      { field: 'valor', label: 'Valor (R$)', formatter: formatCurrency },
      { field: 'billing_type', label: 'Forma Cobrança' },
      { field: 'payment_date', label: 'Data Pagamento', formatter: formatDate },
      { field: 'status', label: 'Status' },
      { field: 'motivo', label: 'Motivo' },
      { field: 'conciliado_por', label: 'Conciliado por' },
      { field: 'data_conciliacao', label: 'Data Conciliação', formatter: formatDateTime },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'diretoria',
    collectionName: 'diretoria',
    title: 'Diretoria',
    description: 'Membros da diretoria executiva e conselhos fiscais/deliberativos.',
    defaultSort: 'cargo',
    columns: [
      { field: 'cpf', label: 'CPF' },
      { field: 'cargo', label: 'Cargo' },
      { field: 'data_inicio', label: 'Data Início', formatter: formatDate },
      { field: 'data_fim', label: 'Data Fim', formatter: formatDate },
      { field: 'registrado_por', label: 'Registrado por' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'employees',
    collectionName: 'employees',
    title: 'Funcionários',
    description: 'Quadro funcional da associação com matrículas, cargos e remuneração.',
    defaultSort: 'matricula',
    filters: [
      {
        id: 'situacao',
        label: 'Situação',
        type: 'select',
        options: [
          { value: '', label: 'Todas as situações' },
          { value: 'ativo', label: 'Ativo' },
          { value: 'inativo', label: 'Inativo' },
        ],
      },
    ],
    columns: [
      { field: 'matricula', label: 'Matrícula' },
      { field: 'member_cpf', label: 'CPF' },
      { field: 'cargo', label: 'Cargo' },
      { field: 'salario', label: 'Salário (R$)', formatter: formatCurrency },
      { field: 'data_admissao', label: 'Data Admissão', formatter: formatDate },
      { field: 'situacao', label: 'Situação' },
      { field: 'observacoes', label: 'Observações' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'member_audit_log',
    collectionName: 'member_audit_log',
    title: 'Auditoria de Alterações',
    description: 'Histórico de edições e alterações realizadas nas fichas cadastrais.',
    defaultSort: '-created',
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'member', label: 'ID Associado' },
      { field: 'campo', label: 'Campo Alterado' },
      { field: 'valor_antigo', label: 'Valor Anterior' },
      { field: 'valor_novo', label: 'Novo Valor' },
      { field: 'usuario', label: 'Usuário Responsável' },
      { field: 'data', label: 'Data', formatter: formatDateTime },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'services',
    collectionName: 'services',
    title: 'Serviços Cadastrados',
    description: 'Serviços conveniados (advocacia, fisioterapia, pilates, etc).',
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'tipo', label: 'Tipo de Serviço' },
      { field: 'prestador', label: 'Prestador / Profissional' },
      { field: 'descricao', label: 'Descrição' },
      { field: 'dias_semana', label: 'Dias de Atendimento' },
      { field: 'horario', label: 'Horário' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'benefits',
    collectionName: 'benefits',
    title: 'Benefícios Oferecidos',
    description: 'Catálogo de convênios e vantagens disponíveis aos membros.',
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'nome', label: 'Nome do Benefício' },
      { field: 'situacao', label: 'Situação' },
      { field: 'descricao', label: 'Descrição' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'exclusion_reasons',
    collectionName: 'exclusion_reasons',
    title: 'Motivos de Exclusão',
    description: 'Tabela oficial de códigos e motivos de desligamento da associação.',
    columns: [
      { field: 'controle', label: 'Controle' },
      { field: 'codigo', label: 'Código' },
      { field: 'descricao', label: 'Descrição' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'profiles',
    collectionName: 'profiles',
    title: 'Perfis de Usuário',
    description: 'Perfis e papéis de permissão configurados no sistema.',
    columns: [
      { field: 'codigo', label: 'Código' },
      { field: 'nome', label: 'Nome' },
      { field: 'descricao', label: 'Descrição' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'users',
    collectionName: 'users',
    title: 'Usuários do Sistema',
    description: 'Contas com acesso ao sistema (excluindo senhas/tokens por segurança).',
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'nome_completo', label: 'Nome Completo' },
      { field: 'email', label: 'E-mail' },
      { field: 'perfil', label: 'Perfil' },
      { field: 'usuario_sistema', label: 'Acesso Ativo', formatter: formatBoolean },
      { field: 'member_cpf', label: 'CPF Vinculado' },
      { field: 'member_nome', label: 'Associado Vinculado' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
      { field: 'updated', label: 'Atualizado em', formatter: formatDateTime },
    ],
  },
  {
    id: 'import_logs',
    collectionName: 'import_logs',
    title: 'Histórico de Importações',
    description: 'Auditoria de cargas e importações de associados, excluídos e mensalidades.',
    // Competência filtra pela data da importação, não pela data de criação.
    competenciaField: 'data_importacao',
    filters: [
      {
        id: 'tipo',
        label: 'Tipo de Carga',
        type: 'select',
        options: [
          { value: 'members', label: 'Associados Ativos' },
          { value: 'excluidos', label: 'Excluídos' },
          { value: 'payments', label: 'Mensalidades' },
        ],
      },
    ],
    columns: [
      { field: 'id', label: 'ID' },
      { field: 'tipo', label: 'Tipo' },
      { field: 'arquivo', label: 'Arquivo' },
      { field: 'operador', label: 'Operador' },
      { field: 'data_importacao', label: 'Data Importação', formatter: formatDateTime },
      { field: 'linhas_lidas', label: 'Linhas Lidas' },
      { field: 'criados', label: 'Criados' },
      { field: 'atualizados', label: 'Atualizados' },
      { field: 'ignorados', label: 'Ignorados' },
      { field: 'erros', label: 'Erros' },
      { field: 'excecoes', label: 'Exceções' },
      { field: 'created', label: 'Criado em', formatter: formatDateTime },
    ],
  },
]

// Monta expressão de filtro PocketBase a partir do mapa de filtros ativos
export function buildFilterString(
  config: ExportCollectionConfig,
  filterValues: Record<string, string>,
): string {
  const parts: string[] = []

  // Registros marcados como duplicados nunca entram na exportação
  if (config.collectionName === 'payments') {
    parts.push('duplicado != true')
  }

  for (const filterDef of config.filters || []) {
    const val = filterValues[filterDef.id]?.trim()
    if (!val) continue

    if (filterDef.type === 'select') {
      // Exemplo: status = 'pago' ou categoria = 6
      // Verifica se é número puro
      if (/^\d+$/.test(val)) {
        parts.push(`${filterDef.id} = ${val}`)
      } else {
        parts.push(`${filterDef.id} = "${val}"`)
      }
    } else if (filterDef.type === 'text') {
      // Contém: motivo ~ "pedido"
      parts.push(`${filterDef.id} ~ "${val}"`)
    } else if (filterDef.type === 'competencia') {
      // Faixa sobre o campo de data da coleção (default: created)
      const field = config.competenciaField || 'created'
      const range = getCompetenciaRange(val.slice(0, 4), val.slice(5, 7))
      if (field === 'mes_referencia') {
        parts.push(
          `${field} >= "${range.start.slice(0, 10)}" && ${field} <= "${range.end.slice(0, 10)}"`,
        )
      } else {
        parts.push(`${field} >= "${range.start}" && ${field} <= "${range.end}"`)
      }
    }
  }

  // Competência global escolhida no card (filterValues['__competencia'], AAAA-MM).
  // Vale para TODOS os cards mesmo sem filtro 'competencia' declarado: aplica a
  // faixa sobre config.competenciaField (default 'created').
  const comp = (filterValues['__competencia'] || '').trim()
  if (/^\d{4}-\d{2}$/.test(comp)) {
    const field = config.competenciaField || 'created'
    const range = getCompetenciaRange(comp.slice(0, 4), comp.slice(5, 7))
    // mes_referencia pode estar gravado como AAAA-MM-DD (faixa textual de datas)
    // ou como AAAA-MM — a comparação de strings cobre os dois formatos.
    if (field === 'mes_referencia') {
      parts.push(
        `${field} >= "${range.start.slice(0, 10)}" && ${field} <= "${range.end.slice(0, 10)} 23:59:59"`,
      )
    } else {
      parts.push(`${field} >= "${range.start}" && ${field} <= "${range.end}"`)
    }
  }

  return parts.join(' && ')
}

// Extrai a competência ativa (AAAA-MM) a partir dos filtros, se houver
export function getActiveCompetencia(filterValues: Record<string, string> = {}): string | null {
  const val = filterValues['__competencia']?.trim()
  return val && /^\d{4}-\d{2}$/.test(val) ? val : null
}

// Coleções cujas colunas cpf/nome podem estar vazias no registro, mas resolvíveis
// pelo associado vinculado (campo `member`) — ex.: conciliações Asaas antigas.
const COLLECTIONS_WITH_MEMBER_FALLBACK = new Set(['payments'])

// Coleções que precisam do expand de member durante a exportação (documents usa
// para preencher o nome do titular no CSV; payments, o fallback de CPF/nome).
const COLLECTIONS_WITH_MEMBER_EXPAND = new Set(['payments', 'documents'])

// Formata CPF para exibição (000.000.000-00) a partir dos dígitos
function formatCpfDigits(cpfRaw: unknown): string {
  const digits = String(cpfRaw || '').replace(/\D/g, '')
  if (digits.length !== 11) return String(cpfRaw || '')
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
}

// Para cada registro com cpf ou nome vazios mas member preenchido, busca em LOTE
// (um único fetch paginado) o nome/CPF do associado e preenche as colunas do CSV.
async function aplicarFallbackMember(
  config: ExportCollectionConfig,
  rows: Record<string, unknown>[],
): Promise<void> {
  if (!COLLECTIONS_WITH_MEMBER_FALLBACK.has(config.collectionName)) return

  const memberIds = Array.from(
    new Set(
      rows
        .filter(
          (r) =>
            (r.member || (r.expand as { member?: { id?: string } } | undefined)?.member?.id) &&
            (r.cpf === undefined ||
              r.cpf === null ||
              String(r.cpf).trim() === '' ||
              r.nome === undefined ||
              r.nome === null ||
              String(r.nome).trim() === ''),
        )
        .map((r) => {
          const expanded = (r.expand as { member?: { id?: string } } | undefined)?.member
          return String(expanded?.id || r.member)
        }),
    ),
  )
  if (memberIds.length === 0) return

  const membersMap = new Map<string, { cpf: string; nome: string }>()
  const pageSize = 200
  for (let i = 0; i < memberIds.length; i += pageSize) {
    const chunk = memberIds.slice(i, i + pageSize)
    const filter = `id = "${chunk.join('" || id = "')}"`
    try {
      const res = await pb.collection('members').getList(1, chunk.length, {
        filter,
        requestKey: null,
      })
      for (const m of res.items as unknown as Array<{ id: string; cpf?: string; nome?: string }>) {
        membersMap.set(m.id, { cpf: m.cpf || '', nome: m.nome || '' })
      }
    } catch (err) {
      // Sem fallback disponível: exporta com as colunas como estão (vazias),
      // mas registra o erro — silenciar esconde exatamente o bug que o
      // usuário reporta como "CSV sai sem CPF/nome".
      console.error(`[exportação] fallback de member falhou (chunk de ${chunk.length}):`, err)
    }
  }
  if (membersMap.size === 0) return

  for (const row of rows) {
    const needsCpf = row.cpf === undefined || row.cpf === null || String(row.cpf).trim() === ''
    const needsNome = row.nome === undefined || row.nome === null || String(row.nome).trim() === ''
    if (!needsCpf && !needsNome) continue
    const expanded = (row.expand as { member?: { id?: string } } | undefined)?.member
    const memberId = String(expanded?.id || row.member || '')
    const m = membersMap.get(memberId)
    if (!m) continue
    if (needsCpf) row.cpf = formatCpfDigits(m.cpf)
    if (needsNome) row.nome = m.nome
  }
}

// Nome do titular quando o documento não tem member (ficha de excluído do
// backfill 0178): extrai "Ficha de Exclusão — NOME (CPF ...)" da descrição —
// mesmo padrão exibido na listagem de /documentos desde v0.0.351.
function nomeExcluidoDaDescricao(descricao: unknown): string {
  const desc = String(descricao || '').trim()
  const m = desc.match(/^Ficha de Exclusão —\s*(.+?)\s*\(CPF/)
  return m ? m[1] : desc
}

// Preenche a coluna nome do export de documents: associados ativos via
// expand.member (igual à listagem); documentos sem member (excluídos) buscam
// o nome na coleção excluidos pelo cpf_titular e, sem correspondência (ex. CPF
// compartilhado do caso 48557), usam a própria descrição como nome.
async function aplicarNomesDocuments(rows: Record<string, unknown>[]): Promise<void> {
  const pendentes: Record<string, unknown>[] = []
  for (const row of rows) {
    const expanded = (row.expand as { member?: { nome?: string } } | undefined)?.member
    if (row.member && expanded?.nome) {
      row.nome = expanded.nome
    } else {
      pendentes.push(row)
    }
  }
  if (pendentes.length === 0) return

  const cpfs = Array.from(
    new Set(pendentes.map((r) => normalizeCpf(String(r.cpf_titular || ''))).filter(Boolean)),
  )

  const excluidosMap = new Map<string, string>()
  const pageSize = 200
  for (let i = 0; i < cpfs.length; i += pageSize) {
    const chunk = cpfs.slice(i, i + pageSize)
    const filter = chunk.map((c) => `cpf = "${c}"`).join(' || ')
    try {
      const res = await pb.collection('excluidos').getList(1, chunk.length, {
        filter,
        fields: 'id,nome,cpf',
        requestKey: null,
      })
      for (const e of res.items as unknown as Array<{ nome?: string; cpf?: string }>) {
        const norm = normalizeCpf(e.cpf || '')
        if (norm && e.nome) excluidosMap.set(norm, e.nome)
      }
    } catch (err) {
      // Sem lookup disponível: cai para a descrição da ficha, mas registra o
      // erro — silenciar esconde exatamente o bug de "CSV sai sem nome".
      console.error(`[exportação] lookup de excluídos falhou (chunk de ${chunk.length}):`, err)
    }
  }

  for (const row of pendentes) {
    const norm = normalizeCpf(String(row.cpf_titular || ''))
    row.nome = (norm && excluidosMap.get(norm)) || nomeExcluidoDaDescricao(row.descricao)
  }
}

// Obtém contador de registros da coleção respeitando os filtros
export async function getCollectionCount(
  config: ExportCollectionConfig,
  filterValues: Record<string, string> = {},
): Promise<number> {
  const filter = buildFilterString(config, filterValues)
  const result = await pb.collection(config.collectionName).getList(1, 1, {
    filter: filter || undefined,
    requestKey: null,
  })
  return result.totalItems
}

// Escapa valor para CSV
function escapeCsvValue(val: unknown): string {
  if (val === undefined || val === null) return '""'
  const str = String(val).replace(/"/g, '""')
  return `"${str}"`
}

// 0.0.442 — Busca todas as linhas formatadas de uma coleção (mesma lógica
// do CSV: filtro ativo, expand de member, fallback e formatters), SEM baixar
// arquivo. Usada pela exportação XLSX.
export async function exportCollectionRows(
  config: ExportCollectionConfig,
  filterValues: Record<string, string> = {},
  onProgress?: (loaded: number, total: number) => void,
): Promise<{ columns: string[]; rows: Record<string, unknown>[]; totalExported: number }> {
  const filter = buildFilterString(config, filterValues)
  const batchSize = 500
  let page = 1
  let totalItems = 0
  const allRows: Record<string, unknown>[] = []

  const shouldExpandMember = COLLECTIONS_WITH_MEMBER_EXPAND.has(config.collectionName)

  let hasMore = true
  while (hasMore) {
    const res = await pb.collection(config.collectionName).getList(page, batchSize, {
      filter: filter || undefined,
      sort: config.defaultSort || '-created',
      ...(shouldExpandMember ? { expand: 'member' } : {}),
      requestKey: null,
    })

    totalItems = res.totalItems
    allRows.push(...(res.items as Record<string, unknown>[]))

    if (onProgress) {
      onProgress(allRows.length, totalItems)
    }

    if (allRows.length >= totalItems || res.items.length < batchSize) {
      hasMore = false
    } else {
      page += 1
    }
  }

  await aplicarFallbackMember(config, allRows)
  if (config.collectionName === 'documents') {
    await aplicarNomesDocuments(allRows)
  }

  const rows = allRows.map((row) => {
    const obj: Record<string, unknown> = {}
    for (const col of config.columns) {
      const rawVal = row[col.field]
      obj[col.label] = col.formatter ? col.formatter(rawVal, row) : rawVal
    }
    return obj
  })

  return { columns: config.columns.map((c) => c.label), rows, totalExported: allRows.length }
}

// Exporta uma coleção paginada em lotes de 500 até completar
export async function exportCollectionToCsv(
  config: ExportCollectionConfig,
  filterValues: Record<string, string> = {},
  onProgress?: (loaded: number, total: number) => void,
): Promise<{ totalExported: number; fileName: string }> {
  const filter = buildFilterString(config, filterValues)
  const batchSize = 500
  let page = 1
  let totalItems = 0
  const allRows: Record<string, unknown>[] = []

  // Coleções com fallback/nome de associado precisam do expand de member
  const shouldExpandMember = COLLECTIONS_WITH_MEMBER_EXPAND.has(config.collectionName)

  let hasMore = true
  while (hasMore) {
    const res = await pb.collection(config.collectionName).getList(page, batchSize, {
      filter: filter || undefined,
      sort: config.defaultSort || '-created',
      ...(shouldExpandMember ? { expand: 'member' } : {}),
      requestKey: null,
    })

    totalItems = res.totalItems
    allRows.push(...(res.items as Record<string, unknown>[]))

    if (onProgress) {
      onProgress(allRows.length, totalItems)
    }

    if (allRows.length >= totalItems || res.items.length < batchSize) {
      hasMore = false
    } else {
      page += 1
    }
  }

  // Resolve cpf/nome vazios a partir do associado vinculado (antes de gerar o CSV)
  await aplicarFallbackMember(config, allRows)

  // documents: preenche a coluna Nome do Titular (member, excluído ou descrição)
  if (config.collectionName === 'documents') {
    await aplicarNomesDocuments(allRows)
  }

  // Gerar CSV com separador ';' e cabeçalho UTF-8 com BOM (\uFEFF)
  const headers = config.columns.map((c) => escapeCsvValue(c.label)).join(';')
  const lines: string[] = ['\uFEFF' + headers]

  for (const row of allRows) {
    const rowValues = config.columns.map((col) => {
      const rawVal = row[col.field]
      const formatted = col.formatter ? col.formatter(rawVal, row) : rawVal
      return escapeCsvValue(formatted)
    })
    lines.push(rowValues.join(';'))
  }

  const csvContent = lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().slice(0, 10)
  const competencia = getActiveCompetencia(filterValues)
  const fileName = competencia
    ? `backup_${config.collectionName}_${competencia}.csv`
    : `backup_${config.collectionName}_${dateStr}.csv`
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  return { totalExported: allRows.length, fileName }
}

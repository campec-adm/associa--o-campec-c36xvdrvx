// Definição central dos menus do sistema, usada pela Matriz de Permissões,
// pelo Layout (renderização do menu lateral) e pelo ProtectedRoute (rotas por URL).

export type PermissaoMenuKey =
  | 'inicio'
  | 'area-associado'
  | 'associados'
  | 'aniversariantes'
  | 'excluidos'
  | 'agenda'
  | 'servicos'
  | 'formularios'
  | 'pilates'
  | 'acesso'
  | 'beneficios'
  | 'mensalidades'
  | 'adesoes'
  | 'dependentes'
  | 'documentos'
  | 'diretoria'
  | 'funcionarios'
  | 'juridico'
  | 'financeiro-geral'
  | 'financeiro-bancos'
  | 'financeiro-contas'
  | 'financeiro-despesas'
  | 'financeiro-recorrentes'
  | 'financeiro-categorias'
  | 'financeiro-balancete'
  | 'usuarios'
  | 'motivos-exclusao'
  | 'perfis'
  | 'exportacao'
  | 'importacao'
  | 'relatorio-carga-mensalidades'
  | 'relatorio-historico-importacoes'
  | 'admin-permissoes'

export interface MenuPermissionDef {
  key: PermissaoMenuKey
  label: string
  path: string
  /** Grupo/segmento exibido na matriz (ex.: 'Principal', 'Geral', 'Administração'...) */
  section: string
  /** Perfis que hoje enxergam este menu (comportamento ATUAL, usado no seed inicial) */
  defaultRoles: string[]
  /** Se true, permite acesso extra quando o usuário é da diretoria (regra atual do Jurídico) */
  allowDiretoria?: boolean
  /** Se true, o item sobe como item direto do menu para atendente (em vez de dentro do grupo) */
  sobeDiretoParaAtendente?: boolean
  /** Caminho de redirecionamento quando a URL é negada por perfil (comportamento atual) */
  redirectTo?: string
}

export const MENU_PERMISSIONS: MenuPermissionDef[] = [
  {
    key: 'inicio',
    label: 'Início',
    path: '/',
    section: 'Principal',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'area-associado',
    label: 'Área do Associado',
    path: '/area-associado',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'associados',
    label: 'Associados',
    path: '/associados',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'aniversariantes',
    label: 'Aniversariantes',
    path: '/aniversariantes',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'excluidos',
    label: 'Excluídos',
    path: '/excluidos',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'agenda',
    label: 'Agendar Serviços',
    path: '/agenda',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente', 'profissional'],
  },
  {
    key: 'servicos',
    label: 'Gestão da Agenda',
    path: '/servicos',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente', 'profissional'],
  },
  {
    // v0.0.464 — impressos em branco p/ preenchimento manual no balcão (contingência)
    key: 'formularios',
    label: 'Formulários',
    path: '/formularios',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'pilates',
    label: 'Controle do Pilates',
    path: '/pilates',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'acesso',
    label: 'Controle de Acesso',
    path: '/acesso',
    section: 'Geral',
    defaultRoles: ['admin', 'analista', 'atendente'],
  },
  {
    key: 'beneficios',
    label: 'Benefícios',
    path: '/beneficios',
    section: 'Administração',
    defaultRoles: ['admin', 'analista', 'atendente'],
    sobeDiretoParaAtendente: true,
  },
  {
    key: 'mensalidades',
    label: 'Mensalidades',
    path: '/mensalidades',
    section: 'Administração',
    defaultRoles: ['admin', 'analista', 'atendente'],
    sobeDiretoParaAtendente: true,
  },
  {
    key: 'adesoes',
    label: 'Adesões',
    path: '/adesoes',
    section: 'Administração',
    defaultRoles: ['admin', 'analista', 'atendente'],
    sobeDiretoParaAtendente: true,
  },
  {
    key: 'dependentes',
    label: 'Dependentes',
    path: '/dependentes',
    section: 'Administração',
    defaultRoles: ['admin', 'analista', 'atendente'],
    sobeDiretoParaAtendente: true,
  },
  {
    key: 'documentos',
    label: 'Documentos',
    path: '/documentos',
    section: 'Administração',
    defaultRoles: ['admin', 'analista', 'atendente'],
    sobeDiretoParaAtendente: true,
  },
  {
    key: 'diretoria',
    label: 'Diretoria Executiva',
    path: '/diretoria',
    section: 'Administração',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'funcionarios',
    label: 'Quadro de Funcionários',
    path: '/funcionarios',
    section: 'Administração',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'juridico',
    label: 'Jurídico',
    path: '/juridico',
    section: 'Administração',
    defaultRoles: ['admin', 'profissional'],
    allowDiretoria: true,
  },
  {
    key: 'financeiro-geral',
    label: 'Visão Geral & Saldos',
    path: '/financeiro',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-bancos',
    label: 'Bancos',
    path: '/financeiro/bancos',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-contas',
    label: 'Contas',
    path: '/financeiro/contas',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-despesas',
    label: 'Despesas',
    path: '/financeiro/despesas',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-recorrentes',
    label: 'Despesas Recorrentes',
    path: '/financeiro/recorrentes',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-categorias',
    label: 'Plano de Contas',
    path: '/financeiro/categorias',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'financeiro-balancete',
    label: 'Balancete Analítico',
    path: '/financeiro/balancete-analitico',
    section: 'Financeiro',
    defaultRoles: ['admin', 'analista'],
  },
  {
    key: 'usuarios',
    label: 'Usuários',
    path: '/usuarios',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'motivos-exclusao',
    label: 'Motivos de Exclusão',
    path: '/motivos-exclusao',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'perfis',
    label: 'Perfis de Usuário',
    path: '/perfis',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'exportacao',
    label: 'Exportação de Dados',
    path: '/exportacao',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'importacao',
    label: 'Importação de Dados',
    path: '/retaguarda/importacao',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'relatorio-carga-mensalidades',
    label: 'Carga de Mensalidades',
    path: '/retaguarda/relatorios/carga-mensalidades',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'relatorio-historico-importacoes',
    label: 'Histórico de Importações',
    path: '/retaguarda/relatorios/historico-importacoes',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
  {
    key: 'admin-permissoes',
    label: 'Matriz de Permissões',
    path: '/admin/permissoes',
    section: 'Retaguarda',
    defaultRoles: ['admin'],
  },
]

/** Chaves por seção, na ordem definida — usado pela matriz e pelo menu lateral */
export function menusPorSecao(): { section: string; menus: MenuPermissionDef[] }[] {
  const map = new Map<string, MenuPermissionDef[]>()
  for (const m of MENU_PERMISSIONS) {
    const arr = map.get(m.section) || []
    arr.push(m)
    map.set(m.section, arr)
  }
  return Array.from(map.entries()).map(([section, menus]) => ({ section, menus }))
}

/** Encontra a definição de menu que corresponde ao pathname atual (mais específico primeiro) */
export function menuKeyPorPath(pathname: string): PermissaoMenuKey | null {
  const matches = MENU_PERMISSIONS.filter(
    (m) => pathname === m.path || pathname.startsWith(m.path + '/'),
  ).filter((m) => m.path !== '/' || pathname === '/')
  if (matches.length === 0) return null
  // Mais específico (path mais longo) vence: /financeiro/bancos > /financeiro
  matches.sort((a, b) => b.path.length - a.path.length)
  return matches[0].key
}

/**
 * Perfil default para um usuário sem registro de permissões na matriz.
 * Reflete o comportamento atual do sistema antes de qualquer seed/permissão.
 */
export function perfisDefault(perfil: string, isDiretoria: boolean): PermissaoMenuKey[] {
  const out: PermissaoMenuKey[] = []
  for (const m of MENU_PERMISSIONS) {
    if (m.defaultRoles.includes(perfil) || (m.allowDiretoria && isDiretoria)) out.push(m.key)
  }
  return out
}

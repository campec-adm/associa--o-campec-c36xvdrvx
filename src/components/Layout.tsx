import React, { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Users2,
  ClipboardCheck,
  FileText,
  CreditCard,
  Gift,
  CalendarDays,
  Settings,
  UserCog,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  ShieldAlert,
  UserX,
  Cake,
  DatabaseBackup,
  UploadCloud,
  KeyRound,
  Award,
  Briefcase,
  FileSpreadsheet,
  Scale,
  Landmark,
  Building2,
  Wallet,
  ArrowLeftRight,
  Receipt,
  Tags,
  Repeat,
  BarChart3,
  DoorOpen,
  Dumbbell,
  Printer,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'
import { usePermissoes } from '@/hooks/usePermissoes'
import { MENU_PERMISSIONS } from '@/lib/menuPermissions'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ChangePasswordModal } from '@/components/ChangePasswordModal'
import { NotificationBell } from '@/components/NotificationBell'

type SubNavItem = {
  to: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  roles: string[]
  allowDiretoria?: boolean
}

type NavGroupItem = {
  type: 'group'
  id: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  items: SubNavItem[]
}

type SingleNavItem = {
  type: 'single'
  to: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  roles: string[]
  allowDiretoria?: boolean
}

type NavEntry = SingleNavItem | NavGroupItem

export default function Layout() {
  const { user, perfil, logout } = useAuth()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [isDiretoria, setIsDiretoria] = useState<boolean>(false)

  React.useEffect(() => {
    let active = true
    if (user && perfil !== 'admin') {
      isUserDiretoriaOrAdmin(user.member_cpf, perfil)
        .then((res) => {
          if (active) setIsDiretoria(res)
        })
        .catch(() => {
          if (active) setIsDiretoria(false)
        })
    } else {
      setIsDiretoria(false)
    }
    return () => {
      active = false
    }
  }, [user, perfil])

  // Obrigatoriedade de troca de senha no primeiro acesso ou após reset pelo admin
  const mustChangePassword = Boolean(user?.must_change_password)

  // Controla o estado de expansão manual dos grupos de navegação
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})

  // Garante que, ao navegar para a rota de um subitem, o grupo pai fique expandido
  React.useEffect(() => {
    navEntries.forEach((entry) => {
      if (entry.type === 'group') {
        const hasActive = entry.items.some((sub) =>
          sub.to === '/' ? location.pathname === '/' : location.pathname.startsWith(sub.to),
        )
        if (hasActive) {
          setOpenGroups((prev) => ({
            ...prev,
            [entry.id]: true,
          }))
        }
      }
    })
  }, [location.pathname])

  const navEntries: NavEntry[] = [
    {
      type: 'single',
      to: '/',
      label: 'Início',
      icon: LayoutDashboard,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      type: 'group',
      id: 'geral',
      label: 'Geral',
      icon: Users,
      items: [
        {
          to: '/area-associado',
          label: 'Área do Associado',
          icon: UserCheck,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/associados',
          label: 'Associados',
          icon: Users,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/aniversariantes',
          label: 'Aniversariantes',
          icon: Cake,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/excluidos',
          label: 'Excluídos',
          icon: UserX,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/agenda',
          label: 'Agendar Serviços',
          icon: CalendarDays,
          roles: ['admin', 'analista', 'atendente', 'profissional'],
        },
        {
          to: '/servicos',
          label: 'Gestão da Agenda',
          icon: CalendarDays,
          roles: ['admin', 'analista', 'atendente', 'profissional'],
        },
        {
          // v0.0.464 — impressos em branco p/ contingência (abaixo de 'Gestão da Agenda')
          to: '/formularios',
          label: 'Formulários',
          icon: Printer,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/pilates',
          label: 'Controle do Pilates',
          icon: Dumbbell,
          roles: ['admin', 'analista', 'atendente'],
        },
      ],
    },
    {
      type: 'single',
      to: '/acesso',
      label: 'Controle de Acesso',
      icon: DoorOpen,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      type: 'group',
      id: 'administracao',
      label: 'Administração',
      icon: Settings,
      items: [
        {
          to: '/beneficios',
          label: 'Benefícios',
          icon: Gift,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/mensalidades',
          label: 'Mensalidades',
          icon: CreditCard,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/adesoes',
          label: 'Adesões',
          icon: ClipboardCheck,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/dependentes',
          label: 'Dependentes',
          icon: Users2,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/documentos',
          label: 'Documentos',
          icon: FileText,
          roles: ['admin', 'analista', 'atendente'],
        },
        {
          to: '/diretoria',
          label: 'Diretoria Executiva',
          icon: Award,
          roles: ['admin', 'analista'],
        },
        {
          to: '/funcionarios',
          label: 'Quadro de Funcionários',
          icon: Briefcase,
          roles: ['admin', 'analista'],
        },
        {
          to: '/juridico',
          label: 'Jurídico',
          icon: Scale,
          roles: ['admin', 'profissional'],
          allowDiretoria: true,
        },
      ],
    },
    {
      type: 'group',
      id: 'financeiro',
      label: 'Financeiro',
      icon: Landmark,
      items: [
        {
          to: '/financeiro',
          label: 'Visão Geral & Saldos',
          icon: Scale,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/bancos',
          label: 'Bancos',
          icon: Building2,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/contas',
          label: 'Contas',
          icon: Wallet,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/despesas',
          label: 'Despesas',
          icon: Receipt,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/recorrentes',
          label: 'Despesas Recorrentes',
          icon: Repeat,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/categorias',
          label: 'Plano de Contas',
          icon: Tags,
          roles: ['admin', 'analista'],
        },
        {
          to: '/financeiro/balancete-analitico',
          label: 'Balancete Analítico',
          icon: BarChart3,
          roles: ['admin', 'analista'],
        },
      ],
    },
    {
      type: 'group',
      id: 'retaguarda',
      label: 'Retaguarda',
      icon: ShieldAlert,
      items: [
        {
          to: '/usuarios',
          label: 'Usuários',
          icon: UserCog,
          roles: ['admin'],
        },
        {
          to: '/motivos-exclusao',
          label: 'Motivos de Exclusão',
          icon: UserX,
          roles: ['admin'],
        },
        {
          to: '/perfis',
          label: 'Perfis de Usuário',
          icon: ShieldCheck,
          roles: ['admin'],
        },
        {
          to: '/exportacao',
          label: 'Exportação de Dados',
          icon: DatabaseBackup,
          roles: ['admin'],
        },
        {
          to: '/retaguarda/importacao',
          label: 'Importação de Dados',
          icon: UploadCloud,
          roles: ['admin'],
        },
        {
          to: '/retaguarda/relatorios/carga-mensalidades',
          label: 'Carga de Mensalidades',
          icon: BarChart3,
          roles: ['admin'],
        },
        {
          to: '/retaguarda/relatorios/historico-importacoes',
          label: 'Histórico de Importações',
          icon: FileSpreadsheet,
          roles: ['admin'],
        },
        {
          to: '/admin/permissoes',
          label: 'Matriz de Permissões',
          icon: KeyRound,
          roles: ['admin'],
        },
      ],
    },
  ]

  const toggleGroup = (groupId: string, currentlyOpen: boolean) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupId]: !currentlyOpen,
    }))
  }

  // Filtragem com base nos perfis do usuário logado
  const isItemVisible = (roles: string[], allowDiretoria?: boolean) => {
    if (roles.includes(perfil)) return true
    if (allowDiretoria && isDiretoria) return true
    return false
  }

  const filteredNavEntries = navEntries
    .map((entry) => {
      if (entry.type === 'single') {
        return isItemVisible(entry.roles, entry.allowDiretoria) ? entry : null
      }
      // Para grupos: filtrar subitens permitidos
      const accessibleSubItems = entry.items.filter((item) =>
        isItemVisible(item.roles, item.allowDiretoria),
      )
      // Se não houver subitens visíveis, não exibe o grupo
      if (accessibleSubItems.length === 0) return null
      return {
        ...entry,
        items: accessibleSubItems,
      }
    })
    .filter((entry): entry is NavEntry => entry !== null)

  // O perfil atendente NÃO enxerga o grupo "Administração": seus itens permitidos
  // (Benefícios, Mensalidades, Adesões, Dependentes, Documentos) sobem como itens
  // diretos do menu. Admin/analista continuam vendo o grupo normalmente.
  const finalNavEntries: NavEntry[] = []
  filteredNavEntries.forEach((entry) => {
    if (entry.type === 'group' && entry.id === 'administracao' && perfil === 'atendente') {
      entry.items.forEach((sub) => {
        finalNavEntries.push({
          type: 'single',
          to: sub.to,
          label: sub.label,
          icon: sub.icon,
          roles: sub.roles,
          allowDiretoria: sub.allowDiretoria,
        })
      })
    } else {
      finalNavEntries.push(entry)
    }
  })

  const getPageTitle = () => {
    const path = location.pathname
    if (path === '/') return 'Visão Geral & Indicadores'
    if (path.startsWith('/area-associado') || path.startsWith('/associado-area'))
      return 'Área do Associado'
    if (path.startsWith('/associados/')) return 'Detalhes do Associado'
    if (path.startsWith('/associados')) return 'Gestão de Associados'
    if (path.startsWith('/aniversariantes')) return 'Aniversariantes'
    if (path.startsWith('/excluidos')) return 'Associados Excluídos'
    if (path.startsWith('/diretoria')) return 'Diretoria Executiva'
    if (path.startsWith('/funcionarios')) return 'Quadro de Funcionários'
    if (path.startsWith('/juridico')) return 'Departamento Jurídico'
    if (path.startsWith('/dependentes')) return 'Dependentes & Beneficiários'
    if (path.startsWith('/adesoes')) return 'Adesões e Recadastramento'
    if (path.startsWith('/documentos')) return 'Arquivo de Documentos Digitalizados'
    if (path.startsWith('/mensalidades')) return 'Controle de Mensalidades'
    if (path.startsWith('/beneficios')) return 'Benefícios da Associação'
    if (path.startsWith('/acesso')) return 'Controle de Acesso ao Prédio'
    if (path.startsWith('/agenda')) return 'Agendar Serviços'
    if (path.startsWith('/servicos')) return 'Gestão da Agenda'
    if (path.startsWith('/formularios')) return 'Formulários para Impressão'
    if (path.startsWith('/pilates')) return 'Controle do Pilates'
    if (path.startsWith('/usuarios')) return 'Administração de Usuários'
    if (path.startsWith('/motivos-exclusao')) return 'Motivos de Exclusão'
    if (path.startsWith('/perfis')) return 'Perfis de Usuário'
    if (path.startsWith('/admin/permissoes')) return 'Matriz de Permissões'
    if (path.startsWith('/exportacao')) return 'Exportação de Dados & Backup'
    if (path.startsWith('/retaguarda/importacao') || path.startsWith('/importacao'))
      return 'Importação de Dados & Carga de Bases'
    if (path.startsWith('/financeiro/bancos')) return 'Cadastro de Bancos'
    if (path.startsWith('/financeiro/contas')) return 'Contas Financeiras'
    if (path.startsWith('/financeiro')) return 'Módulo Financeiro & Saldos'
    if (path.startsWith('/retaguarda/relatorios') || path.startsWith('/relatorios'))
      return 'Relatórios Administrativos'
    return 'Gestão de Associação'
  }

  const userInitials = (user?.nome_completo || user?.name || user?.email || 'AD')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('')

  const perfilLabel =
    {
      admin: 'Administrador',
      analista: 'Analista',
      atendente: 'Atendente',
      profissional: 'Profissional',
    }[perfil] || 'Usuário'

  const [canScrollDown, setCanScrollDown] = useState(false)
  const [canScrollUp, setCanScrollUp] = useState(false)
  const navScrollRef = React.useRef<HTMLDivElement>(null)

  const checkScrollState = React.useCallback(() => {
    const el = navScrollRef.current
    if (!el) return
    const hasMoreDown = el.scrollHeight - el.scrollTop - el.clientHeight > 8
    const hasMoreUp = el.scrollTop > 8
    setCanScrollDown(hasMoreDown)
    setCanScrollUp(hasMoreUp)
  }, [])

  React.useEffect(() => {
    checkScrollState()
    const el = navScrollRef.current
    if (!el) return
    const onScroll = () => checkScrollState()
    el.addEventListener('scroll', onScroll, { passive: true })
    const resizeObserver = new ResizeObserver(() => {
      checkScrollState()
    })
    resizeObserver.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      resizeObserver.disconnect()
    }
  }, [checkScrollState, openGroups, finalNavEntries.length])

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col text-slate-100">
      {/* Brand Header - Fixo no topo */}
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-teal-900/60 px-5">
        <div className="flex h-10 w-12 items-center justify-center rounded-lg bg-white p-0.5 shadow-md">
          <img src="/logo-campec.png" alt="Logo CAMPEC" className="h-9 w-auto object-contain" />
        </div>
        <div className="flex flex-col">
          <span className="text-base font-bold tracking-tight text-white">CAMPEC</span>
          <span className="text-[11px] font-medium text-teal-200/70">
            Assoc. Policiais Militares
          </span>
        </div>
      </div>

      {/* Navigation Scrollable Container com indicador de overflow */}
      <div className="relative flex-1 min-h-0">
        {/* Fade indicador sutil no topo quando houver scroll para cima */}
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-[#0F3A4D] to-transparent transition-opacity duration-200',
            canScrollUp ? 'opacity-100' : 'opacity-0',
          )}
        />

        <div
          ref={navScrollRef}
          onScroll={checkScrollState}
          className="h-full overflow-y-auto px-3 py-4 [scrollbar-width:thin] [scrollbar-color:#1e4e63_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-teal-800/60 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-teal-700/80"
        >
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-teal-200/50">
            Navegação Principal
          </p>
          <nav className="space-y-1">
            {finalNavEntries.map((entry) => {
              if (entry.type === 'single') {
                const Icon = entry.icon
                const isActive =
                  entry.to === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(entry.to)

                return (
                  <NavLink
                    key={entry.to}
                    to={entry.to}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150',
                      isActive
                        ? 'bg-teal-800/70 text-white font-semibold shadow-inner border-l-4 border-[#2E9E6B]'
                        : 'text-slate-300 hover:bg-teal-950/40 hover:text-white',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-5 w-5 shrink-0 transition-transform group-hover:scale-105',
                        isActive ? 'text-[#2E9E6B]' : 'text-slate-400 group-hover:text-slate-200',
                      )}
                    />
                    <span className="truncate">{entry.label}</span>
                    {isActive && (
                      <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#2E9E6B]" />
                    )}
                  </NavLink>
                )
              }

              // Grupo colapsável com subitens
              const GroupIcon = entry.icon
              const hasActiveChild = entry.items.some((sub) =>
                sub.to === '/' ? location.pathname === '/' : location.pathname.startsWith(sub.to),
              )
              // Se o usuário alternou o grupo, respeita seu clique; por padrão fica expandido ou ativo
              const isOpen = openGroups[entry.id] ?? true
              const isRetaguarda = entry.id === 'retaguarda'

              return (
                <div
                  key={entry.id}
                  className={cn(
                    'space-y-1',
                    isRetaguarda && 'pt-2 mt-2 border-t border-teal-900/50',
                  )}
                >
                  {isRetaguarda && (
                    <div className="px-3 pb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400/90 flex items-center gap-1.5">
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
                        Área Administrativa
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleGroup(entry.id, isOpen)}
                    className={cn(
                      'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 text-left cursor-pointer',
                      isRetaguarda
                        ? hasActiveChild
                          ? 'text-white bg-teal-950/50 border border-teal-700/40'
                          : 'text-amber-200/90 hover:bg-teal-950/40 hover:text-white'
                        : hasActiveChild
                          ? 'text-white bg-teal-950/30'
                          : 'text-slate-300 hover:bg-teal-950/40 hover:text-white',
                    )}
                    aria-expanded={isOpen}
                  >
                    <GroupIcon
                      className={cn(
                        'h-5 w-5 shrink-0 transition-transform group-hover:scale-105',
                        isRetaguarda
                          ? hasActiveChild
                            ? 'text-amber-400'
                            : 'text-amber-400/80 group-hover:text-amber-300'
                          : hasActiveChild
                            ? 'text-[#2E9E6B]'
                            : 'text-slate-400 group-hover:text-slate-200',
                      )}
                    />
                    <span
                      className={cn(
                        'flex-1 font-semibold tracking-wide text-xs uppercase',
                        isRetaguarda ? 'text-amber-200 font-bold' : 'text-teal-200/90',
                      )}
                    >
                      {entry.label}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 transition-transform duration-200',
                        isRetaguarda ? 'text-amber-300/70' : 'text-slate-400',
                        isOpen && 'rotate-180 text-teal-200',
                      )}
                    />
                  </button>

                  {isOpen && (
                    <div className="ml-4 space-y-1 border-l border-teal-900/60 pl-2">
                      {entry.items.map((subItem) => {
                        const SubIcon = subItem.icon
                        const isSubActive =
                          subItem.to === '/'
                            ? location.pathname === '/'
                            : location.pathname.startsWith(subItem.to)

                        return (
                          <NavLink
                            key={subItem.to}
                            to={subItem.to}
                            onClick={() => setMobileOpen(false)}
                            className={cn(
                              'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-all duration-150',
                              isSubActive
                                ? 'bg-teal-800/70 text-white font-semibold shadow-inner border-l-4 border-[#2E9E6B]'
                                : 'text-slate-300 hover:bg-teal-950/40 hover:text-white',
                            )}
                          >
                            <SubIcon
                              className={cn(
                                'h-4 w-4 shrink-0 transition-transform group-hover:scale-105',
                                isSubActive
                                  ? 'text-[#2E9E6B]'
                                  : 'text-slate-400 group-hover:text-slate-200',
                              )}
                            />
                            <span className="truncate">{subItem.label}</span>
                            {isSubActive && (
                              <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-[#2E9E6B]" />
                            )}
                          </NavLink>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
        </div>

        {/* Fade indicador sutil na base quando houver mais conteúdo abaixo */}
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-gradient-to-t from-[#0F3A4D] to-transparent transition-opacity duration-200',
            canScrollDown ? 'opacity-100' : 'opacity-0',
          )}
        />
      </div>

      {/* User Footer on Sidebar - Fixo na base */}
      <div className="shrink-0 border-t border-teal-900/60 p-3 space-y-2">
        <div className="flex items-center gap-3 rounded-lg bg-teal-950/40 p-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0F3A4D] border border-teal-600/40 text-sm font-bold text-teal-200">
            {userInitials}
          </div>
          <div className="flex flex-1 flex-col overflow-hidden">
            <span className="truncate text-sm font-semibold text-white">
              {user?.nome_completo || user?.name || user?.email}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[10px] font-medium bg-[#2E9E6B]/20 text-[#2E9E6B]">
                <ShieldCheck className="h-2.5 w-2.5" />
                {perfilLabel}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setMobileOpen(false)
                setChangePasswordOpen(true)
              }}
              title="Alterar minha senha"
              className="h-8 w-8 text-slate-400 hover:bg-teal-800/50 hover:text-white"
            >
              <KeyRound className="h-4 w-4 text-teal-300" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              title="Sair do sistema"
              className="h-8 w-8 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileOpen(false)
            setChangePasswordOpen(true)
          }}
          className="w-full flex items-center justify-center gap-2 rounded-md bg-teal-900/40 hover:bg-teal-800/60 text-teal-200 hover:text-white py-1.5 px-2 text-xs font-medium transition-colors border border-teal-700/40"
        >
          <KeyRound className="h-3.5 w-3.5 text-[#2E9E6B]" />
          <span>Alterar minha senha</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-[#F5F7FA]">
      {/* Desktop Fixed Sidebar (260px) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] flex-col bg-[#0F3A4D] shadow-xl md:flex">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex h-full max-h-screen w-72 flex-col bg-[#0F3A4D] shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-20 rounded-md p-1.5 text-slate-300 hover:bg-teal-900/60 hover:text-white"
              aria-label="Fechar menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}
      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col md:pl-[260px]">
        {/* Top Header (64px) */}
        <header className="sticky top-0 z-20 flex h-16 w-full items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur shadow-sm sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(true)}
              className="text-slate-600 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <h1 className="text-lg font-bold text-[#1A2B3C] sm:text-xl">{getPageTitle()}</h1>
          </div>

          <div className="flex items-center gap-3">
            {/* Sino funcional de pendências com contagem real e dropdown */}
            <NotificationBell userRole={perfil} userCpf={user?.member_cpf} />

            {/* Avatar / Perfil do usuário no cabeçalho */}
            <div className="flex items-center gap-2 pl-1 border-l border-slate-200">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0F3A4D] border border-teal-600/40 text-xs font-bold text-teal-200 shadow-sm"
                title={`${user?.nome_completo || user?.name || user?.email || 'Usuário'} (${perfilLabel})`}
              >
                {userInitials}
              </div>
              <div className="hidden flex-col sm:flex">
                <span className="max-w-[140px] truncate text-xs font-semibold text-slate-800">
                  {user?.nome_completo || user?.name || user?.email}
                </span>
                <span className="text-[10px] text-slate-500">{perfilLabel}</span>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content View with smooth animation */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8 animate-fade-in">
          <Outlet />
        </main>

        {/* Change Password Modal (voluntário ou obrigatório no primeiro acesso) */}
        <ChangePasswordModal
          open={mustChangePassword || changePasswordOpen}
          onOpenChange={setChangePasswordOpen}
          isEnforced={mustChangePassword}
        />

        {/* Footer */}
        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500">
          <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
            <span>SACCAMPEC — Sistema de Gestão de Associação &bull; Versão 0.0.464</span>
            <div className="flex items-center gap-4">
              <span className="text-[#2E9E6B] font-medium">● Base conectada</span>
              <a href="#" className="hover:text-slate-700 hover:underline">
                Suporte Técnico
              </a>
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}

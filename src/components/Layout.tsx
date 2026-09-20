import React, { useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  Award,
  Briefcase,
  Users2,
  ClipboardCheck,
  FileText,
  CreditCard,
  Gift,
  CalendarDays,
  UserCog,
  LogOut,
  Menu,
  X,
  Search,
  Bell,
  Building2,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export default function Layout() {
  const { user, perfil, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [globalSearch, setGlobalSearch] = useState('')

  const navItems = [
    {
      to: '/',
      label: 'Início',
      icon: LayoutDashboard,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/associados',
      label: 'Associados',
      icon: Users,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/diretoria',
      label: 'Diretoria',
      icon: Award,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/funcionarios',
      label: 'Funcionários',
      icon: Briefcase,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/dependentes',
      label: 'Dependentes',
      icon: Users2,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/adesoes',
      label: 'Adesões',
      icon: ClipboardCheck,
      roles: ['admin', 'analista'], // Admin e Analista apenas; Atendente NÃO vê
    },
    {
      to: '/documentos',
      label: 'Documentos',
      icon: FileText,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/mensalidades',
      label: 'Mensalidades',
      icon: CreditCard,
      roles: ['admin', 'analista'], // Atendente não gerencia mensalidades
    },
    {
      to: '/beneficios',
      label: 'Benefícios',
      icon: Gift,
      roles: ['admin', 'analista'],
    },
    {
      to: '/servicos',
      label: 'Serviços',
      icon: CalendarDays,
      roles: ['admin', 'analista', 'atendente'],
    },
    {
      to: '/usuarios',
      label: 'Usuários',
      icon: UserCog,
      roles: ['admin'], // Somente admin vê usuários
    },
  ]

  const filteredNavItems = navItems.filter((item) => item.roles.includes(perfil))

  const getPageTitle = () => {
    const path = location.pathname
    if (path === '/') return 'Visão Geral & Indicadores'
    if (path.startsWith('/associados/')) return 'Detalhes do Associado'
    if (path.startsWith('/associados')) return 'Gestão de Associados'
    if (path.startsWith('/diretoria')) return 'Diretoria Executiva'
    if (path.startsWith('/funcionarios')) return 'Quadro de Funcionários'
    if (path.startsWith('/dependentes')) return 'Dependentes & Beneficiários'
    if (path.startsWith('/adesoes')) return 'Fila de Adesões & Recadastramentos'
    if (path.startsWith('/documentos')) return 'Arquivo de Documentos Digitalizados'
    if (path.startsWith('/mensalidades')) return 'Controle de Mensalidades'
    if (path.startsWith('/beneficios')) return 'Benefícios da Associação'
    if (path.startsWith('/servicos')) return 'Agenda de Serviços & Profissionais'
    if (path.startsWith('/usuarios')) return 'Administração de Usuários'
    return 'Gestão de Associação'
  }

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (globalSearch.trim()) {
      navigate(`/associados?q=${encodeURIComponent(globalSearch.trim())}`)
      setGlobalSearch('')
    }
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
    }[perfil] || 'Usuário'

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between text-slate-100">
      <div>
        {/* Brand Header */}
        <div className="flex h-16 items-center gap-3 border-b border-teal-900/60 px-5">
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

        {/* Navigation */}
        <div className="px-3 py-4">
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-teal-200/50">
            Navegação Principal
          </p>
          <nav className="space-y-1">
            {filteredNavItems.map((item) => {
              const Icon = item.icon
              const isActive =
                item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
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
                      'h-5 w-5 transition-transform group-hover:scale-105',
                      isActive ? 'text-[#2E9E6B]' : 'text-slate-400 group-hover:text-slate-200',
                    )}
                  />
                  <span>{item.label}</span>
                  {isActive && <ChevronRight className="ml-auto h-4 w-4 text-[#2E9E6B]" />}
                </NavLink>
              )
            })}
          </nav>
        </div>
      </div>

      {/* User Footer on Sidebar */}
      <div className="border-t border-teal-900/60 p-3">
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
          <div className="relative z-10 flex w-72 flex-col bg-[#0F3A4D] shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1.5 text-slate-300 hover:bg-teal-900/60 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col md:pl-[260px]">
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
            {/* Quick search */}
            <form onSubmit={handleGlobalSearch} className="relative hidden sm:block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="text"
                placeholder="Buscar associado (nome ou CPF)..."
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                className="h-9 w-64 rounded-lg bg-slate-50 pl-9 text-xs transition-all focus:w-80 focus:bg-white"
              />
            </form>

            {/* Notification placeholder badge */}
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-slate-500 hover:text-slate-700"
                title="Notificações"
              >
                <Bell className="h-4 w-4" />
                <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-[#E07B39]" />
              </Button>
            </div>
          </div>
        </header>

        {/* Page Content View with smooth animation */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 animate-fade-in">
          <Outlet />
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500">
          <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
            <span>SACCAMPEC — Sistema de Gestão de Associação &bull; Versão 1.0.0</span>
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

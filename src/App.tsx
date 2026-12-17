import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { PermissoesProvider } from '@/hooks/usePermissoes'
import { MenuGuard } from '@/components/MenuGuard'
import SemPermissaoPage from '@/pages/SemPermissaoPage'
import { MatrizPermissoesPage } from '@/pages/admin/MatrizPermissoesPage'

import Layout from '@/components/Layout'
import Index from '@/pages/Index'
import LoginPage from '@/pages/LoginPage'
import MembersPage from '@/pages/MembersPage'
import AniversariantesPage from '@/pages/AniversariantesPage'
import MemberDetailPage from '@/pages/MemberDetailPage'
import MemberAreaPage from '@/pages/MemberAreaPage'
import ExcluidosPage from '@/pages/ExcluidosPage'
import DiretoriaPage from '@/pages/DiretoriaPage'
import EmployeesPage from '@/pages/EmployeesPage'
import DependentsPage from '@/pages/DependentsPage'
import DocumentsPage from '@/pages/DocumentsPage'
import PaymentsPage from '@/pages/PaymentsPage'
import PagamentosDuplicadosPage from '@/pages/PagamentosDuplicadosPage'
import { FinanceiroPage } from '@/pages/finance/FinanceiroPage'
import { BanksPage } from '@/pages/finance/BanksPage'
import { AccountsPage } from '@/pages/finance/AccountsPage'
import { DespesasPage } from '@/pages/finance/DespesasPage'
import { DespesasRecorrentesPage } from '@/pages/finance/DespesasRecorrentesPage'
import { CategoriasPage } from '@/pages/finance/CategoriasPage'
import { BalanceteAnaliticoPage } from '@/pages/finance/BalanceteAnaliticoPage'
import BenefitsPage from '@/pages/BenefitsPage'
import ServicesPage from '@/pages/ServicesPage'
import FormulariosPage from '@/pages/FormulariosPage'
import AgendaPage from '@/pages/AgendaPage'
import LegalCasesPage from '@/pages/LegalCasesPage'
import LegalCaseDetailPage from '@/pages/LegalCaseDetailPage'
import UsersPage from '@/pages/UsersPage'
import ExclusionReasonsPage from '@/pages/ExclusionReasonsPage'
import ProfilesPage from '@/pages/ProfilesPage'
import AdhesionsPage from '@/pages/AdhesionsPage'
import DataExportPage from '@/pages/DataExportPage'
import DataImportPage from '@/pages/DataImportPage'
import CargaMensalidadesReportPage from '@/pages/CargaMensalidadesReportPage'
import ImportHistoryReportPage from '@/pages/ImportHistoryReportPage'
import PublicAdhesionPage from '@/pages/PublicAdhesionPage'
import PublicCheckoutPage from '@/pages/PublicCheckoutPage'
import PortalAssociadoPage from '@/pages/PortalAssociadoPage'
import PublicAuxilioFuneralPage from '@/pages/PublicAuxilioFuneralPage'
import AccessPage from '@/pages/AccessPage'
import PilatesPage from '@/pages/PilatesPage'
import NotFound from '@/pages/NotFound'

// Redireciona usuário autenticado para fora de /login
function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  if (isLoading) return null
  if (isAuthenticated) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}

const App = () => (
  <BrowserRouter>
    <AuthProvider>
      <PermissoesProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <Routes>
            {/* Rota pública de Adesão / Recadastramento (sem login) */}
            <Route path="/adesao" element={<PublicAdhesionPage />} />

            {/* Rota pública de Checkout / Pagamento Online via Asaas (sem login) */}
            <Route path="/pagamento" element={<PublicCheckoutPage />} />

            {/* Rota pública de Orientações sobre o Auxílio Funeral do Titular (Icatu Seguros) */}
            <Route path="/auxilio-funeral" element={<PublicAuxilioFuneralPage />} />

            {/* Rota pública do Portal do Associado (Autoatendimento sem login tradicional) */}
            <Route path="/portal-associado" element={<PortalAssociadoPage />} />

            {/* Rota pública de Login */}
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />

            {/* Rotas protegidas dentro do Layout */}
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              {/* 1. Início (Dashboard) */}
              <Route
                path="/"
                element={
                  <MenuGuard menuKey="inicio">
                    <Index />
                  </MenuGuard>
                }
              />
              {/* 2. Área do Associado & Associados */}
              <Route
                path="/area-associado"
                element={
                  <MenuGuard menuKey="area-associado">
                    <MemberAreaPage />
                  </MenuGuard>
                }
              />
              <Route path="/associado-area" element={<Navigate to="/area-associado" replace />} />
              <Route
                path="/associados"
                element={
                  <MenuGuard menuKey="associados">
                    <MembersPage />
                  </MenuGuard>
                }
              />
              <Route
                path="/associados/:id"
                element={
                  <MenuGuard menuKey="associados">
                    <MemberDetailPage />
                  </MenuGuard>
                }
              />
              {/* Aniversariantes (calendário mensal) */}
              <Route
                path="/aniversariantes"
                element={
                  <MenuGuard menuKey="aniversariantes">
                    <AniversariantesPage />
                  </MenuGuard>
                }
              />
              <Route
                path="/excluidos"
                element={
                  <MenuGuard menuKey="excluidos">
                    <ExcluidosPage />
                  </MenuGuard>
                }
              />
              {/* 2.1 Diretoria Executiva */}
              <Route
                path="/diretoria"
                element={
                  <MenuGuard menuKey="diretoria">
                    <DiretoriaPage />
                  </MenuGuard>
                }
              />
              {/* 2.2 Quadro de Funcionários */}
              <Route
                path="/funcionarios"
                element={
                  <MenuGuard menuKey="funcionarios">
                    <EmployeesPage />
                  </MenuGuard>
                }
              />
              {/* 2.2.1 Departamento Jurídico (Restrito à Diretoria/Admin e ao Profissional) */}
              <Route
                path="/juridico"
                element={
                  <MenuGuard menuKey="juridico">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'profissional']}
                      allowDiretoria={true}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: os dados jurídicos são acessíveis exclusivamente pela diretoria e pelo profissional responsável."
                    >
                      <LegalCasesPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/juridico/:id"
                element={
                  <MenuGuard menuKey="juridico">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'profissional']}
                      allowDiretoria={true}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: os dados jurídicos são acessíveis exclusivamente pela diretoria e pelo profissional responsável."
                    >
                      <LegalCaseDetailPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 2.3 Dependentes e Beneficiários */}
              <Route
                path="/dependentes"
                element={
                  <MenuGuard menuKey="dependentes">
                    <DependentsPage />
                  </MenuGuard>
                }
              />
              {/* 2.4 Adesões e Recadastramento (Admin, Analista & Atendente) */}
              <Route
                path="/adesoes"
                element={
                  <MenuGuard menuKey="adesoes">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <AdhesionsPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 2.5 Documentos Digitalizados */}
              <Route
                path="/documentos"
                element={
                  <MenuGuard menuKey="documentos">
                    <DocumentsPage />
                  </MenuGuard>
                }
              />
              {/* 2.6 Controle de Acesso ao Prédio (Admin, Analista & Atendente) */}
              <Route
                path="/acesso"
                element={
                  <MenuGuard menuKey="acesso">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <AccessPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 3. Mensalidades (Admin, Analista & Atendente) */}
              <Route
                path="/mensalidades"
                element={
                  <MenuGuard menuKey="mensalidades">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <PaymentsPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* Conferência de Mensalidades Duplicadas: admin e analista apenas */}
              <Route
                path="/mensalidades/duplicados"
                element={
                  <MenuGuard menuKey="mensalidades">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/mensalidades"
                      deniedMessage="Acesso restrito: a conferência de mensalidades duplicadas é exclusiva de administradores e analistas."
                    >
                      <PagamentosDuplicadosPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 4. Benefícios (Admin, Analista & Atendente para Triagem) */}
              <Route
                path="/beneficios"
                element={
                  <MenuGuard menuKey="beneficios">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <BenefitsPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 5. Agenda de Serviços & Atendimentos */}
              <Route
                path="/agenda"
                element={
                  <MenuGuard menuKey="agenda">
                    <AgendaPage />
                  </MenuGuard>
                }
              />
              <Route
                path="/servicos"
                element={
                  <MenuGuard menuKey="servicos">
                    <ServicesPage />
                  </MenuGuard>
                }
              />
              {/* 5.1 Controle do Pilates (grade semanal, matrículas, presenças, lista de espera) */}
              {/* 5.05 Formulários em branco p/ contingência (v0.0.464) */}
              <Route
                path="/formularios"
                element={
                  <MenuGuard menuKey="formularios">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <FormulariosPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/pilates"
                element={
                  <MenuGuard menuKey="pilates">
                    <ProtectedRoute allowedPerfis={['admin', 'analista', 'atendente']}>
                      <PilatesPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* Módulo Financeiro: restrito a admin e analista (atendente NÃO vê nem acessa) */}
              <Route
                path="/financeiro"
                element={
                  <MenuGuard menuKey="financeiro-geral">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: a área Financeira é exclusiva de administradores e analistas."
                    >
                      <FinanceiroPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/bancos"
                element={
                  <MenuGuard menuKey="financeiro-bancos">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: o cadastro de bancos é exclusivo de administradores e analistas."
                    >
                      <BanksPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/contas"
                element={
                  <MenuGuard menuKey="financeiro-contas">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: o cadastro de contas financeiras é exclusivo de administradores e analistas."
                    >
                      <AccountsPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/despesas"
                element={
                  <MenuGuard menuKey="financeiro-despesas">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: a gestão de despesas é exclusiva de administradores e analistas."
                    >
                      <DespesasPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/recorrentes"
                element={
                  <MenuGuard menuKey="financeiro-recorrentes">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: a gestão de despesas recorrentes é exclusiva de administradores e analistas."
                    >
                      <DespesasRecorrentesPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/categorias"
                element={
                  <MenuGuard menuKey="financeiro-categorias">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: o plano de contas e categorias é exclusivo de administradores e analistas."
                    >
                      <CategoriasPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/financeiro/balancete-analitico"
                element={
                  <MenuGuard menuKey="financeiro-balancete">
                    <ProtectedRoute
                      allowedPerfis={['admin', 'analista']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: o balancete analítico é exclusivo de administradores e analistas."
                    >
                      <BalanceteAnaliticoPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 6. Retaguarda (Somente Admin): Usuários, Motivos de Exclusão, Perfis e Exportação de Dados */}
              <Route
                path="/usuarios"
                element={
                  <MenuGuard menuKey="usuarios">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <UsersPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/motivos-exclusao"
                element={
                  <MenuGuard menuKey="motivos-exclusao">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <ExclusionReasonsPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/perfis"
                element={
                  <MenuGuard menuKey="perfis">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <ProfilesPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/exportacao"
                element={
                  <MenuGuard menuKey="exportacao">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <DataExportPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/retaguarda/importacao"
                element={
                  <MenuGuard menuKey="importacao">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <DataImportPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/importacao"
                element={
                  <MenuGuard menuKey="importacao">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <DataImportPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* 6.1 Relatórios da Retaguarda */}
              <Route
                path="/retaguarda/relatorios/carga-mensalidades"
                element={
                  <MenuGuard menuKey="relatorio-carga-mensalidades">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <CargaMensalidadesReportPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/retaguarda/relatorios/historico-importacoes"
                element={
                  <MenuGuard menuKey="relatorio-historico-importacoes">
                    <ProtectedRoute allowedPerfis={['admin']}>
                      <ImportHistoryReportPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              <Route
                path="/relatorios/carga-mensalidades"
                element={<Navigate to="/retaguarda/relatorios/carga-mensalidades" replace />}
              />
              <Route
                path="/relatorios/historico-importacoes"
                element={<Navigate to="/retaguarda/relatorios/historico-importacoes" replace />}
              />
              <Route
                path="/retaguarda/relatorios"
                element={<Navigate to="/retaguarda/relatorios/carga-mensalidades" replace />}
              />
              <Route
                path="/relatorios"
                element={<Navigate to="/retaguarda/relatorios/carga-mensalidades" replace />}
              />
              {/* Matriz de Permissões: rota admin, protegida por perfil E por menu */}
              <Route
                path="/admin/permissoes"
                element={
                  <MenuGuard menuKey="admin-permissoes">
                    <ProtectedRoute
                      allowedPerfis={['admin']}
                      redirectTo="/servicos"
                      deniedMessage="Acesso restrito: a Matriz de Permissões é exclusiva de administradores."
                    >
                      <MatrizPermissoesPage />
                    </ProtectedRoute>
                  </MenuGuard>
                }
              />
              {/* Bloqueio da área /admin (painel de Administração): acessível somente a
                  admin e analista. Atendente e demais perfis são redirecionados com aviso. */}
              <Route
                path="/admin/*"
                element={
                  <ProtectedRoute
                    allowedPerfis={['admin', 'analista']}
                    redirectTo="/servicos"
                    deniedMessage="Acesso restrito: a área de Administração é exclusiva de administradores e analistas."
                  >
                    <Navigate to="/" replace />
                  </ProtectedRoute>
                }
              />
            </Route>

            {/* Rota não encontrada */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </TooltipProvider>
      </PermissoesProvider>
    </AuthProvider>
  </BrowserRouter>
)

export default App

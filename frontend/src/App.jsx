import React, { lazy } from "react";
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import RoleGate from "./components/auth/RoleGate";
import { UI_PERMISSIONS } from "./utils/permissions";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import Layout from "./components/Layout";
import EmptyState from "./components/ui/EmptyState";
import ToastProvider from "./components/ui/ToastProvider";
import { AuthProvider } from "./contexts/AuthContext";
import Dashboard from "./pages/Dashboard";
import LoginPage from "./pages/auth/LoginPage";

// Cada tela e baixada ao abrir (teto de peso do frontend, ADR-008).
const AcessosPage = lazy(() => import("./pages/AcessosPage"));
const RelatoriosPage = lazy(() => import("./pages/RelatoriosPage"));
const RotinasPage = lazy(() => import("./pages/platform/RotinasPage"));
const AlunosPage = lazy(() => import("./pages/alunos/AlunosPage"));
const FormAlunoPage = lazy(() => import("./pages/alunos/FormAlunoPage"));
const PerfilPage = lazy(() => import("./pages/alunos/PerfilPage"));
const HistoricoAtividadesPage = lazy(() => import("./pages/auditoria/HistoricoAtividadesPage"));
const FinanceiroDashboard = lazy(() => import("./pages/financeiro/FinanceiroDashboard"));
const ContasFinanceirasPage = lazy(() => import("./pages/financeiro/ContasFinanceirasPage"));
const FinanceiroLayout = lazy(() => import("./pages/financeiro/FinanceiroLayout"));
const PlanoContasPage = lazy(() => import("./pages/financeiro/PlanoContasPage"));
const EstornosVendaPage = lazy(() => import("./pages/financeiro/EstornosVendaPage"));
const SolicitacoesAlunoPage = lazy(() => import("./pages/solicitacoes/SolicitacoesAlunoPage"));
const EstornosPagamentoPage = lazy(() => import("./pages/financeiro/EstornosPagamentoPage"));
const EstornosBaixaPage = lazy(() => import("./pages/financeiro/EstornosBaixaPage"));
const FechamentoMensalPage = lazy(() => import("./pages/financeiro/FechamentoMensalPage"));
const CaixasPage = lazy(() => import("./pages/financeiro/CaixasPage"));
const CaixaPage = lazy(() => import("./pages/caixa/CaixaPage"));
const OnboardingTenantPage = lazy(() => import("./pages/platform/OnboardingTenantPage"));
const PlanoAssociadosPage = lazy(() => import("./pages/planos/associacoes/PlanoAssociadosPage"));
const PlanosPage = lazy(() => import("./pages/planos/PlanosPage"));
const ProdutosPage = lazy(() => import("./pages/produtos/ProdutosPage"));
const TenantOverviewPage = lazy(() => import("./pages/tenant/TenantOverviewPage"));
const UsuariosInternosPage = lazy(() => import("./pages/usuarios/UsuariosInternosPage"));
const VendasProdutosPage = lazy(() => import("./pages/vendasProdutos/VendasProdutosPage"));
const IntegracoesPage = lazy(() => import("./pages/integracoes/IntegracoesPage"));
const MinhaContaPage = lazy(() => import("./pages/conta/MinhaContaPage"));
const ConfiguracoesPage = lazy(() => import("./pages/configuracoes/ConfiguracoesPage"));

// Tela com permissao propria: a recusa aparece antes de a tela carregar, e a
// API nao chega a ser chamada.
function Restrita({ permission, titulo = "Área restrita", texto = "O seu perfil não tem acesso a esta tela.", children }) {
  return <RoleGate permission={permission} fallback={<EmptyState title={titulo} description={texto} />}>{children}</RoleGate>;
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/acessos" element={<AcessosPage />} />
              <Route path="/relatorios" element={<RelatoriosPage />} />
              <Route path="/relatorios/:chave" element={<RelatoriosPage />} />

              <Route path="/alunos" element={<AlunosPage />} />
              <Route path="/alunos/novo" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_EDITAR} fallback={<Navigate to="/alunos" replace />}><FormAlunoPage /></RoleGate>} />
              <Route path="/alunos/editar/:id" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_EDITAR} fallback={<Navigate to="/alunos" replace />}><FormAlunoPage /></RoleGate>} />
              <Route path="/alunos/:id" element={<PerfilPage />} />
              <Route path="/solicitacoes-aluno" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR} fallback={<Navigate to="/dashboard" replace />}><SolicitacoesAlunoPage /></RoleGate>} />

              <Route path="/planos" element={<Restrita permission={UI_PERMISSIONS.PLANOS_VISUALIZAR}><PlanosPage /></Restrita>} />
              <Route path="/produtos" element={<Restrita permission={UI_PERMISSIONS.PRODUTOS_VISUALIZAR}><ProdutosPage /></Restrita>} />
              <Route path="/vendas-produtos" element={<Restrita permission={UI_PERMISSIONS.VENDAS_VISUALIZAR}><VendasProdutosPage /></Restrita>} />
              <Route path="/caixa" element={<RoleGate permission={UI_PERMISSIONS.CAIXA_OPERAR} fallback={<Navigate to="/dashboard" replace />}><CaixaPage /></RoleGate>} />
              <Route path="/planos/associacoes" element={<Restrita permission={UI_PERMISSIONS.PLANOS_VISUALIZAR}><PlanoAssociadosPage /></Restrita>} />
              <Route path="/usuarios-internos" element={<Restrita permission={UI_PERMISSIONS.USUARIOS_VISUALIZAR} titulo="Área restrita a administradores." texto="O seu perfil não gerencia usuários. Peça ao administrador da unidade para criar ou alterar acessos."><UsuariosInternosPage /></Restrita>} />
              <Route path="/historico-atividades" element={<Restrita permission={UI_PERMISSIONS.NAV_HISTORICO_ATIVIDADES} texto="O histórico de atividades fica disponível apenas para perfis autorizados."><HistoricoAtividadesPage /></Restrita>} />
              <Route path="/configuracoes" element={<RoleGate permission={UI_PERMISSIONS.NAV_CONFIGURACOES} fallback={<Navigate to="/dashboard" replace />}><ConfiguracoesPage /></RoleGate>} />
              <Route path="/minha-conta" element={<MinhaContaPage />} />
              <Route path="/integracoes" element={<Restrita permission={UI_PERMISSIONS.INTEGRACOES_MONITORAR}><IntegracoesPage /></Restrita>} />
              <Route path="/tenant/overview" element={<Restrita permission={UI_PERMISSIONS.TENANT_CONSOLIDADO_VISUALIZAR} texto="O consolidado da rede fica disponível apenas para perfis autorizados."><TenantOverviewPage /></Restrita>} />
              <Route path="/rotinas" element={<Restrita permission={UI_PERMISSIONS.PLATFORM_ROTINAS} texto="As cópias têm dados de todas as redes: só a conta master vê esta tela."><RotinasPage /></Restrita>} />
              <Route path="/platform/onboarding" element={<Restrita permission={UI_PERMISSIONS.PLATFORM_ONBOARDING_GERENCIAR} texto="O cadastro de redes é um fluxo interno da plataforma."><OnboardingTenantPage /></Restrita>} />

              <Route path="/financeiro" element={<FinanceiroLayout />}>
                <Route index element={<Navigate to="/financeiro/dashboardFinanceiro" replace />} />
                <Route path="dashboardFinanceiro" element={<FinanceiroDashboard />} />
                <Route path="contas-financeiras" element={<ContasFinanceirasPage />} />
                <Route path="plano-contas" element={<PlanoContasPage />} />
                <Route path="estornos-venda" element={<EstornosVendaPage />} />
                <Route path="estornos-pagamento" element={<EstornosPagamentoPage />} />
                <Route path="estornos-baixa" element={<EstornosBaixaPage />} />
                <Route path="caixas" element={<CaixasPage />} />
                <Route path="fechamento" element={<FechamentoMensalPage />} />
              </Route>
            </Route>
          </Route>
        </Routes>
        <ToastProvider />
      </Router>
    </AuthProvider>
  );
}

export default App;

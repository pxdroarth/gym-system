import React from "react";
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import RoleGate from "./components/auth/RoleGate";
import { UI_PERMISSIONS } from "./utils/permissions";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import Layout from "./components/Layout";
import ToastProvider from "./components/ui/ToastProvider";
import { AuthProvider } from "./contexts/AuthContext";
import AcessosPage from "./pages/AcessosPage";
import RelatoriosPage from "./pages/RelatoriosPage";
import Dashboard from "./pages/Dashboard";
import AlunosPage from "./pages/alunos/AlunosPage";
import FormAlunoPage from "./pages/alunos/FormAlunoPage";
import PerfilPage from "./pages/alunos/PerfilPage";
import HistoricoAtividadesPage from "./pages/auditoria/HistoricoAtividadesPage";
import LoginPage from "./pages/auth/LoginPage";
import FinanceiroDashboard from "./pages/financeiro/FinanceiroDashboard";
import ContasFinanceirasPage from "./pages/financeiro/ContasFinanceirasPage";
import FinanceiroLayout from "./pages/financeiro/FinanceiroLayout";
import PlanoContasPage from "./pages/financeiro/PlanoContasPage";
import EstornosVendaPage from "./pages/financeiro/EstornosVendaPage";
import SolicitacoesAlunoPage from "./pages/solicitacoes/SolicitacoesAlunoPage";
import EstornosPagamentoPage from "./pages/financeiro/EstornosPagamentoPage";
import EstornosBaixaPage from "./pages/financeiro/EstornosBaixaPage";
import FechamentoMensalPage from "./pages/financeiro/FechamentoMensalPage";
import CaixasPage from "./pages/financeiro/CaixasPage";
import CaixaPage from "./pages/caixa/CaixaPage";
import OnboardingTenantPage from "./pages/platform/OnboardingTenantPage";
import PlanoAssociadosPage from "./pages/planos/associacoes/PlanoAssociadosPage";
import PlanosPage from "./pages/planos/PlanosPage";
import ProdutosPage from "./pages/produtos/ProdutosPage";
import TenantOverviewPage from "./pages/tenant/TenantOverviewPage";
import UsuariosInternosPage from "./pages/usuarios/UsuariosInternosPage";
import VendasProdutosPage from "./pages/vendasProdutos/VendasProdutosPage";
import ConfiguracoesPage from "./pages/configuracoes/ConfiguracoesPage";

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

              <Route path="/alunos" element={<AlunosPage />} />
              <Route path="/alunos/novo" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_EDITAR} fallback={<Navigate to="/alunos" replace />}><FormAlunoPage /></RoleGate>} />
              <Route path="/alunos/editar/:id" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_EDITAR} fallback={<Navigate to="/alunos" replace />}><FormAlunoPage /></RoleGate>} />
              <Route path="/alunos/:id" element={<PerfilPage />} />
              <Route path="/solicitacoes-aluno" element={<RoleGate permission={UI_PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR} fallback={<Navigate to="/dashboard" replace />}><SolicitacoesAlunoPage /></RoleGate>} />

              <Route path="/planos" element={<PlanosPage />} />
              <Route path="/produtos" element={<ProdutosPage />} />
              <Route path="/vendas-produtos" element={<VendasProdutosPage />} />
              <Route path="/caixa" element={<RoleGate permission={UI_PERMISSIONS.CAIXA_OPERAR} fallback={<Navigate to="/dashboard" replace />}><CaixaPage /></RoleGate>} />
              <Route path="/planos/associacoes" element={<PlanoAssociadosPage />} />
              <Route path="/usuarios-internos" element={<UsuariosInternosPage />} />
              <Route path="/historico-atividades" element={<HistoricoAtividadesPage />} />
              <Route path="/configuracoes" element={<RoleGate permission={UI_PERMISSIONS.NAV_CONFIGURACOES} fallback={<Navigate to="/dashboard" replace />}><ConfiguracoesPage /></RoleGate>} />
              <Route path="/tenant/overview" element={<TenantOverviewPage />} />
              <Route path="/platform/onboarding" element={<OnboardingTenantPage />} />

              <Route path="/financeiro" element={<FinanceiroLayout />}>
                <Route index element={<FinanceiroDashboard />} />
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

import { useEffect, useRef, useState } from "react";
import gymLogo from "../assets/previa/gym.png";
import { NavLink, useLocation } from "react-router-dom";
import {
  DatabaseBackup,
  House,
  FileText,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Wallet,
  FileClock,
  Package,
  Settings2,
  SlidersHorizontal,
  ShoppingCart,
  Plug,
  UserCog,
  Users,
  X } from "lucide-react";
import useAuth from "../hooks/useAuth";
import { UI_PERMISSIONS, userHasUiPermission } from "../utils/permissions";

// Menu lateral agrupado (16/12/2026): o dia a dia fica no primeiro nivel
// (Vendas, Caixa); o resto em grupos. Configuracoes, usuarios, historico e
// onboarding ficam na engrenagem do topo (configMenu).
export const menu = [
  { to: "/dashboard", label: "Dashboard", icon: House, permission: UI_PERMISSIONS.NAV_DASHBOARD },
  {
    label: "Alunos",
    icon: Users,
    submenu: [
      { to: "/alunos", label: "Alunos", permission: UI_PERMISSIONS.NAV_ALUNOS },
      { to: "/solicitacoes-aluno", label: "Cancelamentos", permission: UI_PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR },
      { to: "/acessos", label: "Acessos", permission: UI_PERMISSIONS.NAV_DASHBOARD },
    ],
  },
  { to: "/vendas-produtos", label: "Vendas", icon: ShoppingCart, permission: UI_PERMISSIONS.NAV_VENDAS },
  { to: "/caixa", label: "Caixa", icon: Wallet, permission: UI_PERMISSIONS.CAIXA_OPERAR },
  {
    label: "Cadastros",
    icon: Package,
    submenu: [
      { to: "/produtos", label: "Produtos", permission: UI_PERMISSIONS.NAV_PRODUTOS },
      { to: "/planos", label: "Planos", permission: UI_PERMISSIONS.NAV_PLANOS },
      { to: "/planos/associacoes", label: "Associações", permission: UI_PERMISSIONS.NAV_ASSOCIACOES },
    ],
  },
  {
    label: "Financeiro",
    icon: CircleDollarSign,
    permission: UI_PERMISSIONS.NAV_FINANCEIRO,
    submenu: [
      { to: "/financeiro/dashboardFinanceiro", label: "Dashboard Financeiro" },
      { to: "/financeiro/contas-financeiras", label: "Contas Financeiras" },
      { to: "/financeiro/plano-contas", label: "Plano de Contas" },
      { to: "/financeiro/estornos-venda", label: "Estornos de venda" },
      { to: "/financeiro/estornos-pagamento", label: "Estornos de pagamento" },
      { to: "/financeiro/estornos-baixa", label: "Estornos de baixa" },
      { to: "/financeiro/caixas", label: "Caixas" },
      { to: "/financeiro/fechamento", label: "Fechamento mensal" },
    ],
  },
  {
    label: "Relatórios",
    icon: FileText,
    submenu: [
      { to: "/relatorios", label: "Relatórios", permission: UI_PERMISSIONS.NAV_DASHBOARD },
      { to: "/tenant/overview", label: "Consolidado da rede", permission: UI_PERMISSIONS.NAV_TENANT_OVERVIEW },
    ],
  },
];

// Engrenagem do topo: administracao do sistema.
export const configMenu = [
  { to: "/configuracoes", label: "Configurações", icon: SlidersHorizontal, permission: UI_PERMISSIONS.NAV_CONFIGURACOES },
  { to: "/integracoes", label: "Integrações", icon: Plug, permission: UI_PERMISSIONS.INTEGRACOES_MONITORAR },
  { to: "/usuarios-internos", label: "Usuários", icon: UserCog, permission: UI_PERMISSIONS.USUARIOS_VISUALIZAR },
  { to: "/historico-atividades", label: "Histórico", icon: FileClock, permission: UI_PERMISSIONS.NAV_HISTORICO_ATIVIDADES },
  { to: "/platform/onboarding", label: "Onboarding", icon: Settings2, permission: UI_PERMISSIONS.NAV_PLATFORM_ONBOARDING },
  { to: "/rotinas", label: "Rotinas e backup", icon: DatabaseBackup, permission: UI_PERMISSIONS.PLATFORM_ROTINAS },
];

// Itens que o usuario ve: no grupo, cada subitem tem a propria permissao (ou
// herda a do grupo); grupo sem subitem visivel some.
export function menuVisivel(user) {
  return menu.flatMap((item) => {
    if (!item.submenu) return userHasUiPermission(user, item.permission) ? [item] : [];
    if (item.permission && !userHasUiPermission(user, item.permission)) return [];
    const submenu = item.submenu.filter((sub) => !sub.permission || userHasUiPermission(user, sub.permission));
    return submenu.length ? [{ ...item, submenu }] : [];
  });
}

const grupoAtivo = (item, pathname) => item.submenu.some((sub) => pathname === sub.to || pathname.startsWith(`${sub.to}/`));

// compacto: abaixo de 1024 px o menu vira gaveta (mesmos links, submenu abre dentro).
export default function Sidebar({ aberta = true, compacto = false, gavetaAberta = false, onFechar, onAlternar }) {
  const [hovering, setHovering] = useState(false);
  const location = useLocation();
  const [open, setOpen] = useState(() => Object.fromEntries(
    menu.filter((item) => item.submenu && grupoAtivo(item, location.pathname)).map((item) => [item.label, true])
  ));
  const asideRef = useRef(null);
  const { user } = useAuth();
  const expanded = compacto || hovering || aberta;
  const visibleMenu = menuVisivel(user);

  // Entrar numa tela do grupo por um link (Dashboard, busca) abre o submenu dela.
  const grupoAtual = menu.find((item) => item.submenu && grupoAtivo(item, location.pathname))?.label;
  useEffect(() => {
    if (grupoAtual) setOpen((prev) => ({ ...prev, [grupoAtual]: true }));
  }, [grupoAtual]);

  // Ao abrir a gaveta, o foco vai para o primeiro link.
  useEffect(() => {
    if (compacto && gavetaAberta) {
      asideRef.current?.querySelector(".app-sidebar__nav a, .app-sidebar__nav button")?.focus();
    }
  }, [compacto, gavetaAberta]);

  // Com o menu recolhido, clicar num grupo (toque ou teclado) expande o menu ja aberto nele.
  const handleToggle = (label) => {
    if (!expanded) {
      onAlternar?.();
      setOpen((prev) => ({ ...prev, [label]: true }));
      return;
    }
    setOpen((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  return (
    <aside
      id="app-sidebar"
      ref={asideRef}
      aria-label="Menu principal"
      className={[
        "app-sidebar",
        expanded ? "" : "app-sidebar--collapsed",
        compacto ? "app-sidebar--drawer" : "",
        compacto && gavetaAberta ? "is-open" : "",
      ].filter(Boolean).join(" ")}
      onMouseEnter={() => !compacto && setHovering(true)}
      onMouseLeave={() => !compacto && setHovering(false)}
    >
      <div className="app-sidebar__brand">
        <NavLink to="/dashboard" aria-label="Gym System"><img className="app-sidebar__mark" src={gymLogo} alt="" /></NavLink>
        {expanded && (
          <div className="app-sidebar__brand-text">
            <div className="app-sidebar__title">Gym System</div>
            <div className="app-sidebar__subtitle">Gestão de Academias</div>
          </div>
        )}
        {compacto && (
          <button type="button" className="app-sidebar__close" onClick={onFechar} aria-label="Fechar menu">
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav className="app-sidebar__nav">
        {visibleMenu.map((item) => {
          const Icon = item.icon;

          if (item.submenu) {
            return (
              <div key={item.label}>
                <button
                  type="button"
                  className={`app-sidebar__submenu-trigger ${grupoAtivo(item, location.pathname) ? "active" : ""}`}
                  onClick={() => handleToggle(item.label)}
                  aria-expanded={Boolean(open[item.label])}
                  aria-controls={`submenu-${item.label}`}
                >
                  <span className="app-sidebar__icon">
                    <Icon size={18} />
                  </span>
                  {expanded && (
                    <>
                      <span className="app-sidebar__label">{item.label}</span>
                      <span className="app-sidebar__chevron">
                        {open[item.label] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </span>
                    </>
                  )}
                </button>

                {expanded && open[item.label] && (
                  <div className="app-sidebar__submenu" id={`submenu-${item.label}`}>
                    {item.submenu.map((sub) => (
                      <NavLink
                        key={sub.to}
                        to={sub.to}
                        end
                        className={({ isActive }) => `app-sidebar__subitem ${isActive ? "active" : ""}`}
                      >
                        {sub.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `app-sidebar__item ${isActive ? "active" : ""}`}
            >
              <span className="app-sidebar__icon">
                <Icon size={18} />
              </span>
              {expanded && <span className="app-sidebar__label">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {!compacto && (
        <button type="button" className="app-sidebar__collapse" onClick={onAlternar}
          aria-label={aberta ? "Recolher menu lateral" : "Expandir menu lateral"}>
          {aberta ? <ChevronsLeft size={18} /> : <ChevronsRight size={18} />}
          {aberta && <span>Recolher menu</span>}
        </button>
      )}
    </aside>
  );
}

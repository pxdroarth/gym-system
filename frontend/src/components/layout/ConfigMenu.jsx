import React, { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import useAuth from "../../hooks/useAuth";
import { userHasUiPermission } from "../../utils/permissions";
import { configMenu } from "../Sidebar";

// Engrenagem do topo (16/12/2026): Configuracoes, Usuarios, Historico e
// Onboarding saem do menu lateral.
export default function ConfigMenu() {
  const { user } = useAuth();
  const location = useLocation();
  const [aberto, setAberto] = useState(false);
  const raiz = useRef(null);
  const itens = configMenu.filter((item) => userHasUiPermission(user, item.permission));
  const ativo = itens.some((item) => location.pathname.startsWith(item.to));

  useEffect(() => { setAberto(false); }, [location.pathname]);
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (event) => { if (!raiz.current?.contains(event.target)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  if (!itens.length) return null;
  return (
    <div className="app-config-menu" ref={raiz} onKeyDown={(event) => { if (event.key === "Escape") setAberto(false); }}>
      <button
        type="button"
        className={`app-topbar__button ${ativo ? "is-active" : ""}`}
        onClick={() => setAberto((v) => !v)}
        title="Configurações e administração"
        aria-label="Configurações e administração"
        aria-haspopup="menu"
        aria-expanded={aberto}
      >
        <Settings size={19} aria-hidden="true" />
      </button>
      {aberto && (
        <div className="app-config-menu__panel" role="menu">
          {itens.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} role="menuitem"
                className={({ isActive }) => `app-config-menu__item ${isActive ? "active" : ""}`}>
                <Icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      )}
    </div>
  );
}

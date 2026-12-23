import React from "react";
import { LogOut } from "lucide-react";
import { Link } from "react-router-dom";
import Button from "../ui/Button";
import useAuth from "../../hooks/useAuth";
import { getRoleLabel } from "../../utils/permissions";

function initials(name) {
  return String(name || "SA")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export default function UserMenu() {
  const { user, logout } = useAuth();

  return (
    <div className="app-topbar__user">
      <Link to="/minha-conta" className="app-topbar__conta" title="Minha conta" aria-label="Minha conta">
        <span className="app-topbar__avatar">{initials(user?.nome || user?.login)}</span>
        <span className="hidden sm:block leading-tight">
          <span className="app-topbar__user-name block">{user?.nome || user?.login || "Operador"}</span>
          <span className="block text-[0.65rem] text-slate-500 font-semibold">{getRoleLabel(user?.papel)}</span>
        </span>
      </Link>
      <Button variant="ghost" size="sm" onClick={logout} title="Sair" aria-label="Sair" className="border-transparent">
        <LogOut size={14} />
      </Button>
    </div>
  );
}

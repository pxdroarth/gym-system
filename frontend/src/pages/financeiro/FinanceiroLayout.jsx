import React from "react";
import { Outlet } from "react-router-dom";
import RoleGate from "../../components/auth/RoleGate";
import PageHeader from "../../components/ui/PageHeader";
import RestrictedAreaNotice from "../../components/ui/RestrictedAreaNotice";
import { UI_PERMISSIONS } from "../../utils/permissions";

// As telas do financeiro ficam no menu lateral.
export default function FinanceiroLayout() {
  return (
    <RoleGate
      permission={UI_PERMISSIONS.FINANCEIRO_VISUALIZAR}
      fallback={(
        <div className="space-y-6">
          <PageHeader
            title="Financeiro restrito"
            subtitle="Consulte um responsável para solicitar acesso."
          />
          <RestrictedAreaNotice
            title="Acesso restrito"
            description="O seu perfil não tem acesso ao módulo financeiro."
          />
        </div>
      )}
    >
      <div className="finance-shell">
        <div className="animate-fadeIn min-h-[60vh]">
          <Outlet />
        </div>
      </div>
    </RoleGate>
  );
}

import { useEffect, useState } from "react";
import { DatabaseBackup } from "lucide-react";
import { Link } from "react-router-dom";
import useAuth from "../hooks/useAuth";
import { api } from "../services/Api";
import { UI_PERMISSIONS, userHasUiPermission } from "../utils/permissions";

// Aviso fixo para a conta master enquanto houver rotina com problema.
export default function AvisoRotinas() {
  const { user } = useAuth();
  const [avisos, setAvisos] = useState([]);
  const pode = userHasUiPermission(user, UI_PERMISSIONS.PLATFORM_ROTINAS);
  useEffect(() => {
    if (!pode) return undefined;
    let vivo = true;
    api.get("/rotinas/alertas").then(({ data }) => { if (vivo) setAvisos(data); }).catch(() => {});
    return () => { vivo = false; };
  }, [pode]);
  if (!pode || !avisos.length) return null;
  return (
    <div role="alert" data-testid="aviso-rotinas" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      <DatabaseBackup size={18} aria-hidden="true" />
      <span className="min-w-0 flex-1">{avisos.map((a) => <span key={a.rotina} className="block"><strong>{a.titulo}</strong>: {a.mensagem}</span>)}</span>
      <Link to="/rotinas">Ver rotinas</Link>
    </div>
  );
}

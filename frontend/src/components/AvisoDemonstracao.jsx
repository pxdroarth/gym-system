import { useEffect, useState } from "react";
import { api } from "../services/Api";

// Estado da API (versao e se e demonstracao), lido uma vez por carga da pagina.
let leitura = null;
export function lerSistema() {
  leitura = leitura || api.get("/health", { skipAuthHeader: true, skipAuthRefresh: true }).then(({ data }) => data).catch(() => { leitura = null; return {}; });
  return leitura;
}

export default function AvisoDemonstracao() {
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    let vivo = true;
    lerSistema().then((s) => { if (vivo) setDemo(Boolean(s.demonstracao)); });
    return () => { vivo = false; };
  }, []);
  return demo ? <p className="app-aviso-demo" role="note">Demonstração. Pessoas, valores e catracas são fictícios.</p> : null;
}

import { useEffect, useState } from "react";
import useAuth from "../../hooks/useAuth";
import { api, setJanelaDeMotivo } from "../../services/Api";
import ModalMotivo from "../ui/ModalMotivo";

// Conta master: motivo antes de ver o dinheiro de uma academia (22/12/2026).
export default function MotivoDoAcesso() {
  const { currentUnit } = useAuth();
  const [responder, setResponder] = useState(null);
  useEffect(() => {
    setJanelaDeMotivo(() => new Promise((ok) => { setResponder(() => ok); }));
    return () => setJanelaDeMotivo(null);
  }, []);
  if (!responder) return null;
  return (
    <ModalMotivo titulo="Por que você vai ver o financeiro?" confirmar="Continuar" minimo={10}
      descricao={`Você está em ${currentUnit?.nome || "uma academia"}. O motivo vale por 1 hora e fica no histórico que o dono da academia vê.`}
      onConfirmar={async ({ motivo }) => { await api.post("/suporte/acesso", { motivo }); responder(true); }}
      onClose={() => { responder(false); setResponder(null); }} />
  );
}

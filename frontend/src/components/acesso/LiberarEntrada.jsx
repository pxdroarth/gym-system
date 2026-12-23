import { toast } from "react-toastify";
import { api } from "../../services/Api";
import ModalMotivo from "../ui/ModalMotivo";

// Entrada liberada na mao, com motivo, para quem o sistema negou (22/12/2026).
export default function LiberarEntrada({ aluno, onLiberada, onClose }) {
  return (
    <ModalMotivo titulo="Liberar entrada com motivo" confirmar="Liberar entrada" rotuloMotivo="Motivo da liberação" minimo={5}
      descricao={`${aluno.nome} entra só desta vez. O motivo e o seu nome ficam no histórico.`}
      onConfirmar={async ({ motivo }) => {
        await api.post("/acessos", { aluno_id: Number(aluno.id), liberacao_manual: true, motivo });
        toast.success(`${aluno.nome}: entrada liberada.`);
        onLiberada?.();
      }} onClose={onClose} />
  );
}

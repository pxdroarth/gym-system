import { useState } from "react";
import Button from "./Button";
import Input from "./Input";
import Modal from "./Modal";

// Pede um motivo (e, se preciso, um valor) sem a janela nativa do navegador.
// `onConfirmar` recebe { motivo, valor }; se lancar erro, a mensagem aparece aqui.
export default function ModalMotivo({ titulo, descricao, rotuloMotivo = "Motivo", rotuloValor, confirmar = "Confirmar", perigo = false, minimo = 3, onConfirmar, onClose }) {
  const [motivo, setMotivo] = useState("");
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const pronto = motivo.trim().length >= minimo && (!rotuloValor || valor.trim());

  async function enviar(e) {
    e.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      await onConfirmar({ motivo: motivo.trim(), valor: valor.trim() });
      onClose();
    } catch (falha) {
      setErro(falha?.response?.data?.message || falha?.response?.data?.error || falha?.message || "Não foi possível concluir.");
      setEnviando(false);
    }
  }

  return (
    <Modal title={titulo} onClose={() => { if (!enviando) onClose(); }}>
      <form onSubmit={enviar} className="space-y-4" noValidate>
        {descricao && <p className="text-sm text-slate-600">{descricao}</p>}
        {rotuloValor && <Input label={rotuloValor} inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus />}
        <Input label={rotuloMotivo} value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} autoFocus={!rotuloValor} />
        {erro && <p role="alert">{erro}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={enviando}>Voltar</Button>
          <Button type="submit" variant={perigo ? "danger" : undefined} disabled={!pronto || enviando}>{enviando ? "Enviando…" : confirmar}</Button>
        </div>
      </form>
    </Modal>
  );
}

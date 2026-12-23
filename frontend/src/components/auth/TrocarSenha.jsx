import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import useAuth from "../../hooks/useAuth";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Input from "../ui/Input";

const VAZIO = { atual: "", nova: "", repetida: "" };

export default function TrocarSenha({ obrigatoria = false, onTrocada }) {
  const { recarregarUsuario, logout } = useAuth();
  const [minimo, setMinimo] = useState(8);
  const [form, setForm] = useState(VAZIO);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { api.get("/auth/senha").then(({ data }) => setMinimo(data.data.minimo)).catch(() => {}); }, []);
  const campo = (nome) => ({ type: "password", value: form[nome], onChange: (e) => setForm({ ...form, [nome]: e.target.value }) });

  async function enviar(e) {
    e.preventDefault();
    if (form.nova.length < minimo) return setErro(`A senha nova precisa de pelo menos ${minimo} letras ou números.`);
    if (form.nova !== form.repetida) return setErro("As duas senhas novas não são iguais.");
    setEnviando(true);
    setErro("");
    try {
      await api.post("/auth/senha", { senha_atual: form.atual, senha_nova: form.nova });
      setForm(VAZIO);
      toast.success("Senha trocada. Os outros aparelhos saíram da sua conta.");
      if (obrigatoria) await recarregarUsuario();
      onTrocada?.();
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
    return setEnviando(false);
  }

  return (
    <Card className={`gym-panel ${obrigatoria ? "w-full max-w-md" : ""}`}>
      <h2 className="ui-section-title">{obrigatoria ? "Crie a sua senha" : "Trocar senha"}</h2>
      <p className="mt-1 text-sm text-slate-600">{obrigatoria
        ? "Você entrou com uma senha temporária. Troque por uma só sua para continuar."
        : "Trocar a senha encerra a sua conta nos outros aparelhos."}</p>
      <form className="mt-4 space-y-4" onSubmit={enviar} aria-label="Trocar senha">
        <Input label={obrigatoria ? "Senha temporária" : "Senha atual"} autoComplete="current-password" required {...campo("atual")} />
        <Input label={`Senha nova (mínimo ${minimo})`} autoComplete="new-password" required {...campo("nova")} />
        <Input label="Repita a senha nova" autoComplete="new-password" required {...campo("repetida")} />
        {erro && <p role="alert">{erro}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={enviando}>{enviando ? "Salvando…" : "Salvar senha"}</Button>
          {obrigatoria && <Button type="button" variant="ghost" onClick={logout}>Sair</Button>}
        </div>
      </form>
    </Card>
  );
}

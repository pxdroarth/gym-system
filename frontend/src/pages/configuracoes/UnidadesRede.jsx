import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Input from "../../components/ui/Input";
import Table from "../../components/ui/Table";
import useAuth from "../../hooks/useAuth";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

// Unidades da rede: so o dono e a conta master criam (22/12/2026).
export default function UnidadesRede() {
  const { recarregarUsuario } = useAuth();
  const [unidades, setUnidades] = useState(null);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const carregar = () => api.get("/units/rede").then(({ data }) => setUnidades(data)).catch((e) => setErro(getApiErrorMessage(e)));
  useEffect(() => { carregar(); }, []);

  async function criar(e) {
    e.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const { data } = await api.post("/units", { nome });
      toast.success(`${data.nome} criada. Ela já aparece no seletor de unidade.`);
      setNome("");
      await Promise.all([carregar(), recarregarUsuario()]);
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
    setEnviando(false);
  }

  return (
    <Card className="gym-panel">
      <h2 className="ui-section-title">Unidades da rede</h2>
      <p className="mt-1 text-sm text-slate-600">Alunos, vendas, caixa e regras são separados por unidade. Planos e categorias financeiras valem para a rede toda.</p>
      <form className="gym-filters mt-4" onSubmit={criar} aria-label="Nova unidade">
        <Input label="Nome da nova unidade" value={nome} minLength={3} maxLength={80} required onChange={(e) => setNome(e.target.value)} />
        <Button type="submit" disabled={enviando}>{enviando ? "Criando…" : "Criar unidade"}</Button>
      </form>
      {erro && <p role="alert" className="mt-3">{erro}</p>}
      <div className="mt-4">
        <Table aria-label="Unidades da rede">
          <thead><tr><th>Unidade</th><th>Código</th><th>Situação</th></tr></thead>
          <tbody>{(unidades || []).map((u) => (
            <tr key={u.id}>
              <td className="font-semibold">{u.nome} {Number(u.is_matriz) === 1 && <Badge tone="blue">Matriz</Badge>}</td><td>{u.codigo}</td>
              <td><Badge tone={u.status === "ativa" ? "green" : "gray"}>{u.status === "ativa" ? "Ativa" : "Inativa"}</Badge></td>
            </tr>
          ))}</tbody>
        </Table>
      </div>
      <p className="mt-3 text-sm text-slate-600">A unidade nova começa com as regras padrão. Depois de criar, escolha quem trabalha nela em Usuários.</p>
    </Card>
  );
}

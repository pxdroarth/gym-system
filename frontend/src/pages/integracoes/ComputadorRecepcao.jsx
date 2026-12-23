import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { accessDateTime } from "../../components/AccessHistory";
import { confirm } from "../../components/confirm";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Input from "../../components/ui/Input";
import Modal from "../../components/ui/Modal";
import useAuth from "../../hooks/useAuth";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

// Computador da recepcao (23/12/2026): quem roda o aplicativo e mantem a entrada
// funcionando sem internet. Conectar so aparece dentro do proprio aplicativo.
const CONEXAO = { online: ["green", "No ar"], fora_do_ar: ["red", "Sem sinal"], sem_sinal: ["amber", "Aguardando o primeiro sinal"] };

function Conectar({ unidade, onConectou, onClose }) {
  const [nome, setNome] = useState("Recepção");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  async function conectar(e) {
    e.preventDefault();
    setEnviando(true); setErro("");
    let criado = null;
    try {
      criado = (await api.post("/integracoes/computadores", { nome })).data;
      await window.gymDesktop.conectar({ id: criado.id, nome: criado.nome, chave: criado.chave, unidade_id: Number(unidade.id) });
      toast.success("Computador conectado. A entrada já funciona sem internet.");
      onConectou();
    } catch (falha) {
      // A chave foi criada, mas o aplicativo nao guardou: cancela para nao sobrar.
      if (criado) await api.delete(`/integracoes/computadores/${criado.id}`).catch(() => {});
      setErro(getApiErrorMessage(falha)); setEnviando(false);
    }
  }
  return (
    <Modal title="Conectar este computador" onClose={onClose}>
      <form className="space-y-4" onSubmit={conectar}>
        <p>Ele passa a guardar o nome, a matrícula e quem pode entrar em {unidade.nome}. Valores e telefones não vão para ele.</p>
        <Input label="Nome do computador" required minLength={2} maxLength={60} autoFocus value={nome} onChange={(e) => setNome(e.target.value)} />
        {erro && <p role="alert">{erro}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={enviando}>{enviando ? "Conectando…" : "Conectar"}</Button></div>
      </form>
    </Modal>
  );
}

export default function ComputadorRecepcao({ podeGerenciar }) {
  const { currentUnit } = useAuth();
  const [dados, setDados] = useState(null);
  const [app, setApp] = useState(null);
  const [erro, setErro] = useState("");
  const [conectando, setConectando] = useState(false);
  const noAplicativo = Boolean(window.gymDesktop);

  const carregar = useCallback(async () => {
    try {
      const [lista, situacao] = await Promise.all([api.get("/integracoes/computadores"), window.gymDesktop?.situacao().catch(() => null)]);
      setDados(lista.data); setApp(situacao || null); setErro("");
    } catch (e) { setErro(getApiErrorMessage(e)); }
  }, []);
  useEffect(() => { carregar(); const t = setInterval(() => { if (!document.hidden) carregar(); }, 10000); return () => clearInterval(t); }, [carregar]);

  async function desconectar(c, este) {
    if (!(await confirm({ title: "Desconectar computador", message: `${c.nome} apaga a cópia dos alunos e para de decidir a entrada sem internet.${c.pendentes ? ` Há ${c.pendentes} entrada(s) que ele ainda não enviou.` : ""}`, confirmText: "Desconectar", variant: "danger" }))) return;
    try {
      await api.delete(`/integracoes/computadores/${c.id}`);
      if (este) await window.gymDesktop.desconectar();
      toast.success(`${c.nome} desconectado.`);
    } catch (e) { toast.error(getApiErrorMessage(e)); }
    carregar();
  }

  if (erro) return <p role="alert">{erro}</p>;
  if (!dados) return <p role="status">Carregando…</p>;
  const idDeste = app?.computador && Number(app.computador.unidade_id) === Number(currentUnit?.id) ? Number(app.computador.id) : null;
  const conectado = dados.computadores.some((c) => c.id === idDeste);
  return <>
    <Card className="gym-panel">
      <h2 className="ui-section-title">Entrada sem internet</h2>
      <p className="mt-1">O aplicativo do Windows guarda quem pode entrar e continua decidindo por até 24 horas quando a internet cai. As entradas sobem sozinhas quando ela volta.</p>
      <div className="mt-4">
        {noAplicativo && !conectado && podeGerenciar && <Button onClick={() => setConectando(true)}>Conectar este computador</Button>}
        {noAplicativo && !conectado && !podeGerenciar && <p>Peça ao dono para entrar aqui e conectar este computador.</p>}
        {noAplicativo && conectado && <p><Badge tone="green">Este computador está conectado</Badge> {app.erro && <span role="alert">{app.erro}</span>}</p>}
        {!noAplicativo && (dados.instalador_url
          ? <a className="ui-button ui-button--secondary" href={dados.instalador_url} target="_blank" rel="noopener noreferrer">Baixar o aplicativo</a>
          : <p>Para conectar, abra esta tela dentro do aplicativo Gym System, no computador da recepção.</p>)}
      </div>
    </Card>
    {dados.computadores.length === 0 ? <Card className="gym-panel"><EmptyState title="Nenhum computador conectado." description="Sem ele, a entrada depende da internet." /></Card> : (
      <div className="gym-columns">{dados.computadores.map((c) => (
        <Card key={c.id} className="gym-panel" data-computador={c.nome}>
          <div className="gym-panel__head"><h2 className="ui-section-title">{c.nome}{c.id === idDeste ? " (este)" : ""}</h2><Badge tone={CONEXAO[c.conexao][0]}>{CONEXAO[c.conexao][1]}</Badge></div>
          <p>Último sinal: {c.visto_em ? accessDateTime(c.visto_em) : "nunca"}{c.pendentes > 0 && ` · ${c.pendentes} para enviar`}</p>
          <p className="mt-1 text-sm text-slate-600">{[c.sistema, c.versao && `versão ${c.versao}`, `conectado por ${c.criado_por || "—"} em ${accessDateTime(c.criado_em)}`].filter(Boolean).join(" · ")}</p>
          {podeGerenciar && <div className="mt-4"><Button size="sm" variant="ghost" onClick={() => desconectar(c, c.id === idDeste)}>Desconectar</Button></div>}
        </Card>
      ))}</div>
    )}
    {conectando && <Conectar unidade={currentUnit} onClose={() => setConectando(false)} onConectou={() => { setConectando(false); carregar(); }} />}
  </>;
}

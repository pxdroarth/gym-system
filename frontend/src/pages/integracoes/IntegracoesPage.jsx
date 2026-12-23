import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleX, Wifi } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { accessDateTime, StudentIdentity } from "../../components/AccessHistory";
import CredenciaisAluno, { NOME_METODO } from "../../components/acesso/CredenciaisAluno";
import BuscaAluno from "../../components/alunos/BuscaAluno";
import { confirm } from "../../components/confirm";
import CampoPolitica from "../../components/politicas/CampoPolitica";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Input from "../../components/ui/Input";
import KpiCard from "../../components/ui/KpiCard";
import Modal from "../../components/ui/Modal";
import PageHeader from "../../components/ui/PageHeader";
import RodapeLista from "../../components/ui/RodapeLista";
import Select from "../../components/ui/Select";
import Table from "../../components/ui/Table";
import { TabButton, Tabs } from "../../components/ui/Tabs";
import useAuth from "../../hooks/useAuth";
import usePagina from "../../hooks/usePagina";
import { API_BASE_URL, api, fetchPoliticas } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { UI_PERMISSIONS, podeConfigurarUnidade, userHasUiPermission } from "../../utils/permissions";
import ComputadorRecepcao from "./ComputadorRecepcao";

// Central de integracoes (22/12/2026): o que abre a porta da academia, quem
// passou, quem ja tem facial, digital ou cartao e o que a academia aceita.
const CONEXAO = {
  online: ["green", "Online"], fora_do_ar: ["red", "Sem sinal"], sem_sinal: ["amber", "Aguardando o primeiro sinal"],
  desativado: ["gray", "Desativado"], aguardando_programa_local: ["amber", "Precisa do computador da recepção"], sem_conector: ["gray", "Sem conector"],
};
const MOTIVO = {
  metodo_desligado: "forma de entrada desligada", credencial_desconhecida: "não reconhecido", saida: "saída", erro_ao_decidir: "erro do sistema",
  mensalidade_vencida: "mensalidade vencida", aluno_inativo: "aluno inativo", fora_do_horario_plano: "fora do horário do plano", copia_vencida: "computador sem dados há mais de 24 h", relogio_errado: "relógio do computador errado",
};
const motivo = (m) => (m ? MOTIVO[m] || String(m).replaceAll("_", " ") : "—");
const enderecoDaApi = () => new URL(API_BASE_URL, window.location.origin).href.replace(/\/$/, "");

function Decisao({ valor, teste }) {
  const ok = valor === "liberado";
  return <><Badge tone={ok ? "green" : "red"}>{ok ? <CircleCheck size={13} /> : <CircleX size={13} />}{ok ? "Liberado" : "Negado"}</Badge>{teste && <> <Badge tone="gray">Teste</Badge></>}</>;
}

// ---------- Equipamentos ----------

function FormEquipamento({ catalogo, equipamento, onSalvo, onClose }) {
  const [f, setF] = useState(() => (equipamento
    ? { nome: equipamento.nome, conector: equipamento.conector, tipo: equipamento.tipo, sentido: equipamento.sentido, modelo: equipamento.modelo || "", ip: equipamento.ip || "", porta: equipamento.porta || "" }
    : { nome: "", conector: "simulador", tipo: "catraca", sentido: "entrada", modelo: "", ip: "", porta: "" }));
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const mudar = (campo) => ({ value: f[campo], onChange: (e) => setF({ ...f, [campo]: e.target.value }) });
  const conector = catalogo.conectores.find((c) => c.chave === f.conector);

  async function salvar(e) {
    e.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const { data } = equipamento ? await api.patch(`/integracoes/equipamentos/${equipamento.id}`, f) : await api.post("/integracoes/equipamentos", f);
      toast.success(`${data.nome}: salvo.`);
      onSalvo(data);
    } catch (falha) { setErro(getApiErrorMessage(falha)); setEnviando(false); }
  }

  return (
    <Modal title={equipamento ? "Editar equipamento" : "Adicionar equipamento"} onClose={onClose}>
      <form className="space-y-4" onSubmit={salvar}>
        <Input label="Nome" placeholder="Ex.: Catraca da entrada" required minLength={2} maxLength={60} autoFocus {...mudar("nome")} />
        {!equipamento && <Select label="Como ele se conecta" {...mudar("conector")}>{catalogo.conectores.map((c) => <option key={c.chave} value={c.chave}>{c.nome}</option>)}</Select>}
        <p className="text-sm text-slate-600">{conector?.descricao}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Tipo" {...mudar("tipo")}>{Object.entries(catalogo.tipos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select label="Sentido" {...mudar("sentido")}>{Object.entries(catalogo.sentidos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </div>
        {conector?.usa_endereco && <>
          <Input label="Marca e modelo" placeholder="Opcional" maxLength={80} {...mudar("modelo")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Endereço IP" placeholder="Opcional. Ex.: 192.168.0.10" {...mudar("ip")} />
            <Input label="Porta" inputMode="numeric" placeholder="Opcional. Ex.: 80" {...mudar("porta")} />
          </div>
        </>}
        {erro && <p role="alert">{erro}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={enviando}>{enviando ? "Salvando…" : "Salvar"}</Button></div>
      </form>
    </Modal>
  );
}

function ChaveNova({ nome, chave, onClose }) {
  const exemplo = `curl -X POST ${enderecoDaApi()}/integracoes/equipamento/passagens \\\n  -H "X-Equipamento-Chave: ${chave}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"tipo":"cartao","identificador":"0012345678","id_passagem":"1"}'`;
  return (
    <Modal title={`Chave de ${nome}`} onClose={onClose}>
      <div className="space-y-4">
        <p>Copie agora: a chave não aparece de novo. Se perder, gere outra e a antiga para de funcionar.</p>
        <Input label="Chave do equipamento" readOnly value={chave} onFocus={(e) => e.target.select()} />
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(chave).then(() => toast.success("Chave copiada."), () => toast.error("Selecione a chave e copie."))}>Copiar chave</Button>
        <details><summary>Exemplo para quem vai instalar</summary><pre className="bloco-codigo">{exemplo}</pre><p className="mt-2 text-sm">Tipos: facial, digital, cartao e qrcode. Na facial e na digital, o identificador é o código da pessoa mostrado no cadastro do aluno. Para avisar que está ligado, o equipamento chama <code>/integracoes/equipamento/sinal</code> a cada minuto.</p></details>
        <div className="flex justify-end"><Button onClick={onClose}>Já copiei</Button></div>
      </div>
    </Modal>
  );
}

function Equipamentos({ podeGerenciar }) {
  const [lista, setLista] = useState(null);
  const [catalogo, setCatalogo] = useState(null);
  const [form, setForm] = useState(null);
  const [chave, setChave] = useState(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(0);
  const carregar = useCallback(async () => {
    try {
      const [e, c] = await Promise.all([api.get("/integracoes/equipamentos"), api.get("/integracoes/catalogo")]);
      setLista(e.data); setCatalogo(c.data); setErro("");
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function agir(e, acao) {
    setOcupado(e.id);
    try { await acao(); await carregar(); } catch (falha) { toast.error(getApiErrorMessage(falha)); }
    setOcupado(0);
  }
  const mudar = (e, dados, aviso) => agir(e, async () => { await api.patch(`/integracoes/equipamentos/${e.id}`, dados); toast.success(aviso); });
  const testar = (e) => agir(e, async () => { const { data } = await api.post(`/integracoes/equipamentos/${e.id}/testar`); (data.ok ? toast.success : toast.warn)(data.mensagem); });
  async function trocarChave(e) {
    if (!(await confirm({ title: "Gerar chave nova", message: `A chave atual de ${e.nome} para de funcionar na hora.`, confirmText: "Gerar", variant: "danger" }))) return;
    agir(e, async () => { const { data } = await api.post(`/integracoes/equipamentos/${e.id}/chave`); setChave({ nome: e.nome, chave: data.chave }); });
  }
  async function remover(e) {
    if (!(await confirm({ title: "Remover equipamento", message: `${e.nome} para de liberar entradas. O histórico continua.`, confirmText: "Remover", variant: "danger" }))) return;
    agir(e, async () => { await api.delete(`/integracoes/equipamentos/${e.id}`); toast.success(`${e.nome} removido.`); });
  }

  if (erro) return <p role="alert">{erro}</p>;
  if (!lista) return <p role="status">Carregando equipamentos…</p>;
  return <>
    {podeGerenciar && <div><Button onClick={() => setForm({})}>+ Adicionar equipamento</Button></div>}
    {lista.length === 0 ? <Card className="gym-panel"><EmptyState title="Nenhum equipamento ainda." description={podeGerenciar ? "Comece pela catraca simulada para ver como funciona." : "Quem administra a unidade cadastra os equipamentos."} /></Card> : (
      <div className="gym-columns">{lista.map((e) => (
        <Card key={e.id} className="gym-panel" data-equipamento={e.nome}>
          <div className="gym-panel__head"><h2 className="ui-section-title">{e.nome}</h2><Badge tone={CONEXAO[e.conexao][0]}>{CONEXAO[e.conexao][1]}</Badge></div>
          <p>{catalogo.tipos[e.tipo]} · {catalogo.sentidos[e.sentido]} · {e.conector_nome}</p>
          <p className="mt-1 text-sm text-slate-600">
            {[e.modelo, e.ip && `${e.ip}${e.porta ? `:${e.porta}` : ""}`, e.chave_final && `chave final ${e.chave_final}`].filter(Boolean).join(" · ")}
            {(e.modelo || e.ip || e.chave_final) && <br />}Último sinal: {e.ultima_comunicacao ? accessDateTime(e.ultima_comunicacao) : "nunca"}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {e.status === "ativo" && e.conexao !== "aguardando_programa_local" && <Button size="sm" variant="secondary" disabled={ocupado === e.id} onClick={() => testar(e)}>Testar comunicação</Button>}
            {podeGerenciar && <>
              <Button size="sm" variant="secondary" onClick={() => setForm(e)}>Editar</Button>
              {e.simulado && e.status === "ativo" && <Button size="sm" variant="ghost" onClick={() => (e.conexao === "online" ? mudar(e, { simulado_fora: true }, "Queda simulada.") : mudar(e, { simulado_fora: false }, "Voltou a responder."))}>{e.conexao === "online" ? "Simular queda" : "Voltar a responder"}</Button>}
              {e.chave_final && <Button size="sm" variant="ghost" onClick={() => trocarChave(e)}>Gerar chave nova</Button>}
              <Button size="sm" variant="ghost" onClick={() => (e.status === "ativo" ? mudar(e, { status: "inativo" }, "Equipamento desativado.") : mudar(e, { status: "ativo" }, "Equipamento ativado."))}>{e.status === "ativo" ? "Desativar" : "Ativar"}</Button>
              <Button size="sm" variant="ghost" onClick={() => remover(e)}>Remover</Button>
            </>}
          </div>
        </Card>
      ))}</div>
    )}
    {form && catalogo && <FormEquipamento catalogo={catalogo} equipamento={form.id ? form : null} onClose={() => setForm(null)} onSalvo={(d) => { setForm(null); if (d.chave) setChave({ nome: d.nome, chave: d.chave }); carregar(); }} />}
    {chave && <ChaveNova {...chave} onClose={() => setChave(null)} />}
  </>;
}

// ---------- Monitor ----------

function SimularPassagem({ equipamentos, onPassou }) {
  const [equipamento, setEquipamento] = useState(equipamentos[0].id);
  const [aluno, setAluno] = useState(null);
  const [tipo, setTipo] = useState("facial");
  const [numero, setNumero] = useState("");
  const [r, setR] = useState(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const porAluno = tipo === "facial" || tipo === "digital";
  const escolhido = equipamentos.find((e) => Number(e.id) === Number(equipamento)) || equipamentos[0];
  const [sentido, setSentido] = useState("entrada");

  async function passar(e) {
    e.preventDefault();
    setEnviando(true); setErro(""); setR(null);
    try {
      const { data } = await api.post(`/integracoes/equipamentos/${escolhido.id}/passagem-simulada`, { tipo, sentido, ...(porAluno ? { aluno_id: aluno.id } : { identificador: numero }) });
      setR(data); onPassou();
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
    setEnviando(false);
  }
  return (
    <Card className="gym-panel">
      <h2 className="ui-section-title">Simular uma passagem</h2>
      <p className="mt-1 text-sm text-slate-600">Conta como entrada de verdade no histórico. Serve para treinar a equipe e demonstrar o sistema.</p>
      <form className="gym-filters mt-4" onSubmit={passar} aria-label="Simular uma passagem">
        {equipamentos.length > 1 && <Select label="Equipamento" value={equipamento} onChange={(e) => setEquipamento(e.target.value)}>{equipamentos.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</Select>}
        {escolhido.sentido === "ambos" && <Select label="Sentido" value={sentido} onChange={(e) => setSentido(e.target.value)}><option value="entrada">Entrada</option><option value="saida">Saída</option></Select>}
        <Select label="Identificação" value={tipo} onChange={(e) => { setTipo(e.target.value); setR(null); }}>{Object.entries(NOME_METODO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        {porAluno ? <BuscaAluno valor={aluno} onEscolher={setAluno} required /> : <Input label={tipo === "cartao" ? "Número do cartão" : "Código do QR"} value={numero} onChange={(e) => setNumero(e.target.value)} required />}
        <Button type="submit" disabled={enviando || (porAluno && !aluno)}>{enviando ? "Passando…" : "Passar"}</Button>
      </form>
      {erro && <p role="alert" className="mt-3">{erro}</p>}
      {r && <p role="status" className={`resultado-passagem ${r.decisao === "liberado" ? "is-ok" : "is-negado"}`}>{r.decisao === "liberado" ? <CircleCheck aria-hidden="true" /> : <CircleX aria-hidden="true" />} {r.mensagem}{r.decisao === "negado" && ` (${motivo(r.motivo)})`}</p>}
    </Card>
  );
}

function Monitor({ podeSimular }) {
  const [m, setM] = useState(null);
  const [erro, setErro] = useState("");
  const [filtros, setFiltros] = useState({ decisao: "", equipamento_id: "" });
  const lista = usePagina("/integracoes/passagens", filtros);
  const { recarregar } = lista;
  const atualizar = useCallback(async () => {
    try { setM((await api.get("/integracoes/monitor")).data); setErro(""); } catch (e) { setErro(getApiErrorMessage(e)); }
  }, []);
  useEffect(() => { atualizar(); }, [atualizar]);
  // Atualiza sozinho a cada 5 segundos, so com a aba do navegador visivel.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) { atualizar(); recarregar(); } }, 5000);
    return () => clearInterval(t);
  }, [atualizar, recarregar]);
  const simuladores = (m?.equipamentos || []).filter((e) => e.simulado && e.conexao === "online");
  return <>
    {erro && <p role="alert">{erro}</p>}
    <div className="ui-status-grid">
      <KpiCard label="Equipamentos no ar" value={m ? `${m.online} de ${m.ativos}` : "—"} icon={<Wifi size={23} />} tone={m && m.online < m.ativos ? "amber" : "blue"} />
      <KpiCard label="Liberadas hoje" value={m?.hoje.liberadas ?? "—"} icon={<CircleCheck size={23} />} tone="green" />
      <KpiCard label="Negadas hoje" value={m?.hoje.negadas ?? "—"} icon={<CircleX size={23} />} tone="red" />
    </div>
    {podeSimular && simuladores.length > 0 && <SimularPassagem equipamentos={simuladores} onPassou={() => { atualizar(); recarregar(); }} />}
    <Card className="gym-panel">
      <div className="gym-panel__head"><div><h2 className="ui-section-title">Passagens</h2><p>Atualiza sozinho.</p></div>
        <div className="gym-filters">
          <Select label="Resultado" value={filtros.decisao} onChange={(e) => setFiltros({ ...filtros, decisao: e.target.value })}><option value="">Todos</option><option value="liberado">Liberado</option><option value="negado">Negado</option></Select>
          <Select label="Equipamento" value={filtros.equipamento_id} onChange={(e) => setFiltros({ ...filtros, equipamento_id: e.target.value })}><option value="">Todos</option>{(m?.equipamentos || []).map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</Select>
        </div>
      </div>
      {lista.erro && <p role="alert">{lista.erro}</p>}
      <Table aria-label="Passagens">
        <thead><tr><th>Hora</th><th>Aluno</th><th>Equipamento</th><th>Identificação</th><th>Resultado</th><th>Motivo</th></tr></thead>
        <tbody>{lista.itens.length ? lista.itens.map((p) => (
          <tr key={p.id}>
            <td className="whitespace-nowrap">{accessDateTime(p.recebida_em)}</td>
            <td>{p.aluno ? <StudentIdentity student={p.aluno} /> : "Não identificado"}</td>
            <td>{p.equipamento || (p.sem_internet ? "Recepção, sem internet" : "—")}</td><td>{NOME_METODO[p.tipo] || { recepcao: "Recepção", manual: "Liberação com motivo" }[p.tipo] || p.tipo}{p.sentido === "saida" ? " · saída" : ""}</td>
            <td><Decisao valor={p.decisao} teste={p.teste} /></td><td>{motivo(p.motivo)}</td>
          </tr>
        )) : <tr><td colSpan={6}>{lista.carregando ? "Carregando…" : "Nenhuma passagem ainda."}</td></tr>}</tbody>
      </Table>
      <RodapeLista lista={lista} um="passagem" varios="passagens" />
    </Card>
  </>;
}

// ---------- Alunos ----------

function Alunos() {
  const [filtros, setFiltros] = useState({ termo: "", falta: "" });
  const [aberto, setAberto] = useState(null);
  const lista = usePagina("/integracoes/alunos", { termo: filtros.termo.trim(), falta: filtros.falta });
  const { metodos = [], resumo } = lista.resposta || {};
  const colunas = Object.keys(NOME_METODO).filter((t) => metodos.includes(t));
  return <>
    <div className="ui-status-grid">{colunas.map((t) => (
      <KpiCard key={t} label={NOME_METODO[t]} value={`${resumo?.por_metodo[t] || 0} de ${resumo?.alunos_ativos ?? 0}`} subtitle="alunos ativos com cadastro" />
    ))}</div>
    <Card className="gym-panel gym-filters">
      <Input label="Buscar aluno" type="search" placeholder="Nome, matrícula ou telefone" value={filtros.termo} onChange={(e) => setFiltros({ ...filtros, termo: e.target.value })} />
      <Select label="Mostrar" value={filtros.falta} onChange={(e) => setFiltros({ ...filtros, falta: e.target.value })}>
        <option value="">Todos os alunos ativos</option><option value="qualquer">Sem nenhum cadastro</option>
        {colunas.map((t) => <option key={t} value={t}>Falta {NOME_METODO[t].toLowerCase()}</option>)}
      </Select>
    </Card>
    <Card className="gym-panel">
      {lista.erro && <p role="alert">{lista.erro}</p>}
      <Table aria-label="Alunos e formas de entrada">
        <thead><tr><th>Aluno</th>{colunas.map((t) => <th key={t}>{NOME_METODO[t]}</th>)}<th><span className="sr-only">Ações</span></th></tr></thead>
        <tbody>{lista.itens.length ? lista.itens.map((a) => (
          <tr key={a.id}>
            <td><StudentIdentity student={a} /></td>
            {colunas.map((t) => { const c = a.credenciais.find((x) => x.tipo === t); return <td key={t}>{!c ? <span className="text-slate-500">Falta</span> : c.situacao === "pendente" ? <Badge tone="amber">Coletar</Badge> : <Badge tone="green"><CircleCheck size={13} /> Tem</Badge>}</td>; })}
            <td><Button size="sm" variant="secondary" aria-label={`Formas de entrada de ${a.nome}`} onClick={() => setAberto(a)}>Abrir</Button></td>
          </tr>
        )) : <tr><td colSpan={colunas.length + 2}>{lista.carregando ? "Carregando…" : "Nenhum aluno neste filtro."}</td></tr>}</tbody>
      </Table>
      <RodapeLista lista={lista} um="aluno" varios="alunos" />
    </Card>
    {aberto && <Modal title={`Formas de entrada de ${aberto.nome}`} onClose={() => setAberto(null)}><CredenciaisAluno aluno={aberto} onMudou={lista.recarregar} /></Modal>}
  </>;
}

function Regras() {
  const { user } = useAuth();
  const [politicas, setPoliticas] = useState(null);
  useEffect(() => { fetchPoliticas().then((l) => setPoliticas(l.filter((p) => p.grupo === "acesso"))).catch((e) => toast.error(getApiErrorMessage(e))); }, []);
  if (!politicas) return <p role="status">Carregando regras…</p>;
  const pode = podeConfigurarUnidade(user);
  return (
    <Card className="gym-panel">
      <h2 className="ui-section-title">O que a academia aceita na entrada</h2>
      <p className="mb-4 mt-1 text-sm text-slate-600">{pode ? "Vale para esta unidade. As mesmas regras aparecem em Configurações, na aba Acesso." : "Só o dono e a conta master mudam estas regras."}</p>
      {politicas.map((p) => <CampoPolitica key={p.chave} politica={p} podeAlterar={pode} onSalva={(n) => setPoliticas((l) => l.map((x) => (x.chave === n.chave ? n : x)))} />)}
    </Card>
  );
}

export default function IntegracoesPage() {
  const { user, currentUnit } = useAuth();
  const [params, setParams] = useSearchParams();
  const podeGerenciar = userHasUiPermission(user, UI_PERMISSIONS.INTEGRACOES_GERENCIAR);
  const podeCredenciais = userHasUiPermission(user, UI_PERMISSIONS.ACESSO_CREDENCIAIS_GERENCIAR);
  const abas = [["equipamentos", "Equipamentos"], ["computador", "Computador da recepção"], ["monitor", "Monitor"], ...(podeCredenciais ? [["alunos", "Alunos"]] : []), ["regras", "Regras"]];
  const aba = abas.some(([id]) => id === params.get("aba")) ? params.get("aba") : "equipamentos";
  return (
    <div className="gym-module">
      <PageHeader title="Integrações" subtitle={`${currentUnit?.nome || "Unidade"} · catracas, leitores e formas de entrada`} />
      <Tabs role="tablist" aria-label="Integrações">{abas.map(([id, rotulo]) => (
        <TabButton key={id} role="tab" aria-selected={aba === id} active={aba === id} onClick={() => setParams({ aba: id }, { replace: true })}>{rotulo}</TabButton>
      ))}</Tabs>
      {aba === "equipamentos" && <Equipamentos podeGerenciar={podeGerenciar} />}
      {aba === "computador" && <ComputadorRecepcao podeGerenciar={podeGerenciar} />}
      {aba === "monitor" && <Monitor podeSimular={podeCredenciais} />}
      {aba === "alunos" && <Alunos />}
      {aba === "regras" && <Regras />}
    </div>
  );
}

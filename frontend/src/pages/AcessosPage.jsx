import { useEffect, useState } from "react";
import { CalendarDays, CircleCheck, CircleX, Clock, Plus, Radio } from "lucide-react";
import { toast } from "react-toastify";
import { useSearchParams } from "react-router-dom";
import AccessHistory, { horaCheia } from "../components/AccessHistory";
import ModalAcessosHoje from "../components/ModalAcessosHoje";
import LiberarEntrada from "../components/acesso/LiberarEntrada";
import BuscaAluno from "../components/alunos/BuscaAluno";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import KpiCard from "../components/ui/KpiCard";
import Modal from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import Pagination from "../components/ui/Pagination";
import Select from "../components/ui/Select";
import useAuth from "../hooks/useAuth";
import useValorAtrasado from "../hooks/useValorAtrasado";
import { fetchAcessosPagina, registrarAcesso } from "../services/acessoService";
import getApiErrorMessage from "../utils/getApiErrorMessage";
import { UI_PERMISSIONS, userHasUiPermission } from "../utils/permissions";

const POR_PAGINA = 20;
const VAZIO = { data: [], total: 0, resumo: { permitidos: 0, negados: 0, hora_pico: null } };
const dataBR = (iso) => iso.split("-").reverse().join("/");

export default function AcessosPage() {
  const { currentUnit, user } = useAuth();
  const podeLiberar = userHasUiPermission(user, UI_PERMISSIONS.ACESSO_LIBERACAO_MANUAL);
  const [negado, setNegado] = useState(null);
  const [liberar, setLiberar] = useState(null);
  const [params, setParams] = useSearchParams();
  const [resultado, setResultado] = useState(VAZIO);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [versao, setVersao] = useState(0);
  const [modal, setModal] = useState("");
  const [aluno, setAluno] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const termo = useValorAtrasado(query.trim());
  // Um dia so (`data`, como nos atalhos do painel) ou um periodo.
  const de = params.get("data") || params.get("de") || "";
  const ate = params.get("data") || params.get("ate") || "";

  useEffect(() => {
    let active = true;
    fetchAcessosPagina({ termo, resultado: status, data_inicial: de, data_final: ate, pagina: page, limite: POR_PAGINA })
      .then((r) => { if (active) { setResultado(r); setError(""); } })
      .catch((failure) => { if (active) setError(getApiErrorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [termo, status, de, ate, page, versao, currentUnit?.id]);

  const context = de && de === ate ? dataBR(de) : de || ate ? `${de ? dataBR(de) : "início"} a ${ate ? dataBR(ate) : "hoje"}` : "Todo o histórico";

  function setPeriodo(novo) {
    const p = { de, ate, ...novo };
    setParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)), { replace: true });
    setPage(1);
  }

  async function submit(event) {
    event.preventDefault();
    if (!aluno) return;
    setBusy(true);
    setError("");
    try {
      const decision = await registrarAcesso(Number(aluno.id));
      const permitido = decision.acesso?.resultado === "permitido";
      if (permitido) {
        toast.success(`${aluno.nome}: acesso permitido.`);
        setModal("");
        setAluno(null);
      } else {
        // Negado: a janela mostra o motivo e, com permissao, a liberacao manual.
        setNegado({ aluno, motivo: String(decision.avaliacao?.motivo || decision.acesso?.motivo_bloqueio || "").replaceAll("_", " ") });
      }
      setPage(1);
      setVersao((v) => v + 1);
    } catch (failure) {
      setError(getApiErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="gym-module">
    <PageHeader title="Controle de Acessos" subtitle={currentUnit?.nome} actions={<>
      <Button variant="secondary" onClick={() => { setError(""); setAluno(null); setNegado(null); setModal("register"); }}><Plus size={17} /> Registrar acesso</Button>
      <Button onClick={() => setModal("day")}><CalendarDays size={17} /> Acessos do Dia</Button>
    </>} />
    {error && modal !== "register" && <p role="alert">{error}</p>}
    {loading ? <p role="status">Carregando acessos…</p> : <>
      <div className="ui-status-grid">
        <KpiCard label="Acessos encontrados" value={resultado.total} subtitle={context} icon={<Radio size={23} />} />
        <KpiCard label="Permitidos" value={resultado.resumo.permitidos} subtitle={context} tone="green" icon={<CircleCheck size={23} />} />
        <KpiCard label="Negados" value={resultado.resumo.negados} subtitle={context} tone="red" icon={<CircleX size={23} />} />
        <KpiCard label="Hora de pico" value={horaCheia(resultado.resumo.hora_pico)} subtitle={context} tone="amber" icon={<Clock size={23} />} />
      </div>
      <Card className="gym-panel gym-filters">
        <Input label="Buscar aluno" type="search" placeholder="Nome, matrícula ou telefone" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <Input label="De" type="date" value={de} max={ate || undefined} onChange={(e) => setPeriodo({ de: e.target.value })} />
        <Input label="Até" type="date" value={ate} min={de || undefined} onChange={(e) => setPeriodo({ ate: e.target.value })} />
        <Select label="Resultado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Todos</option><option value="permitido">Permitido</option><option value="negado">Negado</option>
        </Select>
        <Button variant="secondary" onClick={() => { setQuery(""); setStatus(""); setParams({}, { replace: true }); setPage(1); }}>Limpar filtros</Button>
      </Card>
      <Card className="gym-panel">
        <AccessHistory rows={resultado.data} unit={currentUnit} />
        <Pagination page={page} totalPages={Math.max(1, Math.ceil(resultado.total / POR_PAGINA))} onPageChange={setPage} />
      </Card>
    </>}
    {modal === "day" && <ModalAcessosHoje onClose={() => setModal("")} />}
    {liberar && <LiberarEntrada aluno={liberar} onClose={() => setLiberar(null)} onLiberada={() => { setModal(""); setPage(1); setVersao((v) => v + 1); }} />}
    {modal === "register" && !liberar && negado && <Modal title="Entrada negada" onClose={() => setModal("")}>
      <p><strong>{negado.aluno.nome}</strong>: {negado.motivo || "sem cobertura para entrar"}.</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => setModal("")}>Fechar</Button>
        {podeLiberar && <Button onClick={() => setLiberar(negado.aluno)}>Liberar com motivo</Button>}
      </div>
    </Modal>}
    {modal === "register" && !negado && <Modal title="Registrar acesso" onClose={() => { if (!busy) setModal(""); }}>
      <form onSubmit={submit} className="space-y-4">
        <BuscaAluno valor={aluno} onEscolher={setAluno} required autoFocus />
        {error && <p role="alert">{error}</p>}
        <Button type="submit" disabled={busy || !aluno}>{busy ? "Registrando…" : "Registrar acesso"}</Button>
      </form>
    </Modal>}
  </div>;
}

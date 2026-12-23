import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Input from "../../components/ui/Input";
import Modal from "../../components/ui/Modal";
import Pagination from "../../components/ui/Pagination";
import PillButton from "../../components/ui/PillButton";
import useAuth from "../../hooks/useAuth";
import { UI_PERMISSIONS, getRoleLabel, userHasUiPermission, podeConfigurarUnidade } from "../../utils/permissions";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import ConferenciaDoDia from "../../components/caixa/ConferenciaDoDia";
import {
  CamposContagem, ListaMovimentos, ResultadoCaixa, contagemParaApi, contagemVazia, formatarHorario, formatarMoeda,
} from "../../components/caixa/CaixaComum";
import {
  conferirCaixa, encerrarCaixa, fetchCaixa, fetchCaixas, fetchPoliticaCaixa, salvarPoliticaCaixa,
} from "../../services/caixaService";

// Caixas da unidade para conferencia (L04, sublote E): diferencas conferidas
// por financeiro, admin ou dono (nao o proprio operador); caixa esquecido
// encerrado por gestor, admin ou dono com motivo; o dono configura a exigencia.
const FILTROS = [
  { key: "pendentes", label: "Pendentes" },
  { key: "aberto", label: "Abertos" },
  { key: "encerrado", label: "Encerrados" },
  { key: "", label: "Todos" },
];

function situacao(c) {
  if (c.status === "aberto") return { label: "Aberto", tone: "blue" };
  if (!c.tem_diferenca) return { label: "Sem diferença", tone: "green" };
  if (c.conferido_em) return { label: "Diferença conferida", tone: "amber" };
  return { label: "Diferença a conferir", tone: "red" };
}

export function DetalheCaixa({ id, onClose, onChanged }) {
  const { user } = useAuth();
  const podeConferir = userHasUiPermission(user, UI_PERMISSIONS.CAIXA_CONFERIR);
  const podeEncerrarOutros = userHasUiPermission(user, UI_PERMISSIONS.CAIXA_ENCERRAR_OUTROS);
  const [caixa, setCaixa] = useState(null);
  const [explicacao, setExplicacao] = useState("");
  const [contagem, setContagem] = useState(contagemVazia());
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function carregar() {
    try { setCaixa(await fetchCaixa(id)); } catch (error) { setErro(getApiErrorMessage(error)); }
  }
  useEffect(() => { carregar(); }, [id]);

  async function agir(acao, sucesso) {
    if (enviando) return;
    setEnviando(true);
    setErro("");
    try {
      await acao();
      toast.success(sucesso);
      await carregar();
      onChanged?.();
    } catch (error) {
      setErro(getApiErrorMessage(error));
    } finally {
      setEnviando(false);
    }
  }

  const proprio = caixa && String(caixa.operador_id) === String(user?.id);
  return (
    <Modal title={caixa ? `Caixa de ${caixa.operador_nome || caixa.operador_id} · ${caixa.data_operacao?.split("-").reverse().join("/")}` : "Caixa"}
      onClose={onClose} className="max-w-2xl">
      {!caixa ? <p role="status">Carregando…</p> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={situacao(caixa).tone}>{situacao(caixa).label}</Badge>
            <span>Aberto em {formatarHorario(caixa.aberto_em)} · troco {formatarMoeda(caixa.troco_inicial)}</span>
            {caixa.encerrado_em && <span>· encerrado em {formatarHorario(caixa.encerrado_em)}{caixa.encerrado_por_nome && caixa.encerrado_por !== caixa.operador_id ? ` por ${caixa.encerrado_por_nome}` : ""}</span>}
          </div>
          {caixa.encerramento_motivo && <p className="text-sm">Encerrado por outra pessoa: {caixa.encerramento_motivo}</p>}
          {caixa.observacao && <p className="text-sm">Observação do operador: {caixa.observacao}</p>}
          <ResultadoCaixa resultado={caixa.resultado} />
          <ListaMovimentos movimentos={caixa.movimentos} />
          {caixa.conferido_em && (
            <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="conferencia-registrada">
              Conferido por {caixa.conferido_por_nome} em {formatarHorario(caixa.conferido_em)}: {caixa.conferencia_explicacao}
            </p>
          )}
          {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}

          {podeConferir && caixa.status === "encerrado" && caixa.tem_diferenca && !caixa.conferido_em && (
            proprio ? <p className="text-sm text-gray-600">Você operou este caixa: a diferença é conferida por outra pessoa.</p> : (
              <form className="space-y-2" aria-label="Conferir diferença" onSubmit={(e) => {
                e.preventDefault();
                if (explicacao.trim().length < 3) return setErro("Explique a diferença.");
                return agir(() => conferirCaixa(caixa.id, explicacao.trim()), "Diferença conferida.");
              }}>
                <Input label="Explicação da diferença" value={explicacao} maxLength={500} onChange={(e) => setExplicacao(e.target.value)} />
                <div className="flex justify-end"><Button type="submit" disabled={enviando}>Conferir diferença</Button></div>
              </form>
            )
          )}

          {podeEncerrarOutros && caixa.status === "aberto" && !proprio && (
            <form noValidate className="space-y-3 rounded border border-gray-200 p-3" aria-label="Encerrar caixa de outra pessoa" onSubmit={(e) => {
              e.preventDefault();
              const { contagem: dados, erro: falha } = contagemParaApi(contagem);
              if (falha) return setErro(falha);
              if (motivo.trim().length < 3) return setErro("Informe o motivo de encerrar o caixa de outra pessoa.");
              return agir(() => encerrarCaixa(caixa.id, { contagem: dados, motivo: motivo.trim() }), "Caixa encerrado.");
            }}>
              <p className="text-sm font-semibold">Encerrar este caixa (esquecido aberto)</p>
              <CamposContagem contagem={contagem} onChange={setContagem} idPrefixo="outro" />
              <Input label="Motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
              <div className="flex justify-end"><Button type="submit" variant="danger" disabled={enviando}>Encerrar caixa</Button></div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}

const POR_PAGINA = 20;

export default function CaixasPage() {
  const { user, currentUnit } = useAuth();
  const dono = podeConfigurarUnidade(user);
  const [filtro, setFiltro] = useState("pendentes");
  const [caixas, setCaixas] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [total, setTotal] = useState(0);
  const [data, setData] = useState("");
  const [politica, setPolitica] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [erro, setErro] = useState("");

  async function carregar() {
    setErro("");
    try {
      const r = await fetchCaixas({ ...(filtro ? { status: filtro } : {}), ...(data ? { data } : {}), pagina, limite: POR_PAGINA });
      setCaixas(r.data || []);
      setTotal(Number(r.total || 0));
    } catch (error) {
      setErro(getApiErrorMessage(error));
      setCaixas([]);
      setTotal(0);
    }
  }
  useEffect(() => { carregar(); }, [filtro, data, pagina, currentUnit?.id]);
  useEffect(() => { setPagina(1); }, [filtro, data, currentUnit?.id]);
  useEffect(() => { fetchPoliticaCaixa().then(setPolitica).catch(() => setPolitica(null)); }, [currentUnit?.id]);

  async function alternar(valor) {
    try {
      setPolitica(await salvarPoliticaCaixa(valor));
      toast.success(valor ? "A unidade passa a exigir caixa aberto para receber." : "A unidade deixa de exigir caixa aberto.");
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <Card>
      <div className="entity-toolbar">
        <div className="entity-toolbar__intro">
          <span className="entity-toolbar__eyebrow">Conciliação</span>
          <div>
            <h2 className="ui-section-title">Caixas</h2>
            <p className="ui-section-subtitle">
              Caixas do turno da unidade. Diferença sem conferência e caixa aberto bloqueiam o fechamento do mês.
            </p>
          </div>
        </div>
      </div>
      <div className="p-5 space-y-4">
        <ConferenciaDoDia key={currentUnit?.id} onAbrir={setAberto} />
        {politica && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-gray-200 px-3 py-2 text-sm">
            <span>{politica.caixa_obrigatorio ? "Esta unidade exige caixa aberto para registrar vendas e pagamentos." : "Esta unidade não exige caixa aberto para receber."}</span>
            {dono && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={politica.caixa_obrigatorio} onChange={(e) => alternar(e.target.checked)} />
                Exigir caixa aberto para receber
              </label>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="sales-filter-bar__group">
            {FILTROS.map((f) => <PillButton key={f.label} active={filtro === f.key} onClick={() => setFiltro(f.key)}>{f.label}</PillButton>)}
          </div>
          <label className="text-sm">Dia do caixa<br />
            <input type="date" className="ui-input" value={data} onChange={(e) => setData(e.target.value)} aria-label="Dia do caixa" />
          </label>
        </div>
        {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
        {caixas === null ? <p role="status">Carregando…</p> : caixas.length === 0 ? <EmptyState title="Nenhum caixa neste filtro." /> : (
          <div className="ui-table-wrap">
            <table className="ui-table" aria-label="Caixas da unidade">
              <thead><tr><th>Operador</th><th>Dia</th><th>Situação</th><th>Diferença</th><th /></tr></thead>
              <tbody>
                {caixas.map((c) => (
                  <tr key={c.id} data-caixa-id={c.id}>
                    <td className="font-semibold">{c.operador_nome || c.operador_id}<span className="block text-xs text-gray-500">{getRoleLabel(c.operador_papel)}</span></td>
                    <td>{c.data_operacao?.split("-").reverse().join("/")}</td>
                    <td><Badge tone={situacao(c).tone}>{situacao(c).label}</Badge></td>
                    <td>{c.diferenca_total == null ? "—" : formatarMoeda(c.diferenca_total)}</td>
                    <td><Button size="sm" variant="secondary" onClick={() => setAberto(c.id)}>Abrir</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > POR_PAGINA && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
            <span>{total} caixas neste filtro</span>
            <Pagination page={pagina} totalPages={Math.ceil(total / POR_PAGINA)} onPageChange={setPagina} />
          </div>
        )}
      </div>
      {aberto && <DetalheCaixa id={aberto} onClose={() => setAberto(null)} onChanged={carregar} />}
    </Card>
  );
}

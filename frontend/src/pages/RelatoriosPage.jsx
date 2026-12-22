import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BarChart3, Building2, Download, Printer, Radio } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import EmptyState from "../components/ui/EmptyState";
import Input from "../components/ui/Input";
import KpiCard from "../components/ui/KpiCard";
import PageHeader from "../components/ui/PageHeader";
import Pagination from "../components/ui/Pagination";
import PillButton from "../components/ui/PillButton";
import Table from "../components/ui/Table";
import useAuth from "../hooks/useAuth";
import { fetchRelatorio, fetchRelatorios } from "../services/relatorioService";
import { baixarCsv } from "../utils/csv";
import { dataBR, moeda } from "../utils/formato";
import getApiErrorMessage from "../utils/getApiErrorMessage";
import { UI_PERMISSIONS, userHasUiPermission } from "../utils/permissions";

const POR_PAGINA = 50;
const TELAS = [
  { titulo: "Acessos", descricao: "Histórico por aluno, data e resultado.", para: "/acessos", icone: Radio, permissao: UI_PERMISSIONS.NAV_DASHBOARD },
  { titulo: "Consolidado da Rede", descricao: "Indicadores das unidades autorizadas.", para: "/tenant/overview", icone: Building2, permissao: UI_PERMISSIONS.TENANT_CONSOLIDADO_VISUALIZAR },
];

function Cartao({ para, titulo, descricao, icone: Icone = BarChart3 }) {
  return (
    <Card className="gym-panel">
      <Link className="gym-report-link" to={para}>
        <Icone size={24} /><span><strong>{titulo}</strong><small>{descricao}</small></span><ArrowRight size={18} />
      </Link>
    </Card>
  );
}

function Catalogo() {
  const { user, currentUnit } = useAuth();
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");
  useEffect(() => { fetchRelatorios().then(setLista).catch((e) => setErro(getApiErrorMessage(e))); }, []);
  const grupos = useMemo(() => [...new Set((lista || []).map((r) => r.grupo))], [lista]);
  return (
    <div className="gym-module">
      <PageHeader title="Relatórios" subtitle={currentUnit?.nome} />
      {erro && <p role="alert">{erro}</p>}
      {grupos.map((grupo) => (
        <section key={grupo} aria-label={grupo} className="space-y-3">
          <h2 className="ui-section-title">{grupo}</h2>
          <div className="gym-columns">{lista.filter((r) => r.grupo === grupo).map((r) => <Cartao key={r.chave} para={`/relatorios/${r.chave}`} titulo={r.titulo} descricao={r.descricao} />)}</div>
        </section>
      ))}
      <section aria-label="Consultas" className="space-y-3">
        <h2 className="ui-section-title">Consultas</h2>
        <div className="gym-columns">{TELAS.filter((t) => userHasUiPermission(user, t.permissao)).map((t) => <Cartao key={t.para} {...t} />)}</div>
      </section>
    </div>
  );
}

const texto = (valor, tipo) => {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (tipo === "moeda") return moeda(valor);
  if (tipo === "data") return dataBR(valor);
  return tipo === "numero" ? Number(valor).toLocaleString("pt-BR") : String(valor);
};

const iso = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
function atalhos() {
  const hoje = iso(new Date());
  const [a, m] = hoje.split("-").map(Number);
  const dia = (ano, mes0, d) => new Date(Date.UTC(ano, mes0, d)).toISOString().slice(0, 10);
  return [
    ["Este mês", dia(a, m - 1, 1), hoje],
    ["Mês passado", dia(a, m - 2, 1), dia(a, m - 1, 0)],
    ["Últimos 3 meses", dia(a, m - 3, 1), hoje],
    ["Este ano", dia(a, 0, 1), hoje],
  ];
}

function Relatorio({ chave }) {
  const { currentUnit } = useAuth();
  const [params, setParams] = useSearchParams();
  const [r, setR] = useState(null);
  const [erro, setErro] = useState("");
  const [pagina, setPagina] = useState(1);
  const consulta = params.toString();

  useEffect(() => {
    let vivo = true;
    setErro("");
    setPagina(1);
    fetchRelatorio(chave, Object.fromEntries(new URLSearchParams(consulta)))
      .then((dados) => { if (vivo) setR(dados); })
      .catch((e) => { if (vivo) { setR(null); setErro(getApiErrorMessage(e)); } });
    return () => { vivo = false; };
  }, [chave, consulta, currentUnit?.id]);

  const mudar = (novo) => setParams({ ...(r?.parametros || {}), ...novo }, { replace: true });
  const p = r?.parametros || {};
  const periodo = p.data_inicial ? `${dataBR(p.data_inicial)} a ${dataBR(p.data_final)}` : p.data_final ? `até ${dataBR(p.data_final)}` : `posição de ${dataBR(iso(new Date()))}`;
  const paginas = Math.max(1, Math.ceil((r?.linhas.length || 0) / POR_PAGINA));

  return (
    <div className="gym-module relatorio">
      <PageHeader title={r?.titulo || "Relatório"} subtitle={r ? `${currentUnit?.nome} · ${periodo}` : currentUnit?.nome} actions={r && <>
        <Button variant="secondary" onClick={() => baixarCsv(`${chave}-${p.data_final || iso(new Date())}.csv`, r.colunas, r.linhas)} disabled={!r.linhas.length}><Download size={16} /> Baixar CSV</Button>
        <Button variant="secondary" onClick={() => window.print()}><Printer size={16} /> Imprimir</Button>
      </>} />
      <p className="nao-imprime"><Link className="gym-back-link" to="/relatorios">← Todos os relatórios</Link></p>
      {erro && <p role="alert">{erro}</p>}
      {!r && !erro && <p role="status">Gerando relatório…</p>}
      {r && <>
        {r.periodo && (
          <Card className="gym-panel gym-filters nao-imprime">
            {r.periodo === "dias" && [7, 15, 30, 60].map((d) => <PillButton key={d} active={p.dias === d} onClick={() => mudar({ dias: d })}>{d} dias</PillButton>)}
            {r.periodo === "intervalo" && <Input label="De" type="date" value={p.data_inicial} max={p.data_final} onChange={(e) => e.target.value && mudar({ data_inicial: e.target.value })} />}
            {r.periodo !== "dias" && <Input label="Até" type="date" value={p.data_final} min={p.data_inicial} onChange={(e) => e.target.value && mudar({ data_final: e.target.value })} />}
            {r.periodo === "intervalo" && atalhos().map(([rotulo, de, ate]) => <PillButton key={rotulo} active={p.data_inicial === de && p.data_final === ate} onClick={() => mudar({ data_inicial: de, data_final: ate })}>{rotulo}</PillButton>)}
          </Card>
        )}
        <div className="ui-status-grid">{r.cartoes.map((c) => <KpiCard key={c.rotulo} label={c.rotulo} value={texto(c.valor, c.tipo)} />)}</div>
        <Card>
          {r.linhas.length === 0 ? <EmptyState title="Nada neste período." /> : (
            <Table aria-label={r.titulo}>
              <thead><tr>{r.colunas.map((c) => <th key={c.chave} className={c.tipo === "moeda" || c.tipo === "numero" ? "relatorio__num" : ""}>{c.rotulo}</th>)}</tr></thead>
              <tbody>{r.linhas.map((l, i) => (
                <tr key={i} className={Math.floor(i / POR_PAGINA) + 1 === pagina ? "" : "so-imprime"}>
                  {r.colunas.map((c, j) => <td key={c.chave} className={c.tipo === "moeda" || c.tipo === "numero" ? "relatorio__num" : ""}>
                    {j === 0 && l.aluno_id ? <Link to={`/alunos/${l.aluno_id}`}>{texto(l[c.chave], c.tipo)}</Link> : texto(l[c.chave], c.tipo)}
                  </td>)}
                </tr>
              ))}</tbody>
            </Table>
          )}
          <div className="gym-table-footer nao-imprime"><span>{r.linhas.length} linha(s)</span>{paginas > 1 && <Pagination page={pagina} totalPages={paginas} onPageChange={setPagina} />}</div>
          {r.limitado && <p className="p-4">Mostrando as primeiras {r.linhas.length} linhas. Reduza o período para ver tudo.</p>}
        </Card>
      </>}
    </div>
  );
}

export default function RelatoriosPage() {
  const { chave } = useParams();
  return chave ? <Relatorio key={chave} chave={chave} /> : <Catalogo />;
}

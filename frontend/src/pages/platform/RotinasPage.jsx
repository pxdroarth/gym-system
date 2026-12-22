import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import Pagination from "../../components/ui/Pagination";
import Table from "../../components/ui/Table";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { dataBR } from "../../utils/formato";

const STATUS = { ok: ["green", "Concluída"], achados: ["amber", "Com achados"], falhou: ["red", "Falhou"], executando: ["blue", "Em execução"] };
const quando = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }) : "—");
const POR_PAGINA = 20;

function Situacao({ status }) {
  const [tom, rotulo] = STATUS[status] || ["gray", "Nunca rodou"];
  return <Badge tone={tom}>{rotulo}</Badge>;
}

export default function RotinasPage() {
  const [r, setR] = useState(null);
  const [hist, setHist] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState("");

  const carregar = async (p = pagina) => {
    try {
      const [situacao, historico] = await Promise.all([api.get("/rotinas"), api.get("/rotinas/historico", { params: { pagina: p, limite: POR_PAGINA } })]);
      setR(situacao.data);
      setHist(historico.data);
      setErro("");
    } catch (e) { setErro(getApiErrorMessage(e)); }
  };
  useEffect(() => { carregar(pagina); }, [pagina]);

  async function executar(chave) {
    setRodando(chave);
    try {
      const { data } = await api.post(`/rotinas/${chave}/executar`, null, { timeout: 0 });
      if (data.status === "falhou") toast.error(data.resumo);
      else toast.success(data.resumo);
    } catch (e) { toast.error(getApiErrorMessage(e)); }
    setRodando("");
    if (pagina === 1) carregar(1); else setPagina(1);
  }

  const titulos = Object.fromEntries((r?.rotinas || []).map((x) => [x.chave, x.titulo]));
  return (
    <div className="gym-module">
      <PageHeader title="Rotinas e backup" subtitle={r ? `Todo dia depois das ${r.hora}h. Se o computador estava desligado, roda quando o sistema abrir.` : ""} />
      {erro && <p role="alert">{erro}</p>}
      {!r && !erro && <p role="status">Carregando rotinas…</p>}
      {r && <>
        {!r.agendamento_ligado && <p role="status">O agendamento está desligado nesta instalação. As rotinas só rodam pelo botão.</p>}
        <div className="gym-columns">
          {r.rotinas.map((x) => (
            <Card key={x.chave} className="gym-panel" data-rotina={x.chave}>
              <div className="gym-panel__head">
                <h2 className="ui-section-title">{x.titulo}</h2>
                <Situacao status={x.ultima?.status} />
              </div>
              <p className="text-sm text-slate-600">{x.descricao}</p>
              <p className="mt-3"><strong>{x.ultima?.resumo || "Ainda não rodou."}</strong><br /><small>Última conclusão: {quando(x.ultima_conclusao)}</small></p>
              {x.ultima?.detalhe?.achados?.length > 0 && (
                <details className="mt-3">
                  <summary>Ver o que foi encontrado</summary>
                  <ul className="mt-2 space-y-2">{x.ultima.detalhe.achados.map((a) => <li key={a.id}><strong>{a.titulo}</strong> ({a.criticidade}): {a.erro || `${a.total} registro(s). ${a.descricao}`}</li>)}</ul>
                </details>
              )}
              <Button className="mt-4" variant="secondary" size="sm" disabled={Boolean(rodando)} onClick={() => executar(x.chave)}>{rodando === x.chave ? "Rodando…" : "Rodar agora"}</Button>
            </Card>
          ))}
          <Card className="gym-panel">
            <h2 className="ui-section-title">Cópias guardadas</h2>
            <p className="text-sm text-slate-600">Ficam {r.retencao.dias} dias, {r.retencao.semanas} semanas e {r.retencao.meses} meses. {r.segunda_copia ? "A segunda cópia vai cifrada para a pasta configurada." : "Só existe uma cópia, neste computador. Configure BACKUP_COPIA_DIR e BACKUP_SENHA para guardar outra no Google Drive ou OneDrive."}</p>
            {r.copias.length === 0 ? <EmptyState title="Nenhuma cópia ainda." /> : (
              <ul className="mt-3 space-y-1">{r.copias.map((c) => <li key={c.nome}>{dataBR(c.dia)} · {(c.tamanho / 1024 / 1024).toFixed(1).replace(".", ",")} MB<br /><small>{c.nome}</small></li>)}</ul>
            )}
          </Card>
        </div>
        <Card>
          <Table aria-label="Histórico de execuções">
            <thead><tr><th>Rotina</th><th>Início</th><th>Situação</th><th>Resultado</th><th>Duração</th><th>Quem</th></tr></thead>
            <tbody>{hist?.data.length ? hist.data.map((e) => (
              <tr key={e.id}>
                <td className="font-semibold">{titulos[e.rotina] || e.rotina}</td><td>{quando(e.iniciada_em)}</td><td><Situacao status={e.status} /></td>
                <td>{e.resumo || "—"}{e.tentativas > 1 ? ` (${e.tentativas} tentativas)` : ""}</td>
                <td>{e.duracao_ms === null ? "—" : `${(e.duracao_ms / 1000).toFixed(1).replace(".", ",")} s`}</td>
                <td>{e.origem === "manual" ? e.executada_por_nome || "Manual" : "Automática"}</td>
              </tr>
            )) : <tr><td colSpan={6}>Nenhuma execução ainda.</td></tr>}</tbody>
          </Table>
          {hist && hist.total > POR_PAGINA && <div className="gym-table-footer"><span>{hist.total} execuções</span><Pagination page={pagina} totalPages={Math.ceil(hist.total / POR_PAGINA)} onPageChange={setPagina} /></div>}
        </Card>
      </>}
    </div>
  );
}

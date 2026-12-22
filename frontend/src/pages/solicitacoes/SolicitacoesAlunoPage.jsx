import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Link } from "react-router-dom";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import ModalMotivo from "../../components/ui/ModalMotivo";
import Pagination from "../../components/ui/Pagination";
import PillButton from "../../components/ui/PillButton";
import Table from "../../components/ui/Table";
import useAuth from "../../hooks/useAuth";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import { aprovarSolicitacaoAluno, fetchSolicitacoesAluno, recusarSolicitacaoAluno } from "../../services/solicitacaoAlunoService";
import { dataBR, moeda } from "../../components/contrato/SolicitacaoContrato";

// Fila de cancelamentos e trancamentos (10/12/2026). A recepcao acompanha os
// pedidos; o gestor aprova (o efeito e aplicado na hora) ou recusa com motivo.
const FILTROS = [
  { key: "solicitada", label: "Pendentes" },
  { key: "aprovada", label: "Aprovados" },
  { key: "recusada", label: "Recusados" },
  { key: "", label: "Todos" },
];
const ROTULO_TIPO = { cancelamento: "Cancelamento", trancamento: "Trancamento" };
const ROTULO_STATUS = { solicitada: "Aguardando o gestor", aprovada: "Aprovado", recusada: "Recusado" };

function detalhe(s) {
  const dados = JSON.parse(s.dados_json || "{}");
  const res = s.resultado_json ? JSON.parse(s.resultado_json) : null;
  if (s.tipo === "trancamento") {
    const fim = res?.calculo?.fim;
    return `${dados.dias} dias a partir de ${dataBR(dados.inicio)}${fim ? ` (até ${dataBR(fim)})` : ""}`;
  }
  if (!res?.calculo) return "—";
  const c = res.calculo;
  return `Vale em ${dataBR(c.efetivo_em)}${c.multa ? ` · multa ${moeda(c.multa.valor)}` : ""}`;
}

const POR_PAGINA = 20;

export default function SolicitacoesAlunoPage() {
  const { user, currentUnit } = useAuth();
  const podeAprovar = userHasUiPermission(user, UI_PERMISSIONS.ALUNOS_CONTRATO_APROVAR);
  const [filtro, setFiltro] = useState("solicitada");
  const [lista, setLista] = useState([]);
  const [pagina, setPagina] = useState(1);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(null);
  const [recusando, setRecusando] = useState(null);

  async function carregar() {
    setErro("");
    try {
      const r = await fetchSolicitacoesAluno({ ...(filtro ? { status: filtro } : {}), pagina, limite: POR_PAGINA });
      setLista(Array.isArray(r) ? r : r.data || []);
      setTotal(Array.isArray(r) ? r.length : Number(r.total || 0));
    } catch (e) {
      setErro(getApiErrorMessage(e));
      setLista([]);
    }
  }

  useEffect(() => { carregar(); }, [filtro, pagina, currentUnit?.id]);
  useEffect(() => { setPagina(1); }, [filtro, currentUnit?.id]);

  async function recusar(s, motivo) {
    await recusarSolicitacaoAluno(s.id, motivo);
    toast.success("Pedido recusado.");
    await carregar();
  }

  async function aprovar(s) {
    setOcupado(s.id);
    try {
      await aprovarSolicitacaoAluno(s.id);
      toast.success(`${ROTULO_TIPO[s.tipo]} aprovado.`);
      await carregar();
    } catch (e) {
      toast.error(getApiErrorMessage(e));
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Card>
      <div className="entity-toolbar">
        <div className="entity-toolbar__intro">
          <span className="entity-toolbar__eyebrow">Alunos</span>
          <div>
            <h2 className="ui-section-title">Cancelamentos e trancamentos</h2>
            <p className="ui-section-subtitle">
              A recepção pede no perfil do aluno, com motivo. O gestor aprova ou recusa; na aprovação o sistema refaz o cálculo com a data do dia e aplica o efeito.
            </p>
          </div>
        </div>
      </div>
      <div className="p-5 space-y-4">
        <div className="sales-filter-bar__group">
          {FILTROS.map((f) => <PillButton key={f.label} active={filtro === f.key} onClick={() => setFiltro(f.key)}>{f.label}</PillButton>)}
        </div>
        {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
        {lista.length === 0 ? (
          <EmptyState title="Nenhum pedido neste filtro." />
        ) : (
          <Table data-testid="fila-solicitacoes-aluno">
            <thead>
              <tr><th>Pedido</th><th>Aluno</th><th>Tipo</th><th>Detalhe</th><th>Motivo</th><th>Pedido por</th><th>Estado</th><th /></tr>
            </thead>
            <tbody>
              {lista.map((s) => (
                <tr key={s.id}>
                  <td>#{s.id}</td>
                  <td><Link to={`/alunos/${s.aluno_id}`}>{s.aluno_nome}</Link></td>
                  <td>{ROTULO_TIPO[s.tipo] || s.tipo}</td>
                  <td>{detalhe(s)}</td>
                  <td>{s.motivo}{s.decisao_motivo ? <><br /><small>Decisão: {s.decisao_motivo}</small></> : null}</td>
                  <td>{s.solicitado_por_nome || "—"}</td>
                  <td>{ROTULO_STATUS[s.status] || s.status}{s.decidido_por_nome ? <><br /><small>{s.decidido_por_nome}</small></> : null}</td>
                  <td>
                    {podeAprovar && s.status === "solicitada" && (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => aprovar(s)} disabled={ocupado === s.id}>Aprovar</Button>
                        <Button size="sm" variant="ghost" onClick={() => setRecusando(s)} disabled={ocupado === s.id}>Recusar</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {total > POR_PAGINA && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
            <span>{total} pedidos neste filtro</span>
            <Pagination page={pagina} totalPages={Math.ceil(total / POR_PAGINA)} onPageChange={setPagina} />
          </div>
        )}
      </div>
      {recusando && (
        <ModalMotivo titulo={`Recusar pedido #${recusando.id}`} descricao={`${ROTULO_TIPO[recusando.tipo]} de ${recusando.aluno_nome}. O motivo fica no pedido.`}
          rotuloMotivo="Motivo da recusa" confirmar="Recusar pedido" perigo
          onConfirmar={({ motivo }) => recusar(recusando, motivo)} onClose={() => setRecusando(null)} />
      )}
    </Card>
  );
}

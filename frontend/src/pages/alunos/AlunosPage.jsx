import { useEffect, useState } from "react";
import { CheckCircle2, CircleSlash, Plus, Users, WalletCards } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { accessDateTime, StudentIdentity } from "../../components/AccessHistory";
import RoleGate from "../../components/auth/RoleGate";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Input from "../../components/ui/Input";
import KpiCard from "../../components/ui/KpiCard";
import PageHeader from "../../components/ui/PageHeader";
import Pagination from "../../components/ui/Pagination";
import Select from "../../components/ui/Select";
import Table from "../../components/ui/Table";
import useAuth from "../../hooks/useAuth";
import useValorAtrasado from "../../hooks/useValorAtrasado";
import { fetchAlunosPagina } from "../../services/alunoService";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { UI_PERMISSIONS } from "../../utils/permissions";

const POR_PAGINA = 15;
const ordem = import.meta.env.VITE_ALUNOS_ORDER?.toLowerCase() === "desc" ? "desc" : "asc";
const COBERTURAS = { vigente: "Cobertura vigente", sem: "Sem cobertura paga" };

export default function AlunosPage() {
  const { currentUnit } = useAuth();
  const [params, setParams] = useSearchParams();
  const [r, setR] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [plano, setPlano] = useState("");
  const [page, setPage] = useState(1);
  const termo = useValorAtrasado(query.trim());
  const cobertura = params.get("cobertura") || "";

  useEffect(() => {
    let active = true;
    fetchAlunosPagina({ termo, status, plano_id: plano, cobertura, ordem, pagina: page, limite: POR_PAGINA })
      .then((dados) => { if (active) { setR(dados); setError(""); } })
      .catch((failure) => { if (active) setError(getApiErrorMessage(failure)); });
    return () => { active = false; };
  }, [termo, status, plano, cobertura, page, currentUnit?.id]);

  const filtrarCobertura = (valor) => { setParams(valor ? { cobertura: valor } : {}, { replace: true }); setPage(1); };
  const paginas = Math.max(1, Math.ceil((r?.total || 0) / POR_PAGINA));

  return <div className="gym-module">
    <PageHeader title="Alunos" subtitle={`Cadastro e situação operacional · ${currentUnit?.nome || "Unidade"}`}
      actions={<RoleGate permission={UI_PERMISSIONS.ALUNOS_EDITAR}><Button as={Link} to="/alunos/novo"><Plus size={16} /> Novo Aluno</Button></RoleGate>} />
    {error && <p role="alert">{error}</p>}
    {!r && !error && <p role="status">Carregando alunos…</p>}
    {r && <>
      <div className="ui-status-grid gym-three">
        <KpiCard label="Total de alunos" value={r.resumo.total} icon={<Users size={25} />} />
        <KpiCard label="Ativos" value={r.resumo.ativos} icon={<CheckCircle2 size={25} />} tone="green" subtitle="Status operacional atual" />
        <KpiCard label="Inativos" value={r.resumo.inativos} icon={<CircleSlash size={25} />} tone="amber" subtitle="Status operacional atual" />
      </div>
      <Card className="gym-panel gym-filters">
        <Input label="Buscar aluno" placeholder="Nome, matrícula ou telefone" type="search" value={query}
          onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <Select label="Status operacional" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Todos</option><option value="ativo">Ativo</option><option value="inativo">Inativo</option>
        </Select>
        <Select label="Plano" value={plano} onChange={(e) => { setPlano(e.target.value); setPage(1); }}>
          <option value="">Todos</option>{r.planos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </Select>
        <Select label="Cobertura" value={cobertura} onChange={(e) => filtrarCobertura(e.target.value)}>
          <option value="">Todas</option>{Object.entries(COBERTURAS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Button variant="secondary" onClick={() => { setQuery(""); setStatus(""); setPlano(""); filtrarCobertura(""); }}>Limpar filtros</Button>
      </Card>
      <Card>
        <Table aria-label="Lista de alunos">
          <thead><tr><th>Aluno</th><th>Plano</th><th>Status operacional</th><th>Cobertura</th><th>Unidade</th><th>Último acesso</th><th>Ações</th></tr></thead>
          <tbody>{r.data.length ? r.data.map((row) => {
            const ativo = row.status_ativo === "ativo";
            const coberto = Number(row.cobertura_paga_vigente) === 1;
            return <tr key={row.id}>
              <td><StudentIdentity student={row} /></td>
              <td>{row.plano_nome || "Sem plano"}</td>
              <td><Badge tone={ativo ? "green" : "amber"}>{ativo ? "Ativo" : "Inativo"}</Badge></td>
              <td><Badge tone={coberto ? "green" : "amber"}><WalletCards size={13} />{COBERTURAS[coberto ? "vigente" : "sem"]}</Badge></td>
              <td>{currentUnit?.nome}</td>
              <td className="whitespace-nowrap">{accessDateTime(row.ultimo_acesso)}</td>
              <td><Button as={Link} to={`/alunos/${row.id}`} size="sm" variant="secondary">Perfil</Button></td>
            </tr>;
          }) : <tr><td colSpan={7}>Nenhum aluno encontrado.</td></tr>}</tbody>
        </Table>
        <div className="gym-table-footer"><span>{r.total} aluno(s)</span><Pagination page={Math.min(page, paginas)} totalPages={paginas} onPageChange={setPage} /></div>
      </Card>
      <Card className="gym-panel">
        <div className="gym-panel__head"><h2 className="ui-section-title">Cobertura paga</h2></div>
        <div className="gym-filters">
          {[["vigente", r.resumo.com_cobertura], ["sem", r.resumo.sem_cobertura]].map(([key, total]) => <Button key={key}
            variant={cobertura === key ? "primary" : "secondary"} aria-pressed={cobertura === key}
            onClick={() => filtrarCobertura(cobertura === key ? "" : key)}>
            {COBERTURAS[key]} <strong>{total}</strong>
          </Button>)}
        </div>
      </Card>
    </>}
  </div>;
}

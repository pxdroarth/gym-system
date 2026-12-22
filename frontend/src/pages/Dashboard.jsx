import { useEffect, useState } from "react";
import { CalendarDays, Radio, RefreshCw, ShieldCheck, UserCheck, Users, UserX } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { fetchPainel } from "../services/Api";
import AccessHistory, { horaCheia, operationalDay, StudentIdentity } from "../components/AccessHistory";
import ModalAcessosHoje from "../components/ModalAcessosHoje";
import { PendenciasPainel } from "../components/pendencias/Pendencias";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import KpiCard from "../components/ui/KpiCard";
import MovementChart from "../components/ui/MovementChart";
import PageHeader from "../components/ui/PageHeader";
import useAuth from "../hooks/useAuth";
import { UI_PERMISSIONS, userHasUiPermission } from "../utils/permissions";
import { getApiErrorMessage } from "../utils/getApiErrorMessage";

export default function Dashboard() {
  const { currentUnit, user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [dayModal, setDayModal] = useState(false);
  const today = operationalDay();
  const dateLabel = today.split("-").reverse().join("/");
  const canListStudents = userHasUiPermission(user, UI_PERMISSIONS.NAV_ALUNOS);

  useEffect(() => {
    let active = true;
    setError(null);
    fetchPainel().then((painel) => { if (active) setData(painel); })
      .catch((failure) => { if (active) setError(getApiErrorMessage(failure)); });
    return () => { active = false; };
  }, [refresh, currentUnit?.id]);

  const alunos = data?.alunos ?? { total: 0, com_cobertura: 0, sem_cobertura: 0 };
  const percent = alunos.total ? Math.round(alunos.com_cobertura / alunos.total * 100) : 0;
  const movimento = (data?.acessos_hoje.por_hora ?? []).map((h) => ({ label: horaCheia(h.hora), allowed: h.permitidos, denied: h.negados }));

  return <div className="gym-dashboard">
    <PageHeader title="Dashboard Geral" subtitle={`${currentUnit?.nome || "Unidade"} · ${dateLabel}`} actions={<>
      <Button variant="ghost" aria-label="Atualizar dados" onClick={() => setRefresh((value) => value + 1)}><RefreshCw size={17} /></Button>
      <Button onClick={() => setDayModal(true)}><CalendarDays size={16} /> Acessos do Dia</Button>
    </>} />
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Carregando indicadores…</p>}
    {data && <>
      <div className="ui-status-grid">
        <KpiCard label="Total de alunos" value={alunos.total} subtitle="Cadastro atual" icon={<Users size={28} />} onClick={canListStudents ? () => navigate("/alunos") : undefined} />
        <KpiCard label="Com cobertura paga" value={alunos.com_cobertura} subtitle="Vigente hoje" tone="green" icon={<UserCheck size={28} />} />
        <KpiCard label="Sem cobertura paga" value={alunos.sem_cobertura} subtitle="Situação atual" tone="amber" icon={<UserX size={28} />} />
        <KpiCard label="Acessos hoje" value={data.acessos_hoje.total} subtitle={dateLabel} icon={<Radio size={28} />} onClick={() => setDayModal(true)} />
      </div>
      <PendenciasPainel />
      <Card className="gym-panel">
        <div className="gym-panel__head"><h2 className="ui-section-title">Últimos acessos</h2><Link to="/acessos">Ver todos os acessos →</Link></div>
        <AccessHistory rows={data.ultimos_acessos} unit={currentUnit} />
      </Card>
      <div className="gym-columns">
        <Card className="gym-panel">
          <div className="gym-panel__head"><div><h2 className="ui-section-title inline-flex items-center gap-2"><ShieldCheck size={19} /> Cobertura paga</h2><p>Vigência em {dateLabel} · {currentUnit?.nome}</p></div></div>
          <p className="gym-coverage-value">{alunos.com_cobertura} <small>de {alunos.total} alunos</small> · {percent}%</p>
          <progress className="gym-coverage" max={100} value={percent} aria-label="Percentual de alunos com cobertura paga" />
        </Card>
        <Card className="gym-panel">
          <div className="gym-panel__head"><div><h2 className="ui-section-title">Sem cobertura paga</h2><p>A falta de cobertura não gera dívida automática.</p></div>{canListStudents && <Link to="/alunos?cobertura=sem">Ver lista →</Link>}</div>
          <ul className="space-y-3">{data.sem_cobertura.map((row) => <li key={row.id}><StudentIdentity student={row} /></li>)}</ul>
          {!data.sem_cobertura.length && <p>Todos os alunos têm cobertura paga.</p>}
        </Card>
      </div>
      <Card className="gym-panel">
        <div className="gym-panel__head"><div><h2 className="ui-section-title">Movimento de acessos</h2><p>{dateLabel} · {currentUnit?.nome} · Registros por hora</p></div></div>
        <MovementChart title="Movimento de acessos por hora" data={movimento}
          bars={[{ key: "allowed", label: "Permitidos" }, { key: "denied", label: "Negados" }]} />
      </Card>
    </>}
    {dayModal && <ModalAcessosHoje onClose={() => setDayModal(false)} />}
  </div>;
}

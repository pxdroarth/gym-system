import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { toast } from "react-toastify";
import { accessDateTime } from "../../components/AccessHistory";
import { lerSistema } from "../../components/AvisoDemonstracao";
import TrocarSenha from "../../components/auth/TrocarSenha";
import { confirm } from "../../components/confirm";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import PageHeader from "../../components/ui/PageHeader";
import useAuth from "../../hooks/useAuth";
import { api } from "../../services/Api";
import { logoutAllRequest } from "../../services/authService";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { getRoleLabel } from "../../utils/permissions";

// "Mozilla/5.0 (Windows NT 10.0...) ... Chrome/143" -> "Chrome no Windows".
function aparelho(agente) {
  const a = String(agente || "");
  const navegador = [["Edg/", "Edge"], ["OPR/", "Opera"], ["Firefox/", "Firefox"], ["Chrome/", "Chrome"], ["Safari/", "Safari"]].find(([t]) => a.includes(t))?.[1];
  const sistema = [["Android", "Android"], ["iPhone", "iPhone"], ["iPad", "iPad"], ["Windows", "Windows"], ["Mac OS", "Mac"], ["Linux", "Linux"]].find(([t]) => a.includes(t))?.[1];
  return navegador ? `${navegador}${sistema ? ` no ${sistema}` : ""}` : "Aparelho desconhecido";
}

export default function MinhaContaPage() {
  const { user, allowedUnits, clearSession, logout } = useAuth();
  const [sessoes, setSessoes] = useState(null);
  const [erro, setErro] = useState("");
  const [sistema, setSistema] = useState({});

  const carregar = () => api.get("/auth/sessoes").then(({ data }) => { setSessoes(data.data); setErro(""); }).catch((e) => setErro(getApiErrorMessage(e)));
  useEffect(() => { carregar(); lerSistema().then(setSistema); }, []);

  async function encerrar(sessao) {
    try {
      await api.delete(`/auth/sessoes/${sessao.id}`);
      toast.success("Sessão encerrada.");
      carregar();
    } catch (e) { toast.error(getApiErrorMessage(e)); }
  }

  async function encerrarTodas() {
    if (!(await confirm({ title: "Sair de todos os aparelhos", message: "Você também sai daqui e precisa entrar de novo.", confirmText: "Sair de todos", variant: "danger" }))) return;
    try { await logoutAllRequest(); clearSession(); } catch (e) { toast.error(getApiErrorMessage(e)); }
  }

  return (
    <div className="gym-module">
      <PageHeader title="Minha conta" subtitle={`${user?.nome} · ${getRoleLabel(user?.papel)}`} actions={<Button variant="secondary" onClick={logout}><LogOut size={15} /> Sair</Button>} />
      <div className="gym-columns">
        <Card className="gym-panel">
          <h2 className="ui-section-title">Seus dados</h2>
          <dl className="mt-4 space-y-3 text-sm">
            {[["Nome", user?.nome], ["Login", user?.login], ["E-mail", user?.email || "Não informado"], ["Papel", getRoleLabel(user?.papel)], ["Unidades", allowedUnits.map((u) => u.nome).join(", ")]].map(([t, v]) => (
              <div key={t}><dt className="text-slate-500">{t}</dt><dd className="font-semibold">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-slate-600">Para mudar nome, papel ou unidade, fale com quem administra os usuários.</p>
        </Card>
        <TrocarSenha onTrocada={carregar} />
      </div>
      <Card className="gym-panel">
        <div className="gym-panel__head">
          <div><h2 className="ui-section-title">Onde a sua conta está aberta</h2><p>Não reconhece um aparelho? Encerre e troque a senha.</p></div>
          <Button variant="secondary" size="sm" onClick={encerrarTodas}>Sair de todos</Button>
        </div>
        {erro && <p role="alert">{erro}</p>}
        {!sessoes && !erro && <p role="status">Carregando sessões…</p>}
        <ul className="lista-linhas" aria-label="Sessões abertas">{(sessoes || []).map((s) => (
          <li key={s.id}>
            <div><strong>{aparelho(s.user_agent)}</strong> {s.atual && <Badge tone="green">Este aparelho</Badge>}<br /><small>Último uso {accessDateTime(s.last_used_at || s.created_at)}{s.ip ? ` · ${s.ip}` : ""}</small></div>
            {!s.atual && <Button size="sm" variant="secondary" onClick={() => encerrar(s)}>Encerrar</Button>}
          </li>
        ))}</ul>
      </Card>
      {sistema.versao && <p className="text-sm text-slate-500">Gym System, versão {sistema.versao}</p>}
    </div>
  );
}

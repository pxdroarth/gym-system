import { useEffect, useRef, useState } from "react";
import { AlarmClock, CalendarClock, CalendarDays, Paperclip, Plus, TriangleAlert } from "lucide-react";
import { toast } from "react-toastify";
import { confirm } from "../confirm";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import Input from "../ui/Input";
import KpiCard from "../ui/KpiCard";
import Modal from "../ui/Modal";
import PillButton from "../ui/PillButton";
import Table from "../ui/Table";
import {
  baixarAnexo, encerrarSerie, enviarAnexo, fetchAnexos, fetchFornecedores, fetchResumoPagar, fetchSeries,
  reajustarSerie, removerAnexo, salvarFornecedor,
} from "../../services/contasFinanceiras";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { dataBR, moeda, numeroBR } from "../../utils/formato";

const contas = (n) => `${n} ${n === 1 ? "conta" : "contas"}`;

// Vencidas por faixa de atraso e o que vence nos proximos dias. Clicar filtra a lista.
export function ResumoPagar({ filtro, onFiltrar, versao }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    let vivo = true;
    fetchResumoPagar().then((dados) => { if (vivo) setR(dados); }).catch(() => {});
    return () => { vivo = false; };
  }, [versao]);
  if (!r) return null;
  const cartao = (chave, label, dados, tone, Icone) => (
    <KpiCard label={label} value={moeda(dados.valor)} subtitle={contas(dados.quantidade)} tone={tone} icon={<Icone size={22} />}
      onClick={() => onFiltrar(filtro === chave ? "" : chave)} />
  );
  return (
    <div className="space-y-4" data-testid="resumo-pagar">
      <div className="ui-status-grid">
        {cartao("vencidas", "Vencidas", r.vencidas, r.vencidas.quantidade ? "red" : "gray", TriangleAlert)}
        {cartao("hoje", "Vencem hoje", r.hoje, "amber", AlarmClock)}
        {cartao("7dias", "Próximos 7 dias", r.proximos_7, "blue", CalendarClock)}
        {cartao("30dias", "Próximos 30 dias", r.proximos_30, "blue", CalendarDays)}
      </div>
      {r.vencidas.quantidade > 0 && (
        <div className="sales-filter-bar__group" aria-label="Vencidas por faixa de atraso" role="group">
          {r.faixas.filter((f) => f.quantidade).map((f) => (
            <PillButton key={f.chave} active={filtro === f.chave} onClick={() => onFiltrar(filtro === f.chave ? "" : f.chave)}>
              {f.rotulo}: {moeda(f.valor)} ({f.quantidade})
            </PillButton>
          ))}
        </div>
      )}
    </div>
  );
}

const FORNECEDOR_VAZIO = { nome: "", documento: "", telefone: "", email: "", observacao: "" };

export function FornecedorModal({ fornecedor, onClose, onSalvo }) {
  const [form, setForm] = useState({ ...FORNECEDOR_VAZIO, ...Object.fromEntries(Object.entries(fornecedor || {}).filter(([k, v]) => k in FORNECEDOR_VAZIO && v)) });
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const campo = (nome, label, extra = {}) => (
    <Input label={label} value={form[nome]} onChange={(e) => setForm({ ...form, [nome]: e.target.value })} {...extra} />
  );
  async function salvar(e) {
    e.preventDefault();
    e.stopPropagation(); // pode estar aberto por cima do formulario da conta
    setSalvando(true);
    setErro("");
    try {
      const salvo = await salvarFornecedor(fornecedor?.id, form);
      toast.success("Fornecedor salvo.");
      onSalvo(salvo);
    } catch (falha) {
      setErro(getApiErrorMessage(falha));
      setSalvando(false);
    }
  }
  return (
    <Modal title={fornecedor?.id ? "Editar fornecedor" : "Novo fornecedor"} onClose={onClose}>
      <form onSubmit={salvar} className="space-y-4">
        {campo("nome", "Nome do fornecedor", { required: true, autoFocus: true, maxLength: 120 })}
        {campo("documento", "CNPJ ou CPF (opcional)", { inputMode: "numeric", maxLength: 20 })}
        {campo("telefone", "Telefone (opcional)", { maxLength: 30 })}
        {campo("email", "E-mail (opcional)", { type: "email", maxLength: 120 })}
        {campo("observacao", "Observação (opcional)", { maxLength: 300 })}
        {erro && <p role="alert">{erro}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={salvando || !form.nome.trim()}>{salvando ? "Salvando…" : "Salvar fornecedor"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function PainelFornecedores({ onVerContas }) {
  const [lista, setLista] = useState(null);
  const [termo, setTermo] = useState("");
  const [editando, setEditando] = useState(null);
  const [erro, setErro] = useState("");
  const carregar = () => fetchFornecedores().then(setLista).catch((e) => setErro(getApiErrorMessage(e)));
  useEffect(() => { carregar(); }, []);

  async function alternar(f) {
    try {
      await salvarFornecedor(f.id, { ativo: !f.ativo });
      await carregar();
    } catch (e) { toast.error(getApiErrorMessage(e)); }
  }

  const semAcento = (v) => String(v || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const visiveis = (lista || []).filter((f) => !termo.trim() || semAcento(`${f.nome} ${f.documento || ""}`).includes(semAcento(termo.trim())));
  return (
    <Card className="gym-panel">
      <div className="gym-panel__head">
        <div><h2 className="ui-section-title">Fornecedores</h2><p>Cadastro da rede, usado por todas as unidades.</p></div>
        <Button onClick={() => setEditando({})}><Plus size={16} /> Novo fornecedor</Button>
      </div>
      <Input label="Buscar fornecedor" type="search" value={termo} onChange={(e) => setTermo(e.target.value)} />
      {erro && <p role="alert">{erro}</p>}
      {lista && (visiveis.length === 0 ? <EmptyState title="Nenhum fornecedor encontrado." /> : (
        <Table aria-label="Fornecedores">
          <thead><tr><th>Nome</th><th>Documento</th><th>Contato</th><th>Contas pendentes</th><th>Situação</th><th>Ações</th></tr></thead>
          <tbody>{visiveis.map((f) => (
            <tr key={f.id}>
              <td className="font-semibold">{f.nome}</td>
              <td>{f.documento || "—"}</td>
              <td>{[f.telefone, f.email].filter(Boolean).join(" · ") || "—"}</td>
              <td>{f.contas_pendentes ? <Button size="sm" variant="ghost" onClick={() => onVerContas(f.id)}>{contas(f.contas_pendentes)}</Button> : "—"}</td>
              <td><Badge tone={f.ativo ? "green" : "gray"}>{f.ativo ? "Ativo" : "Inativo"}</Badge></td>
              <td><div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditando(f)}>Editar</Button>
                <Button size="sm" variant="ghost" onClick={() => alternar(f)}>{f.ativo ? "Inativar" : "Reativar"}</Button>
              </div></td>
            </tr>
          ))}</tbody>
        </Table>
      ))}
      {editando && <FornecedorModal fornecedor={editando} onClose={() => setEditando(null)} onSalvo={() => { setEditando(null); carregar(); }} />}
    </Card>
  );
}

function ReajusteModal({ serie, onClose, onFeito }) {
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    try {
      const r = await reajustarSerie(serie.id, numeroBR(valor));
      toast.success(`Novo valor em ${contas(r.contas_alteradas)} daqui para a frente.`);
      onFeito();
    } catch (falha) { setErro(getApiErrorMessage(falha)); setSalvando(false); }
  }
  return (
    <Modal title={`Reajustar: ${serie.descricao}`} onClose={onClose}>
      <form onSubmit={salvar} className="space-y-4">
        <p className="text-sm text-slate-600">Hoje: {moeda(serie.valor)}. O novo valor vale para as contas pendentes de hoje em diante e para as próximas. O que já venceu ou foi pago não muda.</p>
        <Input label="Novo valor (R$)" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus />
        {erro && <p role="alert">{erro}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Voltar</Button>
          <Button type="submit" disabled={salvando || !(numeroBR(valor) > 0)}>Reajustar</Button>
        </div>
      </form>
    </Modal>
  );
}

export function PainelSeries({ onMudou }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");
  const [reajustando, setReajustando] = useState(null);
  const carregar = () => fetchSeries().then(setLista).catch((e) => setErro(getApiErrorMessage(e)));
  useEffect(() => { carregar(); }, []);

  async function encerrar(s) {
    const ok = await confirm({
      title: s.modo === "mensal" ? "Encerrar recorrência" : "Encerrar parcelamento",
      message: `As contas pendentes de hoje em diante (${s.descricao}) são removidas e nenhuma nova é criada. O que venceu ou foi pago continua.`,
      confirmText: "Encerrar", variant: "danger",
    });
    if (!ok) return;
    try {
      const r = await encerrarSerie(s.id, true);
      toast.success(`Encerrada. ${contas(r.contas_removidas)} removida(s).`);
      await carregar();
      onMudou();
    } catch (e) { toast.error(getApiErrorMessage(e)); }
  }

  return (
    <Card className="gym-panel">
      <div className="gym-panel__head">
        <div><h2 className="ui-section-title">Recorrências e parcelamentos</h2><p>Contas mensais ficam prontas até o fim do mês seguinte.</p></div>
      </div>
      {erro && <p role="alert">{erro}</p>}
      {lista && (lista.length === 0 ? <EmptyState title="Nenhuma recorrência ou parcelamento." description="Crie em Contas, no botão Nova Conta Financeira." /> : (
        <Table aria-label="Recorrências e parcelamentos">
          <thead><tr><th>Descrição</th><th>Tipo</th><th>Fornecedor</th><th>Valor</th><th>Próximo vencimento</th><th>Pagas</th><th>Situação</th><th>Ações</th></tr></thead>
          <tbody>{lista.map((s) => (
            <tr key={s.id} data-serie-id={s.id}>
              <td className="font-semibold">{s.descricao}</td>
              <td>{s.modo === "mensal" ? `Todo mês, dia ${s.dia_vencimento}` : `${s.parcelas} parcelas`}</td>
              <td>{s.fornecedor_nome || "—"}</td>
              <td>{moeda(s.valor)}{s.modo === "parcelada" ? " no total" : ""}</td>
              <td>{dataBR(s.proximo_vencimento)}</td>
              <td>{s.modo === "mensal" ? s.pagas : `${s.pagas} de ${s.parcelas}`}</td>
              <td><Badge tone={s.status === "ativa" ? "green" : "gray"}>{s.status === "ativa" ? "Ativa" : "Encerrada"}</Badge></td>
              <td>{s.status === "ativa" && <div className="flex gap-2">
                {s.modo === "mensal" && <Button size="sm" variant="secondary" onClick={() => setReajustando(s)}>Reajustar</Button>}
                <Button size="sm" variant="ghost" onClick={() => encerrar(s)}>Encerrar</Button>
              </div>}</td>
            </tr>
          ))}</tbody>
        </Table>
      ))}
      {reajustando && <ReajusteModal serie={reajustando} onClose={() => setReajustando(null)} onFeito={() => { setReajustando(null); carregar(); onMudou(); }} />}
    </Card>
  );
}

export function AnexosModal({ conta, onClose, onMudou }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const campo = useRef(null);
  const carregar = () => fetchAnexos(conta.id).then(setLista).catch((e) => setErro(getApiErrorMessage(e)));
  useEffect(() => { carregar(); }, [conta.id]);

  async function enviar(e) {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    setErro("");
    setEnviando(true);
    try {
      await enviarAnexo(conta.id, arquivo);
      await carregar();
      onMudou();
    } catch (falha) {
      setErro(getApiErrorMessage(falha));
    } finally {
      setEnviando(false);
      if (campo.current) campo.current.value = "";
    }
  }

  async function abrir(anexo) {
    try {
      const url = URL.createObjectURL(await baixarAnexo(conta.id, anexo.id));
      const link = Object.assign(document.createElement("a"), { href: url, download: anexo.nome });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
  }

  async function remover(anexo) {
    if (!(await confirm({ title: "Remover comprovante", message: `${anexo.nome} sai desta conta. A remoção fica no histórico.`, confirmText: "Remover", variant: "danger" }))) return;
    try {
      await removerAnexo(conta.id, anexo.id);
      await carregar();
      onMudou();
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
  }

  return (
    <Modal title={`Comprovantes: ${conta.descricao}`} onClose={onClose}>
      <div className="space-y-4">
        {lista?.length === 0 && <EmptyState title="Nenhum comprovante." />}
        {lista?.length > 0 && <ul className="space-y-2" aria-label="Comprovantes">
          {lista.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0"><Paperclip size={14} className="inline mr-1" /> {a.nome}<br /><small>{a.enviado_por_nome || "—"} · {dataBR(a.enviado_em)} · {Math.max(1, Math.round(a.tamanho / 1024))} KB</small></span>
              <span className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => abrir(a)}>Baixar</Button>
                <Button size="sm" variant="ghost" onClick={() => remover(a)}>Remover</Button>
              </span>
            </li>
          ))}
        </ul>}
        <label className="ui-field">
          <span className="ui-field__label">Anexar comprovante (PDF ou imagem, até 5 MB)</span>
          <input ref={campo} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={enviar} disabled={enviando} />
        </label>
        {enviando && <p role="status">Enviando…</p>}
        {erro && <p role="alert">{erro}</p>}
      </div>
    </Modal>
  );
}

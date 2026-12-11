import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Input from "../../components/ui/Input";
import PageHeader from "../../components/ui/PageHeader";
import Select from "../../components/ui/Select";
import useAuth from "../../hooks/useAuth";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import {
  CamposContagem, ListaMovimentos, MEIOS_CAIXA, ResultadoCaixa, contagemParaApi, contagemVazia, formatarHorario, formatarMoeda, paraNumero,
} from "../../components/caixa/CaixaComum";
import { abrirCaixa, encerrarCaixa, fetchCaixaAtual, fetchCaixas, registrarMovimentoCaixa } from "../../services/caixaService";
import { DetalheCaixa } from "../financeiro/CaixasPage";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";
import { fetchPoliticas } from "../../services/Api";

// Caixa do turno de quem esta logado (L04, sublote E). O esperado so aparece
// depois do encerramento: a contagem e cega.
// Caixas abertos de outras pessoas, para gestor, admin ou dono encerrarem o
// caixa esquecido (o gestor nao acessa a area Financeiro).
function CaixasAbertosDeOutros() {
  const { user, currentUnit } = useAuth();
  const pode = userHasUiPermission(user, UI_PERMISSIONS.CAIXA_ENCERRAR_OUTROS);
  const [lista, setLista] = useState([]);
  const [aberto, setAberto] = useState(null);
  async function carregar() {
    try {
      const todos = await fetchCaixas({ status: "aberto" });
      setLista(todos.filter((c) => String(c.operador_id) !== String(user?.id)));
    } catch {
      setLista([]);
    }
  }
  useEffect(() => { if (pode) carregar(); }, [pode, currentUnit?.id]);
  if (!pode) return null;
  return (
    <>
      {lista.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-semibold">Caixas abertos de outras pessoas</h3>
          <ul className="space-y-2" aria-label="Caixas abertos de outras pessoas">
            {lista.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-caixa-id={c.id}>
                <span>{c.operador_nome || c.operador_id} · aberto em {formatarHorario(c.aberto_em)}</span>
                <Button size="sm" variant="secondary" onClick={() => setAberto(c.id)}>Ver e encerrar</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {/* A janela continua aberta depois de encerrar, mesmo que a lista fique vazia. */}
      {aberto && <DetalheCaixa id={aberto} onClose={() => { setAberto(null); carregar(); }} onChanged={carregar} />}
    </>
  );
}

export default function CaixaPage() {
  const { currentUnit } = useAuth();
  const [estado, setEstado] = useState(null);
  const [erro, setErro] = useState("");
  const [troco, setTroco] = useState("");
  const [movimento, setMovimento] = useState({ tipo: "sangria", valor: "", motivo: "" });
  const [contagem, setContagem] = useState(contagemVazia());
  const [observacao, setObservacao] = useState("");
  const [encerrado, setEncerrado] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function carregar() {
    try {
      setEstado(await fetchCaixaAtual());
    } catch (error) {
      setErro(getApiErrorMessage(error));
    }
  }
  useEffect(() => { carregar(); }, [currentUnit?.id]);
  // Politica da unidade: troco inicial sugerido ao abrir o caixa.
  useEffect(() => {
    let ativo = true;
    fetchPoliticas()
      .then((lista) => {
        const sugerido = Number(lista.find((p) => p.chave === "caixa.troco_inicial_padrao")?.valor || 0);
        if (ativo && sugerido > 0) setTroco((atual) => atual || String(sugerido.toFixed(2)).replace(".", ","));
      })
      .catch(() => {});
    return () => { ativo = false; };
  }, [currentUnit?.id]);

  async function agir(acao, sucesso) {
    if (enviando) return null;
    setEnviando(true);
    setErro("");
    try {
      const r = await acao();
      if (sucesso) toast.success(sucesso);
      await carregar();
      return r;
    } catch (error) {
      setErro(getApiErrorMessage(error));
      return null;
    } finally {
      setEnviando(false);
    }
  }

  const caixa = estado?.caixa;

  function enviarAbertura(event) {
    event.preventDefault();
    const valor = paraNumero(troco || "0");
    if (Number.isNaN(valor) || valor < 0) return setErro("Troco inicial inválido.");
    setEncerrado(null);
    return agir(() => abrirCaixa(valor), "Caixa aberto.");
  }

  function enviarMovimento(event) {
    event.preventDefault();
    const valor = paraNumero(movimento.valor);
    if (!valor || Number.isNaN(valor) || valor <= 0) return setErro("Informe o valor.");
    if (movimento.motivo.trim().length < 3) return setErro("Informe o motivo.");
    return agir(() => registrarMovimentoCaixa(caixa.id, { tipo: movimento.tipo, valor, motivo: movimento.motivo.trim() }),
      movimento.tipo === "sangria" ? "Sangria registrada." : "Reforço registrado.")
      .then((r) => { if (r) setMovimento({ tipo: movimento.tipo, valor: "", motivo: "" }); });
  }

  async function enviarEncerramento(event) {
    event.preventDefault();
    const { contagem: dados, erro: falha } = contagemParaApi(contagem);
    if (falha) return setErro(falha);
    const r = await agir(() => encerrarCaixa(caixa.id, { contagem: dados, observacao: observacao.trim() || undefined }), "Caixa encerrado.");
    if (r) {
      setEncerrado(r);
      setContagem(contagemVazia());
      setObservacao("");
    }
    return r;
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Caixa" subtitle={`${currentUnit?.nome || "Unidade"} · seu caixa do turno`} />
      {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}

      {encerrado && (
        <Card className="p-5 space-y-3" data-testid="caixa-encerrado">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="ui-section-title">Caixa encerrado</h2>
            <Badge tone={encerrado.tem_diferenca ? "red" : "green"}>
              {encerrado.tem_diferenca ? `Diferença de ${formatarMoeda(encerrado.diferenca_total)}` : "Sem diferença"}
            </Badge>
          </div>
          <ResultadoCaixa resultado={encerrado.resultado} />
          {encerrado.tem_diferenca && <p className="text-sm text-amber-800">A diferença vai para a conferência do Financeiro.</p>}
        </Card>
      )}

      {!estado ? <p role="status">Carregando…</p> : !caixa ? (
        <Card className="p-5 space-y-3">
          <p className="text-sm" data-testid="caixa-fechado">
            Você não tem caixa aberto nesta unidade.
            {estado.obrigatorio ? " Para registrar vendas e pagamentos, abra o caixa." : " Esta unidade não exige caixa para receber."}
          </p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={enviarAbertura} aria-label="Abrir caixa">
            <Input label="Troco inicial (R$)" inputMode="decimal" placeholder="0,00" value={troco} onChange={(e) => setTroco(e.target.value)} />
            <Button type="submit" disabled={enviando}>Abrir caixa</Button>
          </form>
        </Card>
      ) : (
        <>
          <Card className="p-5 space-y-3" data-testid="caixa-aberto">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="ui-section-title">Caixa aberto</h2>
              <Badge tone="green">Aberto</Badge>
            </div>
            <p className="text-sm">Aberto em {formatarHorario(caixa.aberto_em)} com troco de {formatarMoeda(caixa.troco_inicial)}.</p>
            <p className="text-sm text-gray-600">
              Lançamentos no caixa: {MEIOS_CAIXA.map((m) => `${m.label} ${caixa.lancamentos?.[m.value] || 0}`).join(" · ")}
            </p>
            <ListaMovimentos movimentos={caixa.movimentos} />
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Sangria ou reforço</h3>
            <form className="grid gap-3 sm:grid-cols-4 items-end" onSubmit={enviarMovimento} aria-label="Sangria ou reforço">
              <Select label="Tipo" value={movimento.tipo} onChange={(e) => setMovimento({ ...movimento, tipo: e.target.value })}>
                <option value="sangria">Sangria (retirada)</option>
                <option value="reforco">Reforço (entrada de troco)</option>
              </Select>
              <Input label="Valor (R$)" inputMode="decimal" value={movimento.valor} onChange={(e) => setMovimento({ ...movimento, valor: e.target.value })} />
              <Input label="Motivo" value={movimento.motivo} maxLength={300} onChange={(e) => setMovimento({ ...movimento, motivo: e.target.value })} />
              <Button type="submit" variant="secondary" disabled={enviando}>Registrar</Button>
            </form>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Encerrar caixa</h3>
            <p className="text-sm text-gray-600">
              Conte o dinheiro da gaveta e informe os totais da maquininha e do extrato. O sistema compara com o registrado depois do encerramento.
            </p>
            <form noValidate className="space-y-3" onSubmit={enviarEncerramento} aria-label="Encerrar caixa">
              <CamposContagem contagem={contagem} onChange={setContagem} />
              <Input label="Observação (opcional)" value={observacao} maxLength={500} onChange={(e) => setObservacao(e.target.value)} />
              <div className="flex justify-end"><Button type="submit" variant="danger" disabled={enviando}>Encerrar caixa</Button></div>
            </form>
          </Card>
        </>
      )}

      <CaixasAbertosDeOutros />
    </div>
  );
}

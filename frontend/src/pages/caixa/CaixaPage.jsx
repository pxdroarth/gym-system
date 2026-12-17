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
  ArrowDownCircle, ArrowUpCircle, Banknote, Clock, CreditCard, Landmark, Lock, QrCode, Unlock, Wallet,
} from "lucide-react";
import {
  CamposContagem, MEIOS_CAIXA, ResultadoCaixa, contagemParaApi, contagemVazia, formatarHorario, formatarMoeda, paraNumero,
} from "../../components/caixa/CaixaComum";
import { abrirCaixa, encerrarCaixa, fetchCaixaAtual, fetchCaixas, registrarMovimentoCaixa } from "../../services/caixaService";
import { DetalheCaixa } from "../financeiro/CaixasPage";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";
import { fetchPoliticas } from "../../services/Api";

const ICONE_MEIO = { dinheiro: Banknote, pix: QrCode, cartao_credito: CreditCard, cartao_debito: CreditCard, transferencia: Landmark };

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

  const totalMov = (tipo) => (caixa?.movimentos || []).filter((m) => m.tipo === tipo).reduce((t, m) => t + Number(m.valor || 0), 0);
  const totalLancamentos = MEIOS_CAIXA.reduce((t, m) => t + Number(caixa?.lancamentos?.[m.value] || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Caixa" subtitle={`${currentUnit?.nome || "Unidade"} · seu caixa do turno`} />
      {erro && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}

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
        <Card className="caixa-fechado p-8">
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
            <span className="caixa-fechado__icone"><Lock size={28} aria-hidden="true" /></span>
            <div>
              <h2 className="ui-section-title">Caixa fechado</h2>
              <p className="mt-1 text-sm text-slate-600" data-testid="caixa-fechado">
                Você não tem caixa aberto nesta unidade.
                {estado.obrigatorio ? " Para registrar vendas e pagamentos, abra o caixa." : " Esta unidade não exige caixa para receber."}
              </p>
            </div>
            <form className="flex w-full flex-wrap items-end justify-center gap-3" onSubmit={enviarAbertura} aria-label="Abrir caixa">
              <div className="min-w-[12rem] flex-1">
                <Input label="Troco inicial (R$)" inputMode="decimal" placeholder="0,00" value={troco} onChange={(e) => setTroco(e.target.value)} />
              </div>
              <Button type="submit" disabled={enviando}><Unlock size={16} aria-hidden="true" /> Abrir caixa</Button>
            </form>
          </div>
        </Card>
      ) : (
        <>
          <Card className="caixa-status p-5" data-testid="caixa-aberto">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="caixa-status__icone"><Wallet size={22} aria-hidden="true" /></span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="ui-section-title">Caixa aberto</h2>
                    <Badge tone="green">Aberto</Badge>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
                    <Clock size={14} aria-hidden="true" /> Aberto em {formatarHorario(caixa.aberto_em)}
                  </p>
                </div>
              </div>
              <div className="caixa-status__troco">
                <span>Troco inicial</span>
                <strong>{formatarMoeda(caixa.troco_inicial)}</strong>
              </div>
            </div>

            <div className="caixa-kpis mt-5">
              {MEIOS_CAIXA.map((m) => {
                const Icone = ICONE_MEIO[m.value] || Wallet;
                return (
                  <div key={m.value} className="caixa-kpi" data-meio={m.value}>
                    <Icone size={18} aria-hidden="true" />
                    <span className="caixa-kpi__rotulo">{m.label}{" "}<strong>{caixa.lancamentos?.[m.value] || 0}</strong></span>
                    <span className="caixa-kpi__ajuda">lançamentos</span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {totalLancamentos} lançamentos no turno. A contagem é cega: o sistema só compara os valores depois do encerramento.
            </p>
          </Card>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="p-5 space-y-4 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Movimentações do turno</h3>
                <div className="flex gap-2 text-xs">
                  <span className="caixa-chip caixa-chip--saida"><ArrowUpCircle size={13} aria-hidden="true" /> Sangrias {formatarMoeda(totalMov("sangria"))}</span>
                  <span className="caixa-chip caixa-chip--entrada"><ArrowDownCircle size={13} aria-hidden="true" /> Reforços {formatarMoeda(totalMov("reforco"))}</span>
                </div>
              </div>
              {caixa.movimentos?.length ? (
                <ul className="caixa-mov" aria-label="Movimentos do caixa">
                  {caixa.movimentos.map((m) => (
                    <li key={m.id} className={m.tipo === "sangria" ? "is-saida" : "is-entrada"}>
                      <span className="caixa-mov__icone">
                        {m.tipo === "sangria" ? <ArrowUpCircle size={16} aria-hidden="true" /> : <ArrowDownCircle size={16} aria-hidden="true" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">{m.tipo === "sangria" ? "Sangria" : "Reforço"}</div>
                        <div className="truncate text-xs text-slate-500">{formatarHorario(m.registrado_em)} · {m.motivo}</div>
                      </div>
                      <strong>{m.tipo === "sangria" ? "−" : "+"}{formatarMoeda(m.valor)}</strong>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-500">Nenhuma sangria ou reforço neste turno.</p>}
            </Card>

            <Card className="p-5 space-y-4 lg:col-span-2">
              <h3 className="font-semibold">Sangria ou reforço</h3>
              <form className="space-y-3" onSubmit={enviarMovimento} aria-label="Sangria ou reforço">
                <div className="caixa-segmento" role="radiogroup" aria-label="Tipo">
                  {[["sangria", "Sangria", "retirada"], ["reforco", "Reforço", "entrada de troco"]].map(([valor, rotulo, ajuda]) => (
                    <button key={valor} type="button" role="radio" aria-checked={movimento.tipo === valor}
                      className={movimento.tipo === valor ? "is-ativo" : ""} onClick={() => setMovimento({ ...movimento, tipo: valor })}>
                      <strong>{rotulo}</strong><small>{ajuda}</small>
                    </button>
                  ))}
                </div>
                <Input label="Valor (R$)" inputMode="decimal" placeholder="0,00" value={movimento.valor} onChange={(e) => setMovimento({ ...movimento, valor: e.target.value })} />
                <Input label="Motivo" value={movimento.motivo} maxLength={300} onChange={(e) => setMovimento({ ...movimento, motivo: e.target.value })} />
                <Button type="submit" variant="secondary" className="w-full" disabled={enviando}>Registrar</Button>
              </form>
            </Card>
          </div>

          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold">Encerrar caixa</h3>
                <p className="text-sm text-slate-600">
                  Conte o dinheiro da gaveta e informe os totais da maquininha e do extrato. O sistema compara com o registrado depois do encerramento.
                </p>
              </div>
            </div>
            <form noValidate className="space-y-4" onSubmit={enviarEncerramento} aria-label="Encerrar caixa">
              <CamposContagem contagem={contagem} onChange={setContagem} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" />
              <Input label="Observação (opcional)" value={observacao} maxLength={500} onChange={(e) => setObservacao(e.target.value)} />
              <div className="flex justify-end"><Button type="submit" variant="danger" disabled={enviando}><Lock size={16} aria-hidden="true" /> Encerrar caixa</Button></div>
            </form>
          </Card>
        </>
      )}

      <CaixasAbertosDeOutros />
    </div>
  );
}

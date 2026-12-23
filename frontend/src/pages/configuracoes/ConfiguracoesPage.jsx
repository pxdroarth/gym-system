import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import PageHeader from "../../components/ui/PageHeader";
import { TabButton, Tabs } from "../../components/ui/Tabs";
import CampoPolitica, { Interruptor } from "../../components/politicas/CampoPolitica";
import useAuth from "../../hooks/useAuth";
import { api, fetchPoliticas } from "../../services/Api";
import { fetchPoliticaCaixa, salvarPoliticaCaixa } from "../../services/caixaService";
import { fetchPoliticaEstornoBaixa, salvarPoliticaEstornoBaixa } from "../../services/contasFinanceiras";
import {
  fetchConfigEncargos,
  fetchPoliticaEstornoPagamento,
  salvarConfigEncargos,
  salvarPoliticaEstornoPagamento,
} from "../../services/pagamentoService";
import { fetchPoliticaEstornoVenda, salvarPoliticaEstornoVenda } from "../../services/vendaProdutoService";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { UI_PERMISSIONS, podeConfigurarUnidade, userHasUiPermission } from "../../utils/permissions";
import UnidadesRede from "./UnidadesRede";

// Configuracoes da unidade (08/12/2026): regras que hoje ficam espalhadas pelas
// telas, reunidas em abas. Cada regra usa a rota e a permissao que ja tem; so o
// dono altera, e quem nao pode alterar ve o valor atual em modo leitura.

const ABAS = [
  { id: "cobranca", rotulo: "Cobrança" },
  { id: "acesso", rotulo: "Acesso" },
  { id: "caixa", rotulo: "Caixa" },
  { id: "estornos", rotulo: "Descontos e estornos" },
  { id: "cadastro", rotulo: "Cadastro" },
  { id: "unidades", rotulo: "Unidades", permission: UI_PERMISSIONS.UNIDADES_CRIAR },
];

// Grupo do catalogo de politicas (backend/services/PoliticaService.js) em cada aba.
const GRUPOS_POR_ABA = { cobranca: ["cobranca", "contrato"], acesso: ["acesso"], caixa: ["caixa"], estornos: ["financeiro"], cadastro: ["cadastro"] };

// Carrega uma regra; 403 vira "sem acesso" em vez de erro.
function useRegra(carregar) {
  const [estado, setEstado] = useState({ carregando: true, valor: null, semAcesso: false });
  useEffect(() => {
    let ativa = true;
    carregar()
      .then((valor) => { if (ativa) setEstado({ carregando: false, valor, semAcesso: false }); })
      .catch((error) => {
        if (!ativa) return;
        if (error?.response?.status === 403) setEstado({ carregando: false, valor: null, semAcesso: true });
        else {
          setEstado({ carregando: false, valor: null, semAcesso: false });
          toast.error(getApiErrorMessage(error));
        }
      });
    return () => { ativa = false; };
  }, []);
  return [estado, (valor) => setEstado((e) => ({ ...e, valor }))];
}

function Secao({ titulo, descricao, children, estado }) {
  return (
    <Card className="mb-4" style={{ padding: 20 }}>
      <h2 className="text-base font-semibold" style={{ marginBottom: 4 }}>{titulo}</h2>
      {descricao && <p className="mb-3 text-sm text-gray-600">{descricao}</p>}
      {estado?.carregando ? <p className="text-sm text-gray-500">Carregando…</p>
        : estado?.semAcesso ? <p className="text-sm text-gray-500">Seu perfil não tem acesso a esta configuração.</p>
          : children}
    </Card>
  );
}

function PoliticaRetorno({ podeAlterar }) {
  const [estado, setValor] = useRegra(() => api.get("/units/politica-retorno").then(({ data }) => data.politica));
  const [salvando, setSalvando] = useState(false);
  async function salvar(politica) {
    setSalvando(true);
    try {
      await api.patch("/units/politica-retorno", { politica });
      setValor(politica);
      toast.success("Política de retorno salva.");
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Secao titulo="Cobrança no retorno" estado={estado}
      descricao="Como cobrar o aluno que volta depois de um tempo sem pagar.">
      <select className="ui-input" style={{ maxWidth: 340 }} value={estado.valor || ""} disabled={!podeAlterar || salvando}
        onChange={(e) => salvar(e.target.value)} data-testid="config-politica-retorno">
        <option value="proporcional">Proporcional aos dias restantes</option>
        <option value="integral">Ciclo integral</option>
      </select>
    </Secao>
  );
}

function EncargosAtraso({ podeAlterar }) {
  const [estado, setValor] = useRegra(fetchConfigEncargos);
  const [form, setForm] = useState(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (estado.valor) setForm(estado.valor); }, [estado.valor]);
  const limites = estado.valor?.limites || { multa_percentual: 2, juros_mensal_percentual: 1 };

  async function salvar(event) {
    event.preventDefault();
    setSalvando(true);
    try {
      const salvo = await salvarConfigEncargos({
        multa_ativa: form.multa_ativa,
        multa_percentual: Number(form.multa_percentual),
        juros_ativo: form.juros_ativo,
        juros_mensal_percentual: Number(form.juros_mensal_percentual),
      });
      setValor(salvo);
      toast.success("Multa e juros salvos para a unidade.");
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Secao titulo="Multa e juros por atraso" estado={estado}
      descricao="Cobrados no pagamento de mensalidade depois do vencimento, sobre o valor de cada pagamento. A recepção pode dispensar num pagamento, com motivo.">
      {form && (
        <form onSubmit={salvar} className="grid gap-3" data-testid="config-encargos">
          <div className="flex flex-wrap items-center gap-3">
            <Interruptor id="multa-ativa" ligado={form.multa_ativa} disabled={!podeAlterar || salvando}
              onChange={(v) => setForm({ ...form, multa_ativa: v })} rotulo="Cobrar multa" />
            <label className="flex items-center gap-2 text-sm">
              <input className="ui-input" style={{ width: 90 }} type="number" min="0" max={limites.multa_percentual} step="0.01"
                value={form.multa_percentual} disabled={!podeAlterar || salvando || !form.multa_ativa}
                onChange={(e) => setForm({ ...form, multa_percentual: e.target.value })} aria-label="Percentual da multa" />
              % (até {limites.multa_percentual}%)
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Interruptor id="juros-ativo" ligado={form.juros_ativo} disabled={!podeAlterar || salvando}
              onChange={(v) => setForm({ ...form, juros_ativo: v })} rotulo="Cobrar juros" />
            <label className="flex items-center gap-2 text-sm">
              <input className="ui-input" style={{ width: 90 }} type="number" min="0" max={limites.juros_mensal_percentual} step="0.01"
                value={form.juros_mensal_percentual} disabled={!podeAlterar || salvando || !form.juros_ativo}
                onChange={(e) => setForm({ ...form, juros_mensal_percentual: e.target.value })} aria-label="Percentual dos juros ao mês" />
              % ao mês, proporcional aos dias (até {limites.juros_mensal_percentual}%)
            </label>
          </div>
          {podeAlterar && <div><Button type="submit" disabled={salvando}>Salvar multa e juros</Button></div>}
        </form>
      )}
    </Secao>
  );
}

function RegraLigaDesliga({ titulo, descricao, carregar, salvar, campo, rotulo, podeAlterar, testId }) {
  const [estado, setValor] = useRegra(carregar);
  const [salvando, setSalvando] = useState(false);
  async function alternar(ligado) {
    setSalvando(true);
    try {
      setValor(await salvar(ligado));
      toast.success("Configuração salva.");
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Secao titulo={titulo} descricao={descricao} estado={estado}>
      <Interruptor id={testId} ligado={estado.valor?.[campo]} disabled={!podeAlterar || salvando} onChange={alternar} rotulo={rotulo} />
    </Secao>
  );
}

function PoliticasDoGrupo({ politicas, grupos, podeAlterar, onSalva }) {
  const lista = politicas.filter((p) => grupos.includes(p.grupo));
  if (!lista.length) return null;
  return (
    <Card className="mb-4" style={{ padding: 20 }}>
      <h2 className="text-base font-semibold" style={{ marginBottom: 8 }}>Políticas da unidade</h2>
      {lista.map((p) => <CampoPolitica key={p.chave} politica={p} podeAlterar={podeAlterar} onSalva={onSalva} />)}
    </Card>
  );
}

export default function ConfiguracoesPage() {
  const { user, currentUnit } = useAuth();
  const [aba, setAba] = useState("cobranca");
  const podeAlterar = podeConfigurarUnidade(user);
  const [politicas, setPoliticas] = useState([]);
  useEffect(() => {
    fetchPoliticas().then(setPoliticas).catch((error) => toast.error(getApiErrorMessage(error)));
  }, []);
  const atualizarPolitica = (nova) => setPoliticas((lista) => lista.map((p) => (p.chave === nova.chave ? nova : p)));
  const politicasDaAba = (aba) => (GRUPOS_POR_ABA[aba]
    ? <PoliticasDoGrupo politicas={politicas} grupos={GRUPOS_POR_ABA[aba]} podeAlterar={podeAlterar} onSalva={atualizarPolitica} />
    : null);

  return (
    <div>
      <PageHeader
        title="Configurações"
        subtitle={`${currentUnit?.nome || "Unidade atual"} · ${podeAlterar ? "alterações valem para esta unidade" : "somente o dono e o admin da plataforma alteram; você vê os valores atuais"}`}
      />
      <Tabs role="tablist" aria-label="Configurações" className="mb-4">
        {ABAS.filter((a) => !a.permission || userHasUiPermission(user, a.permission)).map((a) => (
          <TabButton key={a.id} role="tab" aria-selected={aba === a.id} active={aba === a.id} onClick={() => setAba(a.id)}
            data-testid={`aba-config-${a.id}`}>
            {a.rotulo}
          </TabButton>
        ))}
      </Tabs>

      {aba === "cobranca" && politicasDaAba("cobranca")}
      {aba === "cobranca" && (
        <>
          <EncargosAtraso podeAlterar={podeAlterar} />
          <PoliticaRetorno podeAlterar={podeAlterar} />
        </>
      )}
      {aba === "acesso" && politicasDaAba("acesso")}
      {aba === "cadastro" && politicasDaAba("cadastro")}
      {aba === "unidades" && <UnidadesRede />}
      {aba === "caixa" && politicasDaAba("caixa")}
      {aba === "caixa" && (
        <RegraLigaDesliga
          titulo="Caixa obrigatório"
          descricao="Com a regra ligada, recepção e vendas só recebem com o caixa do turno aberto."
          carregar={fetchPoliticaCaixa} salvar={salvarPoliticaCaixa} campo="caixa_obrigatorio"
          rotulo="Exigir caixa aberto para receber" podeAlterar={podeAlterar} testId="config-caixa-obrigatorio" />
      )}
      {aba === "estornos" && politicasDaAba("estornos")}
      {aba === "estornos" && (
        <>
          <RegraLigaDesliga
            titulo="Estorno de venda"
            descricao="Exigir que quem solicita, quem autoriza e quem executa sejam pessoas diferentes."
            carregar={fetchPoliticaEstornoVenda} salvar={salvarPoliticaEstornoVenda} campo="contas_distintas"
            rotulo="Exigir três pessoas distintas" podeAlterar={podeAlterar} testId="config-estorno-venda" />
          <RegraLigaDesliga
            titulo="Estorno de pagamento de mensalidade"
            descricao="Exigir que quem solicita, quem autoriza e quem executa sejam pessoas diferentes."
            carregar={fetchPoliticaEstornoPagamento} salvar={salvarPoliticaEstornoPagamento} campo="contas_distintas"
            rotulo="Exigir três pessoas distintas" podeAlterar={podeAlterar} testId="config-estorno-pagamento" />
          <RegraLigaDesliga
            titulo="Estorno de baixa de conta"
            descricao="Exigir que quem solicita, quem autoriza e quem executa sejam pessoas diferentes."
            carregar={fetchPoliticaEstornoBaixa} salvar={salvarPoliticaEstornoBaixa} campo="contas_distintas"
            rotulo="Exigir três pessoas distintas" podeAlterar={podeAlterar} testId="config-estorno-baixa" />
        </>
      )}
    </div>
  );
}

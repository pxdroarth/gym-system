import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { confirm } from "../../components/confirm";
import { AnexosModal, PainelFornecedores, PainelSeries, ResumoPagar } from "../../components/financeiro/ContasPagar";
import {
  deletarContaFinanceira,
  getContasFinanceiras,
} from "../../services/contasFinanceiras";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Input from "../../components/ui/Input";
import Pagination from "../../components/ui/Pagination";
import Select from "../../components/ui/Select";
import Table from "../../components/ui/Table";
import { TabButton, Tabs } from "../../components/ui/Tabs";
import useValorAtrasado from "../../hooks/useValorAtrasado";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import { dataBR, moeda as formatarMoeda } from "../../utils/formato";
import ContaFinanceiraModal from "./modals/ContaFinanceiraModal";
import { BaixaContaModal, EstornoBaixaModal, MEIOS_BAIXA, TextoBaixa, usePermissoesEstornoBaixa } from "../../components/financeiro/EstornoBaixaConta";
import { BotaoCorrigirMeio } from "../../components/financeiro/CorrigirMeio";

const perPage = 15;
const ABAS = [["", "Contas"], ["recorrentes", "Recorrências"], ["fornecedores", "Fornecedores"]];
const FILTROS_VAZIOS = { tipo: "todos", status: "todos", data_inicial: "", data_final: "", descricao: "", vencimento: "", fornecedor_id: "" };
const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

function Vencimento({ conta }) {
  const dia = String(conta.vencimento || conta.data_lancamento || "").slice(0, 10);
  const atraso = conta.status === "pendente" ? Math.round((Date.parse(hojeISO()) - Date.parse(dia)) / 86400000) : 0;
  return <>{dataBR(dia)}{atraso > 0 && <><br /><Badge tone="red">{atraso} {atraso === 1 ? "dia" : "dias"} de atraso</Badge></>}</>;
}

function statusBadge(status) {
  if (status === "pago") return <Badge tone="green">Pago</Badge>;
  if (status === "pendente") return <Badge tone="amber">Pendente</Badge>;
  return <Badge tone="gray">{status || "-"}</Badge>;
}

function tipoBadge(tipo) {
  return tipo === "receita"
    ? <Badge tone="green">Receita</Badge>
    : <Badge tone="red">Despesa</Badge>;
}

export default function ContasFinanceirasPage() {
  const [contas, setContas] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [modalAberto, setModalAberto] = useState(false);
  const [contaEditando, setContaEditando] = useState(null);
  const [erro, setErro] = useState(null);

  const [filtros, setFiltros] = useState(FILTROS_VAZIOS);
  const [versao, setVersao] = useState(0);
  const [params, setParams] = useSearchParams();
  const aba = params.get("ver") || "";
  const descricao = useValorAtrasado(filtros.descricao);

  useEffect(() => {
    let vivo = true;
    getContasFinanceiras({ ...filtros, descricao, ...(filtros.vencimento || filtros.status === "pendente" ? { ordem: "vencimento" } : {}), page, perPage })
      .then((dados) => { if (vivo) { setContas(dados.data || []); setTotal(dados.total || 0); setErro(null); } })
      .catch((error) => { if (vivo) setErro(getApiErrorMessage(error)); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descricao, filtros.tipo, filtros.status, filtros.data_inicial, filtros.data_final, filtros.vencimento, filtros.fornecedor_id, page, versao]);

  const recarregar = () => setVersao((v) => v + 1);
  const filtrar = (novo) => { setFiltros((f) => ({ ...f, ...novo })); setPage(1); };
  const handleFiltro = (event) => filtrar({ [event.target.name]: event.target.value });
  // Os cartoes de vencimento mostram despesas: o filtro acompanha.
  const filtrarVencimento = (vencimento) => filtrar({ ...FILTROS_VAZIOS, vencimento, tipo: vencimento ? "despesa" : "todos" });
  const totalPaginas = Math.max(1, Math.ceil(total / perPage));

  // Baixa com meio opcional e estorno de baixa (L04, sublote C).
  const permEstornoBaixa = usePermissoesEstornoBaixa();
  const [contaBaixa, setContaBaixa] = useState(null);
  const [contaEstorno, setContaEstorno] = useState(null);
  const [contaAnexos, setContaAnexos] = useState(null);

  async function excluirConta(id) {
    if (!(await confirm({ title: "Excluir conta", message: "A conta pendente sai da lista. A exclusão fica no histórico.", confirmText: "Excluir", variant: "danger" }))) return;
    try {
      await deletarContaFinanceira(id);
      recarregar();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  function abrirModal(conta = null) {
    setContaEditando(conta);
    setModalAberto(true);
  }

  return (
    <div className="space-y-6">
      <Tabs aria-label="Contas">
        {ABAS.map(([chave, rotulo]) => <TabButton key={chave} active={aba === chave} onClick={() => setParams(chave ? { ver: chave } : {}, { replace: true })}>{rotulo}</TabButton>)}
      </Tabs>
      {aba === "recorrentes" && <PainelSeries onMudou={recarregar} />}
      {aba === "fornecedores" && <PainelFornecedores onVerContas={(id) => { filtrar({ ...FILTROS_VAZIOS, fornecedor_id: id, status: "pendente" }); setParams({}, { replace: true }); }} />}
      {aba === "" && <>
      <ResumoPagar filtro={filtros.vencimento} onFiltrar={filtrarVencimento} versao={versao} />
      <Card className="finance-filter-card">
        <div className="entity-toolbar">
          <div className="entity-toolbar__intro">
            <span className="entity-toolbar__eyebrow">Lançamentos por unidade</span>
            <div>
              <h2 className="ui-section-title">Contas financeiras</h2>
              <p className="ui-section-subtitle">Lançamentos, status de pagamento e vínculo com plano de contas.</p>
            </div>
          </div>
          <Button onClick={() => abrirModal(null)}>+ Nova Conta Financeira</Button>
        </div>

        <div className="finance-filter-bar">
          <div className="finance-filter-bar__group">
            <Input
              label="Descrição"
              type="text"
              name="descricao"
              placeholder="Buscar descrição"
              value={filtros.descricao}
              onChange={handleFiltro}
            />
            <Select label="Tipo" name="tipo" value={filtros.tipo} onChange={handleFiltro}>
              <option value="todos">Todos Tipos</option>
              <option value="despesa">Despesa</option>
              <option value="receita">Receita</option>
            </Select>
            <Select label="Status" name="status" value={filtros.status} onChange={handleFiltro}>
              <option value="todos">Todos Status</option>
              <option value="pendente">Pendente</option>
              <option value="pago">Pago</option>
            </Select>
          </div>

          <div className="finance-filter-bar__group">
            <Input label="Data inicial" type="date" name="data_inicial" value={filtros.data_inicial} onChange={handleFiltro} />
            <Input label="Data final" type="date" name="data_final" value={filtros.data_final} onChange={handleFiltro} />
            <Button variant="ghost" onClick={() => filtrar(FILTROS_VAZIOS)}>Limpar Filtros</Button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {filtros.fornecedor_id && <p className="text-sm">Só as contas de {contas[0]?.fornecedor_nome || "um fornecedor"}. <Button size="sm" variant="ghost" onClick={() => filtrar({ fornecedor_id: "" })}>Ver todas</Button></p>}
          {erro ? (
            <EmptyState title={erro} />
          ) : contas.length === 0 ? (
            <EmptyState title="Nenhuma conta financeira encontrada." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Descrição</th>
                  <th>Tipo</th>
                  <th>Valor</th>
                  <th>Plano de Contas</th>
                  <th>Status</th>
                  <th>Vencimento</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {contas.map((conta) => (
                  <tr key={conta.id} data-conta-id={conta.id}>
                    <td><strong>{conta.descricao}</strong>{conta.parcelas ? ` (${conta.parcela}/${conta.parcelas})` : ""}
                      {(conta.fornecedor_nome || conta.documento) && <><br /><small>{[conta.fornecedor_nome, conta.documento && `doc. ${conta.documento}`].filter(Boolean).join(" · ")}</small></>}</td>
                    <td>{tipoBadge(conta.tipo)}</td>
                    <td className={`font-semibold${conta.baixa_estorno_id ? " line-through text-gray-500" : ""}`}>{formatarMoeda(conta.valor)}</td>
                    <td>{conta.plano_nome || "-"}</td>
                    <td>{statusBadge(conta.status)}<TextoBaixa conta={conta} /></td>
                    <td><Vencimento conta={conta} /></td>
                    <td>
                      <div className="flex gap-2 flex-wrap">
                        {conta.status === "pago" && !conta.baixa_estorno_id && (
                          <BotaoCorrigirMeio tipo="baixa_conta" registroId={conta.id} titulo={`Corrigir meio da baixa: ${conta.descricao}`}
                            meios={MEIOS_BAIXA} atual={conta.baixa_meio || null} onCorrigido={recarregar} />
                        )}
                        {conta.status === "pago" && permEstornoBaixa.algum && (
                          <Button size="sm" variant="ghost" onClick={() => setContaEstorno(conta)}>
                            Estorno da baixa
                          </Button>
                        )}
                        {conta.status === "pendente" && (
                          <Button size="sm" variant="success" onClick={() => setContaBaixa(conta)}>
                            Confirmar
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => abrirModal(conta)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setContaAnexos(conta)}>
                          Comprovantes{conta.anexos ? ` (${conta.anexos})` : ""}
                        </Button>
                        {conta.status !== "pago" && (
                          <Button size="sm" variant="danger" onClick={() => excluirConta(conta.id)}>
                            Excluir
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}

          <Pagination page={page} totalPages={totalPaginas} onPageChange={setPage} />
          <div className="text-sm text-slate-500">{total} registro(s) encontrado(s)</div>
        </div>
      </Card>
      </>}

      {contaAnexos && <AnexosModal conta={contaAnexos} onClose={() => setContaAnexos(null)} onMudou={recarregar} />}
      {contaBaixa && <BaixaContaModal conta={contaBaixa} onClose={() => setContaBaixa(null)} onBaixada={recarregar} />}
      {contaEstorno && <EstornoBaixaModal conta={contaEstorno} onClose={() => setContaEstorno(null)} onChanged={recarregar} />}

      <ContaFinanceiraModal
        aberto={modalAberto}
        conta={contaEditando}
        onClose={() => {
          setModalAberto(false);
          setContaEditando(null);
        }}
        onSalvo={() => {
          setModalAberto(false);
          setContaEditando(null);
          recarregar();
        }}
      />
    </div>
  );
}

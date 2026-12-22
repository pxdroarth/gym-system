import React, { useEffect, useMemo, useState } from "react";
import { atualizarContaFinanceira, criarContaFinanceira, criarSerie, fetchFornecedores } from "../../../services/contasFinanceiras";
import { getPlanoContas } from "../../../services/planoContasService";
import { FornecedorModal } from "../../../components/financeiro/ContasPagar";
import Button from "../../../components/ui/Button";
import Input from "../../../components/ui/Input";
import Modal from "../../../components/ui/Modal";
import PillButton from "../../../components/ui/PillButton";
import Select from "../../../components/ui/Select";
import getApiErrorMessage from "../../../utils/getApiErrorMessage";
import { dataBR, moeda, numeroBR } from "../../../utils/formato";

const MODOS = [["unica", "Uma vez"], ["parcelada", "Parcelada"], ["mensal", "Todo mês"]];
const vazio = {
  descricao: "", tipo: "despesa", valor: "", data_lancamento: "", data_vencimento: "", status: "pendente",
  plano_contas_id: "", fornecedor_id: "", documento: "", observacao: "", parcelas: "2", fim: "",
};

export default function ContaFinanceiraModal({ aberto, conta, onClose, onSalvo }) {
  const [form, setForm] = useState(vazio);
  const [modo, setModo] = useState("unica");
  const contaPaga = conta?.status === "pago";
  const [planos, setPlanos] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [novoFornecedor, setNovoFornecedor] = useState(false);
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    setErro(null);
    setModo("unica");
    const dia = (v) => (v ? String(v).slice(0, 10) : "");
    setForm({
      ...vazio,
      ...Object.fromEntries(Object.keys(vazio).map((k) => [k, conta?.[k] ?? vazio[k]])),
      data_lancamento: dia(conta?.data_lancamento),
      data_vencimento: dia(conta?.data_vencimento) === dia(conta?.data_lancamento) ? "" : dia(conta?.data_vencimento),
    });
    Promise.all([getPlanoContas(), fetchFornecedores({ ativos: 1 })])
      .then(([p, f]) => {
        setPlanos(p);
        // Fornecedor inativado continua aparecendo na conta que ja o usa.
        setFornecedores(conta?.fornecedor_id && !f.some((x) => x.id === conta.fornecedor_id)
          ? [{ id: conta.fornecedor_id, nome: `${conta.fornecedor_nome} (inativo)` }, ...f] : f);
      })
      .catch((error) => setErro(getApiErrorMessage(error)));
  }, [aberto, conta]);

  const valor = numeroBR(form.valor);
  const mudar = (campo) => (event) => setForm({ ...form, [campo]: event.target.value });
  const resumo = useMemo(() => {
    if (!(valor > 0)) return null;
    if (modo === "mensal") return `${moeda(valor)} por mês${form.data_lancamento ? `, a partir de ${dataBR(form.data_lancamento)}` : ""}`;
    const n = Number(form.parcelas);
    if (modo !== "parcelada" || !(n >= 2)) return null;
    const centavos = Math.round(valor * 100);
    const base = Math.floor(centavos / n);
    const primeira = centavos - base * (n - 1);
    return primeira === base ? `${n} parcelas de ${moeda(base / 100)}` : `1 parcela de ${moeda(primeira / 100)} e ${n - 1} de ${moeda(base / 100)}`;
  }, [modo, valor, form.parcelas, form.data_lancamento]);

  async function salvar() {
    setErro(null);
    if (!form.descricao || !(valor > 0) || !form.data_lancamento || !form.plano_contas_id) {
      setErro("Preencha descrição, valor, data e plano de contas.");
      return;
    }
    setSalvando(true);
    try {
      const comum = {
        descricao: form.descricao, tipo: form.tipo, valor, plano_contas_id: Number(form.plano_contas_id),
        fornecedor_id: form.fornecedor_id ? Number(form.fornecedor_id) : null, documento: form.documento, observacao: form.observacao,
      };
      if (modo !== "unica") {
        await criarSerie({ ...comum, modo, primeiro_vencimento: form.data_lancamento, parcelas: modo === "parcelada" ? Number(form.parcelas) : undefined, fim: form.fim || undefined });
      } else {
        const payload = { ...comum, data_lancamento: form.data_lancamento, data_vencimento: form.data_vencimento || form.data_lancamento, status: form.status };
        if (conta?.id) await atualizarContaFinanceira(conta.id, payload);
        else await criarContaFinanceira(payload);
      }
      if (onSalvo) onSalvo();
      onClose();
    } catch (error) {
      setErro(getApiErrorMessage(error));
    } finally {
      setSalvando(false);
    }
  }

  if (!aberto) return null;

  return (
    <Modal title={conta ? "Editar Conta Financeira" : "Nova Conta Financeira"} onClose={onClose} className="max-w-4xl">
      {contaPaga && <p className="text-sm text-slate-600 mb-3">Conta paga: tipo, valor, data e status só mudam com estorno da baixa aprovado.</p>}
      {!conta && (
        <div className="sales-filter-bar__group mb-4" role="group" aria-label="Repetição">
          {MODOS.map(([chave, rotulo]) => <PillButton key={chave} active={modo === chave} aria-pressed={modo === chave} onClick={() => setModo(chave)}>{rotulo}</PillButton>)}
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Input label="Descrição" value={form.descricao} maxLength={200} onChange={mudar("descricao")} />
        <Select label="Tipo" disabled={contaPaga} value={form.tipo} onChange={mudar("tipo")}>
          <option value="despesa">Despesa</option>
          <option value="receita">Receita</option>
        </Select>
        <Input label={modo === "parcelada" ? "Valor total" : "Valor"} disabled={contaPaga} inputMode="decimal" placeholder="0,00" value={form.valor} onChange={mudar("valor")} />
        <Input label={modo === "unica" ? "Data de Lançamento" : "Primeiro vencimento"} disabled={contaPaga} type="date" value={form.data_lancamento} onChange={mudar("data_lancamento")} />
        {modo === "unica" && <>
          <Input label="Vencimento (se for outro dia)" disabled={contaPaga} type="date" value={form.data_vencimento} onChange={mudar("data_vencimento")} />
          <Select label="Status" disabled={contaPaga} value={form.status} onChange={mudar("status")}>
            <option value="pendente">Pendente</option>
            <option value="pago">Pago</option>
          </Select>
        </>}
        {modo === "parcelada" && <Input label="Número de parcelas" type="number" min={2} max={60} value={form.parcelas} onChange={mudar("parcelas")} />}
        {modo === "mensal" && <Input label="Repetir até (opcional)" type="date" value={form.fim} min={form.data_lancamento || undefined} onChange={mudar("fim")} />}
        <Select label="Plano de Contas" value={form.plano_contas_id} onChange={mudar("plano_contas_id")}>
          <option value="">Selecione o Plano de Contas</option>
          {planos.filter((p) => !p.tipo || p.tipo === form.tipo || String(p.id) === String(form.plano_contas_id)).map((plano) => (
            <option key={plano.id} value={plano.id}>{plano.nome}</option>
          ))}
        </Select>
        <div className="flex items-end gap-2">
          <Select label="Fornecedor (opcional)" value={form.fornecedor_id} onChange={mudar("fornecedor_id")}>
            <option value="">Sem fornecedor</option>
            {fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </Select>
          <Button type="button" variant="secondary" onClick={() => setNovoFornecedor(true)}>Novo</Button>
        </div>
        <Input label="Número do documento (opcional)" value={form.documento} maxLength={60} placeholder="Nota ou boleto" onChange={mudar("documento")} />
        <Input label="Observação (opcional)" value={form.observacao} maxLength={300} onChange={mudar("observacao")} />
      </div>
      {resumo && <p className="mt-3 text-sm" data-testid="resumo-serie"><strong>{resumo}</strong></p>}
      {erro && <p role="alert" className="mt-3">{erro}</p>}

      <div className="flex justify-end gap-2 mt-4">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="button" onClick={salvar} disabled={salvando}>{salvando ? "Salvando..." : "Salvar"}</Button>
      </div>
      {novoFornecedor && <FornecedorModal onClose={() => setNovoFornecedor(false)} onSalvo={(f) => {
        setFornecedores((l) => [...l, f].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
        setForm((atual) => ({ ...atual, fornecedor_id: f.id }));
        setNovoFornecedor(false);
      }} />}
    </Modal>
  );
}

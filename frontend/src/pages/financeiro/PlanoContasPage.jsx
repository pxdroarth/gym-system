import React, { useState } from "react";
import {
  createPlanoConta,
  deletePlanoConta,
  updatePlanoConta,
} from "../../services/planoContasService";
import { confirm } from "../../components/confirm";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Input from "../../components/ui/Input";
import Modal from "../../components/ui/Modal";
import Select from "../../components/ui/Select";
import RodapeLista from "../../components/ui/RodapeLista";
import Table from "../../components/ui/Table";
import useAuth from "../../hooks/useAuth";
import usePagina from "../../hooks/usePagina";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

function tipoBadge(tipo) {
  return tipo === "receita"
    ? <Badge tone="green">Receita</Badge>
    : <Badge tone="red">Despesa</Badge>;
}

export default function PlanoContasPage() {
  const { user } = useAuth();
  const podeGerenciar = userHasUiPermission(user, UI_PERMISSIONS.PLANO_CONTAS_GERENCIAR_REDE);
  const [filtros, setFiltros] = useState({ q: "", tipo: "" });
  const lista = usePagina("/plano-contas", filtros);
  const resumo = lista.resposta?.resumo || {};
  const [modalAberto, setModalAberto] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    tipo: "despesa",
    descricao: "",
    quantidade_sugerida: "",
    dia_sugerido: "",
  });
  const [editandoId, setEditandoId] = useState(null);
  const [erro, setErro] = useState(null);

  const abrirModal = (conta = null) => {
    setErro(null);
    if (conta) {
      setEditandoId(conta.id);
      setForm({
        nome: conta.nome,
        tipo: conta.tipo,
        descricao: conta.descricao || "",
        quantidade_sugerida: conta.quantidade_sugerida || "",
        dia_sugerido: conta.dia_sugerido || "",
      });
    } else {
      setEditandoId(null);
      setForm({ nome: "", tipo: "despesa", descricao: "", quantidade_sugerida: "", dia_sugerido: "" });
    }
    setModalAberto(true);
  };

  const fecharModal = () => {
    setModalAberto(false);
  };

  const salvar = async () => {
    if (!form.nome || !form.tipo) {
      setErro("Nome e tipo são obrigatórios");
      return;
    }

    try {
      if (editandoId) {
        await updatePlanoConta(editandoId, form);
      } else {
        await createPlanoConta(form);
      }
      fecharModal();
      lista.recarregar();
    } catch (error) {
      setErro(getApiErrorMessage(error));
    }
  };

  const remover = async (id) => {
    if (!(await confirm({ title: "Excluir categoria", message: "A categoria sai do plano de contas da rede.", confirmText: "Excluir", variant: "danger" }))) return;
    try {
      await deletePlanoConta(id);
      setErro(null);
      lista.recarregar();
    } catch (error) {
      setErro(getApiErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <Card className="finance-filter-card">
        <div className="entity-toolbar">
          <div className="entity-toolbar__intro">
            <span className="entity-toolbar__eyebrow">Estrutura financeira</span>
            <div>
              <h2 className="ui-section-title">Plano de contas</h2>
              <p className="ui-section-subtitle">Categorias financeiras usadas para organizar receitas e despesas da unidade.</p>
            </div>
          </div>
          {podeGerenciar && <Button onClick={() => abrirModal()}>+ Nova Conta</Button>}
        </div>

        <div className="p-5 space-y-5">
          <div className="entity-summary-grid">
            <div className="finance-glass-card">
              <div className="finance-glass-card__label">Categorias</div>
              <div className="finance-glass-card__value">{resumo.categorias ?? "—"}</div>
              <div className="finance-glass-card__copy">Valem para todas as unidades da rede.</div>
            </div>
            <div className="finance-glass-card">
              <div className="finance-glass-card__label">Receitas</div>
              <div className="finance-glass-card__value">{resumo.receitas ?? "—"}</div>
              <div className="finance-glass-card__copy">Categorias de dinheiro que entra.</div>
            </div>
            <div className="finance-glass-card">
              <div className="finance-glass-card__label">Despesas</div>
              <div className="finance-glass-card__value">{resumo.despesas ?? "—"}</div>
              <div className="finance-glass-card__copy">Categorias de dinheiro que sai.</div>
            </div>
          </div>

          <div className="gym-filters">
            <Input label="Buscar categoria" type="search" value={filtros.q} onChange={(e) => setFiltros({ ...filtros, q: e.target.value })} />
            <Select label="Tipo" value={filtros.tipo} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}>
              <option value="">Todos</option><option value="receita">Receita</option><option value="despesa">Despesa</option>
            </Select>
          </div>

          {erro && !modalAberto && <p role="alert">{erro}</p>}
          {lista.erro ? <p role="alert">{lista.erro}</p> : lista.carregando ? <p role="status">Carregando categorias…</p> : lista.itens.length === 0 ? (
            <EmptyState title="Nenhuma categoria encontrada." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Tipo</th>
                  <th>Descrição</th>
                  <th>Qtde Sug.</th>
                  <th>Dia Sug.</th>
                  {podeGerenciar && <th>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {lista.itens.map((conta) => (
                  <tr key={conta.id}>
                    <td className="font-semibold">{conta.nome}</td>
                    <td>{tipoBadge(conta.tipo)}</td>
                    <td>{conta.descricao || "-"}</td>
                    <td>{conta.quantidade_sugerida || "-"}</td>
                    <td>{conta.dia_sugerido || "-"}</td>
                    {podeGerenciar && <td>
                      <div className="flex gap-2 flex-wrap">
                        <Button size="sm" variant="secondary" onClick={() => abrirModal(conta)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => remover(conta.id)}>
                          Excluir
                        </Button>
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <RodapeLista lista={lista} um="categoria" varios="categorias" />
        </div>
      </Card>

      {podeGerenciar && modalAberto && (
        <Modal title={`${editandoId ? "Editar" : "Nova"} Conta`} onClose={fecharModal} className="max-w-4xl">
          {erro && <p className="text-red-700 font-semibold mb-3">{erro}</p>}

          <div className="finance-modal-grid">
            <div className="finance-modal-panel">
              <h3 className="finance-modal-panel__title">Dados da categoria</h3>

              <div className="grid grid-cols-1 gap-3 mt-4">
                <Input
                  label="Nome"
                  type="text"
                  placeholder="Nome"
                  value={form.nome}
                  onChange={(event) => setForm({ ...form, nome: event.target.value })}
                />
                <Select label="Tipo" value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })}>
                  <option value="despesa">Despesa</option>
                  <option value="receita">Receita</option>
                </Select>
                <label className="ui-field">
                  <span className="ui-field__label">Descrição</span>
                  <textarea
                    placeholder="Descrição"
                    className="ui-input min-h-24"
                    value={form.descricao}
                    onChange={(event) => setForm({ ...form, descricao: event.target.value })}
                  />
                </label>
                <Input
                  label="Quantidade sugerida"
                  type="number"
                  placeholder="Opcional"
                  value={form.quantidade_sugerida}
                  onChange={(event) => setForm({ ...form, quantidade_sugerida: event.target.value })}
                />
                <Input
                  label="Dia sugerido"
                  type="number"
                  placeholder="1-31, opcional"
                  value={form.dia_sugerido}
                  onChange={(event) => setForm({ ...form, dia_sugerido: event.target.value })}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-4">
            <Button variant="ghost" onClick={fecharModal}>Cancelar</Button>
            <Button onClick={salvar}>Salvar</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Boxes, PackagePlus, ShieldAlert } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import { toast } from "react-toastify";
import { confirm } from "../../components/confirm";
import { deleteProduto, fetchProdutos } from "../../services/produtoService";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import KpiCard from "../../components/ui/KpiCard";
import Modal from "../../components/ui/Modal";
import PageHeader from "../../components/ui/PageHeader";
import StockBar from "../../components/ui/StockBar";
import Table from "../../components/ui/Table";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import ProdutoForm from "./ProdutoForm";
import useAuth from "../../hooks/useAuth";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";

const API_URL = import.meta.env?.VITE_API_URL || "http://localhost:3001";

function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function estoqueBaixo(produto) {
  return Number(produto.estoque || 0) <= 10;
}

export default function ProdutosPage() {
  const { user, currentUnit } = useAuth();
  const [params, setParams] = useSearchParams();
  const [nivel, setNivel] = useState("");
  const busca = params.get("busca") || "";
  const podeGerenciar = userHasUiPermission(user, UI_PERMISSIONS.PRODUTOS_GERENCIAR);
  const [produtos, setProdutos] = useState([]);
  const [editProduto, setEditProduto] = useState(null);
  const [modalProdutoAberto, setModalProdutoAberto] = useState(false);

  useEffect(() => {
    carregarProdutos();
  }, []);

  async function carregarProdutos() {
    try {
      const dados = await fetchProdutos();
      setProdutos(Array.isArray(dados) ? dados : []);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  async function handleDelete(id) {
    if (await confirm({ title: "Excluir produto", message: "O produto sai do catálogo. As vendas já feitas continuam registradas.", confirmText: "Excluir", variant: "danger" })) {
      try {
        await deleteProduto(id);
        toast.success("Produto excluído!");
        carregarProdutos();
      } catch (error) {
        toast.error(getApiErrorMessage(error));
      }
    }
  }

  function abrirModalNovo() {
    setEditProduto(null);
    setModalProdutoAberto(true);
  }

  function abrirModalEdicao(produto) {
    setEditProduto(produto);
    setModalProdutoAberto(true);
  }

  function fecharModalProduto() {
    setEditProduto(null);
    setModalProdutoAberto(false);
  }

  const estoqueTotal = useMemo(
    () => produtos.reduce((total, produto) => total + Number(produto.estoque || 0), 0),
    [produtos]
  );
  const totalEstoqueBaixo = produtos.filter(estoqueBaixo).length;
  const estoqueMaximo = Math.max(...produtos.map((produto) => Number(produto.estoque || 0)), 1);
  const valorCatalogo = useMemo(
    () => produtos.reduce((total, produto) => total + (Number(produto.preco || 0) * Number(produto.estoque || 0)), 0),
    [produtos]
  );

  const filtrados = produtos.filter((p) => p.nome.toLocaleLowerCase("pt-BR").includes(busca.trim().toLocaleLowerCase("pt-BR"))
    && (nivel === "" || (nivel === "zerado" ? Number(p.estoque) === 0 : estoqueBaixo(p) && Number(p.estoque) > 0)));

  return (
    <div className="gym-module">
      <PageHeader
        title="Produtos"
        subtitle={currentUnit?.nome}
        actions={podeGerenciar && <Button onClick={abrirModalNovo}>+ Novo Produto</Button>}
      />

      <div className="ui-status-grid">
        <KpiCard label="Produtos" value={produtos.length} icon={<PackagePlus size={20} />} tone="blue" />
        <KpiCard label="Estoque total" value={estoqueTotal} icon={<Boxes size={20} />} tone="green" />
        <KpiCard label="Estoque baixo" value={totalEstoqueBaixo} icon={<AlertTriangle size={20} />} tone="amber" />
        <KpiCard label="Valor estimado" value={formatarMoeda(valorCatalogo)} icon={<ShieldAlert size={20} />} tone="gray" />
      </div>

      <Card className="gym-panel gym-filters">
        <Input label="Buscar produto" type="search" value={busca}
          onChange={(event) => setParams(event.target.value ? { busca: event.target.value } : {}, { replace: true })} />
        <Select label="Estoque" value={nivel} onChange={(event) => setNivel(event.target.value)}>
          <option value="">Todos</option><option value="baixo">Estoque baixo</option><option value="zerado">Sem estoque</option>
        </Select>
        <Button variant="secondary" onClick={() => { setNivel(""); setParams({}, { replace: true }); }}>Limpar filtros</Button>
      </Card>
      <Card>
        <div className="p-4">
          {filtrados.length === 0 ? (
            <EmptyState title="Nenhum produto encontrado." description="Confira a busca e o filtro de estoque." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Preço</th>
                  <th>Estoque</th>
                  <th>Criticidade</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((produto) => (
                  <tr key={produto.id}>
                    <td>
                      <div className="product-table__item">
                        <div className="product-thumb">
                          {produto.imagem ? (
                            <img src={`${API_URL}${produto.imagem}`} alt={produto.nome} />
                          ) : (
                            <div className="product-thumb__fallback">Sem imagem</div>
                          )}
                        </div>
                        <div className="product-table__name">
                          <span className="font-semibold">{produto.nome}</span>
                          <span className="product-table__description">{produto.descricao || "Sem descrição"}</span>
                        </div>
                      </div>
                    </td>
                    <td className="font-semibold">{formatarMoeda(produto.preco)}</td>
                    <td>
                      <div className="product-stock-cell">
                        <StockBar value={produto.estoque} max={estoqueMaximo} />
                        <div className="product-stock-cell__meta">
                          <Badge tone={estoqueBaixo(produto) ? "amber" : "green"}>
                            {estoqueBaixo(produto) ? "Baixo" : "Saudável"}
                          </Badge>
                          <span className="text-xs text-slate-500">Saldo atual: {Number(produto.estoque || 0)}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      {estoqueBaixo(produto) ? (
                        <Badge tone="amber">Repor em breve</Badge>
                      ) : (
                        <Badge tone="green">Operação estável</Badge>
                      )}
                    </td>
                    <td>
                      {podeGerenciar && <div className="flex gap-2 flex-wrap">
                        <Button size="sm" variant="secondary" onClick={() => abrirModalEdicao(produto)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => handleDelete(produto.id)}>
                          Excluir
                        </Button>
                      </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      {modalProdutoAberto && (
        <Modal title={editProduto ? "Editar Produto" : "Cadastrar Produto"} onClose={fecharModalProduto} className="max-w-4xl">
          <ProdutoForm
            produto={editProduto}
            onSuccess={() => {
              fecharModalProduto();
              carregarProdutos();
            }}
            onCancel={fecharModalProduto}
          />
        </Modal>
      )}
    </div>
  );
}

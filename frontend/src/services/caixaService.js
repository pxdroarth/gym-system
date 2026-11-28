import { api } from "./Api";

// Caixa do turno por operador (L04, sublote E).
export async function fetchCaixaAtual() {
  const { data } = await api.get("/caixa/atual");
  return data;
}

export async function abrirCaixa(trocoInicial) {
  const { data } = await api.post("/caixa/abrir", { troco_inicial: trocoInicial });
  return data;
}

export async function registrarMovimentoCaixa(caixaId, dados) {
  const { data } = await api.post(`/caixa/${caixaId}/movimentos`, dados);
  return data;
}

export async function encerrarCaixa(caixaId, dados) {
  const { data } = await api.post(`/caixa/${caixaId}/encerrar`, dados);
  return data;
}

export async function conferirCaixa(caixaId, explicacao) {
  const { data } = await api.post(`/caixa/${caixaId}/conferir`, { explicacao });
  return data;
}

export async function fetchCaixas(params = {}) {
  const { data } = await api.get("/caixa", { params });
  return data;
}

export async function fetchCaixa(caixaId) {
  const { data } = await api.get(`/caixa/${caixaId}`);
  return data;
}

export async function fetchPoliticaCaixa() {
  const { data } = await api.get("/caixa/politica");
  return data;
}

export async function salvarPoliticaCaixa(obrigatorio) {
  const { data } = await api.patch("/caixa/politica", { caixa_obrigatorio: obrigatorio });
  return data;
}

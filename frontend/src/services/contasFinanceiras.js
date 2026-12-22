import { api } from "./Api";

export async function getContasFinanceiras({ page = 1, perPage = 10, ...filtros } = {}) {
  const { data } = await api.get('/contas-financeiras', {
    params: { page, perPage, ...filtros },
  });
  return data;
}

export async function criarContaFinanceira(dados) {
  const { data } = await api.post('/contas-financeiras', dados);
  return data;
}

export async function atualizarContaFinanceira(id, dados) {
  const { data } = await api.put(`/contas-financeiras/${id}`, dados);
  return data;
}

// ---------- Contas a pagar completas (FIN-09) ----------
export const fetchResumoPagar = async () => (await api.get('/contas-financeiras/resumo-pagar')).data;
export const fetchFornecedores = async (params = {}) => (await api.get('/contas-financeiras/fornecedores', { params })).data;
export const salvarFornecedor = async (id, dados) => (id
  ? await api.patch(`/contas-financeiras/fornecedores/${id}`, dados)
  : await api.post('/contas-financeiras/fornecedores', dados)).data;
export const fetchSeries = async (params = {}) => (await api.get('/contas-financeiras/series', { params })).data;
export const criarSerie = async (dados) => (await api.post('/contas-financeiras/series', dados)).data;
export const reajustarSerie = async (id, valor) => (await api.patch(`/contas-financeiras/series/${id}`, { valor })).data;
export const encerrarSerie = async (id, removerPendentes) => (await api.post(`/contas-financeiras/series/${id}/encerrar`, { remover_pendentes: removerPendentes })).data;
export const fetchAnexos = async (contaId) => (await api.get(`/contas-financeiras/${contaId}/anexos`)).data;
export const removerAnexo = async (contaId, id) => (await api.delete(`/contas-financeiras/${contaId}/anexos/${id}`)).data;
export const baixarAnexo = async (contaId, id) => (await api.get(`/contas-financeiras/${contaId}/anexos/${id}`, { responseType: 'blob' })).data;
export async function enviarAnexo(contaId, arquivo) {
  const corpo = new FormData();
  corpo.append('arquivo', arquivo);
  return (await api.post(`/contas-financeiras/${contaId}/anexos`, corpo)).data;
}

// Baixa: meio opcional (L04 sublote C).
export async function marcarComoPago(id, meio) {
  const { data } = await api.patch(`/contas-financeiras/${id}/status`, { status: "pago", ...(meio ? { meio_baixa: meio } : {}) });
  return data;
}

// ---------- Estorno de baixa de conta (L04, sublote C) ----------
export async function fetchEstornosBaixa(params = {}) {
  const { data } = await api.get("/contas-financeiras/estornos-baixa", { params });
  return data;
}

export async function solicitarEstornoBaixa(contaId, motivo) {
  const { data } = await api.post(`/contas-financeiras/${contaId}/estornos-baixa`, { motivo });
  return data;
}

export async function aprovarEstornoBaixa(estornoId) {
  const { data } = await api.post(`/contas-financeiras/estornos-baixa/${estornoId}/aprovar`);
  return data;
}

export async function registrarAutorizacaoExternaEstornoBaixa(estornoId, dados) {
  const { data } = await api.post(`/contas-financeiras/estornos-baixa/${estornoId}/autorizacao-externa`, dados);
  return data;
}

export async function executarEstornoBaixa(estornoId, dados = {}) {
  const { data } = await api.post(`/contas-financeiras/estornos-baixa/${estornoId}/executar`, dados);
  return data;
}

export async function fetchAutorizadoresEstornoBaixa() {
  const { data } = await api.get("/contas-financeiras/estornos-baixa/autorizadores");
  return data;
}

export async function fetchPoliticaEstornoBaixa() {
  const { data } = await api.get("/contas-financeiras/estornos-baixa/politica");
  return data;
}

export async function salvarPoliticaEstornoBaixa(contasDistintas) {
  const { data } = await api.patch("/contas-financeiras/estornos-baixa/politica", { contas_distintas: contasDistintas });
  return data;
}

export async function deletarContaFinanceira(id) {
  const { data } = await api.delete(`/contas-financeiras/${id}`);
  return data;
}

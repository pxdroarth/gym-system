import axios from "axios";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
  setAuthToken,
  setStoredUser,
} from "../utils/authStorage";

// No build, a API fica no mesmo endereco das telas, em /api (SERVIR_TELAS).
export const API_BASE_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:3001');

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

let authFailureHandler = null;
let refreshPromise = null;

const AUTH_REFRESH_PATH = "/auth/refresh";
const AUTH_ROUTES_WITHOUT_REFRESH_RETRY = [
  "/auth/login",
  AUTH_REFRESH_PATH,
  "/auth/logout",
  "/auth/logout-all",
];

function unwrapData(payload) {
  return payload?.data ?? payload ?? null;
}

function getRequestPath(config = {}) {
  const url = config.url || "";
  if (!url) return "";

  try {
    const resolved = new URL(url, config.baseURL || API_BASE_URL);
    return resolved.pathname;
  } catch {
    return url.split("?")[0];
  }
}

function shouldSkipRefreshRetry(config = {}) {
  if (config._skipAuthRefresh === true || config.skipAuthRefresh === true) return true;
  const path = getRequestPath(config);
  return AUTH_ROUTES_WITHOUT_REFRESH_RETRY.includes(path);
}

function normalizeRefreshedUser(user) {
  if (!user) return null;

  const storedUser = getStoredUser();
  const units = Array.isArray(user.allowedUnits) ? user.allowedUnits : [];
  const storedUnitId = storedUser?.currentUnit?.id;
  const currentUnit = storedUnitId
    ? units.find((unit) => Number(unit.id) === Number(storedUnitId)) || user.currentUnit || units[0] || null
    : user.currentUnit || units[0] || null;
  const tenant = user.tenant || (currentUnit ? { id: currentUnit.tenant_id } : null);

  return {
    ...user,
    tenant,
    currentUnit,
    allowedUnits: units,
  };
}

export function setAuthFailureHandler(handler) {
  authFailureHandler = typeof handler === "function" ? handler : null;
}

function handleRefreshFailure() {
  clearAuthStorage();
  if (authFailureHandler) {
    authFailureHandler();
  }
}

async function requestRefreshAccessToken() {
  const { data } = await api.post(
    AUTH_REFRESH_PATH,
    null,
    {
      _skipAuthHeader: true,
      _skipAuthRefresh: true,
    }
  );
  const refreshed = unwrapData(data);

  if (refreshed?.token) {
    setAuthToken(refreshed.token);
  }

  if (refreshed?.usuario) {
    setStoredUser(normalizeRefreshedUser(refreshed.usuario));
  }

  return refreshed;
}

export async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = requestRefreshAccessToken()
      .catch((error) => {
        handleRefreshFailure();
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

api.interceptors.request.use((config) => {
  config.headers = config.headers || {};
  const shouldSkipAuthHeader = config._skipAuthHeader === true || config.skipAuthHeader === true;

  if (shouldSkipAuthHeader) {
    delete config.headers.Authorization;
    delete config.headers.authorization;
  }

  const token = shouldSkipAuthHeader ? null : getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const currentUnitId = getStoredUser()?.currentUnit?.id;
  if (currentUnitId && !config.headers["X-Unit-Id"]) {
    config.headers["X-Unit-Id"] = currentUnitId;
  }
  return config;
});

// Conta master no dinheiro de uma academia: a API responde 428 ate o motivo ser
// informado. A janela (MotivoDoAcesso) abre uma vez so, mesmo com varios pedidos
// na mesma tela, e cada pedido se repete depois. `semMotivo` no pedido evita a
// janela em aviso de fundo.
let janelaDeMotivo = null;
let motivoEmCurso = null;
export function setJanelaDeMotivo(abrir) {
  janelaDeMotivo = abrir;
}
export function pedirMotivo() {
  if (!janelaDeMotivo) return Promise.resolve(false);
  motivoEmCurso = motivoEmCurso || janelaDeMotivo().finally(() => { motivoEmCurso = null; });
  return motivoEmCurso;
}
export const faltaMotivo = (error) => error?.response?.data?.code === "MOTIVO_DO_ACESSO";

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;

    if (faltaMotivo(error) && originalRequest && !originalRequest.semMotivo && !originalRequest._comMotivo) {
      if (!(await pedirMotivo())) return Promise.reject(error);
      originalRequest._comMotivo = true;
      return api(originalRequest);
    }

    if (!originalRequest || status !== 401 || originalRequest._retry || shouldSkipRefreshRetry(originalRequest)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      const refreshed = await refreshAccessToken();

      if (!refreshed?.token) {
        throw new Error("Refresh sem access token.");
      }

      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${refreshed.token}`;
      return api(originalRequest);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);

// ============ ALUNOS ============
// Lista paginada com filtros, totais da unidade e planos em uso.
export async function fetchAlunosPagina(params = {}) {
  const { data } = await api.get('/alunos', { params: { pagina: 1, limite: 10, ...params } });
  return data;
}

export async function fetchPainel() {
  const { data } = await api.get('/painel');
  return data;
}

export async function fetchAlunoById(id) {
  const { data } = await api.get(`/alunos/${id}`);
  return data;
}

export async function createAluno(dadosAluno) {
  const response = await api.post('/alunos', dadosAluno);
  return response.data;
}

export async function updateAluno(id, dadosAluno) {
  const response = await api.put(`/alunos/${id}`, dadosAluno);
  return response.data;
}

export async function fetchAlunosPesquisa({ termo, pagina = 1, limite = 15 } = {}) {
  const response = await api.get('/alunos/pesquisa', {
    params: { termo, pagina, limite },
  });
  return response.data;
}

// ============ MENSALIDADES ============
export async function cadastrarMensalidade(dados) {
  const response = await api.post('/mensalidades', dados);
  return response.data;
}

export async function fetchMensalidadesPorAluno(alunoId, pagina = 1, limite = 10) {
  const response = await api.get(`/mensalidades/aluno/${alunoId}`, {
    params: { pagina, limite },
  });
  return response.data;
}

export async function fetchMensalidades(params = {}) {
  const response = await api.get('/mensalidades', { params });
  return response.data;
}

// ============ PAGAMENTOS ============
// chaveIdempotencia: reenviar a mesma chave com os mesmos dados devolve o
// pagamento original sem criar outro (GS-07 P1).
const PAGAMENTO_TIMEOUT_MS = Number(import.meta.env.VITE_PAGAMENTO_TIMEOUT_MS) || 15000;

export async function registrarPagamento(payload, chaveIdempotencia = null) {
  // Timeout explicito: sem ele a tela poderia ficar presa em "Pagando...".
  // O reenvio apos timeout usa a mesma chave (utils/tentativaPagamento).
  const config = { timeout: PAGAMENTO_TIMEOUT_MS };
  if (chaveIdempotencia) config.headers = { 'Idempotency-Key': chaveIdempotencia };
  const response = await api.post('/pagamentos', payload, config);
  return response.data;
}

// ---------- Correcao do meio registrado (L04, sublote F) ----------
export async function corrigirMeio(dados) {
  const response = await api.post("/correcoes-meio", dados);
  return response.data;
}

// ---------- Pendencias por estorno e contato com o aluno (L04, sublote B) ----------
export async function fetchPendencias(params = {}) {
  const response = await api.get("/pendencias", { params });
  return response.data;
}

export async function fetchResumoPendencias() {
  const response = await api.get("/pendencias/resumo", { semMotivo: true });
  return response.data;
}

export async function fetchContatosAluno(alunoId) {
  const response = await api.get("/pendencias/contatos", { params: { aluno_id: alunoId } });
  return response.data;
}

export async function registrarContatoAluno(dados) {
  const response = await api.post("/pendencias/contatos", dados);
  return response.data;
}

// ---------- Estorno de pagamento do aluno (L04, sublote A) ----------
export async function fetchPagamentosAluno(alunoId) {
  const response = await api.get(`/pagamentos/aluno/${alunoId}`);
  return response.data;
}

export async function fetchEstornosPagamento(params = {}) {
  const response = await api.get('/pagamentos/estornos', { params });
  return response.data;
}

export async function solicitarEstornoPagamento(pagamentoId, motivo) {
  const response = await api.post(`/pagamentos/${pagamentoId}/estornos`, { motivo });
  return response.data;
}

export async function aprovarEstornoPagamento(estornoId) {
  const response = await api.post(`/pagamentos/estornos/${estornoId}/aprovar`);
  return response.data;
}

export async function registrarAutorizacaoExternaEstornoPagamento(estornoId, dados) {
  const response = await api.post(`/pagamentos/estornos/${estornoId}/autorizacao-externa`, dados);
  return response.data;
}

export async function fetchAutorizadoresEstornoPagamento() {
  const response = await api.get('/pagamentos/estornos/autorizadores');
  return response.data;
}

// `dados`: devolucoes por meio, devolucao_confirmada, motivo_troca_meio e comprovante_referencia.
export async function executarEstornoPagamento(estornoId, dados = {}) {
  const response = await api.post(`/pagamentos/estornos/${estornoId}/executar`, dados);
  return response.data;
}

// FIN-10: multa e juros por atraso.
export async function fetchEncargosPagamento(mensalidadeId, valor) {
  const params = { mensalidade_id: mensalidadeId };
  if (valor !== undefined && valor !== null && valor !== '') params.valor = valor;
  const response = await api.get('/pagamentos/encargos', { params });
  return response.data;
}

export async function fetchConfigEncargos() {
  const response = await api.get('/units/encargos');
  return response.data;
}

export async function salvarConfigEncargos(config) {
  const response = await api.patch('/units/encargos', config);
  return response.data;
}

// Politicas da unidade (09/12/2026): catalogo com o valor atual de cada uma.
export async function fetchPoliticas() {
  const response = await api.get('/politicas');
  return response.data;
}

export async function salvarPolitica(chave, valor) {
  const response = await api.patch(`/politicas/${encodeURIComponent(chave)}`, { valor });
  return response.data;
}

export async function fetchPoliticaEstornoPagamento() {
  const response = await api.get('/pagamentos/estornos/politica');
  return response.data;
}

export async function salvarPoliticaEstornoPagamento(contasDistintas) {
  const response = await api.patch('/pagamentos/estornos/politica', { contas_distintas: contasDistintas });
  return response.data;
}

// ============ ACESSOS ============
export async function fetchAcessos(alunoId, pagina = 1, limite = 10) {
  const response = await api.get(`/acessos/aluno/${alunoId}`, {
    params: { pagina, limite },
  });
  return response.data;
}

// { data, total, resumo: { permitidos, negados, hora_pico, por_hora } }
export async function fetchAcessosPagina(params = {}) {
  const response = await api.get('/acessos', { params: { pagina: 1, limite: 10, ...params } });
  return response.data;
}

export async function simularAcesso(aluno_id) {
  const response = await api.post('/acessos/mock-hikvision', { aluno_id });
  return response.data;
}

// ============ PLANOS ============
export async function fetchPlanos() {
  const response = await api.get('/planos');
  return response.data;
}

export async function createPlano(dadosPlano) {
  const response = await api.post('/planos', dadosPlano);
  return response.data;
}

export async function updatePlano(id, dadosPlano) {
  const response = await api.put(`/planos/${id}`, dadosPlano);
  return response.data;
}

export async function previewCoberturaPlano(payload) {
  const response = await api.post('/planos/preview-cobertura', payload);
  return response.data;
}

export async function contratarRenovarPlano(payload) {
  const response = await api.post('/planos/contratar-renovar', payload);
  return response.data;
}

// ============ VINCULOS ============
export async function fetchPlanoAssociados(responsavelId) {
  const response = await api.get(`/plano-associado/${responsavelId}`);
  return response.data;
}

export async function createPlanoAssociado(payload) {
  const response = await api.post('/plano-associado', payload);
  return response.data;
}

export async function deletePlanoAssociado(id) {
  const response = await api.delete(`/plano-associado/${id}`);
  return response.data;
}

// ============ PRODUTOS ============
export async function fetchProdutos() {
  const response = await api.get('/produtos');
  return response.data;
}

export async function createProduto(dadosProduto) {
  const response = await api.post('/produtos', dadosProduto, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
}

export async function updateProduto(id, dadosProduto) {
  const response = await api.put(`/produtos/${id}`, dadosProduto, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
}

export async function deleteProduto(id) {
  const response = await api.delete(`/produtos/${id}`);
  return response.data;
}

// ============ VENDAS ============
export async function fetchVendasProdutos(params = {}) {
  if (typeof params === 'string') {
    const parsed = Object.fromEntries(new URLSearchParams(params));
    params = parsed;
  }

  const { data_inicial = "", data_final = "", pagina = 1, limite = 10 } = params;
  const response = await api.get('/vendas-produtos', {
    params: { data_inicial, data_final, pagina, limite },
  });
  return response.data;
}

// ---------- Estorno de venda (L04): solicitar, autorizar, executar ----------
export async function fetchEstornosVenda(params = {}) {
  const response = await api.get('/vendas-produtos/estornos', { params });
  return response.data;
}

export async function solicitarEstornoVenda(vendaId, motivo) {
  const response = await api.post(`/vendas-produtos/${vendaId}/estornos`, { motivo });
  return response.data;
}

export async function aprovarEstornoVenda(estornoId) {
  const response = await api.post(`/vendas-produtos/estornos/${estornoId}/aprovar`);
  return response.data;
}

// Autorizacao do gestor recebida por WhatsApp ou e-mail, registrada pelo operador.
export async function registrarAutorizacaoExternaEstornoVenda(estornoId, dados) {
  const response = await api.post(`/vendas-produtos/estornos/${estornoId}/autorizacao-externa`, dados);
  return response.data;
}

export async function fetchAutorizadoresEstornoVenda() {
  const response = await api.get('/vendas-produtos/estornos/autorizadores');
  return response.data;
}

export async function fetchPoliticaEstornoVenda() {
  const response = await api.get('/vendas-produtos/estornos/politica');
  return response.data;
}

export async function salvarPoliticaEstornoVenda(contasDistintas) {
  const response = await api.patch('/vendas-produtos/estornos/politica', { contas_distintas: contasDistintas });
  return response.data;
}

// `extra`: devolucoes por meio, devolucao_confirmada, motivo_troca_meio e
// comprovante_referencia (L04, devolucao por meio).
export async function executarEstornoVenda(estornoId, itens, extra = {}) {
  const response = await api.post(`/vendas-produtos/estornos/${estornoId}/executar`, { itens, ...extra });
  return response.data;
}

export async function createVendaProduto(dadosVenda, chaveIdempotencia, unidadeId) {
  const config = { timeout: 15000, headers: {} };
  if (chaveIdempotencia) config.headers['Idempotency-Key'] = chaveIdempotencia;
  if (unidadeId) config.headers['X-Unit-Id'] = unidadeId;
  const response = await api.post('/vendas-produtos', dadosVenda, config);
  return response.data;
}

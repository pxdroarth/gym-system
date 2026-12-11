import { api } from "./Api";

// Cancelamento e trancamento do aluno (10/12/2026): a recepcao pede, o gestor
// aprova ou recusa.
const dados = (r) => r.data?.data ?? r.data;

export async function preverSolicitacaoAluno(params) {
  return dados(await api.get("/solicitacoes-aluno/previa", { params }));
}

export async function solicitarAluno(body) {
  return dados(await api.post("/solicitacoes-aluno", body));
}

export async function fetchSolicitacoesAluno(params = {}) {
  return dados(await api.get("/solicitacoes-aluno", { params }));
}

export async function aprovarSolicitacaoAluno(id) {
  return dados(await api.post(`/solicitacoes-aluno/${id}/aprovar`, {}));
}

export async function recusarSolicitacaoAluno(id, motivo) {
  return dados(await api.post(`/solicitacoes-aluno/${id}/recusar`, { motivo }));
}

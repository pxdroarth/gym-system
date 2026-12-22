import { api } from "./Api";
import {
  fetchAcessos,
  fetchAcessosPagina,
  simularAcesso,
} from "./Api";

export {
  fetchAcessos,
  fetchAcessosPagina,
  simularAcesso,
};

export const acessoService = {
  fetchAcessos,
  fetchAcessosPagina,
  simularAcesso,
};

export async function registrarAcesso(alunoId) {
  const { data } = await api.post("/acessos", { aluno_id: alunoId });
  return data;
}

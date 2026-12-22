import {
  createAluno,
  fetchAlunoById,
  fetchAlunosPagina,
  fetchAlunosPesquisa,
  updateAluno,
} from "./Api";

export {
  fetchAlunosPagina,
  fetchAlunoById,
  createAluno,
  updateAluno,
  fetchAlunosPesquisa,
};

export const alunoService = {
  fetchAlunosPagina,
  fetchAlunoById,
  createAluno,
  updateAluno,
  fetchAlunosPesquisa,
};

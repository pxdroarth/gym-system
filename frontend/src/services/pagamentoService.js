import {
  aprovarEstornoPagamento,
  executarEstornoPagamento,
  fetchAutorizadoresEstornoPagamento,
  fetchConfigEncargos,
  fetchEncargosPagamento,
  fetchEstornosPagamento,
  fetchPagamentosAluno,
  fetchPoliticaEstornoPagamento,
  registrarAutorizacaoExternaEstornoPagamento,
  registrarPagamento,
  salvarConfigEncargos,
  salvarPoliticaEstornoPagamento,
  solicitarEstornoPagamento,
} from "./Api";

export {
  registrarPagamento,
  fetchEncargosPagamento,
  fetchConfigEncargos,
  salvarConfigEncargos,
  fetchPagamentosAluno,
  fetchEstornosPagamento,
  solicitarEstornoPagamento,
  aprovarEstornoPagamento,
  registrarAutorizacaoExternaEstornoPagamento,
  fetchAutorizadoresEstornoPagamento,
  executarEstornoPagamento,
  fetchPoliticaEstornoPagamento,
  salvarPoliticaEstornoPagamento,
};

export const pagamentoService = {
  registrarPagamento,
};

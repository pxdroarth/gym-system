// backend/routes/helpers/periodoHelper.js
//
// FIN-11: o "hoje" vem do fuso da academia (dataLocal), e as contas de
// calendario usam Date.UTC, para o resultado nao depender do fuso do servidor.
const { dataLocalISO } = require('../../utils/dataLocal');

function iso(ano, mes0, dia) {
  return new Date(Date.UTC(ano, mes0, dia)).toISOString().slice(0, 10);
}

function dataValida(valor) {
  const texto = String(valor || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const [a, m, d] = texto.split('-').map(Number);
  return iso(a, m - 1, d) === texto ? texto : null;
}

function obterIntervaloPorPeriodo(periodo, data_inicio, data_fim, hojeISO = dataLocalISO()) {
  const [ano, mes, dia] = hojeISO.split('-').map(Number);
  const m0 = mes - 1;
  const fimDoMes = iso(ano, m0 + 1, 0);

  switch (periodo) {
    case 'diario':
      return { dataInicio: hojeISO, dataFim: hojeISO };
    case 'semanal': {
      const diaSemana = new Date(Date.UTC(ano, m0, dia)).getUTCDay();
      return { dataInicio: iso(ano, m0, dia - diaSemana), dataFim: iso(ano, m0, dia + (6 - diaSemana)) };
    }
    case 'trimestre':
      return { dataInicio: iso(ano, m0 - 2, 1), dataFim: fimDoMes };
    case 'semestre':
      return { dataInicio: iso(ano, m0 - 5, 1), dataFim: fimDoMes };
    case 'anual':
      return { dataInicio: iso(ano, 0, 1), dataFim: iso(ano, 11, 31) };
    case 'personalizado':
    case 'intervalo_datas': {
      // Recebe do frontend (YYYY-MM-DD); sem as duas datas, usa o mes atual.
      const inicio = dataValida(data_inicio);
      const fim = dataValida(data_fim);
      if (inicio && fim) return { dataInicio: inicio, dataFim: fim };
      return { dataInicio: iso(ano, m0, 1), dataFim: fimDoMes };
    }
    case 'mensal':
    case 'mes_atual':
    default:
      return { dataInicio: iso(ano, m0, 1), dataFim: fimDoMes };
  }
}

module.exports = { obterIntervaloPorPeriodo };

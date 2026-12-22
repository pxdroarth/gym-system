// Contas de calendario sobre datas AAAA-MM-DD, sem depender do fuso do servidor.
const iso = (ano, mes0, dia) => new Date(Date.UTC(ano, mes0, dia)).toISOString().slice(0, 10);
const partes = (data) => data.split('-').map(Number);

function dataValida(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000')) return false;
  const [a, m, d] = partes(valor);
  return iso(a, m - 1, d) === valor;
}

function somarDias(data, dias) {
  const [a, m, d] = partes(data);
  return iso(a, m - 1, d + dias);
}

// Mesmo dia, `meses` depois; dia 31 cai no ultimo dia do mes curto.
function somarMeses(data, meses, dia = partes(data)[2]) {
  const [a, m] = partes(data);
  const ultimo = partes(iso(a, m + meses, 0))[2];
  return iso(a, m - 1 + meses, Math.min(dia, ultimo));
}

function fimDoMes(data, meses = 0) {
  const [a, m] = partes(data);
  return iso(a, m + meses, 0);
}

const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

module.exports = { dataValida, somarDias, somarMeses, fimDoMes, diasEntre };

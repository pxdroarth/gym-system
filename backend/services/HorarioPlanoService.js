// Horario de acesso por plano (decisao do dono de 10/12/2026): faixas por dia
// da semana; fora delas a entrada e barrada (a recepcao pode liberar
// manualmente, com motivo). Plano sem horario: entra a qualquer hora.
//
// Formato guardado em plano.horario_acesso_json:
//   { "1": [["06:00", "12:00"]], "6": [["08:00", "12:00"]] }
// Chave = dia da semana (0 domingo ... 6 sabado); dia ausente = fechado.
// Cada faixa vale do inicio (inclusive) ao fim (exclusive), no fuso da academia.
const AppError = require('../errors/AppError');
const { fusoDaOperacao } = require('../utils/dataLocal');

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;

const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Entrada da API: objeto no formato acima, texto JSON, null/'' (sem horario).
function normalizar(entrada) {
  if (entrada === undefined) return undefined;
  if (entrada === null || entrada === '') return null;
  let horario = entrada;
  if (typeof horario === 'string') {
    try { horario = JSON.parse(horario); } catch (_) {
      throw new AppError('Horário de acesso inválido', 400, 'HORARIO_ACESSO_INVALIDO');
    }
  }
  if (!horario || typeof horario !== 'object' || Array.isArray(horario)) {
    throw new AppError('Horário de acesso inválido', 400, 'HORARIO_ACESSO_INVALIDO');
  }
  const saida = {};
  for (const [dia, faixas] of Object.entries(horario)) {
    if (!/^[0-6]$/.test(dia) || !Array.isArray(faixas)) {
      throw new AppError('Horário de acesso inválido: use os dias 0 (domingo) a 6 (sábado)', 400, 'HORARIO_ACESSO_INVALIDO');
    }
    const limpas = [];
    for (const faixa of faixas) {
      if (!Array.isArray(faixa) || faixa.length !== 2 || !HORA.test(faixa[0]) || !HORA.test(faixa[1]) || minutos(faixa[0]) >= minutos(faixa[1])) {
        throw new AppError(`Faixa de horário inválida na ${DIAS[dia]}: use HH:MM com início antes do fim`, 400, 'HORARIO_ACESSO_INVALIDO');
      }
      limpas.push([faixa[0], faixa[1]]);
    }
    limpas.sort((a, b) => minutos(a[0]) - minutos(b[0]));
    for (let i = 1; i < limpas.length; i += 1) {
      if (minutos(limpas[i][0]) < minutos(limpas[i - 1][1])) {
        throw new AppError(`Faixas sobrepostas na ${DIAS[dia]}`, 400, 'HORARIO_ACESSO_INVALIDO');
      }
    }
    if (limpas.length) saida[dia] = limpas;
  }
  if (!Object.keys(saida).length) {
    throw new AppError('Informe ao menos uma faixa de horário, ou deixe o plano sem horário', 400, 'HORARIO_ACESSO_INVALIDO');
  }
  return JSON.stringify(saida);
}

function ler(texto) {
  if (!texto) return null;
  try { return JSON.parse(texto); } catch (_) { return null; }
}

// Dia da semana e minuto do dia no fuso da academia.
function momentoLocal(agora = new Date(), timeZone = fusoDaOperacao()) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(agora);
  const v = (t) => partes.find((p) => p.type === t).value;
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(v('weekday'));
  return { dia, minuto: Number(v('hour')) * 60 + Number(v('minute')) };
}

// null = sem restricao ou dentro do horario; senao, o resumo do horario do dia.
function foraDoHorario(textoHorario, agora = new Date()) {
  const horario = ler(textoHorario);
  if (!horario) return null;
  const { dia, minuto } = momentoLocal(agora);
  const faixas = horario[String(dia)] || [];
  if (faixas.some(([ini, fim]) => minuto >= minutos(ini) && minuto < minutos(fim))) return null;
  return { dia: DIAS[dia], faixas_do_dia: faixas.map(([i, f]) => `${i}–${f}`) };
}

module.exports = { DIAS, normalizar, ler, foraDoHorario, momentoLocal };

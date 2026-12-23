// Limite de tentativas de login (22/12/2026). As tentativas ficam no banco, para
// valer com mais de uma API no ar e para a rotina de verificacao de logs.
//   mesma conta e mesmo endereco: 5 erros em 15 minutos
//   mesma conta, qualquer endereco: 20 erros
//   mesmo endereco, qualquer conta: 60 erros
// O acerto zera a contagem daquela conta naquele endereco.
const { runGet, runExecute } = require('../dbHelper');
const AppError = require('../errors/AppError');

const JANELA_MS = 15 * 60 * 1000;
const LIMITES = Object.freeze({ contaEndereco: 5, conta: 20, endereco: 60 });

const agora = () => Date.now();
const iso = (ms) => new Date(ms).toISOString();

async function contar(where, params) {
  const r = await runGet(`SELECT COUNT(*) AS n, MIN(criada_em) AS primeira FROM login_tentativa WHERE sucesso = 0 AND criada_em >= ? AND ${where}`, params);
  return { n: Number(r?.n || 0), primeira: r?.primeira || null };
}

// A tentativa entra no banco antes de a senha ser conferida e conta contra o
// limite. Assim uma rajada ao mesmo tempo nao passa na frente da contagem.
// Quem ja entrou nesta conta por este endereco nos ultimos 30 dias nao sofre o
// limite geral da conta: um estranho errando de longe nao tranca o dono fora.
async function reservar(login, ip) {
  const chave = String(login).slice(0, 160);
  const { lastID } = await runExecute('INSERT INTO login_tentativa (login, ip, sucesso, criada_em) VALUES (?, ?, 0, ?)', [chave, ip, iso(agora())]);
  const desde = iso(agora() - JANELA_MS);
  const ultimo = await runGet('SELECT MAX(criada_em) AS em FROM login_tentativa WHERE sucesso = 1 AND login = ? AND ip IS ?', [chave, ip]);
  const inicio = ultimo?.em && ultimo.em > desde ? ultimo.em : desde;
  const casos = [
    [await contar('login = ? AND ip IS ?', [inicio, chave, ip]), LIMITES.contaEndereco],
    ...(ultimo?.em ? [] : [[await contar('login = ?', [desde, chave]), LIMITES.conta]]),
    ...(ip ? [[await contar('ip = ?', [desde, ip]), LIMITES.endereco]] : []),
  ];
  const estourado = casos.find(([c, limite]) => c.n > limite);
  if (!estourado) return Number(lastID);
  // A tentativa recusada nao conta: insistir nao aumenta a espera.
  await runExecute('DELETE FROM login_tentativa WHERE id = ?', [lastID]);
  const espera = Math.max(60, Math.ceil((Date.parse(estourado[0].primeira) + JANELA_MS - agora()) / 1000));
  throw new AppError(`Muitas tentativas de login. Tente de novo em ${Math.ceil(espera / 60)} minuto(s).`, 429, 'LOGIN_BLOQUEADO_TEMPORARIAMENTE', { tentar_em_segundos: espera });
}

const acertou = (id) => runExecute('UPDATE login_tentativa SET sucesso = 1 WHERE id = ?', [id]);
const esquecer = (id) => runExecute('DELETE FROM login_tentativa WHERE id = ?', [id]);

module.exports = { reservar, acertou, esquecer, JANELA_MS, LIMITES };

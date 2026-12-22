// dbHelper sobre PostgreSQL: mesma interface do SQLite (runQuery, runGet,
// runExecute, runTransaction), escolhida quando DATABASE_URL existe.
//
// As transacoes entram numa fila unica (pg_advisory_xact_lock), como o BEGIN
// IMMEDIATE do SQLite: as regras de "ler, conferir e gravar" (saldo, estoque,
// caixa, idempotencia) continuam valendo com varias APIs no ar. Trocar por
// trava por unidade e evolucao, com teste de concorrencia proprio.
const { AsyncLocalStorage } = require('async_hooks');
const pg = require('pg');
const { configuracao } = require('./conexao');
const { traduzirComCache, converterParametro } = require('./dialeto');

const TRAVA_ESCRITA = 7319001;
const ESPERA_MS = Number(process.env.DATABASE_LOCK_TIMEOUT_MS) || 15000;

// COUNT/SUM (int8 e numeric) como numero e booleano como 0/1, iguais ao SQLite.
const tipos = new pg.TypeOverrides();
tipos.setTypeParser(20, Number);
tipos.setTypeParser(1700, Number);
tipos.setTypeParser(16, (v) => (v === 't' ? 1 : 0));

const pool = new pg.Pool({ ...configuracao(), max: Number(process.env.DATABASE_POOL_MAX) || 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, types: tipos });
pool.on('error', (erro) => console.error('[POSTGRES] conexao ociosa perdida:', erro.message));

const contexto = new AsyncLocalStorage();

async function consultar(executor, sql, params = []) {
  const { texto, insere } = traduzirComCache(sql);
  try {
    const r = await executor.query({ text: texto, values: (params || []).map(converterParametro), types: tipos });
    return { linhas: r.rows || [], alteradas: r.rowCount || 0, insere };
  } catch (erro) {
    // O SQL (sem os valores) ajuda a achar a consulta; o valor pode ser pessoal.
    erro.message = `${erro.message} [${erro.code || 'sem codigo'}] em: ${texto.replace(/\s+/g, ' ').slice(0, 300)}`;
    throw erro;
  }
}

const api = (executor) => ({
  all: async (sql, params) => (await consultar(executor(), sql, params)).linhas,
  get: async (sql, params) => (await consultar(executor(), sql, params)).linhas[0],
  run: async (sql, params) => {
    const r = await consultar(executor(), sql, params);
    const id = r.insere && r.linhas.length ? Number(r.linhas[r.linhas.length - 1].id) : undefined;
    return { id, lastID: id, changes: r.alteradas };
  },
});

const global = api(() => {
  const c = contexto.getStore();
  return c?.ativa ? c.fila : pool;
});

// O driver atende uma consulta por vez em cada conexao; Promise.all dentro da
// transacao entra em ordem.
function emFila(cliente) {
  let ultima = Promise.resolve();
  return {
    query(q) {
      const esta = ultima.then(() => cliente.query(q));
      ultima = esta.catch(() => {});
      return esta;
    },
  };
}

async function runTransaction(callback) {
  if (contexto.getStore()?.ativa) throw new Error('runTransaction aninhado: reutilize o tx da transacao atual');
  const cliente = await pool.connect();
  const atual = { ativa: true, fila: emFila(cliente) };
  let perdida;
  try {
    await cliente.query('BEGIN');
    await cliente.query(`SET LOCAL lock_timeout = ${ESPERA_MS}`);
    await cliente.query('SELECT pg_advisory_xact_lock($1)', [TRAVA_ESCRITA]);
    const resultado = await contexto.run(atual, () => callback(api(() => atual.fila)));
    atual.ativa = false;
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    atual.ativa = false;
    try { await cliente.query('ROLLBACK'); } catch (falha) { perdida = falha; }
    throw erro;
  } finally {
    cliente.release(perdida);
  }
}

module.exports = {
  runQuery: global.all, runGet: global.get, runExecute: global.run, runTransaction,
  fecharConexaoTransacional: async () => {}, encerrar: () => pool.end(), dialeto: 'postgres',
};

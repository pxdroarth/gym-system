// Migracoes versionadas do PostgreSQL: arquivos NNN_nome.sql desta pasta, em
// ordem, cada um numa transacao, com hash registrado em schema_migration.
// Arquivo ja aplicado nao pode mudar: correcao entra num arquivo novo.
require('../../config/env');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pg = require('pg');
const { configuracao } = require('./conexao');

const TRAVA_MIGRACAO = 7319002;

function arquivos() {
  return fs.readdirSync(__dirname).filter((n) => /^\d{3}_\w+\.sql$/.test(n)).sort().map((nome) => {
    const sql = fs.readFileSync(path.join(__dirname, nome), 'utf8').replace(/\r\n/g, '\n');
    return { nome, sql, hash: crypto.createHash('sha256').update(sql).digest('hex') };
  });
}

async function comCliente(url, fn) {
  const cliente = new pg.Client(configuracao(url));
  await cliente.connect();
  try { return await fn(cliente); } finally { await cliente.end(); }
}

async function aplicadas(cliente) {
  const { rows: [{ existe }] } = await cliente.query("SELECT to_regclass('public.schema_migration') IS NOT NULL AS existe");
  if (!existe) return new Map();
  return new Map((await cliente.query('SELECT nome, hash FROM schema_migration ORDER BY nome')).rows.map((r) => [r.nome, r.hash]));
}

function conferir(feitas, todos) {
  for (const a of todos) {
    if (feitas.has(a.nome) && feitas.get(a.nome) !== a.hash) throw new Error(`Migracao ${a.nome} mudou depois de aplicada. Crie um arquivo novo.`);
  }
  return todos.filter((a) => !feitas.has(a.nome));
}

const pendentes = (url) => comCliente(url, async (c) => conferir(await aplicadas(c), arquivos()).map((a) => a.nome));

const migrar = (url, avisar = () => {}) => comCliente(url, async (c) => {
  await c.query('SELECT pg_advisory_lock($1)', [TRAVA_MIGRACAO]);
  const feitas = [];
  for (const a of conferir(await aplicadas(c), arquivos())) {
    try {
      await c.query('BEGIN');
      await c.query('CREATE TABLE IF NOT EXISTS schema_migration (nome TEXT PRIMARY KEY, hash TEXT NOT NULL, aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now())');
      await c.query(a.sql);
      await c.query('INSERT INTO schema_migration (nome, hash) VALUES ($1, $2)', [a.nome, a.hash]);
      await c.query('COMMIT');
    } catch (erro) {
      await c.query('ROLLBACK');
      throw new Error(`Migracao ${a.nome} falhou e foi desfeita: ${erro.message}`);
    }
    feitas.push(a.nome);
    avisar(a.nome);
  }
  return feitas;
});

module.exports = { migrar, pendentes, arquivos };

if (require.main === module) {
  migrar(undefined, (nome) => console.log(`aplicada: ${nome}`))
    .then((f) => { console.log(f.length ? `${f.length} migracao(oes) aplicada(s).` : 'Nada a aplicar.'); })
    .catch((erro) => { console.error('Falha:', erro.message); process.exitCode = 1; });
}

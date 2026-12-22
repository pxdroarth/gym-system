// Faz os smokes que leem o SQLite direto (`require('sqlite3')`) lerem o
// PostgreSQL de DATABASE_URL, para rodar a mesma suite nos dois bancos:
//   node -r ./tests/scripts/lib/usar-postgres.js tests/scripts/smoke-l04-caixa.js --base-url=...
const Module = require('module');
const path = require('path');

if (process.env.DATABASE_URL) {
  const raiz = path.join(__dirname, '../../..');
  const pg = require(require.resolve('pg', { paths: [raiz, process.cwd()] }));
  const { configuracao } = require(path.join(raiz, 'backend/database/postgres/conexao'));
  const { traduzirComCache, converterParametro } = require(path.join(raiz, 'backend/database/postgres/dialeto'));
  const tipos = new pg.TypeOverrides();
  tipos.setTypeParser(20, Number);
  tipos.setTypeParser(1700, Number);
  tipos.setTypeParser(16, (v) => (v === 't' ? 1 : 0));

  class Database {
    constructor(_arquivo, modo, pronto) {
      this.pool = new pg.Pool({ ...configuracao(), max: 1, allowExitOnIdle: true });
      const cb = typeof modo === 'function' ? modo : pronto;
      if (cb) setImmediate(cb, null);
    }

    consultar(sql, params, cb, entregar) {
      if (typeof params === 'function') { cb = params; params = []; }
      const gatilho = this.gatilho(sql);
      if (gatilho) {
        this.pool.query(gatilho).then(() => cb && cb.call({ changes: 0 }, null), (erro) => { if (cb) cb.call({}, erro); else throw erro; });
        return this;
      }
      const { texto, insere } = traduzirComCache(sql);
      const valores = (Array.isArray(params) ? params : params === undefined ? [] : [params]).map(converterParametro);
      this.pool.query({ text: texto, values: valores, types: tipos }).then((r) => {
        const contexto = { changes: r.rowCount || 0, lastID: insere && r.rows.length ? Number(r.rows[r.rows.length - 1].id) : undefined };
        if (cb) cb.call(contexto, null, entregar(r));
      }, (erro) => { erro.message += ` em: ${texto.slice(0, 200)}`; if (cb) cb.call({}, erro); else throw erro; });
      return this;
    }

    all(sql, params, cb) { return this.consultar(sql, params, cb, (r) => r.rows); }
    get(sql, params, cb) { return this.consultar(sql, params, cb, (r) => r.rows[0]); }
    run(sql, params, cb) { return this.consultar(sql, params, cb, () => undefined); }
    // Gatilho de falha injetada: `CREATE TRIGGER x BEFORE INSERT ON t [WHEN c]
    // BEGIN SELECT RAISE(ABORT, 'm'); END` na sintaxe do PostgreSQL.
    gatilho(sql) {
      const cria = sql.match(/^\s*CREATE TRIGGER (\w+)\s+(BEFORE \w+) ON (\w+)\s+(?:WHEN ([\s\S]*?)\s+)?BEGIN\s+SELECT RAISE\(ABORT, ('[^']*')\);\s*END/i);
      if (cria) {
        const [, nome, quando, tabela, condicao, mensagem] = cria;
        return `CREATE OR REPLACE FUNCTION ${nome}_f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION ${mensagem}; END $$;
          CREATE TRIGGER ${nome} ${quando} ON ${tabela} FOR EACH ROW ${condicao ? `WHEN (${condicao})` : ''} EXECUTE FUNCTION ${nome}_f()`;
      }
      const apaga = sql.match(/^\s*DROP TRIGGER (?:IF EXISTS )?(\w+)/i);
      return apaga ? `DROP FUNCTION IF EXISTS ${apaga[1]}_f() CASCADE` : null;
    }

    exec(sql, cb) { return this.consultar(sql, [], cb, () => undefined); }
    configure() {}
    serialize(fn) { if (fn) fn(); }
    close(cb) { this.pool.end().then(() => cb && cb(null)); }
  }
  const falso = { Database, OPEN_READONLY: 1, OPEN_READWRITE: 2, OPEN_CREATE: 4, verbose: () => falso };
  const original = Module._load;
  Module._load = function carregar(pedido, ...resto) {
    if (pedido === 'sqlite3' || /[\\/]node_modules[\\/]sqlite3[\\/]/.test(pedido)) return falso;
    return original.call(this, pedido, ...resto);
  };
}

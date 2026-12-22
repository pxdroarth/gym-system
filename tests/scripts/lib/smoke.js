// Base comum dos smokes HTTP criados a partir de 22/12/2026.
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASE = (args['base-url'] || process.env.SMOKE_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const DB_PATH = path.resolve(args.db || 'backend/academia.sqlite');
const PW = process.env.SEED_DEV_PASSWORD || 'dev12345';
const RUN = Date.now().toString(36);

let ok = 0;
let falhas = 0;
const grupo = (nome) => console.log(`\n== ${nome}`);
function check(label, cond, extra = '') {
  if (cond) ok += 1; else falhas += 1;
  const detalhe = cond || extra === '' ? '' : ` - ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`;
  console.log(`${cond ? '[OK]     ' : '[FALHOU] '}${label}${detalhe}`);
}

async function req(method, p, { s, unit, body, form, bruto } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${s.token}`;
  if (unit) headers['X-Unit-Id'] = String(unit);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) });
  if (bruto) return { s: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { s: r.status, j, code: j?.code || null, t, headers: r.headers };
}

async function login(l, senha = PW) {
  const r = await req('POST', '/auth/login', { body: { login: l, senha } });
  if (r.s !== 200) throw new Error(`login ${l}: ${r.s} ${r.code}`);
  return { token: r.j.data.token, user: r.j.data.usuario, login: l };
}
const unidade = (s, codigo) => Number(s.user.allowedUnits.find((u) => u.codigo === codigo).id);

function abrirBanco() {
  const sqlite3 = require('sqlite3');
  const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READWRITE);
  db.configure('busyTimeout', 5000);
  const p = (fn) => (sql, params = []) => new Promise((sim, nao) => db[fn](sql, params, (e, r) => (e ? nao(e) : sim(r))));
  return { all: p('all'), get: p('get'), run: p('run'), close: () => new Promise((f) => db.close(f)) };
}

// Conta master criada pelo bootstrap da base descartavel.
const loginMaster = () => login(process.env.SMOKE_PLATFORM_LOGIN || 'admin', process.env.BOOTSTRAP_ADMIN_PASSWORD || 'admin123');

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somarDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function rodar(nome, fn) {
  fn().catch((e) => { falhas += 1; console.error('[ERRO]', e); }).finally(() => {
    console.log(`\n[${nome}] ${ok}/${ok + falhas} verificacoes OK`);
    process.exit(falhas ? 1 : 0);
  });
}

module.exports = { BASE, DB_PATH, RUN, grupo, check, req, login, loginMaster, unidade, abrirBanco, hoje, somarDias, rodar };

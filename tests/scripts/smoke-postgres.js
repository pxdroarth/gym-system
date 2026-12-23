// Roda a suite de smokes sobre o PostgreSQL, em bancos descartaveis.
//   set "PG_ADMIN_URL=postgresql://postgres:<senha>@localhost:5432/postgres"
//   node tests/scripts/smoke-postgres.js [smoke-l04-caixa smoke-relatorios ...]
// Cria e apaga so bancos com o prefixo gym_smoke_. Nunca use o servidor de producao.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const pg = require('pg');
const { configuracao } = require('../../backend/database/postgres/conexao');

const raiz = path.join(__dirname, '../..');
const ADMIN = process.env.PG_ADMIN_URL;
const COM_API = ['smoke-identidade', 'smoke-s1-p0', 'smoke-p1-pagamentos', 'smoke-isolamento-transacao', 'smoke-a06-conta-fechamento', 'smoke-financeiro-isolamento',
  'smoke-l02', 'smoke-l02-ciclos', 'smoke-cobertura', 'smoke-f0-acesso-datas', 'smoke-acesso', 'smoke-l04-integridade', 'smoke-l04-estorno-venda', 'smoke-l04-venda-pagamento',
  'smoke-l04-estorno-pagamento', 'smoke-l04-pendencias', 'smoke-l04-estorno-baixa', 'smoke-l04-fechamento', 'smoke-l04-caixa', 'smoke-l04-correcao-meio',
  'smoke-l04-estorno-baixa-ajuste', 'smoke-fin-telas-batem', 'smoke-fin-09-contas-pagar', 'smoke-relatorios', 'smoke-rotinas', 'smoke-bloco2', 'smoke-integracoes', 'smoke-programa-local', 'smoke-concorrencia'];
const COM_RELOGIO = ['smoke-l04-estorno-venda-datas', 'smoke-fin-11-12-datas', 'smoke-fin-10-encargos-datas', 'smoke-politicas-datas', 'smoke-politicas-lote2-datas', 'smoke-politicas-lote2b-datas'];
const pedidos = process.argv.slice(2);
const usar = (lista) => (pedidos.length ? lista.filter((s) => pedidos.includes(s)) : lista);

const run = Date.now().toString(36);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-smoke-pg-'));
const bancos = ['esquema', 'dados', 'restauro'].map((n) => `gym_smoke_${n}_${run}`);
const urlDe = (banco) => { const u = new URL(ADMIN); u.pathname = `/${banco}`; return u.toString(); };
const PORTAS = [3621, 3622];
const FOTOS = path.join(raiz, 'backend/uploads/produtos');
const fotos = () => (fs.existsSync(FOTOS) ? fs.readdirSync(FOTOS) : []);
let falhas = 0;

async function admin(sql) {
  const c = new pg.Client(configuracao(ADMIN));
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}

(async () => {
  if (!ADMIN) throw new Error('Defina PG_ADMIN_URL com um PostgreSQL local, de teste.');
  const fotosAntes = new Set(fotos());
  for (const b of bancos) await admin(`CREATE DATABASE ${b}`);
  const env = {
    ...process.env, DATABASE_URL: urlDe(bancos[1]), RESTORE_TEST_DATABASE_URL: urlDe(bancos[2]), ROTINAS_DESATIVADAS: 'true', BACKUP_DIR: path.join(temp, 'backups'),
    ANEXOS_DIR: path.join(temp, 'anexos'), NODE_ENV: 'development', APP_TIMEZONE: 'America/Sao_Paulo', SEED_DEV_PASSWORD: process.env.SEED_DEV_PASSWORD || 'dev12345',
    BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD || 'admin123', DATABASE_POOL_MAX: '10',
  };
  const node = (args, extra = {}) => spawnSync(process.execPath, args, { cwd: raiz, env: { ...env, ...extra }, encoding: 'utf8', timeout: 240000 });
  const exigir = (nome, r) => { if (r.status !== 0) throw new Error(`${nome} falhou:\n${(r.stdout + r.stderr).slice(-3000)}`); };
  const relatar = (nome, r) => {
    const linhas = r.stdout.split('\n').filter((l) => l.trim() && !l.startsWith('{"timestamp"'));
    console.log(`${r.status === 0 ? 'OK    ' : 'FALHOU'} ${nome} · ${(linhas.at(-1) || '').slice(0, 110)}`);
    if (r.status !== 0) { falhas += 1; console.log([...linhas.filter((l) => /FALHOU|ERRO/.test(l)).slice(0, 15), r.stderr.slice(-1500)].join('\n')); }
  };
  const apis = [];
  try {
    for (const b of bancos.slice(0, 2)) exigir('migracao', node(['backend/database/postgres/migrar.js'], { DATABASE_URL: urlDe(b) }));
    if (!pedidos.length || pedidos.includes('smoke-postgres-esquema')) relatar('smoke-postgres-esquema', node(['tests/scripts/smoke-postgres-esquema.js'], { DATABASE_URL: urlDe(bancos[0]) }));
    exigir('seed', node(['backend/scripts/seedDev.js']));
    const log = fs.openSync(path.join(temp, 'api.log'), 'w');
    for (const porta of PORTAS) {
      apis.push(spawn(process.execPath, ['backend/server.js'], { cwd: raiz, env: { ...env, PORT: String(porta) }, stdio: ['ignore', log, log] }));
      for (let i = 0; ; i += 1) {
        if (await fetch(`http://127.0.0.1:${porta}/health`).then((r) => r.ok, () => false)) break;
        if (i > 80) throw new Error(`API nao subiu:\n${fs.readFileSync(path.join(temp, 'api.log'), 'utf8').slice(-3000)}`);
        await new Promise((f) => { setTimeout(f, 250); });
      }
    }
    const shim = ['-r', './tests/scripts/lib/usar-postgres.js'];
    const [b1, b2] = PORTAS.map((p) => `http://127.0.0.1:${p}`);
    for (const s of usar(COM_API)) relatar(s, node([...shim, `tests/scripts/${s}.js`, `--base-url=${b1}`, `--base-url-2=${b2}`, '--db=backend/academia.sqlite']));
    for (const a of apis.splice(0)) a.kill();
    for (const s of usar(COM_RELOGIO)) relatar(s, node([...shim, `tests/scripts/${s}.js`]));
    const erros = fs.readFileSync(path.join(temp, 'api.log'), 'utf8').split('\n').filter((l) => l.includes('"error_message"') && !l.includes('l04 falha injetada'));
    if (erros.length) { falhas += 1; console.log(`FALHOU ${erros.length} erro(s) 500 fora do previsto:\n${[...new Set(erros.map((e) => e.slice(0, 500)))].slice(0, 5).join('\n')}`); }
  } finally {
    for (const a of apis) a.kill();
    for (const b of bancos) await admin(`DROP DATABASE IF EXISTS ${b} WITH (FORCE)`).catch((e) => console.error(e.message));
    // As fotos enviadas pelos testes saem da pasta do projeto.
    for (const f of fotos()) if (!fotosAntes.has(f)) fs.rmSync(path.join(FOTOS, f), { force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log(falhas ? `\n${falhas} falha(s) no PostgreSQL.` : '\nTudo certo no PostgreSQL.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });

// Copia do banco com teste de restauracao (bloco de 22/12/2026).
//
// - SQLite: VACUUM INTO gera uma copia consistente com a API no ar; a copia e
//   compactada, restaurada num arquivo temporario e conferida (hash, integridade
//   e contagem de linhas) antes de valer. Copia que nao restaura e apagada.
// - PostgreSQL: pg_dump no formato custom, conferido com pg_restore. Com
//   RESTORE_TEST_DATABASE_URL (banco vazio, so para isso), restaura de verdade.
// - Fotos de produtos e comprovantes sao copiados para backups/arquivos.
// - Retencao: 7 dias, 4 semanas e 12 meses. So apaga arquivo com o nosso nome.
// - BACKUP_COPIA_DIR guarda uma segunda copia fora deste computador, como a
//   pasta do Google Drive ou do OneDrive (decisao do dono, 22/12/2026). Ela so
//   sai cifrada com BACKUP_SENHA (ADR-006), e e aberta de volta para conferir.
// O arquivo tem dados pessoais e financeiros: fica fora do Git e a pasta deve
// ter acesso restrito.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const { runExecute, dialeto } = require('../dbHelper');
const { diaHoraLocal } = require('../utils/dataLocal');
const { diasEntre } = require('../utils/calendario');
const { PASTA: PASTA_ANEXOS } = require('../helpers/anexos');
const { cifrarArquivo, decifrarArquivo } = require('../utils/cifra');

const PASTA = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../../backups'));
const PASTA_UPLOADS = path.join(__dirname, '../uploads');
const NOME = /^gym-system-(\d{4}-\d{2}-\d{2})-(\d{6})\.(sqlite\.gz|dump)(\.enc)?$/;
const MANTER = Object.freeze({ dias: 7, semanas: 4, meses: 12 });

function nomeNovo(agora = new Date()) {
  // Dia e hora no mesmo fuso, para a ordem do nome ser a ordem do tempo.
  const { dia, hora } = diaHoraLocal(agora);
  const hms = `${String(hora).padStart(2, '0')}${agora.toISOString().slice(14, 19).replace(':', '')}`;
  return `gym-system-${dia}-${hms}.${dialeto === 'postgres' ? 'dump' : 'sqlite.gz'}`;
}

function listar() {
  if (!fs.existsSync(PASTA)) return [];
  return fs.readdirSync(PASTA).filter((n) => NOME.test(n)).sort().reverse()
    .map((nome) => ({ nome, dia: nome.match(NOME)[1], tamanho: fs.statSync(path.join(PASTA, nome)).size }));
}

const semanaDe = (dia) => Math.floor((diasEntre('1970-01-05', dia)) / 7); // semanas de segunda a domingo

// Dos nomes (qualquer ordem), quais ficam: o mais novo de cada um dos ultimos
// 7 dias com copia, das ultimas 4 semanas e dos ultimos 12 meses.
function escolherRetencao(nomes, manter = MANTER) {
  const ordenados = nomes.filter((n) => NOME.test(n)).sort().reverse();
  const ficam = new Set();
  for (const [chave, limite] of [[(d) => d, manter.dias], [semanaDe, manter.semanas], [(d) => d.slice(0, 7), manter.meses]]) {
    const vistos = new Set();
    for (const nome of ordenados) {
      const grupo = chave(nome.match(NOME)[1]);
      if (vistos.has(grupo)) continue;
      if (vistos.size >= limite) break;
      vistos.add(grupo);
      ficam.add(nome);
    }
  }
  return ficam;
}

async function sha256(arquivo) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(arquivo), hash);
  return hash.digest('hex');
}

function abrirSomenteLeitura(arquivo) {
  const sqlite3 = require('sqlite3');
  return new Promise((ok, nao) => {
    const db = new sqlite3.Database(arquivo, sqlite3.OPEN_READONLY, (e) => (e ? nao(e) : ok({
      all: (sql) => new Promise((sim, falha) => db.all(sql, (erro, linhas) => (erro ? falha(erro) : sim(linhas)))),
      close: () => new Promise((fim) => db.close(fim)),
    })));
  });
}

// Integridade e contagem de linhas por tabela de um arquivo SQLite.
async function conferirSqlite(arquivo) {
  const db = await abrirSomenteLeitura(arquivo);
  try {
    const [{ integrity_check: integridade }] = await db.all('PRAGMA integrity_check');
    if (integridade !== 'ok') throw new Error(`integridade: ${integridade}`);
    const tabelas = await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    const linhas = {};
    for (const { name } of tabelas) linhas[name] = (await db.all(`SELECT COUNT(*) AS n FROM "${name}"`))[0].n;
    if (!linhas.tenant) throw new Error('a copia nao tem a tabela tenant com dados');
    return linhas;
  } finally {
    await db.close();
  }
}

const descompactar = (de, para) => pipeline(fs.createReadStream(de), zlib.createGunzip(), fs.createWriteStream(para));

async function comPastaTemporaria(fn) {
  const pasta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gym-backup-'));
  try {
    return await fn(pasta);
  } finally {
    await fs.promises.rm(pasta, { recursive: true, force: true });
  }
}

const copiaSqlite = (destino) => comPastaTemporaria(async (tmp) => {
  const original = path.join(tmp, 'copia.sqlite');
  await runExecute('VACUUM INTO ?', [original]);
  const hash = await sha256(original);
  await pipeline(fs.createReadStream(original), zlib.createGzip(), fs.createWriteStream(destino));
  const restaurado = path.join(tmp, 'restaurado.sqlite');
  await descompactar(destino, restaurado);
  if (await sha256(restaurado) !== hash) throw new Error('a copia restaurada difere do original');
  return { verificacao: 'restauracao', linhas: await conferirSqlite(restaurado) };
});

function executar(programa, argumentos, url) {
  const u = new URL(url);
  const env = {
    ...process.env, LC_ALL: 'C', LC_MESSAGES: 'C', PGHOST: u.hostname, PGPORT: u.port || '5432', PGDATABASE: decodeURIComponent(u.pathname.slice(1)), PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password), ...(u.searchParams.get('sslmode') ? { PGSSLMODE: u.searchParams.get('sslmode') } : {}),
  };
  const binario = process.env.PG_BIN_DIR ? path.join(process.env.PG_BIN_DIR, programa) : programa;
  return new Promise((ok, nao) => execFile(binario, argumentos, { env, maxBuffer: 64 * 1024 * 1024 }, (erro, saida, erros) => {
    if (!erro) return ok(saida);
    if (erro.code === 'ENOENT') return nao(new Error(`${programa} nao encontrado: instale o cliente do PostgreSQL ou informe PG_BIN_DIR`));
    const texto = String(erros || erro.message).trim();
    const linhas = texto.split('\n');
    return nao(Object.assign(new Error(`${programa}: ${linhas.find((l) => /error:|fatal:/.test(l) && !l.includes('"transaction_timeout"')) || linhas[0]}`), { saida: texto }));
  }));
}

// O pg_restore 17 ou mais novo liga `transaction_timeout`, que o servidor 16 nao
// conhece. O ajuste nao muda os dados. So essa recusa e aceita; outra falha reprova.
const soRecusouTransactionTimeout = (saida) => {
  const erros = String(saida || '').split('\n').filter((l) => /^pg_restore: (error|fatal):/.test(l));
  return erros.length > 0 && erros.every((l) => l.includes('"transaction_timeout"'));
};

async function restaurarPostgres(arquivo, url) {
  const opcoes = ['--clean', '--if-exists', '--no-owner', '--no-acl', '--dbname', decodeURIComponent(new URL(url).pathname.slice(1)), arquivo];
  try {
    await executar('pg_restore', ['--exit-on-error', ...opcoes], url);
  } catch (erro) {
    if (!soRecusouTransactionTimeout(erro.saida)) throw erro;
    await executar('pg_restore', opcoes, url).catch((outro) => { if (!soRecusouTransactionTimeout(outro.saida)) throw outro; });
  }
}

async function copiaPostgres(destino) {
  const esquema = process.env.DB_SCHEMA || 'public';
  await executar('pg_dump', ['--format=custom', '--no-owner', '--no-acl', `--schema=${esquema}`, `--file=${destino}`], process.env.DATABASE_URL);
  const indice = await executar('pg_restore', ['--list', destino], process.env.DATABASE_URL);
  const tabelas = (indice.match(/ TABLE DATA /g) || []).length;
  if (!tabelas) throw new Error('a copia nao tem dados de tabelas');
  if (!process.env.RESTORE_TEST_DATABASE_URL) return { verificacao: 'indice', tabelas };
  if (process.env.RESTORE_TEST_DATABASE_URL === process.env.DATABASE_URL) throw new Error('RESTORE_TEST_DATABASE_URL aponta para o banco em uso');
  await restaurarPostgres(destino, process.env.RESTORE_TEST_DATABASE_URL);
  return { verificacao: 'restauracao', tabelas };
}

// Fotos e comprovantes tem nome unico e nunca mudam: basta copiar os novos.
async function copiarArquivos(destino, senha = null) {
  let copiados = 0;
  for (const [origem, nome] of [[PASTA_UPLOADS, 'uploads'], [PASTA_ANEXOS, 'anexos']]) {
    if (!fs.existsSync(origem)) continue;
    for (const item of await fs.promises.readdir(origem, { recursive: true, withFileTypes: true })) {
      if (!item.isFile()) continue;
      const de = path.join(item.parentPath, item.name);
      const para = path.join(destino, nome, path.relative(origem, de)) + (senha ? '.enc' : '');
      if (fs.existsSync(para)) continue;
      await fs.promises.mkdir(path.dirname(para), { recursive: true });
      if (senha) await cifrarArquivo(de, para, senha);
      else await fs.promises.copyFile(de, para);
      copiados += 1;
    }
  }
  return copiados;
}

// Segunda copia, cifrada, aberta de volta e comparada com a primeira.
async function copiarParaFora(origem, nome, hash) {
  const senha = process.env.BACKUP_SENHA;
  if (!senha || senha.length < 12) throw new Error('a copia local foi feita, mas a segunda copia nao: defina BACKUP_SENHA com 12 caracteres ou mais');
  const fora = path.resolve(process.env.BACKUP_COPIA_DIR);
  await fs.promises.mkdir(fora, { recursive: true });
  const cifrado = path.join(fora, `${nome}.enc`);
  await cifrarArquivo(origem, cifrado, senha);
  await comPastaTemporaria(async (tmp) => {
    const aberto = path.join(tmp, nome);
    await decifrarArquivo(cifrado, aberto, senha);
    if (await sha256(aberto) !== hash) throw new Error('a segunda copia nao abriu igual a primeira');
  });
  await copiarArquivos(path.join(fora, 'arquivos'), senha);
  await aplicarRetencao(fora);
}

async function gerar() {
  await fs.promises.mkdir(PASTA, { recursive: true });
  const nome = nomeNovo();
  const destino = path.join(PASTA, nome);
  let conferencia;
  try {
    conferencia = dialeto === 'postgres' ? await copiaPostgres(destino) : await copiaSqlite(destino);
  } catch (erro) {
    await fs.promises.rm(destino, { force: true });
    throw erro;
  }
  const arquivos = await copiarArquivos(path.join(PASTA, 'arquivos'));
  const removidos = await aplicarRetencao(PASTA);
  const hash = await sha256(destino);
  const fora = Boolean(process.env.BACKUP_COPIA_DIR);
  if (fora) await copiarParaFora(destino, nome, hash);
  return { nome, tamanho: (await fs.promises.stat(destino)).size, sha256: hash, ...conferencia, arquivos_novos: arquivos, segunda_copia: fora, removidos };
}

async function aplicarRetencao(pasta) {
  const nomes = (await fs.promises.readdir(pasta)).filter((n) => NOME.test(n));
  const ficam = escolherRetencao(nomes);
  const saem = nomes.filter((n) => !ficam.has(n));
  for (const n of saem) await fs.promises.rm(path.join(pasta, n), { force: true });
  return saem;
}

module.exports = { nomeNovo, PASTA, MANTER, gerar, listar, escolherRetencao, conferirSqlite, decifrarArquivo, descompactar, comPastaTemporaria, soRecusouTransactionTimeout };

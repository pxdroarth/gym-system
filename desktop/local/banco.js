// Banco do computador da recepcao: a copia de acesso e a fila de entradas.
// Usa o SQLite que ja vem no Node/Electron, sem modulo para compilar. O conteudo
// fica cifrado (AES-256-GCM); a chave e guardada pelo Windows, fora daqui.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const SEIS_HORAS = 6 * 60 * 60 * 1000;

function cofre(chaveHex) {
  const chave = Buffer.from(String(chaveHex || ''), 'hex');
  if (chave.length !== 32) throw new Error('Chave do banco local ausente');
  return {
    fechar(valor) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', chave, iv);
      const corpo = Buffer.concat([c.update(JSON.stringify(valor), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), corpo]);
    },
    abrir(dados) {
      const b = Buffer.from(dados);
      const d = crypto.createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    },
  };
}

function abrirArquivo(arquivo) {
  const db = new DatabaseSync(arquivo);
  try {
    // FULL: a entrada so e respondida depois de estar no disco.
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000;');
    if (Object.values(db.prepare('PRAGMA quick_check').get())[0] !== 'ok') throw new Error('quick_check');
    db.exec(`
      CREATE TABLE IF NOT EXISTS estado (chave TEXT PRIMARY KEY, valor BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS fila (
        id TEXT PRIMARY KEY, unidade_id INTEGER NOT NULL, criada_em INTEGER NOT NULL, correlacao TEXT UNIQUE,
        dados BLOB NOT NULL, situacao TEXT NOT NULL DEFAULT 'pendente', motivo TEXT, enviada_em INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_fila_situacao ON fila (situacao, criada_em);`);
    return db;
  } catch (erro) { db.close(); throw erro; }
}

function abrirBanco(pasta, chaveHex, aviso = () => {}) {
  fs.mkdirSync(path.join(pasta, 'copias'), { recursive: true });
  const arquivo = path.join(pasta, 'local.sqlite');
  const copias = () => fs.readdirSync(path.join(pasta, 'copias')).filter((n) => /^local-\d\.sqlite$/.test(n))
    .map((n) => path.join(pasta, 'copias', n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const { fechar, abrir } = cofre(chaveHex);
  let db;
  try { db = abrirArquivo(arquivo); } catch (erro) {
    // Arquivo estragado: guarda para exame e volta da copia mais nova. Reenviar
    // o que ja subiu nao duplica, porque cada entrada tem identificacao propria.
    aviso(`banco local com defeito (${erro.message}); voltando da copia`);
    for (const fim of ['', '-wal', '-shm']) if (fs.existsSync(arquivo + fim)) fs.renameSync(arquivo + fim, `${arquivo}.defeito${fim}`);
    for (const c of copias()) { try { fs.copyFileSync(c, arquivo); db = abrirArquivo(arquivo); break; } catch (_) { fs.rmSync(arquivo, { force: true }); } }
    db ||= abrirArquivo(arquivo);
  }
  const p = {
    ler: db.prepare('SELECT valor FROM estado WHERE chave = ?'),
    gravar: db.prepare('INSERT INTO estado (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor'),
    apagar: db.prepare('DELETE FROM estado WHERE chave = ?'),
    por: db.prepare('INSERT INTO fila (id, unidade_id, criada_em, correlacao, dados) VALUES (?, ?, ?, ?, ?)'),
    correlacao: db.prepare('SELECT dados FROM fila WHERE correlacao = ?'),
    pendentes: db.prepare("SELECT id, dados FROM fila WHERE situacao = 'pendente' AND unidade_id = ? ORDER BY criada_em, id LIMIT ?"),
    marcar: db.prepare('UPDATE fila SET situacao = ?, motivo = ?, enviada_em = ? WHERE id = ?'),
    contar: db.prepare('SELECT situacao, COUNT(*) AS n FROM fila WHERE unidade_id = ? GROUP BY situacao'),
    ultimas: db.prepare('SELECT dados, situacao, motivo FROM fila WHERE unidade_id = ? ORDER BY criada_em DESC, id DESC LIMIT ?'),
    limpar: db.prepare("DELETE FROM fila WHERE situacao <> 'pendente' AND criada_em < ?"),
  };
  return {
    ler(chave) {
      const l = p.ler.get(chave);
      if (!l) return null;
      try { return abrir(l.valor); } catch (_) { aviso(`"${chave}" ilegivel com a chave atual; descartado`); p.apagar.run(chave); return null; }
    },
    gravar: (chave, valor) => { p.gravar.run(chave, fechar(valor)); },
    apagar: (chave) => { p.apagar.run(chave); },
    guardar(entrada, unidadeId, correlacao) { p.por.run(entrada.id, unidadeId, Date.parse(entrada.em), correlacao || null, fechar(entrada)); },
    porCorrelacao(c) { const l = p.correlacao.get(c); return l ? abrir(l.dados) : null; },
    pendentes(unidadeId, limite) {
      return p.pendentes.all(unidadeId, limite).flatMap((l) => {
        try { return [abrir(l.dados)]; } catch (_) { p.marcar.run('recusada', 'ilegivel', null, l.id); return []; }
      });
    },
    marcar: (id, situacao, motivo, quando) => { p.marcar.run(situacao, motivo || null, quando, id); },
    contar(unidadeId) { return Object.fromEntries(p.contar.all(unidadeId).map((l) => [l.situacao, Number(l.n)])); },
    ultimas: (unidadeId, n) => p.ultimas.all(unidadeId, n).flatMap((l) => { try { return [{ ...abrir(l.dados), situacao: l.situacao, recusa: l.motivo }]; } catch (_) { return []; } }),
    limpar: (antes) => { p.limpar.run(antes); },
    // Quatro copias em rodizio, uma a cada seis horas (ADR-006).
    copiar(agora) {
      const vaga = path.join(pasta, 'copias', `local-${Math.floor(agora / SEIS_HORAS) % 4}.sqlite`);
      const nova = `${vaga}.nova`;
      fs.rmSync(nova, { force: true });
      db.exec(`VACUUM INTO '${nova.replaceAll("'", "''")}'`);
      fs.renameSync(nova, vaga);
    },
    fechar: () => db.close(),
  };
}

module.exports = { abrirBanco, SEIS_HORAS };

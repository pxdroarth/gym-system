// Gera backend/database/postgres/002_base.sql a partir do esquema SQLite criado
// pelo ensureSchema numa base vazia. Uso unico: depois de publicado, mudanca de
// esquema entra num arquivo NNN_nome.sql novo (smoke-postgres-esquema confere).
//   node backend/scripts/gerarBasePostgres.js > backend/database/postgres/002_base.sql
const fs = require('fs');
const os = require('os');
const path = require('path');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-base-'));
process.env.SQLITE_PATH = path.join(pasta, 'base.sqlite');
delete process.env.DATABASE_URL;
const log = console.log;
console.log = () => {};
console.warn = () => {};

const { traduzir } = require('../database/postgres/dialeto');
const { runQuery } = require('../dbHelper');

// Divide a lista de definicoes nas virgulas de primeiro nivel.
function dividir(corpo) {
  const itens = [];
  let nivel = 0; let aspas = false; let atual = '';
  for (const c of corpo) {
    if (c === "'") aspas = !aspas;
    if (!aspas && c === '(') nivel += 1;
    if (!aspas && c === ')') nivel -= 1;
    if (!aspas && !nivel && c === ',') { itens.push(atual); atual = ''; } else atual += c;
  }
  return [...itens, atual].map((i) => i.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

(async () => {
  await require('../database/ensureSchema')();
  const tabelas = await runQuery("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const indices = await runQuery("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name");
  const saida = ['-- Esquema base, gerado por backend/scripts/gerarBasePostgres.js. Nao editar: correcao entra em arquivo novo.', ''];
  const chaves = [];
  for (const t of tabelas) {
    const corpo = t.sql.slice(t.sql.indexOf('(') + 1, t.sql.lastIndexOf(')'));
    const itens = [];
    for (const item of dividir(corpo.replace(/--[^\n]*/g, ''))) {
      const fk = item.match(/^FOREIGN KEY \((\w+)\) REFERENCES (\w+)\s?\((\w+)\)(.*)$/i);
      if (fk) chaves.push(`ALTER TABLE ${t.name} ADD CONSTRAINT fk_${t.name}_${fk[1]} FOREIGN KEY (${fk[1]}) REFERENCES ${fk[2]} (${fk[3]})${fk[4]};`);
      else itens.push(item);
    }
    saida.push(`${traduzir(`CREATE TABLE ${t.name} (\n  ${itens.join(',\n  ')}\n)`).texto};`, '');
  }
  saida.push(...chaves, '', ...indices.map((i) => `${traduzir(i.sql.replace(/\s+/g, ' ')).texto};`), '');
  log(saida.join('\n'));
  process.exit(0);
})().catch((erro) => { console.error(erro); process.exit(1); });

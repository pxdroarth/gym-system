// Copia o SQLite para o PostgreSQL de DATABASE_URL e confere tudo antes de valer.
//   npm run db:pg:copiar -- --origem=backend/academia.sqlite
//
// - O SQLite original nao e alterado: a copia parte de um arquivo temporario,
//   atualizado para o esquema atual.
// - O destino precisa estar migrado (npm run db:pg:migrar) e vazio.
// - Uma transacao so: ids preservados, chaves estrangeiras validadas, todas as
//   linhas e colunas comparadas, somas em centavos por unidade. Qualquer
//   diferenca desfaz tudo.
// - O relatorio fica em backups/migracao-<data>.json.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
require('../config/env');
const pg = require('pg');
const { configuracao } = require('../database/postgres/conexao');
const { pendentes } = require('../database/postgres/migrar');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const origem = path.resolve(args.origem || path.join(__dirname, '../academia.sqlite'));
const LOTE = 1000;
const aspas = (nome) => `"${nome.replace(/"/g, '""')}"`;

function abrir(arquivo) {
  const sqlite3 = require('sqlite3');
  return new Promise((ok, nao) => {
    const db = new sqlite3.Database(arquivo, sqlite3.OPEN_READONLY, (erro) => (erro ? nao(erro) : ok({
      all: (sql, p = []) => new Promise((sim, falha) => db.all(sql, p, (e, r) => (e ? falha(e) : sim(r)))),
      run: (sql, p = []) => new Promise((sim, falha) => db.run(sql, p, (e) => (e ? falha(e) : sim()))),
      close: () => new Promise((fim) => db.close(fim)),
    })));
  });
}

// Valor comparavel dos dois lados: numero como numero, texto como texto.
function normalizar(valor, tipo) {
  if (valor === null || valor === undefined) return null;
  if (tipo === 'bigint' || tipo === 'numeric') return Number(valor);
  return Buffer.isBuffer(valor) ? valor.toString('utf8') : String(valor);
}

async function copiar() {
  if (!process.env.DATABASE_URL) throw new Error('Defina DATABASE_URL com o banco de destino.');
  if (!fs.existsSync(origem)) throw new Error(`Origem nao encontrada: ${origem}`);
  const faltam = await pendentes();
  if (faltam.length) throw new Error(`Destino desatualizado (${faltam.join(', ')}). Rode antes: npm run db:pg:migrar`);

  const pasta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gym-copia-'));
  const temporario = path.join(pasta, 'origem.sqlite');
  const cliente = new pg.Client(configuracao());
  const inicio = Date.now();
  const relatorio = { origem: path.basename(origem), iniciada_em: new Date().toISOString(), tabelas: [], somas: [], vazios_viraram_nulo: 0 };
  let sqlite;
  try {
    const bruto = await abrir(origem);
    await bruto.run('VACUUM INTO ?', [temporario]);
    await bruto.close();
    // ensureSchema num processo proprio, com o SQLite temporario.
    execFileSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, '../database/ensureSchema'))})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); })`],
      { env: { ...process.env, DATABASE_URL: '', SQLITE_PATH: temporario }, stdio: ['ignore', 'ignore', 'inherit'] });
    sqlite = await abrir(temporario);

    await cliente.connect();
    const tabelas = (await sqlite.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map((t) => t.name);
    const colunas = new Map();
    for (const r of (await cliente.query("SELECT table_name, column_name, data_type, numeric_scale FROM information_schema.columns WHERE table_schema = 'public' ORDER BY ordinal_position")).rows) {
      if (!colunas.has(r.table_name)) colunas.set(r.table_name, new Map());
      colunas.get(r.table_name).set(r.column_name, { tipo: r.data_type, escala: r.numeric_scale });
    }
    for (const t of tabelas) {
      if (!colunas.has(t)) throw new Error(`A tabela ${t} nao existe no destino.`);
      const { rows: [{ existe }] } = await cliente.query(`SELECT EXISTS (SELECT 1 FROM ${aspas(t)}) AS existe`);
      if (existe) throw new Error(`O destino ja tem dados (tabela ${t}). Use um banco novo; a API nao pode ter subido nele antes da copia.`);
    }

    await cliente.query('BEGIN');
    // As chaves estrangeiras saem e voltam validadas dentro da transacao.
    const { rows: chaves } = await cliente.query("SELECT conrelid::regclass::text AS tabela, conname AS nome, pg_get_constraintdef(oid) AS definicao FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace ORDER BY 1, 2");
    for (const c of chaves) await cliente.query(`ALTER TABLE ${c.tabela} DROP CONSTRAINT ${aspas(c.nome)}`);

    for (const t of tabelas) {
      const destino = colunas.get(t);
      const daOrigem = (await sqlite.all('SELECT name FROM pragma_table_info(?)', [t])).map((c) => c.name);
      const sobrando = daOrigem.filter((c) => !destino.has(c));
      if (sobrando.length) throw new Error(`Colunas sem destino em ${t}: ${sobrando.join(', ')}`);
      const lista = daOrigem.map(aspas).join(', ');
      let linhas = 0;
      let ultimo = -1;
      for (;;) {
        const lote = await sqlite.all(`SELECT ${lista} FROM ${aspas(t)} WHERE id > ? ORDER BY id LIMIT ${LOTE}`, [ultimo]);
        if (!lote.length) break;
        ultimo = lote[lote.length - 1].id;
        for (const linha of lote) {
          for (const c of daOrigem) {
            const { tipo, escala } = destino.get(c);
            const v = linha[c];
            if (v === null) continue;
            // Texto vazio em coluna numerica: so o SQLite aceita. Vira nulo e e contado.
            if (v === '' && tipo !== 'text') { linha[c] = null; relatorio.vazios_viraram_nulo += 1; continue; }
            if (v === '') continue;
            if (tipo === 'numeric' && escala === 2 && Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) > 1e-6) {
              throw new Error(`${t} #${linha.id}, ${c}: ${v} tem fracao de centavo. Corrija na origem antes de copiar.`);
            }
          }
        }
        await cliente.query(`INSERT INTO ${aspas(t)} (${lista}) SELECT ${lista} FROM json_populate_recordset(NULL::${aspas(t)}, $1::json)`, [JSON.stringify(lote)]);
        // Conferencia: le de volta e compara coluna por coluna.
        const { rows: volta } = await cliente.query(`SELECT ${lista} FROM ${aspas(t)} WHERE id >= $1 AND id <= $2 ORDER BY id`, [lote[0].id, ultimo]);
        if (volta.length !== lote.length) throw new Error(`${t}: ${lote.length} linhas enviadas, ${volta.length} gravadas`);
        lote.forEach((linha, i) => {
          for (const c of daOrigem) {
            const { tipo } = destino.get(c);
            const [a, b] = [normalizar(linha[c], tipo), normalizar(volta[i][c], tipo)];
            if (a !== b) throw new Error(`${t} #${linha.id}, ${c}: a origem tem ${JSON.stringify(a)} e o destino ${JSON.stringify(b)}`);
          }
        });
        linhas += lote.length;
      }
      const [{ n }] = await sqlite.all(`SELECT COUNT(*) AS n FROM ${aspas(t)}`);
      if (n !== linhas) throw new Error(`${t}: ${n} linhas na origem, ${linhas} copiadas`);
      await cliente.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${aspas(t)}), 1), (SELECT COUNT(*) > 0 FROM ${aspas(t)}))`, [`public.${t}`]);
      relatorio.tabelas.push({ tabela: t, linhas });
    }

    const orfaos = [];
    for (const c of chaves) {
      await cliente.query('SAVEPOINT chave');
      try {
        await cliente.query(`ALTER TABLE ${c.tabela} ADD CONSTRAINT ${aspas(c.nome)} ${c.definicao}`);
        await cliente.query('RELEASE SAVEPOINT chave');
      } catch (erro) {
        if (erro.code !== '23503') throw erro;
        await cliente.query('ROLLBACK TO SAVEPOINT chave');
        orfaos.push(`${c.tabela}: ${erro.detail}`);
      }
    }
    if (orfaos.length) throw new Error(`Vinculos quebrados na origem:\n  ${orfaos.join('\n  ')}`);

    // Somas em centavos por rede e unidade, calculadas em cada banco.
    for (const [t, c] of [['mensalidade', 'valor_cobrado'], ['pagamento', 'valor_pago'], ['venda_produto', 'valor_total'], ['conta_financeira', 'valor']]) {
      const sql = (inteiro) => `SELECT tenant_id, unit_id, COUNT(*) AS linhas, SUM(CAST(ROUND(${c} * 100) AS ${inteiro})) AS centavos FROM ${t} GROUP BY tenant_id, unit_id ORDER BY tenant_id, unit_id`;
      const num = (r) => ({ tenant_id: Number(r.tenant_id), unit_id: Number(r.unit_id), linhas: Number(r.linhas), centavos: Number(r.centavos) });
      const a = (await sqlite.all(sql('INTEGER'))).map(num);
      const b = (await cliente.query(sql('BIGINT'))).rows.map(num);
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${t}.${c}: as somas nao batem\n  origem  ${JSON.stringify(a)}\n  destino ${JSON.stringify(b)}`);
      relatorio.somas.push({ tabela: t, coluna: c, por_unidade: a });
    }
    await cliente.query('COMMIT');
    await cliente.query('ANALYZE');
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    await sqlite?.close();
    await cliente.end().catch(() => {});
    await fs.promises.rm(pasta, { recursive: true, force: true });
  }
  relatorio.duracao_ms = Date.now() - inicio;
  const saida = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../../backups'));
  await fs.promises.mkdir(saida, { recursive: true });
  const arquivo = path.join(saida, `migracao-${relatorio.iniciada_em.replace(/[:.]/g, '-')}.json`);
  await fs.promises.writeFile(arquivo, JSON.stringify(relatorio, null, 2));
  const total = relatorio.tabelas.reduce((n, t) => n + t.linhas, 0);
  console.log(`Copia concluida e conferida: ${total} linhas em ${relatorio.tabelas.length} tabelas, ${(relatorio.duracao_ms / 1000).toFixed(1)} s.`);
  for (const s of relatorio.somas) for (const u of s.por_unidade) console.log(`  ${s.tabela}, unidade ${u.unit_id}: ${u.linhas} linhas, R$ ${(u.centavos / 100).toFixed(2)}`);
  if (relatorio.vazios_viraram_nulo) console.log(`  ${relatorio.vazios_viraram_nulo} campo(s) numerico(s) com texto vazio viraram nulo.`);
  console.log(`Relatorio: ${arquivo}`);
  return relatorio;
}

copiar().catch((erro) => { console.error(`Nada foi gravado no destino. ${erro.message}`); process.exitCode = 1; });

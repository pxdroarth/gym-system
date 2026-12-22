// Consultas ao catalogo do banco usadas pelas migracoes (22/12/2026).
// Unico lugar que conhece sqlite_master / information_schema.
const { runGet, runExecute, dialeto } = require('../dbHelper');

const ehPostgres = () => dialeto === 'postgres';

async function tableExists(tableName) {
  const row = ehPostgres()
    ? await runGet('SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?', [tableName])
    : await runGet("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [tableName]);
  return Boolean(row);
}

async function columnExists(tableName, columnName) {
  const row = ehPostgres()
    ? await runGet('SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?', [tableName, columnName.toLowerCase()])
    : await runGet('SELECT name FROM pragma_table_info(?) WHERE LOWER(name) = ?', [tableName, columnName.toLowerCase()]);
  return Boolean(row);
}

async function addColumnIfMissing(tableName, columnDefinition) {
  if (!(await tableExists(tableName))) return;
  const columnName = columnDefinition.split(/\s+/)[0];
  if (!(await columnExists(tableName, columnName))) {
    await runExecute(`ALTER TABLE ${tableName} ADD COLUMN ${columnDefinition}`);
  }
}

module.exports = { tableExists, columnExists, addColumnIfMissing, ehPostgres };

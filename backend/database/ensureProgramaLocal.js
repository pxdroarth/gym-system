// Programa local da academia (23/12/2026, ADR-001 e ADR-003): cada computador da
// recepcao tem uma chave propria, que a central pode cancelar.
// No PostgreSQL o mesmo esquema esta em postgres/005_programa_local.sql.
const { runExecute } = require('../dbHelper');

const TABELAS = [
  `CREATE TABLE IF NOT EXISTS programa_local (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    unit_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    chave_hash TEXT NOT NULL,
    chave_final TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ativo',
    versao TEXT,
    sistema TEXT,
    pendentes INTEGER NOT NULL DEFAULT 0,
    visto_em TEXT,
    copia_em TEXT,
    criado_por_nome TEXT,
    criado_em TEXT NOT NULL,
    cancelado_em TEXT,
    FOREIGN KEY (tenant_id) REFERENCES tenant(id),
    FOREIGN KEY (unit_id) REFERENCES unit(id)
  )`,
];

const INDICES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_programa_local_chave ON programa_local (chave_hash)',
  'CREATE INDEX IF NOT EXISTS idx_programa_local_unidade ON programa_local (tenant_id, unit_id, status)',
];

module.exports = async function ensureProgramaLocal() {
  for (const sql of [...TABELAS, ...INDICES]) await runExecute(sql);
};
Object.assign(module.exports, { TABELAS, INDICES });

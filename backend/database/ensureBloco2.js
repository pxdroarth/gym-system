// Esquema do bloco 2 (22/12/2026): tentativas de login, acesso da conta master
// com motivo, erros para a verificacao de logs e central de integracoes.
// No PostgreSQL o mesmo esquema esta em postgres/004_bloco2.sql.
const { runExecute } = require('../dbHelper');
const { addColumnIfMissing } = require('./schemaUtil');

const TABELAS = [
  `CREATE TABLE IF NOT EXISTS login_tentativa (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login TEXT NOT NULL,
    ip TEXT,
    sucesso INTEGER NOT NULL DEFAULT 0,
    criada_em TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS suporte_acesso (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL,
    session_id INTEGER NOT NULL,
    tenant_id INTEGER NOT NULL,
    motivo TEXT NOT NULL,
    criado_em TEXT NOT NULL,
    expira_em TEXT NOT NULL,
    FOREIGN KEY (usuario_id) REFERENCES usuario_interno(id),
    FOREIGN KEY (tenant_id) REFERENCES tenant(id)
  )`,
  `CREATE TABLE IF NOT EXISTS erro_sistema (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    criado_em TEXT NOT NULL,
    correlation_id TEXT,
    metodo TEXT,
    rota TEXT,
    nome TEXT,
    mensagem TEXT
  )`,
];

const COLUNAS = [
  ['usuario_interno', 'trocar_senha INTEGER NOT NULL DEFAULT 0'],
  ['access_devices', 'modelo TEXT'],
  ['access_devices', 'ip TEXT'],
  ['access_devices', 'porta INTEGER'],
  ['access_devices', "sentido TEXT NOT NULL DEFAULT 'entrada'"],
  ['access_devices', 'chave_hash TEXT'],
  ['access_devices', 'chave_final TEXT'],
  ['access_devices', 'simulado_fora INTEGER NOT NULL DEFAULT 0'],
  ['access_credentials', 'device_id INTEGER'],
  ['access_credentials', 'identificador_final TEXT'],
  ['access_credentials', 'consentimento_em TEXT'],
  ['access_credentials', 'registrado_por_nome TEXT'],
  ['access_events', 'aluno_id INTEGER'],
  ['access_events', 'sentido TEXT'],
  ['access_events', 'teste INTEGER NOT NULL DEFAULT 0'],
];

const INDICES = [
  'CREATE INDEX IF NOT EXISTS idx_login_tentativa_login ON login_tentativa (login, criada_em)',
  'CREATE INDEX IF NOT EXISTS idx_login_tentativa_ip ON login_tentativa (ip, criada_em)',
  'CREATE INDEX IF NOT EXISTS idx_suporte_acesso_sessao ON suporte_acesso (session_id, tenant_id, expira_em)',
  'CREATE INDEX IF NOT EXISTS idx_erro_sistema_criado ON erro_sistema (criado_em)',
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_access_devices_chave ON access_devices (chave_hash) WHERE chave_hash IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS idx_access_events_aluno ON access_events (aluno_id)',
];

module.exports = async function ensureBloco2() {
  for (const sql of TABELAS) await runExecute(sql);
  for (const [tabela, coluna] of COLUNAS) await addColumnIfMissing(tabela, coluna);
  for (const sql of INDICES) await runExecute(sql);
};
Object.assign(module.exports, { TABELAS, COLUNAS, INDICES });

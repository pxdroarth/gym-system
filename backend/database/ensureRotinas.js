// Rotinas do sistema (bloco de 22/12/2026): uma linha por execucao. O indice
// unico garante uma execucao agendada por dia, mesmo com duas APIs no ar.
const { runExecute } = require('../dbHelper');

module.exports = async function ensureRotinas() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS rotina_execucao (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rotina TEXT NOT NULL,
      origem TEXT NOT NULL CHECK (origem IN ('agendada', 'manual')),
      dia TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('executando', 'ok', 'achados', 'falhou')),
      tentativas INTEGER NOT NULL DEFAULT 1,
      iniciada_em TEXT NOT NULL,
      terminada_em TEXT,
      duracao_ms INTEGER,
      resumo TEXT,
      detalhe_json TEXT,
      executada_por_nome TEXT
    )
  `);
  await runExecute("CREATE UNIQUE INDEX IF NOT EXISTS uq_rotina_dia ON rotina_execucao (rotina, dia) WHERE origem = 'agendada'");
  await runExecute('CREATE INDEX IF NOT EXISTS idx_rotina_inicio ON rotina_execucao (rotina, id)');
};

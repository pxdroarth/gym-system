// FIN-09 (bloco de 22/12/2026): fornecedor, parcelas, recorrencia mensal e
// comprovante das contas. Aditivo e idempotente.
const { runExecute } = require('../dbHelper');
const { addColumnIfMissing } = require('./schemaUtil');

module.exports = async function ensureContasPagar() {
  // Cadastro da Rede, como o plano de contas: as unidades compartilham.
  await runExecute(`
    CREATE TABLE IF NOT EXISTS fornecedor (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      nome TEXT NOT NULL,
      nome_busca TEXT NOT NULL,
      documento TEXT,
      telefone TEXT,
      email TEXT,
      observacao TEXT,
      ativo INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id)
    )
  `);
  await runExecute('CREATE UNIQUE INDEX IF NOT EXISTS uq_fornecedor_nome ON fornecedor (tenant_id, nome_busca)');
  // Serie: compra parcelada (todas as parcelas nascem juntas) ou conta que
  // volta todo mes (a rotina gera ate o fim do mes seguinte).
  await runExecute(`
    CREATE TABLE IF NOT EXISTS conta_serie (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      modo TEXT NOT NULL CHECK (modo IN ('parcelada', 'mensal')),
      descricao TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('receita', 'despesa')),
      valor REAL NOT NULL,
      parcelas INTEGER,
      dia_vencimento INTEGER NOT NULL,
      inicio TEXT NOT NULL,
      fim TEXT,
      fornecedor_id INTEGER,
      plano_contas_id INTEGER,
      documento TEXT,
      observacao TEXT,
      status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'encerrada')),
      criado_por TEXT,
      criado_por_nome TEXT,
      criado_em TEXT NOT NULL,
      encerrado_por_nome TEXT,
      encerrado_em TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id),
      FOREIGN KEY (unit_id) REFERENCES unit(id),
      FOREIGN KEY (fornecedor_id) REFERENCES fornecedor(id)
    )
  `);
  for (const coluna of ['fornecedor_id INTEGER', 'documento TEXT', 'serie_id INTEGER', 'parcela INTEGER', 'parcelas INTEGER']) {
    await addColumnIfMissing('conta_financeira', coluna);
  }
  // Uma conta por parcela da serie, inclusive as excluidas: a rotina nao recria
  // o mes que alguem apagou.
  await runExecute('CREATE UNIQUE INDEX IF NOT EXISTS uq_conta_serie_parcela ON conta_financeira (serie_id, parcela) WHERE serie_id IS NOT NULL');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_conta_fornecedor ON conta_financeira (fornecedor_id)');
  // O arquivo fica fora de /uploads (que e publico) e so sai por rota com sessao.
  await runExecute(`
    CREATE TABLE IF NOT EXISTS conta_anexo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      conta_id INTEGER NOT NULL,
      nome TEXT NOT NULL,
      arquivo TEXT NOT NULL,
      mime TEXT NOT NULL,
      tamanho INTEGER NOT NULL,
      enviado_por TEXT,
      enviado_por_nome TEXT,
      enviado_em TEXT NOT NULL,
      removido_em TEXT,
      FOREIGN KEY (conta_id) REFERENCES conta_financeira(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_conta_anexo_conta ON conta_anexo (conta_id)');
};

// Bloco de 22/12/2026 · listas rapidas: colunas de apoio e indices para busca,
// filtro e pagina feitos no banco. Tudo aditivo e idempotente.
const { runQuery, runExecute, runTransaction } = require('../dbHelper');
const { addColumnIfMissing } = require('./schemaUtil');
const { diaHoraLocal } = require('../utils/dataLocal');
const { normalizarBusca } = require('../utils/busca');

// Entrada: dia e hora no fuso da academia (como data_operacao da venda, FIN-11)
// e o operador que registrou (decisao do dono de 22/12/2026).
async function ensureAcessoConsulta() {
  await addColumnIfMissing('acesso', 'data_operacao TEXT');
  await addColumnIfMissing('acesso', 'hora_operacao INTEGER');
  await addColumnIfMissing('acesso', 'operador_id TEXT');
  await addColumnIfMissing('acesso', 'operador_nome TEXT');
  const pendentes = await runQuery('SELECT id, data_hora FROM acesso WHERE data_operacao IS NULL AND data_hora IS NOT NULL');
  if (pendentes.length) {
    await runTransaction(async (tx) => {
      for (const { id, data_hora: dataHora } of pendentes) {
        const local = diaHoraLocal(dataHora);
        if (local) await tx.run('UPDATE acesso SET data_operacao = ?, hora_operacao = ? WHERE id = ?', [local.dia, local.hora, id]);
      }
    });
  }
  // As liberacoes manuais antigas tem o operador na auditoria.
  const manuais = await runQuery(
    `SELECT ac.id, al.actor_id, al.actor_name FROM audit_log al JOIN acesso ac ON CAST(ac.id AS TEXT) = al.record_id
     WHERE al.action = 'acesso_liberado_manual' AND al.record_type = 'acesso' AND ac.operador_nome IS NULL AND al.actor_name IS NOT NULL`
  );
  for (const m of manuais) {
    await runExecute('UPDATE acesso SET operador_id = ?, operador_nome = ? WHERE id = ?', [m.actor_id, m.actor_name, m.id]);
  }
}

async function ensureAlunoBusca() {
  await addColumnIfMissing('aluno', 'nome_busca TEXT');
  const pendentes = await runQuery('SELECT id, nome FROM aluno WHERE nome_busca IS NULL');
  if (!pendentes.length) return;
  await runTransaction(async (tx) => {
    for (const a of pendentes) await tx.run('UPDATE aluno SET nome_busca = ? WHERE id = ?', [normalizarBusca(a.nome), a.id]);
  });
}

const INDICES = [
  'idx_acesso_unidade_dia ON acesso (tenant_id, unit_id, data_operacao)',
  'idx_acesso_aluno ON acesso (aluno_id, tenant_id, unit_id, data_hora)',
  'idx_aluno_unidade_busca ON aluno (tenant_id, unit_id, nome_busca)',
  'idx_mensalidade_aluno ON mensalidade (aluno_id, tenant_id, unit_id, vencimento)',
  'idx_mensalidade_unidade_vencimento ON mensalidade (tenant_id, unit_id, vencimento)',
  'idx_pagamento_unidade_data ON pagamento (tenant_id, unit_id, data_pagamento)',
  'idx_conta_financeira_unidade_data ON conta_financeira (tenant_id, unit_id, data_lancamento)',
  'idx_conta_financeira_origem ON conta_financeira (tenant_id, unit_id, origem, origem_id)',
  'idx_plano_associado_aluno ON plano_associado (aluno_id, tenant_id, unit_id)',
  'idx_plano_associado_responsavel ON plano_associado (responsavel_id)',
  'idx_audit_log_unidade ON audit_log (tenant_id, unit_id, id)',
  'idx_audit_log_registro ON audit_log (record_type, record_id)',
];

module.exports = async function ensureConsultas() {
  await ensureAlunoBusca();
  await ensureAcessoConsulta();
  for (const indice of INDICES) await runExecute(`CREATE INDEX IF NOT EXISTS ${indice}`);
};

// Conferencia diaria do caixa (22/12/2026): o que ficou por resolver num dia.
// A mesma conta alimenta a rotina da madrugada (todas as unidades, so contagens)
// e o cartao da tela Caixas (a unidade de quem abriu, com valores).
const { runQuery, runGet } = require('../dbHelper');
const { deCentavos } = require('../utils/dinheiro');
const { conferenciaDoPeriodo } = require('./ConferenciaMeiosService');

async function conferirDia(scope, dia, db = { all: runQuery, get: runGet }) {
  const escopo = [scope.tenant_id, scope.unit_id];
  const { caixa_obrigatorio: obrigatorio } = await db.get('SELECT caixa_obrigatorio FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
  const abertos = await db.all("SELECT id, operador_nome, data_operacao FROM caixa_sessao WHERE tenant_id = ? AND unit_id = ? AND status = 'aberto' AND data_operacao <= ? ORDER BY id", [...escopo, dia]);
  const diferencas = await db.all(
    'SELECT id, operador_nome, data_operacao, diferenca_total_centavos FROM caixa_sessao WHERE tenant_id = ? AND unit_id = ? AND data_operacao = ? AND tem_diferenca = 1 AND conferido_em IS NULL ORDER BY id', [...escopo, dia]
  );
  // Soma dos caixas x conferencia por meio: o que sobra e o que entrou fora de um caixa.
  const fora = await db.get(
    `SELECT COUNT(*) AS n, COALESCE(SUM(centavos), 0) AS centavos FROM (
       SELECT p.valor_centavos AS centavos FROM venda_pagamento p JOIN venda_produto v ON v.id = p.venda_id
        WHERE p.tenant_id = ? AND p.unit_id = ? AND p.caixa_id IS NULL AND p.tipo = 'recebimento' AND v.deleted_at IS NULL AND COALESCE(v.data_operacao, DATE(v.data_venda)) = ?
       UNION ALL
       SELECT CAST(ROUND(valor_pago * 100) AS INTEGER) + COALESCE(multa_centavos, 0) + COALESCE(juros_centavos, 0) FROM pagamento
        WHERE tenant_id = ? AND unit_id = ? AND caixa_id IS NULL AND forma_pagamento IS NOT NULL AND DATE(data_pagamento) = ?
     ) AS recebidos`, [...escopo, dia, ...escopo, dia]
  );
  const meios = await conferenciaDoPeriodo(db, dia, dia, scope);
  const semMeio = Object.values(meios.sem_meio_registrado).reduce((t, x) => t + x.quantidade, 0);
  const itens = [
    { tipo: 'caixa_aberto', quantidade: abertos.length, caixas: abertos.map((c) => ({ id: c.id, operador: c.operador_nome, dia: c.data_operacao })) },
    { tipo: 'diferenca_nao_conferida', quantidade: diferencas.length, caixas: diferencas.map((c) => ({ id: c.id, operador: c.operador_nome, dia: c.data_operacao, diferenca: deCentavos(Number(c.diferenca_total_centavos || 0)) })) },
    { tipo: 'sem_meio', quantidade: semMeio },
    ...(Number(obrigatorio) === 1 ? [{ tipo: 'fora_do_caixa', quantidade: Number(fora.n), valor: deCentavos(Number(fora.centavos)) }] : []),
  ].filter((i) => i.quantidade > 0);
  return { dia, ok: itens.length === 0, itens, total: meios.total };
}

const ROTULOS = { caixa_aberto: 'caixa(s) sem encerrar', diferenca_nao_conferida: 'diferença(s) sem conferência', sem_meio: 'movimento(s) sem meio de pagamento', fora_do_caixa: 'recebimento(s) fora do caixa' };

// Para a rotina: sem valores nem nomes de pessoas, que a conta master nao deve ver sem motivo.
async function conferirTodas(dia) {
  const unidades = await runQuery("SELECT u.id, u.tenant_id, u.nome, t.nome AS rede FROM unit u JOIN tenant t ON t.id = u.tenant_id WHERE u.status = 'ativa' AND t.status = 'ativo' ORDER BY u.id");
  const achados = [];
  for (const u of unidades) {
    const c = await conferirDia({ tenant_id: Number(u.tenant_id), unit_id: Number(u.id) }, dia);
    if (!c.ok) achados.push({ id: `unidade_${u.id}`, titulo: `${u.rede} · ${u.nome}`, criticidade: 'atenção', total: c.itens.reduce((t, i) => t + i.quantidade, 0), descricao: c.itens.map((i) => `${i.quantidade} ${ROTULOS[i.tipo]}`).join(', ') });
  }
  return { unidades: unidades.length, achados };
}

module.exports = { conferirDia, conferirTodas };

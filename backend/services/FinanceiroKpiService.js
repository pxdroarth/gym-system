const db = require('../dbHelper');
const { obterIntervaloPorPeriodo } = require('../routes/helpers/periodoHelper');

function number(value) {
  return Number(value || 0);
}

function scopeSql(scope, alias = '') {
  if (!scope?.tenant_id || !scope?.unit_id) return { clause: '', params: [] };
  const prefix = alias ? `${alias}.` : '';
  return {
    clause: ` AND ${prefix}tenant_id = ? AND ${prefix}unit_id = ?`,
    params: [scope.tenant_id, scope.unit_id],
  };
}

async function somarPagamentoMensalidades(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT COALESCE(SUM(valor_pago), 0) AS total
    FROM pagamento
    WHERE data_pagamento IS NOT NULL
      AND DATE(data_pagamento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return number(row?.total);
}

async function somarMensalidadesPagasLegadas(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope, 'm');
  const row = await db.runGet(`
    SELECT COALESCE(SUM(m.valor_cobrado), 0) AS total
    FROM mensalidade m
    WHERE m.status = 'pago'
      AND COALESCE(m.deleted_at, '') = ''
      AND NOT EXISTS (
        SELECT 1
        FROM pagamento p
        WHERE p.mensalidade_id = m.id
          AND p.data_pagamento IS NOT NULL
      )
      AND m.vencimento IS NOT NULL
      AND m.vencimento != '0000-00-00'
      AND DATE(COALESCE(m.updated_at, m.vencimento)) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return number(row?.total);
}

async function somarVendasRecebidas(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT COALESCE(SUM(COALESCE(valor_total, quantidade * preco_unitario)), 0) AS total
    FROM venda_produto
    WHERE COALESCE(deleted_at, '') = ''
      AND COALESCE(data_operacao, DATE(data_venda)) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return number(row?.total);
}

async function somarReceitasFinanceirasAvulsas(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT COALESCE(SUM(valor), 0) AS total
    FROM conta_financeira
    WHERE COALESCE(deleted_at, '') = ''
      AND tipo = 'receita'
      AND status = 'pago'
      AND (
        origem IS NULL
        OR origem = 'conta_financeira'
        OR origem = 'reversao_controlada'
      )
      AND DATE(data_lancamento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return number(row?.total);
}

// FIN-10: multa e juros recebidos, pela data do pagamento.
async function somarEncargosRecebidos(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT COALESCE(SUM(valor), 0) AS total
    FROM conta_financeira
    WHERE COALESCE(deleted_at, '') = ''
      AND tipo = 'receita'
      AND status = 'pago'
      AND origem = 'encargo_atraso'
      AND DATE(data_lancamento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return number(row?.total);
}

async function obterDespesas(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'pago' THEN valor ELSE 0 END), 0) AS pagas,
      COALESCE(SUM(CASE WHEN status = 'pendente' THEN valor ELSE 0 END), 0) AS pendentes
    FROM conta_financeira
    WHERE COALESCE(deleted_at, '') = ''
      AND tipo = 'despesa'
      AND (
        origem IS NULL
        OR origem = 'conta_financeira'
        OR origem = 'reversao_controlada'
      )
      AND DATE(data_lancamento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return {
    pagas: number(row?.pagas),
    pendentes: number(row?.pendentes),
  };
}

// L04 sublote G: ajustes de estorno de baixa com mes fechado ficam em
// "Estornos e ajustes", fora das receitas e despesas comuns, pela data do
// ajuste. Entram no saldo do periodo.
async function somarEstornosAjustes(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT
      COALESCE(SUM(CASE WHEN tipo = 'receita' THEN valor ELSE 0 END), 0) AS entradas,
      COALESCE(SUM(CASE WHEN tipo = 'despesa' THEN valor ELSE 0 END), 0) AS saidas
    FROM conta_financeira
    WHERE COALESCE(deleted_at, '') = ''
      AND status = 'pago'
      AND origem = 'ajuste_estorno_baixa'
      AND DATE(data_lancamento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);
  const entradas = number(row?.entradas);
  const saidas = number(row?.saidas);
  return { entradas, saidas, liquido: Math.round((entradas - saidas) * 100) / 100 };
}

async function obterReceitasAReceber(dataInicio, dataFim, scope) {
  const scoped = scopeSql(scope);
  const row = await db.runGet(`
    SELECT COALESCE(SUM(valor_cobrado), 0) AS a_receber,
           COUNT(DISTINCT aluno_id) AS clientes_pendentes
    FROM mensalidade
    WHERE status IN ('em_aberto', 'parcial')
      AND COALESCE(deleted_at, '') = ''
      AND vencimento IS NOT NULL
      AND vencimento != '0000-00-00'
      AND DATE(vencimento) BETWEEN DATE(?) AND DATE(?)
      ${scoped.clause}
  `, [dataInicio, dataFim, ...scoped.params]);

  return {
    aReceber: number(row?.a_receber),
    clientesPendentes: number(row?.clientes_pendentes),
  };
}

async function calcularKpisFinanceiros({ periodo = 'mensal', data_inicio, data_fim } = {}, scope = null) {
  const { dataInicio, dataFim } = obterIntervaloPorPeriodo(periodo, data_inicio, data_fim);

  const [
    pagamentosMensalidades,
    mensalidadesLegadas,
    vendasRecebidas,
    receitasAvulsas,
    despesas,
    pendencias,
    ajustes,
    encargos,
  ] = await Promise.all([
    somarPagamentoMensalidades(dataInicio, dataFim, scope),
    somarMensalidadesPagasLegadas(dataInicio, dataFim, scope),
    somarVendasRecebidas(dataInicio, dataFim, scope),
    somarReceitasFinanceirasAvulsas(dataInicio, dataFim, scope),
    obterDespesas(dataInicio, dataFim, scope),
    obterReceitasAReceber(dataInicio, dataFim, scope),
    somarEstornosAjustes(dataInicio, dataFim, scope),
    somarEncargosRecebidos(dataInicio, dataFim, scope),
  ]);

  const mensalidadesRecebidas = pagamentosMensalidades + mensalidadesLegadas;
  const receitaRealTotal = Math.round((mensalidadesRecebidas + vendasRecebidas + receitasAvulsas + encargos) * 100) / 100;
  const lucroReal = Math.round((receitaRealTotal - despesas.pagas + ajustes.liquido) * 100) / 100;

  return {
    mensalidades_recebidas: mensalidadesRecebidas,
    vendas_recebidas: vendasRecebidas,
    receita_real_total: receitaRealTotal,
    despesas_pagas: despesas.pagas,
    despesas_a_pagar: despesas.pendentes,
    lucro_real: lucroReal,
    saldo_atual: lucroReal,
    a_receber: pendencias.aReceber,
    clientes_pendentes: pendencias.clientesPendentes,
    variacao_mensal: 0,
    periodo_aplicado: {
      periodo,
      data_inicio: dataInicio,
      data_fim: dataFim,
    },
    receitas_avulsas: receitasAvulsas,
    encargos_recebidos: encargos,
    estornos_ajustes: ajustes,
  };
}

module.exports = {
  calcularKpisFinanceiros,
};

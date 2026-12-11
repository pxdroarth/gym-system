// FIN-10 (decisoes do dono de 07 e 08/12/2026): encargos por atraso no
// pagamento de mensalidade.
//
// - Configuravel por unidade e desligado por padrao. Multa e juros ligam
//   separadamente.
// - Multa: percentual unico sobre o valor do pagamento, ate 2% (padrao 2%).
// - Juros: percentual ao mes, pro-rata por dia de atraso (1/30 por dia), ate
//   1% ao mes (padrao 1%). Conta a partir do dia seguinte ao vencimento.
// - Em pagamento parcial, o encargo e calculado sobre o valor de cada pagamento.
// - A recepcao pode dispensar o encargo de um pagamento, com motivo.
// - O encargo entra como receita separada (categoria "Multas e juros") e no
//   caixa e na conferencia pelo mesmo meio do pagamento.
// - No estorno do pagamento, o encargo tambem e devolvido.
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const { runGet, runQuery, runTransaction } = require('../dbHelper');
const { dataLocalISO } = require('../utils/dataLocal');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');

const LIMITES = Object.freeze({ multa_percentual: 2, juros_mensal_percentual: 1 });
const PADRAO = Object.freeze({ multa_ativa: false, multa_percentual: 2, juros_ativo: false, juros_mensal_percentual: 1 });

function clientOrDefault(client) {
  return client || { get: runGet };
}

function exigirEscopo(scope) {
  if (!scope?.tenant_id || !scope?.unit_id) {
    throw new AppError('Escopo de rede/unidade obrigatorio', 500, 'ESCOPO_OBRIGATORIO');
  }
  return scope;
}

function deLinha(unit) {
  const numero = (v, padrao) => (v === null || v === undefined || v === '' ? padrao : Number(v));
  return {
    multa_ativa: Number(unit?.encargo_multa_ativa || 0) === 1,
    multa_percentual: numero(unit?.encargo_multa_percentual, PADRAO.multa_percentual),
    juros_ativo: Number(unit?.encargo_juros_ativo || 0) === 1,
    juros_mensal_percentual: numero(unit?.encargo_juros_mensal_percentual, PADRAO.juros_mensal_percentual),
    limites: LIMITES,
  };
}

async function obterConfig(scope, client = null) {
  exigirEscopo(scope);
  const unit = await clientOrDefault(client).get(
    `SELECT encargo_multa_ativa, encargo_multa_percentual, encargo_juros_ativo, encargo_juros_mensal_percentual
     FROM unit WHERE id = ? AND tenant_id = ?`,
    [scope.unit_id, scope.tenant_id]
  );
  if (!unit) throw new AppError('Unidade nao encontrada', 404, 'UNIDADE_NAO_ENCONTRADA');
  return deLinha(unit);
}

function percentualValido(valor, limite, campo) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0 || n > limite || Math.round(n * 100) !== n * 100) {
    throw new AppError(`${campo} deve ficar entre 0 e ${limite}%, com ate duas casas decimais`, 400, 'ENCARGO_PERCENTUAL_INVALIDO', { campo, limite });
  }
  return n;
}

async function salvarConfig(payload = {}, actor, scope) {
  exigirEscopo(scope);
  const atual = await obterConfig(scope);
  const booleano = (v, padrao) => (v === undefined ? padrao : v === true);
  const nova = {
    multa_ativa: booleano(payload.multa_ativa, atual.multa_ativa),
    multa_percentual: payload.multa_percentual === undefined
      ? atual.multa_percentual
      : percentualValido(payload.multa_percentual, LIMITES.multa_percentual, 'A multa'),
    juros_ativo: booleano(payload.juros_ativo, atual.juros_ativo),
    juros_mensal_percentual: payload.juros_mensal_percentual === undefined
      ? atual.juros_mensal_percentual
      : percentualValido(payload.juros_mensal_percentual, LIMITES.juros_mensal_percentual, 'Os juros'),
  };
  return runTransaction(async (tx) => {
    await tx.run(
      `UPDATE unit SET encargo_multa_ativa = ?, encargo_multa_percentual = ?, encargo_juros_ativo = ?,
              encargo_juros_mensal_percentual = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND tenant_id = ?`,
      [nova.multa_ativa ? 1 : 0, nova.multa_percentual, nova.juros_ativo ? 1 : 0, nova.juros_mensal_percentual, scope.unit_id, scope.tenant_id]
    );
    await AuditService.logAction({
      actor, action: 'configurar_encargos_atraso', module: 'unidades', recordType: 'unit',
      recordId: scope.unit_id, before: atual, after: nova, ...scope,
    }, tx);
    return { ...nova, limites: LIMITES };
  });
}

function diasEntre(inicio, fim) {
  const ms = Date.parse(`${String(fim).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(inicio).slice(0, 10)}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

// Encargos de um pagamento de `valorCentavos` feito em `dataPagamento` para
// uma cobranca que venceu em `vencimento`. Tudo em centavos inteiros.
function calcular(config, { vencimento, dataPagamento, valorCentavos }) {
  const dias = vencimento && dataPagamento ? Math.max(0, diasEntre(vencimento, dataPagamento)) : 0;
  const base = Math.max(0, Number(valorCentavos) || 0);
  const multa = dias > 0 && config.multa_ativa ? Math.round(base * config.multa_percentual / 100) : 0;
  const juros = dias > 0 && config.juros_ativo ? Math.round(base * config.juros_mensal_percentual / 100 * dias / 30) : 0;
  return { dias_atraso: dias, multa_centavos: multa, juros_centavos: juros, total_centavos: multa + juros };
}

function formatar(calculo, valorCentavos) {
  return {
    dias_atraso: calculo.dias_atraso,
    multa: deCentavos(calculo.multa_centavos),
    juros: deCentavos(calculo.juros_centavos),
    encargos: deCentavos(calculo.total_centavos),
    valor: deCentavos(valorCentavos),
    total: deCentavos(valorCentavos + calculo.total_centavos),
  };
}

// Simulacao para a tela de pagamento: valor informado (ou o saldo em aberto)
// pago hoje, no fuso da academia.
async function simular({ mensalidade_id, valor, data_pagamento }, scope) {
  exigirEscopo(scope);
  const MensalidadeService = require('./MensalidadeService');
  const mensalidade = await runGet(
    'SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL',
    [Number(mensalidade_id), scope.tenant_id, scope.unit_id]
  );
  if (!mensalidade) throw new AppError('Mensalidade nao encontrada', 404, 'MENSALIDADE_NAO_ENCONTRADA');
  const config = await obterConfig(scope);
  const saldo = await MensalidadeService.resumoSaldoMensalidade({ get: runGet, all: runQuery }, mensalidade);
  const informado = valor === undefined || valor === null || valor === '' ? saldo.saldoCentavos : paraCentavos(valor);
  if (informado === null || informado < 0) throw new AppError('Valor invalido', 400, 'VALOR_PAGO_INVALIDO');
  const dataPagamento = data_pagamento || dataLocalISO();
  const calculo = calcular(config, { vencimento: mensalidade.vencimento, dataPagamento, valorCentavos: informado });
  return {
    mensalidade_id: mensalidade.id,
    vencimento: mensalidade.vencimento,
    data_pagamento: dataPagamento,
    config,
    ...formatar(calculo, informado),
  };
}

module.exports = {
  LIMITES,
  PADRAO,
  obterConfig,
  salvarConfig,
  calcular,
  formatar,
  simular,
};

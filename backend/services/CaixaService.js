// Caixa do turno por operador (L04, sublote E; decisao 6 de 16/11/2026 e
// decisoes de 27/11/2026).
//
// - Cada pessoa tem no maximo um caixa aberto por unidade. Abre com o troco
//   inicial; registra sangria (retirada) e reforco (entrada de troco) com motivo.
// - Com a exigencia da unidade ligada (unit.caixa_obrigatorio, padrao 1), venda
//   e pagamento de mensalidade so sao registrados com caixa aberto de quem
//   recebe; o recebimento fica vinculado ao caixa. Devolucoes entram no caixa
//   de quem executa, se houver um aberto.
// - No encerramento o operador informa o dinheiro contado e os totais da
//   maquininha, do Pix e da transferencia, sem ver o esperado (contagem cega);
//   o sistema grava esperado, contado e diferenca por meio.
// - Financeiro, admin ou dono conferem a diferenca com explicacao (quem operou
//   nao confere o proprio caixa). Gestor, admin ou dono encerram o caixa de
//   outra pessoa com motivo.
// - No fechamento mensal, caixa aberto ou diferenca nao conferida sao
//   divergencias (ver FechamentoMensalService).
const { runQuery, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const dataLocal = require('../utils/dataLocal');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');
const { PERMISSIONS, roleHasPermission } = require('../constants/userRoles');

const STATUS = Object.freeze({ ABERTO: 'aberto', ENCERRADO: 'encerrado' });
const MEIOS = Object.freeze({
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  transferencia: 'Transferência',
});
const MEIOS_VALORES = Object.freeze(Object.keys(MEIOS));
const TIPOS_MOVIMENTO = Object.freeze(['sangria', 'reforco']);

function exigirEscopo(scope) {
  if (!scope?.tenant_id || !scope?.unit_id) throw new AppError('Escopo de tenant/unidade nao resolvido', 401, 'SCOPE_REQUIRED');
  return scope;
}
function exigirPermissao(actor, permissao) {
  if (!actor?.id || !actor?.role || !roleHasPermission(actor.role, permissao)) {
    throw new AppError('Permissao negada para esta acao', 403, 'PERMISSAO_NEGADA');
  }
}
const mesmaConta = (a, b) => a != null && b != null && String(a) === String(b);

function valorEmCentavos(bruto, codigo, rotulo, { permiteZero = true } = {}) {
  const c = typeof bruto === 'number' || typeof bruto === 'string' ? paraCentavos(bruto) : null;
  if (!Number.isInteger(c) || c < 0 || (!permiteZero && c === 0)) {
    throw new AppError(`${rotulo}: informe um valor ${permiteZero ? 'igual ou maior que zero' : 'maior que zero'}, com no maximo duas casas decimais`, 400, codigo);
  }
  return c;
}

async function exigeCaixa(tx, scope) {
  const unit = await tx.get('SELECT caixa_obrigatorio FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
  return Number(unit?.caixa_obrigatorio ?? 1) === 1;
}

async function caixaAbertoDe(tx, operadorId, scope) {
  if (operadorId == null) return null;
  return tx.get(
    'SELECT * FROM caixa_sessao WHERE tenant_id = ? AND unit_id = ? AND operador_id = ? AND status = ? ORDER BY id DESC LIMIT 1',
    [scope.tenant_id, scope.unit_id, String(operadorId), STATUS.ABERTO]
  );
}

// Recebimento (venda ou pagamento de mensalidade): devolve o caixa aberto de
// quem recebe; sem caixa e com a exigencia ligada, recusa.
async function caixaParaRecebimento(tx, actor, scope) {
  const caixa = await caixaAbertoDe(tx, actor?.id, scope);
  if (caixa) return caixa.id;
  if (await exigeCaixa(tx, scope)) {
    throw new AppError('Abra o seu caixa antes de registrar recebimentos.', 409, 'CAIXA_FECHADO');
  }
  return null;
}

// Devolucao: entra no caixa aberto de quem executa, se houver.
async function caixaParaDevolucao(tx, actor, scope) {
  const caixa = await caixaAbertoDe(tx, actor?.id, scope);
  return caixa ? caixa.id : null;
}

const auditoria = (tx, { actor, action, caixaId, before, after, metadata, scope }) => AuditService.logAction({
  actor,
  action,
  module: 'caixa',
  recordType: 'caixa_sessao',
  recordId: caixaId,
  before,
  after,
  metadata,
  tenant_id: scope.tenant_id,
  unit_id: scope.unit_id,
}, tx);

async function obterCaixa(tx, id, scope) {
  const caixa = await tx.get('SELECT * FROM caixa_sessao WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(id) || 0, scope.tenant_id, scope.unit_id]);
  if (!caixa) throw new AppError('Caixa nao encontrado', 404, 'CAIXA_NAO_ENCONTRADO');
  return caixa;
}

// Esperado por meio, em centavos, a partir dos registros vinculados ao caixa.
// Politica da unidade: diferenca por meio que nao marca o caixa (centavos).
async function diferencaTolerada(tx, scope) {
  if (!scope?.tenant_id || !scope?.unit_id) return 0;
  const reais = await require('./PoliticaService').obter(scope, 'caixa.diferenca_tolerada', tx);
  return Math.round(Number(reais || 0) * 100);
}

async function esperadoDoCaixa(tx, caixa) {
  const id = caixa.id;
  const [pagamentos, vendas, devolucoes, movimentos] = await Promise.all([
    tx.all('SELECT forma_pagamento AS meio, SUM(CAST(ROUND(valor_pago * 100) AS INTEGER) + COALESCE(multa_centavos, 0) + COALESCE(juros_centavos, 0)) AS c, COUNT(*) AS n FROM pagamento WHERE caixa_id = ? GROUP BY forma_pagamento', [id]),
    tx.all(`SELECT meio, tipo, SUM(valor_centavos) AS c, COUNT(*) AS n FROM venda_pagamento WHERE caixa_id = ? GROUP BY meio, tipo`, [id]),
    tx.all('SELECT meio, SUM(valor_centavos) AS c, COUNT(*) AS n FROM pagamento_devolucao WHERE caixa_id = ? GROUP BY meio', [id]),
    tx.all('SELECT tipo, SUM(valor_centavos) AS c, COUNT(*) AS n FROM caixa_movimento WHERE caixa_id = ? GROUP BY tipo', [id]),
  ]);
  const soma = (lista, filtro) => lista.filter(filtro).reduce((s, l) => s + Number(l.c || 0), 0);
  const conta = (lista, filtro) => lista.filter(filtro).reduce((s, l) => s + Number(l.n || 0), 0);
  const reforco = soma(movimentos, (m) => m.tipo === 'reforco');
  const sangria = soma(movimentos, (m) => m.tipo === 'sangria');
  const porMeio = {};
  for (const meio of MEIOS_VALORES) {
    const entrada = soma(pagamentos, (p) => p.meio === meio) + soma(vendas, (v) => v.meio === meio && v.tipo === 'recebimento');
    const saida = soma(vendas, (v) => v.meio === meio && v.tipo === 'devolucao') + soma(devolucoes, (d) => d.meio === meio);
    const extra = meio === 'dinheiro' ? Number(caixa.troco_inicial_centavos || 0) + reforco - sangria : 0;
    porMeio[meio] = {
      entrada,
      saida,
      esperado: entrada - saida + extra,
      lancamentos: conta(pagamentos, (p) => p.meio === meio) + conta(vendas, (v) => v.meio === meio) + conta(devolucoes, (d) => d.meio === meio),
    };
  }
  return { porMeio, reforco, sangria };
}

function json(valor) {
  try { return valor ? JSON.parse(valor) : null; } catch { return null; }
}

function publicar(caixa, { incluirEsperado }) {
  const base = {
    id: caixa.id,
    status: caixa.status,
    operador_id: caixa.operador_id,
    operador_nome: caixa.operador_nome,
    operador_papel: caixa.operador_papel,
    data_operacao: caixa.data_operacao,
    aberto_em: caixa.aberto_em,
    troco_inicial: deCentavos(Number(caixa.troco_inicial_centavos || 0)),
    encerrado_em: caixa.encerrado_em,
    encerrado_por: caixa.encerrado_por,
    encerrado_por_nome: caixa.encerrado_por_nome,
    encerramento_motivo: caixa.encerramento_motivo,
    observacao: caixa.observacao,
    tem_diferenca: Number(caixa.tem_diferenca || 0) === 1,
    diferenca_total: caixa.diferenca_total_centavos == null ? null : deCentavos(Number(caixa.diferenca_total_centavos)),
    conferido_em: caixa.conferido_em,
    conferido_por: caixa.conferido_por,
    conferido_por_nome: caixa.conferido_por_nome,
    conferencia_explicacao: caixa.conferencia_explicacao,
    recalculos: json(caixa.recalculos_json) || [],
  };
  if (incluirEsperado && caixa.status === STATUS.ENCERRADO) base.resultado = json(caixa.resultado_json);
  return base;
}

async function movimentosDo(tx, caixaId) {
  const rows = await tx.all('SELECT * FROM caixa_movimento WHERE caixa_id = ? ORDER BY id', [caixaId]);
  return rows.map((m) => ({
    id: m.id,
    tipo: m.tipo,
    valor: deCentavos(m.valor_centavos),
    motivo: m.motivo,
    registrado_por_nome: m.registrado_por_nome,
    registrado_em: m.registrado_em,
  }));
}

async function abrir(payload = {}, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  const troco = valorEmCentavos(payload.troco_inicial ?? 0, 'CAIXA_TROCO_INVALIDO', 'Troco inicial');
  return runTransaction(async (tx) => {
    const aberto = await caixaAbertoDe(tx, actor.id, scope);
    if (aberto) throw new AppError('Voce ja tem um caixa aberto nesta unidade', 409, 'CAIXA_JA_ABERTO', { caixa_id: aberto.id });
    const agora = new Date().toISOString();
    const r = await tx.run(
      `INSERT INTO caixa_sessao (tenant_id, unit_id, operador_id, operador_nome, operador_papel, status, troco_inicial_centavos, data_operacao, aberto_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scope.tenant_id, scope.unit_id, String(actor.id), actor.name || null, actor.role, STATUS.ABERTO, troco, dataLocal.dataLocalISO(), agora]
    );
    const caixa = await tx.get('SELECT * FROM caixa_sessao WHERE id = ?', [r.lastID]);
    await auditoria(tx, { actor, action: 'abrir_caixa', caixaId: caixa.id, before: null, after: caixa, scope, metadata: { troco_inicial: deCentavos(troco) } });
    return publicar(caixa, { incluirEsperado: false });
  });
}

// Caixa aberto de quem pede, sem o esperado (contagem cega).
async function atual(actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  return runTransaction(async (tx) => {
    const obrigatorio = await exigeCaixa(tx, scope);
    const caixa = await caixaAbertoDe(tx, actor.id, scope);
    if (!caixa) return { caixa: null, obrigatorio };
    const { porMeio } = await esperadoDoCaixa(tx, caixa);
    return {
      obrigatorio,
      caixa: {
        ...publicar(caixa, { incluirEsperado: false }),
        lancamentos: Object.fromEntries(MEIOS_VALORES.map((m) => [m, porMeio[m].lancamentos])),
        movimentos: await movimentosDo(tx, caixa.id),
      },
    };
  });
}

async function registrarMovimento(caixaId, payload = {}, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  const tipo = String(payload.tipo || '').trim();
  if (!TIPOS_MOVIMENTO.includes(tipo)) throw new AppError('Tipo de movimento invalido: use sangria ou reforco', 400, 'CAIXA_MOVIMENTO_TIPO_INVALIDO');
  const valor = valorEmCentavos(payload.valor, 'CAIXA_MOVIMENTO_VALOR_INVALIDO', 'Valor', { permiteZero: false });
  const motivo = String(payload.motivo || '').trim();
  if (motivo.length < 3 || motivo.length > 300) throw new AppError('Informe o motivo do movimento', 400, 'MOTIVO_OBRIGATORIO');
  return runTransaction(async (tx) => {
    const caixa = await obterCaixa(tx, caixaId, scope);
    if (!mesmaConta(caixa.operador_id, actor.id)) throw new AppError('Somente quem abriu o caixa registra movimentos nele', 403, 'CAIXA_DE_OUTRO_OPERADOR');
    if (caixa.status !== STATUS.ABERTO) throw new AppError('Caixa encerrado', 409, 'CAIXA_ENCERRADO');
    if (tipo === 'sangria') {
      const { porMeio } = await esperadoDoCaixa(tx, caixa);
      if (valor > porMeio.dinheiro.esperado) {
        throw new AppError('A sangria passa do dinheiro disponivel no caixa', 422, 'SANGRIA_ACIMA_DO_DISPONIVEL');
      }
    }
    const agora = new Date().toISOString();
    const r = await tx.run(
      `INSERT INTO caixa_movimento (tenant_id, unit_id, caixa_id, tipo, valor_centavos, motivo, registrado_por, registrado_por_nome, registrado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scope.tenant_id, scope.unit_id, caixa.id, tipo, valor, motivo, String(actor.id), actor.name || null, agora]
    );
    await auditoria(tx, {
      actor, action: tipo === 'sangria' ? 'registrar_sangria_caixa' : 'registrar_reforco_caixa', caixaId: caixa.id, scope,
      before: null, after: { movimento_id: r.lastID, tipo, valor: deCentavos(valor), motivo },
      metadata: { tipo, valor: deCentavos(valor), motivo },
    });
    return { id: r.lastID, tipo, valor: deCentavos(valor), motivo, registrado_em: agora };
  });
}

function validarContagem(contagem) {
  if (!contagem || typeof contagem !== 'object') throw new AppError('Informe a contagem de cada meio', 400, 'CAIXA_CONTAGEM_OBRIGATORIA');
  const resultado = {};
  for (const meio of MEIOS_VALORES) {
    if (contagem[meio] === undefined || contagem[meio] === null || contagem[meio] === '') {
      throw new AppError(`Informe o valor de ${MEIOS[meio]} (zero se nao houve)`, 400, 'CAIXA_CONTAGEM_OBRIGATORIA', { meio });
    }
    resultado[meio] = valorEmCentavos(contagem[meio], 'CAIXA_CONTAGEM_INVALIDA', MEIOS[meio]);
  }
  return resultado;
}

async function encerrar(caixaId, payload = {}, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  const contagem = validarContagem(payload.contagem);
  const observacao = payload.observacao == null ? null : String(payload.observacao).trim().slice(0, 500) || null;
  return runTransaction(async (tx) => {
    const caixa = await obterCaixa(tx, caixaId, scope);
    if (caixa.status !== STATUS.ABERTO) throw new AppError('Caixa ja encerrado', 409, 'CAIXA_ENCERRADO');
    const proprio = mesmaConta(caixa.operador_id, actor.id);
    let motivo = null;
    if (!proprio) {
      if (!roleHasPermission(actor.role, PERMISSIONS.CAIXA_ENCERRAR_OUTROS)) {
        throw new AppError('Somente gestor, admin ou dono encerram o caixa de outra pessoa', 403, 'CAIXA_DE_OUTRO_OPERADOR');
      }
      motivo = String(payload.motivo || '').trim();
      if (motivo.length < 3) throw new AppError('Informe o motivo de encerrar o caixa de outra pessoa', 400, 'MOTIVO_OBRIGATORIO');
    }
    const { porMeio, reforco, sangria } = await esperadoDoCaixa(tx, caixa);
    const tolerada = await diferencaTolerada(tx, scope);
    const meios = MEIOS_VALORES.map((meio) => ({
      meio,
      rotulo: MEIOS[meio],
      esperado: deCentavos(porMeio[meio].esperado),
      contado: deCentavos(contagem[meio]),
      diferenca: deCentavos(contagem[meio] - porMeio[meio].esperado),
      _dif: contagem[meio] - porMeio[meio].esperado,
    }));
    const temDiferenca = meios.some((m) => Math.abs(m._dif) > tolerada);
    const difTotal = meios.reduce((s, m) => s + m._dif, 0);
    const resultado = {
      meios: meios.map(({ _dif, ...m }) => m),
      diferenca_tolerada: deCentavos(tolerada),
      troco_inicial: deCentavos(Number(caixa.troco_inicial_centavos || 0)),
      reforcos: deCentavos(reforco),
      sangrias: deCentavos(sangria),
    };
    const agora = new Date().toISOString();
    const r = await tx.run(
      `UPDATE caixa_sessao
       SET status = ?, encerrado_em = ?, encerrado_por = ?, encerrado_por_nome = ?, encerramento_motivo = ?, observacao = ?,
           resultado_json = ?, tem_diferenca = ?, diferenca_total_centavos = ?
       WHERE id = ? AND status = ?`,
      [STATUS.ENCERRADO, agora, String(actor.id), actor.name || null, motivo, observacao,
        JSON.stringify(resultado), temDiferenca ? 1 : 0, difTotal, caixa.id, STATUS.ABERTO]
    );
    if (r.changes !== 1) throw new AppError('Caixa ja encerrado', 409, 'CAIXA_ENCERRADO');
    const depois = await tx.get('SELECT * FROM caixa_sessao WHERE id = ?', [caixa.id]);
    await auditoria(tx, {
      actor, action: proprio ? 'encerrar_caixa' : 'encerrar_caixa_de_outro', caixaId: caixa.id, scope, before: caixa, after: depois,
      metadata: { resultado, tem_diferenca: temDiferenca, motivo },
    });
    return publicar(depois, { incluirEsperado: true });
  });
}

async function conferir(caixaId, payload = {}, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_CONFERIR);
  const explicacao = String(payload.explicacao || '').trim();
  if (explicacao.length < 3 || explicacao.length > 500) throw new AppError('Explique a diferenca do caixa', 400, 'CAIXA_EXPLICACAO_OBRIGATORIA');
  return runTransaction(async (tx) => {
    const caixa = await obterCaixa(tx, caixaId, scope);
    if (caixa.status !== STATUS.ENCERRADO) throw new AppError('Encerre o caixa antes de conferir', 409, 'CAIXA_ABERTO');
    if (Number(caixa.tem_diferenca || 0) !== 1) throw new AppError('O caixa fechou sem diferenca', 409, 'CAIXA_SEM_DIFERENCA');
    if (caixa.conferido_em) throw new AppError('Diferenca ja conferida', 409, 'CAIXA_JA_CONFERIDO');
    if (mesmaConta(caixa.operador_id, actor.id)) throw new AppError('Quem operou o caixa nao confere a propria diferenca', 403, 'CAIXA_AUTOCONFERENCIA');
    const agora = new Date().toISOString();
    const r = await tx.run(
      `UPDATE caixa_sessao SET conferido_em = ?, conferido_por = ?, conferido_por_nome = ?, conferencia_explicacao = ?
       WHERE id = ? AND conferido_em IS NULL`,
      [agora, String(actor.id), actor.name || null, explicacao, caixa.id]
    );
    if (r.changes !== 1) throw new AppError('Diferenca ja conferida', 409, 'CAIXA_JA_CONFERIDO');
    const depois = await tx.get('SELECT * FROM caixa_sessao WHERE id = ?', [caixa.id]);
    await auditoria(tx, { actor, action: 'conferir_caixa', caixaId: caixa.id, scope, before: caixa, after: depois, metadata: { explicacao } });
    return publicar(depois, { incluirEsperado: true });
  });
}

function veTodos(actor) {
  return roleHasPermission(actor?.role, PERMISSIONS.CAIXA_CONFERIR) || roleHasPermission(actor?.role, PERMISSIONS.CAIXA_ENCERRAR_OUTROS);
}

async function listar(filtros = {}, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  const params = [scope.tenant_id, scope.unit_id];
  let where = 'WHERE tenant_id = ? AND unit_id = ?';
  if (!veTodos(actor)) {
    where += ' AND operador_id = ?';
    params.push(String(actor.id));
  }
  if (filtros.status === 'pendentes') {
    where += " AND (status = 'aberto' OR (tem_diferenca = 1 AND conferido_em IS NULL))";
  } else if (filtros.status && Object.values(STATUS).includes(filtros.status)) {
    where += ' AND status = ?';
    params.push(filtros.status);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(filtros.data || ''))) {
    where += ' AND data_operacao = ?';
    params.push(filtros.data);
  }
  // Paginacao (16/12/2026): com `pagina`, devolve { data, total, pagina, limite }
  // (padrao 20, maximo 100). Sem `pagina`, a lista simples de antes (ate 200),
  // usada pela tela do caixa do turno e pelos smokes.
  if (filtros.pagina !== undefined) {
    const pagina = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
    const limite = Math.min(100, Math.max(1, Number.parseInt(filtros.limite, 10) || 20));
    const [{ total }] = await runQuery(`SELECT COUNT(*) AS total FROM caixa_sessao ${where}`, params);
    const rows = await runQuery(`SELECT * FROM caixa_sessao ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, limite, (pagina - 1) * limite]);
    return { data: rows.map((c) => publicar(c, { incluirEsperado: true })), total: Number(total || 0), pagina, limite };
  }
  const rows = await runQuery(`SELECT * FROM caixa_sessao ${where} ORDER BY id DESC LIMIT 200`, params);
  return rows.map((c) => publicar(c, { incluirEsperado: true }));
}

async function detalhe(caixaId, actor, scope) {
  scope = exigirEscopo(scope);
  exigirPermissao(actor, PERMISSIONS.CAIXA_OPERAR);
  return runTransaction(async (tx) => {
    const caixa = await obterCaixa(tx, caixaId, scope);
    if (!veTodos(actor) && !mesmaConta(caixa.operador_id, actor.id)) throw new AppError('Caixa nao encontrado', 404, 'CAIXA_NAO_ENCONTRADO');
    return { ...publicar(caixa, { incluirEsperado: true }), movimentos: await movimentosDo(tx, caixa.id) };
  });
}

async function obterPolitica(scope) {
  scope = exigirEscopo(scope);
  const rows = await runQuery('SELECT caixa_obrigatorio FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
  return { caixa_obrigatorio: Number(rows[0]?.caixa_obrigatorio ?? 1) === 1 };
}

async function definirPolitica(obrigatorio, actor, scope) {
  scope = exigirEscopo(scope);
  if (typeof obrigatorio !== 'boolean') throw new AppError('Informe caixa_obrigatorio como verdadeiro ou falso', 400, 'POLITICA_CAIXA_INVALIDA');
  return runTransaction(async (tx) => {
    const before = await tx.get('SELECT caixa_obrigatorio FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
    await tx.run('UPDATE unit SET caixa_obrigatorio = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?',
      [obrigatorio ? 1 : 0, scope.unit_id, scope.tenant_id]);
    await AuditService.logAction({
      actor, action: 'configurar_politica_caixa', module: 'unidades', recordType: 'unit', recordId: scope.unit_id,
      before, after: { caixa_obrigatorio: obrigatorio ? 1 : 0 }, tenant_id: scope.tenant_id, unit_id: scope.unit_id,
    }, tx);
    return { caixa_obrigatorio: obrigatorio };
  });
}

// L04 sublote F: correcao de meio num caixa ja encerrado. Refaz esperado e
// diferenca com os registros atuais e a contagem informada no encerramento; o
// resultado anterior fica em recalculos_json. Caixa aberto nao precisa (o
// esperado e calculado na hora). Devolve null quando nao ha o que recalcular.
async function recalcularEncerrado(tx, caixaId, { motivo, actor }, scope) {
  const caixa = await tx.get('SELECT * FROM caixa_sessao WHERE id = ? AND tenant_id = ? AND unit_id = ?', [caixaId, scope.tenant_id, scope.unit_id]);
  if (!caixa || caixa.status !== STATUS.ENCERRADO) return null;
  const anterior = json(caixa.resultado_json);
  if (!anterior?.meios) return null;
  const contado = Object.fromEntries(anterior.meios.map((m) => [m.meio, paraCentavos(m.contado) ?? 0]));
  const { porMeio } = await esperadoDoCaixa(tx, caixa);
  const meios = MEIOS_VALORES.map((meio) => {
    const dif = (contado[meio] || 0) - porMeio[meio].esperado;
    return { meio, rotulo: MEIOS[meio], esperado: deCentavos(porMeio[meio].esperado), contado: deCentavos(contado[meio] || 0), diferenca: deCentavos(dif), _dif: dif };
  });
  const tolerada = await diferencaTolerada(tx, scope);
  const temDiferenca = meios.some((m) => Math.abs(m._dif) > tolerada);
  const difTotal = meios.reduce((s, m) => s + m._dif, 0);
  const resultado = { ...anterior, meios: meios.map(({ _dif, ...m }) => m), diferenca_tolerada: deCentavos(tolerada) };
  const historico = json(caixa.recalculos_json) || [];
  historico.push({
    em: new Date().toISOString(),
    motivo,
    por: actor?.id != null ? String(actor.id) : null,
    por_nome: actor?.name || null,
    resultado_anterior: anterior,
    diferenca_anterior: caixa.diferenca_total_centavos == null ? null : deCentavos(Number(caixa.diferenca_total_centavos)),
    conferido_antes: Boolean(caixa.conferido_em),
  });
  await tx.run(
    'UPDATE caixa_sessao SET resultado_json = ?, tem_diferenca = ?, diferenca_total_centavos = ?, recalculos_json = ? WHERE id = ?',
    [JSON.stringify(resultado), temDiferenca ? 1 : 0, difTotal, JSON.stringify(historico), caixa.id]
  );
  return {
    caixa_id: caixa.id,
    diferenca_anterior: caixa.diferenca_total_centavos == null ? null : deCentavos(Number(caixa.diferenca_total_centavos)),
    diferenca_nova: deCentavos(difTotal),
    tem_diferenca: temDiferenca,
  };
}

// Divergencias de caixa do periodo para o fechamento mensal.
async function divergenciasDoPeriodo(db, inicio, fim, scope) {
  const rows = await db.all(
    `SELECT id, operador_nome, status, tem_diferenca, conferido_em, diferenca_total_centavos, data_operacao
     FROM caixa_sessao
     WHERE tenant_id = ? AND unit_id = ? AND data_operacao BETWEEN ? AND ?
       AND (status = 'aberto' OR (tem_diferenca = 1 AND conferido_em IS NULL))`,
    [scope.tenant_id, scope.unit_id, inicio, fim]
  );
  return rows.map((c) => ({
    tipo: c.status === STATUS.ABERTO ? 'caixa_aberto' : 'caixa_diferenca_nao_conferida',
    modulo: 'caixa',
    registro_id: c.id,
    detalhe: {
      operador: c.operador_nome,
      data_operacao: c.data_operacao,
      diferenca_total: c.diferenca_total_centavos == null ? null : deCentavos(Number(c.diferenca_total_centavos)),
    },
  }));
}

module.exports = {
  STATUS,
  MEIOS,
  MEIOS_VALORES,
  caixaParaRecebimento,
  caixaParaDevolucao,
  abrir,
  atual,
  registrarMovimento,
  encerrar,
  conferir,
  listar,
  detalhe,
  obterPolitica,
  definirPolitica,
  divergenciasDoPeriodo,
  recalcularEncerrado,
};

const { runGet, runExecute, runQuery, runTransaction } = require('../dbHelper');
const { lerPaginacao, clausulaLimite, paramsLimite, paginado } = require('../utils/paginacao');
const AppError = require('../errors/AppError');
const { MENSALIDADE_STATUS, MENSALIDADE_STATUS_VALUES } = require('../constants/domainStates');
const AuditService = require('./AuditService');
const FechamentoMensalService = require('./FechamentoMensalService');
const FinanceiroService = require('./FinanceiroService');
const crypto = require('crypto');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');
const { dataLocalISO } = require('../utils/dataLocal');
const { isPlanoAvulso } = require('./PlanoPolicyService');
const { calcularPreviewContratacaoRenovacao, buscarCoberturaPagaSobreposta } = require('./CoberturaService');

function clientOrDefault(client) {
  return client || { get: runGet, all: runQuery, run: runExecute };
}

function isISODate(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function toMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function startOfCycle(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function buildDueDate(day, baseDateStr) {
  const base = new Date(`${baseDateStr}T12:00:00`);
  const year = base.getFullYear();
  const month = base.getMonth();
  const maxDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const safeDay = Math.min(Math.max(Number(day) || 1, 1), maxDay);
  return new Date(Date.UTC(year, month, safeDay)).toISOString().slice(0, 10);
}

async function validarAlunoCobravel(alunoId, scope = null, client = null) {
  const db = clientOrDefault(client);
  const vinculo = scope?.tenant_id && scope?.unit_id
    ? await db.get('SELECT responsavel_id FROM plano_associado WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? LIMIT 1', [alunoId, scope.tenant_id, scope.unit_id])
    : await db.get('SELECT responsavel_id FROM plano_associado WHERE aluno_id = ? LIMIT 1', [alunoId]);
  if (vinculo) {
    throw new AppError(
      'Aluno vinculado nao pode possuir mensalidade propria. A cobranca deve ser feita no responsavel.',
      400,
      'ALUNO_VINCULADO_NAO_COBRAVEL'
    );
  }
}

function validarStatusMensalidade(status) {
  const statusNormalizado = String(status || MENSALIDADE_STATUS.EM_ABERTO).toLowerCase();
  if (!MENSALIDADE_STATUS_VALUES.includes(statusNormalizado)) {
    throw new AppError(
      `status invalido. Use: ${MENSALIDADE_STATUS_VALUES.join(', ')}`,
      400,
      'MENSALIDADE_STATUS_INVALIDO'
    );
  }
  return statusNormalizado;
}

function isMensalidadeComEfeitoPago(status) {
  return [MENSALIDADE_STATUS.PAGO, MENSALIDADE_STATUS.PARCIAL].includes(String(status || '').toLowerCase());
}

function isLancamentoPago(lancamento) {
  return String(lancamento?.status || '').toLowerCase() === 'pago';
}

async function listarLancamentosDerivadosAtivos(tx, mensalidade, scope = null) {
  const tenantId = scope?.tenant_id || mensalidade.tenant_id || null;
  const unitId = scope?.unit_id || mensalidade.unit_id || null;
  const scoped = tenantId && unitId;
  const params = ['mensalidade', mensalidade.id];

  let sql = `
    SELECT *
    FROM conta_financeira
    WHERE origem = ?
      AND origem_id = ?
      AND deleted_at IS NULL`;

  if (scoped) {
    sql += ' AND tenant_id = ? AND unit_id = ?';
    params.push(tenantId, unitId);
  }

  sql += ' ORDER BY id ASC';
  return tx.all(sql, params);
}

async function neutralizarLancamentosDerivadosCancelaveis(tx, mensalidade, scope = null) {
  const lancamentos = await listarLancamentosDerivadosAtivos(tx, mensalidade, scope);

  if (isMensalidadeComEfeitoPago(mensalidade.status) || lancamentos.some(isLancamentoPago)) {
    throw new AppError(
      'Mensalidade com efeito financeiro pago deve ser revertida pelo fluxo de reversão controlada.',
      409,
      'MENSALIDADE_REQUER_REVERSAO_CONTROLADA'
    );
  }

  for (const lancamento of lancamentos) {
    await FechamentoMensalService.assertPeriodoEditavelPorData(
      lancamento.data_lancamento || mensalidade.vencimento || mensalidade.updated_at,
      'neutralizacao de lancamento financeiro derivado de mensalidade',
      tx,
      scope
    );

    await tx.run(
      'UPDATE conta_financeira SET deleted_at = datetime(\'now\'), updated_at = datetime(\'now\') WHERE id = ?',
      [lancamento.id]
    );
  }
}

async function criarMensalidade(payload = {}, scope = null, client = null) {
  const db = clientOrDefault(client);
  const {
    aluno_id,
    plano_id,
    valor_cobrado,
    desconto_aplicado = 0,
    data_inicio,
    vencimento,
    observacoes = '',
    status = MENSALIDADE_STATUS.EM_ABERTO,
  } = payload;

  if (!aluno_id) throw new AppError('aluno_id e obrigatorio', 400, 'ALUNO_ID_OBRIGATORIO');

  const aluno = scope?.tenant_id && scope?.unit_id
    ? await db.get('SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [aluno_id, scope.tenant_id, scope.unit_id])
    : await db.get('SELECT * FROM aluno WHERE id = ?', [aluno_id]);
  if (!aluno) throw new AppError('Aluno nao encontrado', 404, 'ALUNO_NAO_ENCONTRADO');

  await validarAlunoCobravel(aluno_id, scope, db);

  const planoIdFinal = Number(plano_id || aluno.plano_id);
  if (!planoIdFinal) throw new AppError('plano_id e obrigatorio', 400, 'PLANO_ID_OBRIGATORIO');

  const plano = scope?.tenant_id
    ? await db.get('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [planoIdFinal, scope.tenant_id])
    : await db.get('SELECT * FROM plano WHERE id = ?', [planoIdFinal]);
  if (!plano) throw new AppError('Plano nao encontrado', 400, 'PLANO_NAO_ENCONTRADO');

  const hoje = dataLocalISO();
  const venc = isISODate(vencimento) ? vencimento : buildDueDate(aluno.dia_vencimento, hoje);
  const inicioCiclo = isISODate(data_inicio) ? data_inicio : startOfCycle(venc);
  const dataFim = addDays(inicioCiclo, Math.max(0, Number(plano.duracao_em_dias || 30) - 1));

  const valorBase = toMoney(valor_cobrado ?? plano.valor_base ?? plano.valor);
  if (valorBase === null || valorBase <= 0) {
    throw new AppError('valor_cobrado invalido', 400, 'VALOR_COBRADO_INVALIDO');
  }

  const desconto = toMoney(desconto_aplicado) ?? 0;
  if (desconto < 0) throw new AppError('desconto_aplicado invalido', 400, 'DESCONTO_INVALIDO');
  const valorReferenciaDesconto = toMoney(payload.valor_referencia_desconto ?? valorBase);
  if (valorReferenciaDesconto === null || valorReferenciaDesconto <= 0) {
    throw new AppError('valor_referencia_desconto invalido', 400, 'VALOR_REFERENCIA_DESCONTO_INVALIDO');
  }
  if (desconto >= valorReferenciaDesconto) {
    throw new AppError(
      'desconto_aplicado nao pode ser maior ou igual ao valor de referencia',
      400,
      'DESCONTO_MAIOR_QUE_VALOR'
    );
  }

  const statusNormalizado = validarStatusMensalidade(status);
  await FechamentoMensalService.assertPeriodoEditavelPorData(venc, 'criacao de mensalidade', db, scope);
  const duplicada = await db.get(
    `SELECT id FROM mensalidade
     WHERE aluno_id = ?
       ${scope?.tenant_id && scope?.unit_id ? 'AND tenant_id = ? AND unit_id = ?' : ''}
       AND SUBSTR(vencimento, 1, 7) = SUBSTR(?, 1, 7)
       AND status != ?`,
    scope?.tenant_id && scope?.unit_id
      ? [aluno_id, scope.tenant_id, scope.unit_id, venc, MENSALIDADE_STATUS.CANCELADO]
      : [aluno_id, venc, MENSALIDADE_STATUS.CANCELADO]
  );
  if (duplicada) {
    throw new AppError('Ja existe mensalidade para este aluno neste ciclo', 409, 'MENSALIDADE_DUPLICADA');
  }

  const result = await db.run(
    `INSERT INTO mensalidade
      (aluno_id, plano_id, valor_cobrado, desconto_aplicado, status, data_inicio, data_fim, vencimento, observacoes, tenant_id, unit_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [aluno_id, planoIdFinal, valorBase, desconto, statusNormalizado, inicioCiclo, dataFim, venc, observacoes || '', scope?.tenant_id || aluno.tenant_id || null, scope?.unit_id || aluno.unit_id || null]
  );

  return db.get('SELECT * FROM mensalidade WHERE id = ?', [result.lastID]);
}

// Datas civis em UTC evitam que o fuso do processo altere a ancora do ciclo.
function vencimentoAncorado(data, dia, deslocamento = 0) {
  const [ano, mes] = data.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes + deslocamento, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + deslocamento, Math.min(dia, ultimoDia)))
    .toISOString().slice(0, 10);
}

// FIN-12 (decisao do dono, 07/12/2026): se o vencimento proposto cai num mes
// ja fechado, a cobranca vence no primeiro dia do primeiro mes aberto. O ciclo
// coberto (data_inicio e data_fim) e o dia de vencimento do aluno nao mudam.
// Se nenhum mes ate hoje estiver aberto, mantem a data e a emissao recusa (423).
async function vencimentoEmPeriodoAberto(vencimento, hoje, tx, scope) {
  let data = vencimento;
  while (data <= hoje && await FechamentoMensalService.periodoFechadoPorData(data, tx, scope)) {
    const [ano, mes] = data.split('-').map(Number);
    data = new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 10);
  }
  return data <= hoje ? data : vencimento;
}

async function prepararMensalidadePadrao(alunoId, scope, tx, { renovar = false, descontoManual } = {}) {
  if (!Number.isInteger(Number(alunoId)) || Number(alunoId) < 1) {
    throw new AppError('Informe um aluno valido', 400, 'ALUNO_ID_INVALIDO');
  }

  const aluno = await tx.get(
    'SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?',
    [Number(alunoId), scope.tenant_id, scope.unit_id]
  );
  if (!aluno) throw new AppError('Aluno nao encontrado', 404, 'ALUNO_NAO_ENCONTRADO');
  const plano = await tx.get('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [aluno.plano_id, scope.tenant_id]);
  let dia = Number(aluno.dia_vencimento);
  if (aluno.status !== 'ativo' || !plano || !isPlanoAvulso(plano) || !Number.isInteger(dia) || dia < 1 || dia > 31) {
    throw new AppError('Aluno sem plano mensal manual ativo e vencimento valido', 409, 'ALUNO_SEM_PLANO_MENSAL_ATIVO');
  }
  await validarAlunoCobravel(aluno.id, scope, tx);

  const hoje = dataLocalISO();
  // Politica da unidade (10/12/2026): sem o proporcional na primeira
  // matricula, cobra o mes cheio e o vencimento passa a ser o dia da matricula.
  const semHistoricoAinda = !(await tx.get(
    `SELECT id FROM mensalidade WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL
       AND COALESCE(status, '') != ? AND COALESCE(politica_emissao, '') <> 'multa_cancelamento' LIMIT 1`,
    [aluno.id, scope.tenant_id, scope.unit_id, MENSALIDADE_STATUS.CANCELADO]
  ));
  const proRataPrimeira = !semHistoricoAinda
    || await require('./PoliticaService').obter(scope, 'cobranca.prorata_primeira_matricula', tx);
  const diaDaMatricula = Number(hoje.slice(8, 10));
  if (!proRataPrimeira) dia = diaDaMatricula;
  const mesAtual = vencimentoAncorado(hoje, dia);
  const vigente = hoje < mesAtual ? -1 : 0;
  const temCobertura = renovar && await buscarCoberturaPagaSobreposta({
    aluno_id: aluno.id, scope, data_inicio: hoje, data_fim: hoje,
  }, tx);
  const deslocamento = vigente + (temCobertura ? 1 : 0);
  const inicioCiclo = vencimentoAncorado(hoje, dia, deslocamento);
  // Cancelamento aprovado (10/12/2026): nenhum ciclo depois da data em que vale.
  if (aluno.cancelamento_efetivo_em && inicioCiclo > aluno.cancelamento_efetivo_em) {
    throw new AppError(`Aluno com cancelamento em ${aluno.cancelamento_efetivo_em}: sem novas cobranças`, 409, 'ALUNO_COM_CANCELAMENTO');
  }
  const proximoVencimento = vencimentoAncorado(hoje, dia, deslocamento + 1);
  const fimCiclo = new Date(Date.parse(proximoVencimento) - 86400000).toISOString().slice(0, 10);
  const fimPago = temCobertura?.data_fim?.slice(0, 10);
  // Na transição, só a parte ainda descoberta do próximo ciclo pode ser cobrada.
  const inicioTransicao = fimPago && fimPago >= inicioCiclo && fimPago < fimCiclo
    ? new Date(Date.parse(fimPago) + 86400000).toISOString().slice(0, 10)
    : null;

  const parametros = [aluno.id, scope.tenant_id, scope.unit_id];
  const anterior = await tx.get(
    `SELECT * FROM mensalidade
     WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL
       AND status != ? AND COALESCE(politica_emissao, '') <> 'multa_cancelamento'
       AND DATE(COALESCE(NULLIF(NULLIF(data_inicio, ''), '0000-00-00'), vencimento)) <= DATE(?)
       AND DATE(COALESCE(NULLIF(NULLIF(data_fim, ''), '0000-00-00'), vencimento)) >= DATE(?)
     ORDER BY id DESC LIMIT 1`,
    [...parametros, MENSALIDADE_STATUS.CANCELADO, fimCiclo, inicioTransicao || inicioCiclo]
  );
  if (anterior) {
    const saldo = await resumoSaldoMensalidade(tx, anterior);
    return {
      existente: anterior,
      preview: {
        aluno_id: aluno.id, plano_id: anterior.plano_id, tipo_cobranca: 'AVULSO_MENSAL',
        data_inicio: anterior.data_inicio || anterior.vencimento,
        data_fim: anterior.data_fim || anterior.vencimento, vencimento: anterior.vencimento,
        valor_base: Number(anterior.valor_cobrado) + Number(anterior.desconto_aplicado || 0),
        valor_cobrado: anterior.valor_cobrado, desconto_aplicado: anterior.desconto_aplicado,
        saldo_em_aberto: saldo.saldo_em_aberto, politica: anterior.politica_emissao || 'cobranca_existente',
        cobranca_existente: true, proximo_vencimento: proximoVencimento,
      },
    };
  }

  // Cobranças canceladas ou excluídas não iniciam o contrato.
  const historico = await tx.get(
    `SELECT id FROM mensalidade
     WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL
       AND COALESCE(status, '') != ? AND COALESCE(politica_emissao, '') <> 'multa_cancelamento'
     LIMIT 1`,
    [...parametros, MENSALIDADE_STATUS.CANCELADO]
  );

  const vespera = new Date(Date.parse(inicioCiclo) - 86400000).toISOString().slice(0, 10);
  const continuidade = historico && await buscarCoberturaPagaSobreposta({
    aluno_id: aluno.id, scope, data_inicio: vespera, data_fim: vespera,
  }, tx);
  const unit = await tx.get('SELECT politica_retorno_mensal FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
  const retorno = historico && !continuidade && !temCobertura;
  const politica = inicioTransicao ? 'transicao_proporcional'
    : temCobertura ? 'renovacao_antecipada'
    : !historico ? (proRataPrimeira ? 'primeira_proporcional' : 'primeira_integral')
    : !retorno ? 'ciclo_integral'
    : unit?.politica_retorno_mensal === 'integral' ? 'retorno_integral' : 'retorno_proporcional';
  const inicio = inicioTransicao
    || (politica === 'primeira_proporcional' || politica === 'retorno_proporcional' ? hoje : inicioCiclo);
  const calculo = calcularPreviewContratacaoRenovacao({ aluno, plano, data_inicio: inicio, desconto_manual: descontoManual });
  const dias = (Date.parse(proximoVencimento) - Date.parse(inicio)) / 86400000;
  const diasCiclo = (Date.parse(proximoVencimento) - Date.parse(inicioCiclo)) / 86400000;
  const base = Math.round(paraCentavos(calculo.valor_base) * dias / diasCiclo);
  const valor = Math.round(paraCentavos(calculo.valor_cobrado) * dias / diasCiclo);
  if (valor <= 0) throw new AppError('Valor da cobranca invalido', 400, 'VALOR_COBRADO_INVALIDO');
  const vencimento = await vencimentoEmPeriodoAberto(inicio, hoje, tx, scope);

  return {
    preview: {
      ...calculo, data_fim: fimCiclo, vencimento, duracao_dias: dias, politica, proximo_vencimento: proximoVencimento,
      ...(vencimento !== inicio ? { vencimento_original: inicio, vencimento_ajustado_por: 'mes_fechado' } : {}),
      ...(!proRataPrimeira && Number(aluno.dia_vencimento) !== diaDaMatricula ? { dia_vencimento_novo: diaDaMatricula, dia_vencimento_anterior: Number(aluno.dia_vencimento) } : {}),
      valor_base: deCentavos(base), valor_cobrado: deCentavos(valor),
      desconto_aplicado: deCentavos(base - valor), saldo_em_aberto: deCentavos(valor),
    },
  };
}

async function gravarMensalidadePadrao({ existente, preview }, actor, scope, tx) {
  if (existente) return { mensalidade: existente, criada: false };
  if (preview.dia_vencimento_novo) {
    await tx.run('UPDATE aluno SET dia_vencimento = ? WHERE id = ? AND tenant_id = ? AND unit_id = ?',
      [preview.dia_vencimento_novo, preview.aluno_id, scope.tenant_id, scope.unit_id]);
  }
  await FechamentoMensalService.assertPeriodoEditavelPorData(preview.vencimento, 'emissao de mensalidade padrao', tx, scope);
  const result = await tx.run(
    `INSERT INTO mensalidade
      (aluno_id, plano_id, valor_cobrado, desconto_aplicado, status, data_inicio, data_fim, vencimento, tenant_id, unit_id, politica_emissao)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [preview.aluno_id, preview.plano_id, preview.valor_cobrado, preview.desconto_aplicado, MENSALIDADE_STATUS.EM_ABERTO,
      preview.data_inicio, preview.data_fim, preview.vencimento, scope.tenant_id, scope.unit_id, preview.politica]
  );
  const mensalidade = await tx.get('SELECT * FROM mensalidade WHERE id = ?', [result.lastID]);
  await FinanceiroService.reconciliarLancamentoAgregadoMensalidade(mensalidade, tx);
  await AuditService.logAction({
    actor, action: 'emitir_mensalidade_padrao', module: 'mensalidades', recordType: 'mensalidade',
    recordId: mensalidade.id, after: mensalidade, tenant_id: scope.tenant_id, unit_id: scope.unit_id,
  }, tx);
  return { mensalidade, criada: true };
}

async function emitirMensalidadePadrao(alunoId, actor, scope, previa) {
  return runTransaction(async (tx) => {
    const proposta = await prepararMensalidadePadrao(alunoId, scope, tx);
    conferirPrevia(proposta.preview, previa);
    return gravarMensalidadePadrao(proposta, actor, scope, tx);
  });
}

function conferirPrevia(atual, previa) {
  if (previa && ['data_inicio', 'data_fim', 'valor_cobrado', 'politica'].some((campo) => atual[campo] !== previa[campo])) {
    throw new AppError('A cobranca mudou. Calcule a previa novamente.', 409, 'PREVIA_COBRANCA_ALTERADA');
  }
}

// Com `pagina`, devolve { data, total, pagina, limite }; sem ela, as 200 de
// vencimento mais recente (22/12/2026).
async function listarMensalidades(filtros = {}, scope = null) {
  const origem = `
    FROM mensalidade m
    LEFT JOIN aluno a ON a.id = m.aluno_id
    LEFT JOIN plano p ON p.id = m.plano_id`;
  const partes = ['m.deleted_at IS NULL'];
  const params = [];
  const se = (condicao, sql, ...valores) => { if (condicao) { partes.push(sql); params.push(...valores); } };
  se(scope?.tenant_id && scope?.unit_id, 'm.tenant_id = ? AND m.unit_id = ?', scope?.tenant_id, scope?.unit_id);
  se(filtros.aluno_id, 'm.aluno_id = ?', filtros.aluno_id);
  se(filtros.plano_id, 'm.plano_id = ?', filtros.plano_id);
  se(filtros.status, 'm.status = ?', filtros.status);
  se(filtros.vencimento_de, 'm.vencimento >= ?', filtros.vencimento_de);
  se(filtros.vencimento_ate, 'm.vencimento <= ?', filtros.vencimento_ate);
  const where = `WHERE ${partes.join(' AND ')}`;
  const pag = lerPaginacao(filtros);
  const itens = await runQuery(
    `SELECT m.*, a.nome AS aluno_nome, p.nome AS plano_nome ${origem} ${where}
     ORDER BY DATE(m.vencimento) DESC, m.id DESC ${clausulaLimite(pag)}`,
    paramsLimite(params, pag)
  );
  return paginado(runQuery, pag, `SELECT COUNT(*) AS total ${origem} ${where}`, params, itens);
}

async function listarMensalidadesPorAluno(alunoId, filtros = {}, scope = null) {
  const id = Number(alunoId);
  if (!id) throw new AppError('ID de aluno invalido', 400, 'ALUNO_ID_INVALIDO');

  const pagina = Math.max(1, parseInt(filtros.pagina || '1'));
  const limite = Math.min(100, Math.max(1, parseInt(filtros.limite || '10')));
  const offset = (pagina - 1) * limite;
  const params = [id];
  let where = 'WHERE m.aluno_id = ? AND m.deleted_at IS NULL';

  if (scope?.tenant_id && scope?.unit_id) {
    where += ' AND m.tenant_id = ? AND m.unit_id = ?';
    params.push(scope.tenant_id, scope.unit_id);
  }

  if (filtros.status) {
    where += ' AND m.status = ?';
    params.push(filtros.status);
  }

  const totalRow = await runGet(`SELECT COUNT(*) AS total FROM mensalidade m ${where}`, params);
  const mensalidades = await runQuery(
    `SELECT m.*, p.nome AS plano_nome,
            (SELECT COALESCE(SUM(pg.valor_pago), 0) FROM pagamento pg
              WHERE pg.mensalidade_id = m.id AND pg.estornado_em IS NULL) AS total_pago
     FROM mensalidade m
     LEFT JOIN plano p ON p.id = m.plano_id
     ${where}
     ORDER BY DATE(m.vencimento) DESC, m.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limite, offset]
  );

  const emCentavos = (valor) => Math.round(Number(valor || 0) * 100);
  return {
    mensalidades: mensalidades.map((m) => ({
      ...m,
      total_pago: deCentavos(emCentavos(m.total_pago)),
      saldo_em_aberto: deCentavos(Math.max(0, emCentavos(m.valor_cobrado) - emCentavos(m.total_pago))),
    })),
    total: totalRow?.total || 0,
    pagina,
    limite,
  };
}

async function listarAlunosComMensalidades(scope = null, filtros = {}) {
  const pag = lerPaginacao(filtros);
  const escopo = scope?.tenant_id && scope?.unit_id;
  const where = escopo ? 'WHERE tenant_id = ? AND unit_id = ?' : '';
  const params = escopo ? [scope.tenant_id, scope.unit_id] : [];
  const alunos = await runQuery(`SELECT * FROM aluno ${where} ORDER BY nome ASC, id ASC ${clausulaLimite(pag)}`, paramsLimite(params, pag));
  // Uma consulta para todas as mensalidades da pagina (antes, uma por aluno).
  const porAluno = new Map(alunos.map((aluno) => [aluno.id, (aluno.mensalidades = [])]));
  if (alunos.length) {
    const mensalidades = await runQuery(
      `SELECT * FROM mensalidade WHERE aluno_id IN (${alunos.map(() => '?').join(', ')}) AND deleted_at IS NULL
         ${escopo ? 'AND tenant_id = ? AND unit_id = ?' : ''}
       ORDER BY DATE(vencimento) DESC, id DESC`,
      [...alunos.map((aluno) => aluno.id), ...params]
    );
    for (const m of mensalidades) porAluno.get(m.aluno_id)?.push(m);
  }
  return paginado(runQuery, pag, `SELECT COUNT(*) AS total FROM aluno ${where}`, params, alunos);
}

async function atualizarMensalidade(id, payload = {}, scope = null, actor = null) {
  const mensalidadeId = Number(id);
  if (!mensalidadeId) throw new AppError('ID invalido', 400, 'MENSALIDADE_ID_INVALIDO');

  return runTransaction(async (tx) => {
    const atual = scope?.tenant_id && scope?.unit_id
      ? await tx.get('SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ?', [mensalidadeId, scope.tenant_id, scope.unit_id])
      : await tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidadeId]);
    if (!atual || atual.deleted_at) throw new AppError('Mensalidade nao encontrada', 404, 'MENSALIDADE_NAO_ENCONTRADA');

    const valor = toMoney(payload.valor_cobrado ?? atual.valor_cobrado);
    const desconto = toMoney(payload.desconto_aplicado ?? atual.desconto_aplicado) ?? 0;
    const venc = isISODate(payload.vencimento || atual.vencimento)
      ? (payload.vencimento || atual.vencimento)
      : atual.vencimento;
    const statusNormalizado = payload.status ? validarStatusMensalidade(payload.status) : atual.status;

    // P10: a edicao so muda cobertura e observacoes quando esses campos vem no
    // payload. Antes, toda edicao recalculava a cobertura pela regra de 30 dias
    // (desfazendo pacotes e contratacoes) e apagava observacoes nao enviadas.
    const pedeInicio = hasOwn(payload, 'data_inicio');
    const pedeFim = hasOwn(payload, 'data_fim');
    let inicioCiclo = atual.data_inicio;
    let dataFim = atual.data_fim;
    if (pedeInicio || pedeFim) {
      inicioCiclo = pedeInicio ? payload.data_inicio : atual.data_inicio;
      dataFim = pedeFim ? payload.data_fim : atual.data_fim;
      if (!isISODate(inicioCiclo) || !isISODate(dataFim) || inicioCiclo > dataFim) {
        throw new AppError(
          'data_inicio e data_fim devem ser datas AAAA-MM-DD com data_inicio <= data_fim',
          400,
          'MENSALIDADE_COBERTURA_INVALIDA'
        );
      }
    }
    const observacoes = hasOwn(payload, 'observacoes') ? (payload.observacoes ?? '') : atual.observacoes;

    if (actor) {
      await FechamentoMensalService.assertPeriodoEditavelPorData(atual.vencimento, 'edicao de mensalidade', tx, scope);
    }
    await FechamentoMensalService.assertPeriodoEditavelPorData(venc, 'edicao de mensalidade', tx, scope);
    if (actor && (valor < Number(atual.valor_cobrado) || desconto > Number(atual.desconto_aplicado || 0))) {
      throw new AppError('Use o fluxo de desconto excepcional', 409, 'USAR_DESCONTO_EXCEPCIONAL');
    }
    if (actor && isMensalidadeComEfeitoPago(atual.status)
      && (valor !== Number(atual.valor_cobrado) || (statusNormalizado !== atual.status && statusNormalizado !== MENSALIDADE_STATUS.CANCELADO))) {
      throw new AppError('Mensalidade com pagamento exige reversao aprovada', 409, 'REVERSAO_APROVACAO_NECESSARIA');
    }

    if (payload.status && statusNormalizado === MENSALIDADE_STATUS.CANCELADO) {
      await neutralizarLancamentosDerivadosCancelaveis(tx, atual, scope);
    }

    await tx.run(
      `UPDATE mensalidade
       SET valor_cobrado = ?, desconto_aplicado = ?, data_inicio = ?, data_fim = ?, vencimento = ?, observacoes = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [valor, desconto, inicioCiclo, dataFim, venc, observacoes, statusNormalizado, mensalidadeId]
    );

    return tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidadeId]);
  });
}

function motivoDesconto(motivo) {
  const texto = typeof motivo === 'string' ? motivo.trim() : '';
  if (!texto) throw new AppError('Informe o motivo do desconto', 400, 'MOTIVO_OBRIGATORIO');
  return texto;
}

async function concederDesconto(id, payload, actor, scope) {
  const desconto = paraCentavos(payload.desconto);
  const valorEsperado = paraCentavos(payload.valor_cobrado_esperado);
  const motivo = motivoDesconto(payload.motivo);
  if (desconto === null || desconto <= 0 || valorEsperado === null || valorEsperado <= 0) {
    throw new AppError('Informe um desconto valido', 400, 'DESCONTO_INVALIDO');
  }
  return runTransaction(async (tx) => {
    const before = await tx.get(
      'SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL',
      [id, scope.tenant_id, scope.unit_id]
    );
    if (!before) throw new AppError('Mensalidade nao encontrada', 404, 'MENSALIDADE_NAO_ENCONTRADA');
    if (valorEsperado !== paraCentavos(before.valor_cobrado)) {
      throw new AppError('O valor da cobranca mudou. Atualize antes de conceder o desconto.', 409, 'DESCONTO_VALOR_ALTERADO');
    }
    const valor = valorEsperado - desconto;
    if (!['em_aberto', 'vencido'].includes(before.status) || valor <= 0 || before.reversao_controlada_id) {
      throw new AppError('Desconto requer cobranca em aberto e saldo positivo', 409, 'DESCONTO_NAO_APLICAVEL');
    }
    const pagamento = await tx.get('SELECT id FROM pagamento WHERE mensalidade_id = ? LIMIT 1', [before.id]);
    if (pagamento) throw new AppError('Cobranca com pagamento nao pode receber desconto', 409, 'DESCONTO_NAO_APLICAVEL');
    await FechamentoMensalService.assertPeriodoEditavelPorData(before.vencimento, 'desconto excepcional', tx, scope);
    const lancamentos = await listarLancamentosDerivadosAtivos(tx, before, scope);
    for (const lancamento of lancamentos) {
      if (isLancamentoPago(lancamento)) {
        throw new AppError('Cobranca com lancamento pago nao pode receber desconto', 409, 'DESCONTO_NAO_APLICAVEL');
      }
      await FechamentoMensalService.assertPeriodoEditavelPorData(lancamento.data_lancamento, 'desconto excepcional', tx, scope);
      await tx.run('UPDATE conta_financeira SET valor = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [deCentavos(valor), lancamento.id]);
    }
    await tx.run(
      'UPDATE mensalidade SET valor_cobrado = ?, desconto_aplicado = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [deCentavos(valor), deCentavos((paraCentavos(before.desconto_aplicado) || 0) + desconto), before.id]
    );
    const after = await tx.get('SELECT * FROM mensalidade WHERE id = ?', [before.id]);
    await AuditService.logAction({
      actor, action: 'conceder_desconto_excepcional', module: 'mensalidades', recordType: 'mensalidade',
      recordId: before.id, before, after, metadata: { motivo }, tenant_id: scope.tenant_id, unit_id: scope.unit_id,
    }, tx);
    return after;
  });
}

async function removerMensalidade(id, actor, motivo = null, scope = null) {
  const mensalidadeId = Number(id);
  if (!mensalidadeId) throw new AppError('ID invalido', 400, 'MENSALIDADE_ID_INVALIDO');

  return runTransaction(async (tx) => {
    const before = scope?.tenant_id && scope?.unit_id
      ? await tx.get('SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ?', [mensalidadeId, scope.tenant_id, scope.unit_id])
      : await tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidadeId]);
    if (!before || before.deleted_at) {
      throw new AppError('Mensalidade nao encontrada para deletar', 404, 'MENSALIDADE_NAO_ENCONTRADA');
    }

    await FechamentoMensalService.assertPeriodoEditavelPorData(before.vencimento || before.updated_at, 'remocao logica de mensalidade', tx, scope);
    await neutralizarLancamentosDerivadosCancelaveis(tx, before, scope);

    await tx.run(
      'UPDATE mensalidade SET deleted_at = datetime(\'now\'), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [mensalidadeId]
    );

    const after = await tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidadeId]);
    await AuditService.logAction({
      actor,
      action: 'remover_mensalidade_logicamente',
      module: 'mensalidades',
      recordType: 'mensalidade',
      recordId: mensalidadeId,
      before,
      after,
      metadata: { motivo: motivo || 'Remocao logica solicitada pela API' },
      tenant_id: scope?.tenant_id,
      unit_id: scope?.unit_id,
    }, tx);

    return after;
  });
}

async function listarVigentes(scope = null) {
  const hoje = dataLocalISO();
  const params = [MENSALIDADE_STATUS.PAGO];
  let scoped = '';
  if (scope?.tenant_id && scope?.unit_id) {
    scoped = 'AND tenant_id = ? AND unit_id = ?';
    params.push(scope.tenant_id, scope.unit_id);
  }
  return runQuery(`
    SELECT * FROM mensalidade
    WHERE status = ?
      AND deleted_at IS NULL
      AND vencimento IS NOT NULL
      AND vencimento != '0000-00-00'
      ${scoped}
      AND DATE(data_inicio) <= DATE(?)
      AND DATE(data_fim) >= DATE(?)
    ORDER BY DATE(vencimento) DESC
  `, [...params, hoje, hoje]);
}

function normalizarChaveIdempotencia(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const chave = String(valor).trim();
  if (!chave || chave.length > 128 || !/^[A-Za-z0-9._:\-]+$/.test(chave)) {
    throw new AppError(
      'Chave de idempotencia invalida (1 a 128 caracteres: letras, numeros, ponto, dois-pontos, hifen ou sublinhado)',
      400,
      'IDEMPOTENCIA_CHAVE_INVALIDA'
    );
  }
  return chave;
}

// Hash dos dados enviados (nao dos defaults calculados no servidor), para que
// o reenvio da mesma requisicao em outro dia continue sendo reconhecido.
function hashRequisicaoPagamento({ mensalidade_id, valorCentavos, data_pagamento, forma_pagamento, dispensar_encargos }) {
  const canonico = JSON.stringify({
    mensalidade_id: Number(mensalidade_id),
    valor_centavos: valorCentavos,
    data_pagamento: data_pagamento || null,
    forma_pagamento: forma_pagamento || null,
    // FIN-10: so entra no hash quando ha dispensa, para nao mudar o hash antigo.
    ...(dispensar_encargos === true ? { dispensar_encargos: true } : {}),
  });
  return crypto.createHash('sha256').update(canonico).digest('hex');
}

// Status pela soma dos pagamentos validos (nao estornados), em centavos.
function statusPorSaldo(valorCobradoCentavos, pagoCentavos, statusAtual) {
  if (pagoCentavos > 0 && pagoCentavos >= valorCobradoCentavos) return MENSALIDADE_STATUS.PAGO;
  if (pagoCentavos > 0) return MENSALIDADE_STATUS.PARCIAL;
  return statusAtual === MENSALIDADE_STATUS.VENCIDO ? MENSALIDADE_STATUS.VENCIDO : MENSALIDADE_STATUS.EM_ABERTO;
}

async function resumoSaldoMensalidade(tx, mensalidade) {
  const rows = await tx.all(
    `SELECT valor_pago FROM pagamento
     WHERE mensalidade_id = ? AND estornado_em IS NULL
       AND (tenant_id = ? OR tenant_id IS NULL) AND (unit_id = ? OR unit_id IS NULL)`,
    [mensalidade.id, mensalidade.tenant_id, mensalidade.unit_id]
  );
  const pagoCentavos = rows.reduce((acc, r) => acc + (paraCentavos(r.valor_pago) ?? Math.round(Number(r.valor_pago || 0) * 100)), 0);
  const valorCobradoCentavos = paraCentavos(mensalidade.valor_cobrado || 0) ?? Math.round(Number(mensalidade.valor_cobrado || 0) * 100);
  const saldoCentavos = Math.max(valorCobradoCentavos - pagoCentavos, 0);
  return {
    valorCobradoCentavos,
    pagoCentavos,
    saldoCentavos,
    pagamentos_validos: rows.length,
    valor_cobrado: deCentavos(valorCobradoCentavos),
    total_pago: deCentavos(pagoCentavos),
    saldo_em_aberto: deCentavos(saldoCentavos),
  };
}

const STATUS_QUE_NAO_RECEBEM = new Set([
  MENSALIDADE_STATUS.CANCELADO,
  MENSALIDADE_STATUS.EM_REVERSAO_CONTROLADA,
]);

// GS-07 P1 (D6): cada pagamento e um registro proprio; a mensalidade so fica
// paga quando a soma dos pagamentos validos alcanca o valor cobrado.
// Tudo roda na transacao recebida (BEGIN IMMEDIATE em registrarPagamento), de
// modo que a leitura do saldo e a gravacao nao intercalam com outra escrita.
async function registrarPagamentoNoContexto(payload = {}, actor, scope = null, tx) {
  const { mensalidade_id, data_pagamento, valor_pago, forma_pagamento } = payload;

  if (!mensalidade_id || valor_pago === undefined || valor_pago === null || valor_pago === '') {
    throw new AppError('Campos obrigatorios faltando', 400, 'PAGAMENTO_PAYLOAD_INVALIDO');
  }
  if (data_pagamento !== undefined && data_pagamento !== null && data_pagamento !== '' && !isISODate(data_pagamento)) {
    throw new AppError('data_pagamento deve estar no formato YYYY-MM-DD', 400, 'DATA_PAGAMENTO_INVALIDA');
  }

  const valorCentavos = paraCentavos(valor_pago);
  if (valorCentavos === null || valorCentavos <= 0) {
    throw new AppError('valor_pago invalido (use valor positivo com ate duas casas decimais)', 400, 'VALOR_PAGO_INVALIDO');
  }
  // Meio do pagamento (L04, sublote A). Import tardio para evitar ciclo de require.
  const meioPagamento = require('./EstornoPagamentoService').normalizarMeioPagamento(forma_pagamento);

  const chave = normalizarChaveIdempotencia(payload.chave_idempotencia);
  const hash = chave
    ? hashRequisicaoPagamento({ mensalidade_id, valorCentavos, data_pagamento, forma_pagamento, dispensar_encargos: payload.dispensar_encargos })
    : null;
  const tenantId = scope?.tenant_id || null;
  const unitId = scope?.unit_id || null;

  if (chave) {
    const anterior = await tx.get(
      `SELECT * FROM pagamento
       WHERE chave_idempotencia = ? AND tenant_id IS ? AND unit_id IS ?`,
      [chave, tenantId, unitId]
    );
    if (anterior) {
      if (anterior.idempotencia_hash !== hash) {
        throw new AppError(
          'Chave de idempotencia ja usada com dados diferentes',
          409,
          'IDEMPOTENCIA_CONFLITO',
          { pagamento_id: anterior.id }
        );
      }
      // Reenvio identico: devolve o resultado original sem gravar nada,
      // mesmo que a mensalidade ja esteja quitada ou o pagamento estornado.
      let original = null;
      try { original = anterior.resposta_json ? JSON.parse(anterior.resposta_json) : null; } catch (_) { original = null; }
      return {
        ...(original || {
          id: anterior.id,
          mensalidade_id: anterior.mensalidade_id,
          data_pagamento: anterior.data_pagamento,
          valor_pago: Number(anterior.valor_pago),
        }),
        idempotente: true,
      };
    }
  }

  const dataPagamentoFinal = data_pagamento || dataLocalISO();
  await FechamentoMensalService.assertPeriodoEditavelPorData(dataPagamentoFinal, 'pagamento de mensalidade', tx, scope);

  const mensalidade = scope?.tenant_id && scope?.unit_id
    ? await tx.get('SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ?', [mensalidade_id, scope.tenant_id, scope.unit_id])
    : await tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidade_id]);
  if (!mensalidade || mensalidade.deleted_at) throw new AppError('Mensalidade nao encontrada', 404, 'MENSALIDADE_NAO_ENCONTRADA');

  if (mensalidade.status === MENSALIDADE_STATUS.CANCELADO) {
    throw new AppError('Mensalidade cancelada nao pode ser paga', 400, 'MENSALIDADE_CANCELADA');
  }
  if (STATUS_QUE_NAO_RECEBEM.has(mensalidade.status) || mensalidade.reversao_controlada_id) {
    throw new AppError('Mensalidade em reversao controlada nao pode receber pagamento', 409, 'MENSALIDADE_EM_REVERSAO');
  }

  const antes = await resumoSaldoMensalidade(tx, mensalidade);
  if (antes.saldoCentavos <= 0) {
    throw new AppError('Mensalidade ja quitada: nao ha saldo em aberto', 409, 'MENSALIDADE_QUITADA', {
      valor_cobrado: antes.valor_cobrado,
      total_pago: antes.total_pago,
      saldo_em_aberto: 0,
    });
  }
  if (valorCentavos > antes.saldoCentavos) {
    throw new AppError(
      `Pagamento acima do saldo em aberto (saldo R$ ${antes.saldo_em_aberto.toFixed(2)})`,
      422,
      'PAGAMENTO_ACIMA_DO_SALDO',
      {
        valor_cobrado: antes.valor_cobrado,
        total_pago: antes.total_pago,
        saldo_em_aberto: antes.saldo_em_aberto,
        valor_informado: deCentavos(valorCentavos),
      }
    );
  }

  // FIN-10: encargos por atraso sobre o valor deste pagamento.
  const EncargoAtrasoService = require('./EncargoAtrasoService');
  const configEncargos = scope?.tenant_id && scope?.unit_id
    ? await EncargoAtrasoService.obterConfig(scope, tx)
    : { multa_ativa: false, juros_ativo: false };
  const calculado = EncargoAtrasoService.calcular(configEncargos, {
    vencimento: mensalidade.vencimento, dataPagamento: dataPagamentoFinal, valorCentavos,
  });
  const dispensar = payload.dispensar_encargos === true && calculado.total_centavos > 0;
  const motivoDispensa = String(payload.motivo_dispensa || '').trim();
  if (dispensar && motivoDispensa.length < 3) {
    throw new AppError('Informe o motivo da dispensa da multa e dos juros', 422, 'MOTIVO_DISPENSA_OBRIGATORIO');
  }
  if (motivoDispensa.length > 500) throw new AppError('Motivo da dispensa muito longo', 400, 'MOTIVO_DISPENSA_INVALIDO');
  const multaCentavos = dispensar ? 0 : calculado.multa_centavos;
  const jurosCentavos = dispensar ? 0 : calculado.juros_centavos;
  // A tela mostra o encargo antes de receber; se mudou (outro dia, outra
  // configuracao), o pagamento e recusado para a recepcao conferir de novo.
  if (payload.encargos_previstos !== undefined && payload.encargos_previstos !== null) {
    const previsto = paraCentavos(payload.encargos_previstos);
    if (previsto !== multaCentavos + jurosCentavos) {
      throw new AppError('A multa e os juros mudaram. Confira o valor antes de receber.', 409, 'ENCARGOS_ALTERADOS', {
        previsto: payload.encargos_previstos, atual: deCentavos(multaCentavos + jurosCentavos),
        ...EncargoAtrasoService.formatar(calculado, valorCentavos),
      });
    }
  }

  const valor = deCentavos(valorCentavos);
  const tenantFinal = tenantId || mensalidade.tenant_id || null;
  const unitFinal = unitId || mensalidade.unit_id || null;
  // L04 sublote E: recebimento vinculado ao caixa aberto de quem recebe; com a
  // exigencia da unidade ligada, sem caixa aberto o pagamento e recusado.
  const caixaId = scope?.tenant_id && scope?.unit_id
    ? await require('./CaixaService').caixaParaRecebimento(tx, actor, scope)
    : null;
  if (caixaId && !meioPagamento) {
    throw new AppError('Informe o meio do pagamento para registrar no caixa', 400, 'FORMA_PAGAMENTO_OBRIGATORIA');
  }
  const insert = await tx.run(
    `INSERT INTO pagamento
      (mensalidade_id, data_pagamento, valor_pago, valor_previsto, tenant_id, unit_id,
       chave_idempotencia, idempotencia_hash, created_at, created_by, forma_pagamento, caixa_id,
       multa_centavos, juros_centavos, dias_atraso, encargo_calculado_centavos, encargo_dispensado, encargo_dispensa_motivo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      mensalidade.id, dataPagamentoFinal, valor, Number(mensalidade.valor_cobrado || 0), tenantFinal, unitFinal,
      chave, hash, actor?.id || null, meioPagamento, caixaId,
      multaCentavos, jurosCentavos, calculado.dias_atraso, calculado.total_centavos, dispensar ? 1 : 0, dispensar ? motivoDispensa : null,
    ]
  );
  const pagamentoId = insert.lastID;

  const lancamentoId = await FinanceiroService.upsertLancamentoFinanceiro({
    descricao: mensalidade.politica_emissao === 'multa_cancelamento'
      ? `Pagamento ${pagamentoId} da multa de cancelamento ${mensalidade.id}`
      : `Pagamento ${pagamentoId} da mensalidade ${mensalidade.id}`,
    ...(mensalidade.politica_emissao === 'multa_cancelamento' ? { categoria_padrao: 'Multa de cancelamento' } : {}),
    tipo: 'receita',
    valor,
    data_lancamento: dataPagamentoFinal,
    status: 'pago',
    origem: 'pagamento_mensalidade',
    origem_id: pagamentoId,
    tenant_id: tenantFinal,
    unit_id: unitFinal,
  }, tx);
  await tx.run('UPDATE pagamento SET lancamento_id = ? WHERE id = ?', [lancamentoId, pagamentoId]);

  // FIN-10: o encargo e uma receita separada ("Multas e juros").
  let encargoLancamentoId = null;
  if (multaCentavos + jurosCentavos > 0) {
    encargoLancamentoId = await FinanceiroService.upsertLancamentoFinanceiro({
      descricao: `Multa e juros do pagamento ${pagamentoId} da mensalidade ${mensalidade.id}`,
      tipo: 'receita',
      valor: deCentavos(multaCentavos + jurosCentavos),
      data_lancamento: dataPagamentoFinal,
      status: 'pago',
      origem: 'encargo_atraso',
      origem_id: pagamentoId,
      tenant_id: tenantFinal,
      unit_id: unitFinal,
    }, tx);
    await tx.run('UPDATE pagamento SET encargo_lancamento_id = ? WHERE id = ?', [encargoLancamentoId, pagamentoId]);
  }

  const depois = await resumoSaldoMensalidade(tx, mensalidade);
  const novoStatus = statusPorSaldo(depois.valorCobradoCentavos, depois.pagoCentavos, mensalidade.status);
  await tx.run('UPDATE mensalidade SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [novoStatus, mensalidade.id]);

  const mensalidadeDepois = await tx.get('SELECT * FROM mensalidade WHERE id = ?', [mensalidade.id]);
  await FinanceiroService.reconciliarLancamentoAgregadoMensalidade(mensalidadeDepois, tx, {
    operacao: 'lancamento agregado de mensalidade',
  });

  const resultado = {
    id: pagamentoId,
    mensalidade_id: mensalidade.id,
    data_pagamento: dataPagamentoFinal,
    valor_pago: valor,
    forma_pagamento: meioPagamento,
    status_mensalidade: novoStatus,
    lancamento_id: lancamentoId,
    valor_cobrado: depois.valor_cobrado,
    total_pago: depois.total_pago,
    saldo_em_aberto: depois.saldo_em_aberto,
    dias_atraso: calculado.dias_atraso,
    multa: deCentavos(multaCentavos),
    juros: deCentavos(jurosCentavos),
    encargos: deCentavos(multaCentavos + jurosCentavos),
    encargo_dispensado: dispensar,
    encargo_lancamento_id: encargoLancamentoId,
    total_recebido: deCentavos(valorCentavos + multaCentavos + jurosCentavos),
  };
  await tx.run('UPDATE pagamento SET resposta_json = ? WHERE id = ?', [JSON.stringify(resultado), pagamentoId]);

  const pagamentoDepois = await tx.get('SELECT * FROM pagamento WHERE id = ?', [pagamentoId]);
  await AuditService.logAction({
    actor,
    action: 'registrar_pagamento_mensalidade',
    module: 'mensalidades',
    recordType: 'mensalidade',
    recordId: mensalidade.id,
    before: { mensalidade, saldo: { total_pago: antes.total_pago, saldo_em_aberto: antes.saldo_em_aberto } },
    after: { mensalidade: mensalidadeDepois, pagamento: pagamentoDepois, saldo: { total_pago: depois.total_pago, saldo_em_aberto: depois.saldo_em_aberto } },
    metadata: {
      chave_idempotencia: chave, lancamento_id: lancamentoId,
      encargos: { dias_atraso: calculado.dias_atraso, calculado: deCentavos(calculado.total_centavos), cobrado: deCentavos(multaCentavos + jurosCentavos),
        dispensado: dispensar, motivo_dispensa: dispensar ? motivoDispensa : null, encargo_lancamento_id: encargoLancamentoId },
    },
    tenant_id: tenantFinal,
    unit_id: unitFinal,
  }, tx);

  return resultado;
}

async function registrarPagamento(payload = {}, actor, scope = null, client = null) {
  if (client) {
    return registrarPagamentoNoContexto(payload, actor, scope, client);
  }

  return runTransaction((tx) => registrarPagamentoNoContexto(payload, actor, scope, tx));
}

module.exports = {
  criarMensalidade,
  emitirMensalidadePadrao,
  prepararMensalidadePadrao,
  gravarMensalidadePadrao,
  conferirPrevia,
  concederDesconto,
  motivoDesconto,
  listarMensalidades,
  listarMensalidadesPorAluno,
  listarAlunosComMensalidades,
  atualizarMensalidade,
  removerMensalidade,
  listarVigentes,
  registrarPagamento,
  resumoSaldoMensalidade,
  statusPorSaldo,
};

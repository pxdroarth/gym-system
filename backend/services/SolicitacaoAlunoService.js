// Cancelamento e trancamento do aluno (decisoes do dono de 10/12/2026).
//
// Fluxo dos dois: a recepcao pede (com motivo), o gestor aprova ou recusa; a
// aprovacao aplica o efeito na hora e tudo vai para a auditoria.
//
// Cancelamento:
// - O aluno entra ate o fim do ultimo ciclo cobrado e depois fica inativo.
// - Aviso previo (politica da unidade, N dias): pedido com menos de N dias para
//   o proximo vencimento obriga a cobrar o proximo ciclo, que passa a ser o
//   ultimo.
// - Fidelidade (no plano): cancelar antes do fim gera multa de X% sobre as
//   mensalidades que faltam, como cobranca avulsa do aluno ("Multa de
//   cancelamento"), recebida na recepcao como uma mensalidade.
//
// Trancamento:
// - Adia o vencimento e a cobertura pelos dias trancados, sem taxa. Durante o
//   periodo, a entrada e barrada.
// - Minimo de dias por pedido e maximo de dias por ano civil (politicas).
// - So para aluno sem mensalidade em atraso e com o ciclo do inicio pago.
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const PoliticaService = require('./PoliticaService');
const { runQuery, runTransaction } = require('../dbHelper');
const { lerPaginacao, clausulaLimite, paramsLimite, paginado } = require('../utils/paginacao');
const { dataLocalISO } = require('../utils/dataLocal');
const { MENSALIDADE_STATUS } = require('../constants/domainStates');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');

const TIPO = Object.freeze({ CANCELAMENTO: 'cancelamento', TRANCAMENTO: 'trancamento' });
const STATUS = Object.freeze({ SOLICITADA: 'solicitada', APROVADA: 'aprovada', RECUSADA: 'recusada' });
const MULTA = 'multa_cancelamento';
// Cobrancas que nao sao ciclo de cobertura (nao contam para acesso nem ciclo).
const FORA_DO_CICLO_SQL = `COALESCE(politica_emissao, '') <> '${MULTA}'`;

const somarDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
// Instante do pedido/decisao pelo relogio do app (o do SQLite ignora o relogio simulado dos smokes).
const agoraISO = () => new Date().toISOString();
const iso = (v) => (v ? String(v).slice(0, 10) : null);

// Meses completos entre duas datas (31/01 -> 28/02 conta 0).
function mesesCompletos(inicio, fim) {
  const [ai, mi, di] = inicio.split('-').map(Number);
  const [af, mf, df] = fim.split('-').map(Number);
  return Math.max(0, (af - ai) * 12 + (mf - mi) - (df < di ? 1 : 0));
}

function vencimentoAncorado(data, dia, deslocamento = 0) {
  const [ano, mes] = data.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes + deslocamento, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + deslocamento, Math.min(dia, ultimoDia))).toISOString().slice(0, 10);
}

function exigirEscopo(scope) {
  if (!scope?.tenant_id || !scope?.unit_id) throw new AppError('Escopo de rede/unidade obrigatorio', 403, 'ESCOPO_OBRIGATORIO');
  return scope;
}

function ator(actor) {
  return { id: actor?.id != null ? String(actor.id) : null, nome: actor?.name || null, papel: actor?.role || null };
}

async function obterAluno(tx, alunoId, scope) {
  const aluno = await tx.get('SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(alunoId), scope.tenant_id, scope.unit_id]);
  if (!aluno) throw new AppError('Aluno nao encontrado', 404, 'ALUNO_NAO_ENCONTRADO');
  return aluno;
}

async function ciclos(tx, alunoId, scope) {
  return tx.all(
    `SELECT * FROM mensalidade
     WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL
       AND COALESCE(status, '') NOT IN (?, ?) AND ${FORA_DO_CICLO_SQL}
     ORDER BY DATE(COALESCE(data_inicio, vencimento)) DESC, id DESC`,
    [alunoId, scope.tenant_id, scope.unit_id, MENSALIDADE_STATUS.CANCELADO, MENSALIDADE_STATUS.EM_REVERSAO_CONTROLADA]
  );
}

const inicioDe = (m) => iso(m.data_inicio) || iso(m.vencimento);
const fimDe = (m) => iso(m.data_fim) || iso(m.vencimento);

// ---------------------------------------------------------------- cancelamento

// Calcula o efeito do cancelamento pedido hoje. Nao grava nada.
async function calcularCancelamento(tx, aluno, scope, hoje) {
  const lista = await ciclos(tx, aluno.id, scope);
  const atual = lista.find((m) => inicioDe(m) <= hoje && fimDe(m) >= hoje) || lista.find((m) => inicioDe(m) > hoje) || null;
  const plano = aluno.plano_id ? await tx.get('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [aluno.plano_id, scope.tenant_id]) : null;
  const aviso = await PoliticaService.obter(scope, 'contrato.aviso_previo_dias', tx);
  let fim = atual ? fimDe(atual) : somarDias(hoje, -1);
  let proximoCiclo = null;
  const proximoVencimento = somarDias(fim, 1);
  if (atual && aviso > 0 && diasEntre(hoje, proximoVencimento) < aviso) {
    const dia = Number(aluno.dia_vencimento) || Number(proximoVencimento.slice(8, 10));
    const fimProximo = somarDias(vencimentoAncorado(proximoVencimento, dia, 1), -1);
    const valor = Number(plano?.valor_base || atual.valor_cobrado || 0);
    proximoCiclo = { data_inicio: proximoVencimento, data_fim: fimProximo, vencimento: proximoVencimento, valor_cobrado: valor };
    fim = fimProximo;
  }
  const efetivo = fim < hoje ? hoje : fim;

  let multa = null;
  const fidelidade = Number(plano?.fidelidade_meses || 0);
  const percentual = Number(plano?.multa_fidelidade_percentual || 0);
  if (fidelidade > 0 && percentual > 0 && lista.length) {
    const inicioContrato = lista.map(inicioDe).filter(Boolean).sort()[0];
    const cumpridos = mesesCompletos(inicioContrato, somarDias(fim, 1));
    const restantes = Math.max(0, fidelidade - cumpridos);
    const centavos = Math.round(paraCentavos(plano.valor_base) * restantes * percentual / 100);
    if (centavos > 0) {
      multa = {
        inicio_contrato: inicioContrato, fidelidade_meses: fidelidade, meses_cumpridos: cumpridos, meses_restantes: restantes,
        percentual, mensalidade_base: Number(plano.valor_base), valor: deCentavos(centavos),
      };
    }
  }
  return {
    aviso_previo_dias: aviso,
    ciclo_atual: atual ? { id: atual.id, data_inicio: inicioDe(atual), data_fim: fimDe(atual), status: atual.status } : null,
    proximo_ciclo_cobrado: proximoCiclo,
    acesso_ate: fim < hoje ? null : fim,
    efetivo_em: efetivo,
    multa,
  };
}

async function aplicarCancelamento(tx, aluno, calculo, scope, hoje) {
  const FinanceiroService = require('./FinanceiroService');
  const FechamentoMensalService = require('./FechamentoMensalService');
  const criadas = [];
  const inserir = async (m, politica) => {
    await FechamentoMensalService.assertPeriodoEditavelPorData(m.vencimento, 'cobranca do cancelamento', tx, scope);
    const r = await tx.run(
      `INSERT INTO mensalidade (aluno_id, plano_id, valor_cobrado, desconto_aplicado, status, data_inicio, data_fim, vencimento, tenant_id, unit_id, politica_emissao)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      [aluno.id, aluno.plano_id, m.valor_cobrado, MENSALIDADE_STATUS.EM_ABERTO, m.data_inicio, m.data_fim, m.vencimento, scope.tenant_id, scope.unit_id, politica]
    );
    const criada = await tx.get('SELECT * FROM mensalidade WHERE id = ?', [r.lastID]);
    await FinanceiroService.reconciliarLancamentoAgregadoMensalidade(criada, tx);
    criadas.push(criada);
    return criada;
  };
  if (calculo.proximo_ciclo_cobrado) await inserir(calculo.proximo_ciclo_cobrado, 'aviso_previo_cancelamento');
  let multa = null;
  if (calculo.multa) {
    const vencimento = calculo.efetivo_em < hoje ? hoje : calculo.efetivo_em;
    multa = await inserir({ data_inicio: vencimento, data_fim: vencimento, vencimento, valor_cobrado: calculo.multa.valor }, MULTA);
  }
  const imediato = !calculo.acesso_ate;
  await tx.run(
    `UPDATE aluno SET cancelamento_efetivo_em = ?${imediato ? ", status = 'inativo'" : ''} WHERE id = ? AND tenant_id = ? AND unit_id = ?`,
    [calculo.efetivo_em, aluno.id, scope.tenant_id, scope.unit_id]
  );
  return { cobrancas_criadas: criadas.map((m) => ({ id: m.id, valor: Number(m.valor_cobrado), vencimento: m.vencimento, tipo: m.politica_emissao })), multa_id: multa?.id || null, inativo_agora: imediato };
}

// ---------------------------------------------------------------- trancamento

async function calcularTrancamento(tx, aluno, payload, scope, hoje) {
  const inicio = iso(payload.inicio) || hoje;
  const dias = Number(payload.dias);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || inicio < hoje) throw new AppError('Informe o início do trancamento a partir de hoje', 400, 'TRANCAMENTO_INICIO_INVALIDO');
  const minimo = await PoliticaService.obter(scope, 'trancamento.min_dias', tx);
  const maximoAno = await PoliticaService.obter(scope, 'trancamento.max_dias_ano', tx);
  if (!Number.isInteger(dias) || dias < minimo) throw new AppError(`O trancamento é de no mínimo ${minimo} dias`, 400, 'TRANCAMENTO_DIAS_INVALIDO', { minimo });
  const ano = inicio.slice(0, 4);
  const usados = await tx.get(
    `SELECT COALESCE(SUM(CAST(json_extract(dados_json, '$.dias') AS INTEGER)), 0) AS dias FROM aluno_solicitacao
     WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND tipo = ? AND status = ? AND substr(json_extract(dados_json, '$.inicio'), 1, 4) = ?`,
    [aluno.id, scope.tenant_id, scope.unit_id, TIPO.TRANCAMENTO, STATUS.APROVADA, ano]
  );
  const restantes = Math.max(0, maximoAno - Number(usados?.dias || 0));
  if (dias > restantes) {
    throw new AppError(`Restam ${restantes} dias de trancamento em ${ano} (máximo de ${maximoAno} por ano)`, 422, 'TRANCAMENTO_ACIMA_DO_LIMITE', { restantes, maximo_ano: maximoAno });
  }
  const atrasada = await tx.get(
    `SELECT id, vencimento FROM mensalidade WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL
       AND status IN (?, ?, ?) AND DATE(vencimento) < DATE(?) LIMIT 1`,
    [aluno.id, scope.tenant_id, scope.unit_id, MENSALIDADE_STATUS.EM_ABERTO, MENSALIDADE_STATUS.PARCIAL, MENSALIDADE_STATUS.VENCIDO, hoje]
  );
  if (atrasada) throw new AppError('Aluno com mensalidade em atraso: quite antes de trancar', 422, 'TRANCAMENTO_COM_ATRASO', { mensalidade_id: atrasada.id });
  const lista = await ciclos(tx, aluno.id, scope);
  const ciclo = lista.find((m) => inicioDe(m) <= inicio && fimDe(m) >= inicio && m.status === MENSALIDADE_STATUS.PAGO);
  if (!ciclo) throw new AppError('O ciclo do início do trancamento precisa estar pago', 422, 'TRANCAMENTO_SEM_CICLO_PAGO');
  const fim = somarDias(inicio, dias - 1);
  const novoFimCiclo = somarDias(fimDe(ciclo), dias);
  const novoVencimento = somarDias(novoFimCiclo, 1);
  return {
    inicio, fim, dias, ano, dias_restantes_no_ano: restantes - dias,
    ciclo: { id: ciclo.id, data_fim_atual: fimDe(ciclo), data_fim_nova: novoFimCiclo },
    vencimento_novo: novoVencimento, dia_vencimento_novo: Number(novoVencimento.slice(8, 10)), dia_vencimento_anterior: Number(aluno.dia_vencimento),
  };
}

async function aplicarTrancamento(tx, aluno, calculo, scope) {
  await tx.run('UPDATE mensalidade SET data_fim = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND unit_id = ?',
    [calculo.ciclo.data_fim_nova, calculo.ciclo.id, scope.tenant_id, scope.unit_id]);
  await tx.run('UPDATE aluno SET dia_vencimento = ?, trancado_inicio = ?, trancado_fim = ? WHERE id = ? AND tenant_id = ? AND unit_id = ?',
    [calculo.dia_vencimento_novo, calculo.inicio, calculo.fim, aluno.id, scope.tenant_id, scope.unit_id]);
  return { ciclo_id: calculo.ciclo.id, data_fim_nova: calculo.ciclo.data_fim_nova, dia_vencimento_novo: calculo.dia_vencimento_novo };
}

// ---------------------------------------------------------------- fluxo

async function previa(alunoId, tipo, payload, scope) {
  exigirEscopo(scope);
  const hoje = dataLocalISO();
  return runTransaction(async (tx) => {
    const aluno = await obterAluno(tx, alunoId, scope);
    return tipo === TIPO.CANCELAMENTO ? calcularCancelamento(tx, aluno, scope, hoje) : calcularTrancamento(tx, aluno, payload, scope, hoje);
  });
}

async function solicitar(alunoId, tipo, payload, actor, scope) {
  exigirEscopo(scope);
  if (!Object.values(TIPO).includes(tipo)) throw new AppError('Tipo invalido', 400, 'SOLICITACAO_TIPO_INVALIDO');
  const motivo = String(payload.motivo || '').trim();
  if (motivo.length < 3) throw new AppError('Informe o motivo', 400, 'MOTIVO_OBRIGATORIO');
  const hoje = dataLocalISO();
  return runTransaction(async (tx) => {
    const aluno = await obterAluno(tx, alunoId, scope);
    if (aluno.status !== 'ativo') throw new AppError('Aluno inativo', 409, 'ALUNO_INATIVO');
    if (tipo === TIPO.CANCELAMENTO && aluno.cancelamento_efetivo_em) throw new AppError('Aluno ja tem cancelamento aprovado', 409, 'ALUNO_JA_CANCELADO');
    const pendente = await tx.get('SELECT id FROM aluno_solicitacao WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND status = ?',
      [aluno.id, scope.tenant_id, scope.unit_id, STATUS.SOLICITADA]);
    if (pendente) throw new AppError('Ja existe um pedido pendente para este aluno', 409, 'SOLICITACAO_PENDENTE', { solicitacao_id: pendente.id });
    const calculo = tipo === TIPO.CANCELAMENTO ? await calcularCancelamento(tx, aluno, scope, hoje) : await calcularTrancamento(tx, aluno, payload, scope, hoje);
    const quem = ator(actor);
    const r = await tx.run(
      `INSERT INTO aluno_solicitacao (tenant_id, unit_id, aluno_id, tipo, status, motivo, dados_json, solicitado_por, solicitado_por_nome, solicitado_por_papel, solicitado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scope.tenant_id, scope.unit_id, aluno.id, tipo, STATUS.SOLICITADA, motivo,
        JSON.stringify(tipo === TIPO.TRANCAMENTO ? { inicio: calculo.inicio, dias: calculo.dias } : {}), quem.id, quem.nome, quem.papel, agoraISO()]
    );
    const solicitacao = await tx.get('SELECT * FROM aluno_solicitacao WHERE id = ?', [r.lastID]);
    await AuditService.logAction({ actor, action: `solicitar_${tipo}`, module: 'alunos', recordType: 'aluno_solicitacao', recordId: r.lastID, after: { solicitacao, previa: calculo }, ...scope }, tx);
    return { solicitacao, previa: calculo };
  });
}

async function decidir(id, aprovar, payload, actor, scope) {
  exigirEscopo(scope);
  const hoje = dataLocalISO();
  return runTransaction(async (tx) => {
    const s = await tx.get('SELECT * FROM aluno_solicitacao WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(id), scope.tenant_id, scope.unit_id]);
    if (!s) throw new AppError('Pedido nao encontrado', 404, 'SOLICITACAO_NAO_ENCONTRADA');
    if (s.status !== STATUS.SOLICITADA) throw new AppError('Pedido ja decidido', 409, 'SOLICITACAO_JA_DECIDIDA');
    const quem = ator(actor);
    const motivoDecisao = String(payload?.motivo || '').trim() || null;
    if (!aprovar && (!motivoDecisao || motivoDecisao.length < 3)) throw new AppError('Informe o motivo da recusa', 400, 'MOTIVO_OBRIGATORIO');
    let resultado = null;
    let calculo = null;
    if (aprovar) {
      const aluno = await obterAluno(tx, s.aluno_id, scope);
      // Recalcula na aprovacao: vale a situacao de hoje.
      if (s.tipo === TIPO.CANCELAMENTO) {
        calculo = await calcularCancelamento(tx, aluno, scope, hoje);
        resultado = await aplicarCancelamento(tx, aluno, calculo, scope, hoje);
      } else {
        const dados = JSON.parse(s.dados_json || '{}');
        calculo = await calcularTrancamento(tx, aluno, { inicio: dados.inicio < hoje ? hoje : dados.inicio, dias: dados.dias }, scope, hoje);
        resultado = await aplicarTrancamento(tx, aluno, calculo, scope);
      }
    }
    await tx.run(
      `UPDATE aluno_solicitacao SET status = ?, decidido_por = ?, decidido_por_nome = ?, decidido_por_papel = ?, decidido_em = ?,
         decisao_motivo = ?, dados_json = COALESCE(?, dados_json), resultado_json = ? WHERE id = ?`,
      [aprovar ? STATUS.APROVADA : STATUS.RECUSADA, quem.id, quem.nome, quem.papel, agoraISO(), motivoDecisao,
        calculo && s.tipo === TIPO.TRANCAMENTO ? JSON.stringify({ inicio: calculo.inicio, dias: calculo.dias }) : null,
        JSON.stringify({ calculo, resultado }), s.id]
    );
    const depois = await tx.get('SELECT * FROM aluno_solicitacao WHERE id = ?', [s.id]);
    await AuditService.logAction({
      actor, action: `${aprovar ? 'aprovar' : 'recusar'}_${s.tipo}`, module: 'alunos', recordType: 'aluno_solicitacao', recordId: s.id,
      before: s, after: { solicitacao: depois, calculo, resultado }, ...scope,
    }, tx);
    return { solicitacao: depois, calculo, resultado };
  });
}

async function listar(scope, filtros = {}) {
  exigirEscopo(scope);
  const params = [scope.tenant_id, scope.unit_id];
  let where = 's.tenant_id = ? AND s.unit_id = ?';
  if (filtros.status) { where += ' AND s.status = ?'; params.push(String(filtros.status)); }
  if (filtros.aluno_id) { where += ' AND s.aluno_id = ?'; params.push(Number(filtros.aluno_id)); }
  const pag = lerPaginacao(filtros);
  const itens = await runQuery(
    `SELECT s.*, a.nome AS aluno_nome FROM aluno_solicitacao s JOIN aluno a ON a.id = s.aluno_id
     WHERE ${where} ORDER BY CASE s.status WHEN 'solicitada' THEN 0 ELSE 1 END, s.id DESC ${clausulaLimite(pag)}`,
    paramsLimite(params, pag)
  );
  return paginado(runQuery, pag, `SELECT COUNT(*) AS total FROM aluno_solicitacao s WHERE ${where}`, params, itens);
}

module.exports = { TIPO, STATUS, MULTA, FORA_DO_CICLO_SQL, previa, solicitar, decidir, listar, mesesCompletos };

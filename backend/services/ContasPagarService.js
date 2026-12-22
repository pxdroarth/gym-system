// Contas a pagar completas (FIN-09, bloco de 22/12/2026): fornecedor, parcelas,
// recorrencia mensal, comprovante e vencidas por faixa de atraso.
//
// Escolhas do sistema (a confirmar com o dono, registradas nas decisoes):
// - cada parcela e lancada no mes do proprio vencimento;
// - o centavo que sobra da divisao vai na primeira parcela;
// - a recorrencia fica pronta ate o fim do mes seguinte;
// - faixas de atraso: 1 a 7, 8 a 30, 31 a 60 e mais de 60 dias.
const { runQuery, runGet, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const FechamentoMensalService = require('./FechamentoMensalService');
const { normalizarBusca, contem } = require('../utils/busca');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');
const { dataLocalISO } = require('../utils/dataLocal');
const { dataValida, somarDias, somarMeses, fimDoMes, diasEntre } = require('../utils/calendario');

const VENCIMENTO = 'COALESCE(cf.data_vencimento, cf.data_lancamento)';
const FAIXAS = Object.freeze([
  { chave: '1-7', rotulo: '1 a 7 dias', de: 1, ate: 7 },
  { chave: '8-30', rotulo: '8 a 30 dias', de: 8, ate: 30 },
  { chave: '31-60', rotulo: '31 a 60 dias', de: 31, ate: 60 },
  { chave: '60+', rotulo: 'Mais de 60 dias', de: 61, ate: null },
]);
const MAX_PARCELAS = 60;
const ROTINA = { id: 'rotina', name: 'Rotina do sistema' };

const texto = (v, max = 300) => {
  const t = String(v ?? '').trim();
  return t ? t.slice(0, max) : null;
};
const faixaDoAtraso = (dias) => FAIXAS.find((f) => dias >= f.de && (f.ate === null || dias <= f.ate)) || null;

// ---------- Fornecedores ----------
function lerFornecedor(body = {}) {
  const nome = texto(body.nome, 120);
  if (!nome) throw new AppError('Informe o nome do fornecedor', 400, 'FORNECEDOR_NOME_OBRIGATORIO');
  const documento = texto(body.documento, 20)?.replace(/\D/g, '') || null;
  if (documento && ![11, 14].includes(documento.length)) {
    throw new AppError('CPF tem 11 digitos e CNPJ tem 14', 400, 'FORNECEDOR_DOCUMENTO_INVALIDO');
  }
  return { nome, nome_busca: normalizarBusca(nome), documento, telefone: texto(body.telefone, 30), email: texto(body.email, 120), observacao: texto(body.observacao) };
}

async function listarFornecedores(scope, { termo, ativos } = {}) {
  const filtros = ['f.tenant_id = ?'];
  const params = [scope.unit_id, scope.tenant_id];
  if (String(ativos) === '1') filtros.push('f.ativo = 1');
  if (texto(termo)) { filtros.push("f.nome_busca LIKE ? ESCAPE '\\'"); params.push(contem(normalizarBusca(termo))); }
  return runQuery(
    `SELECT f.*,
            (SELECT COUNT(*) FROM conta_financeira cf WHERE cf.fornecedor_id = f.id AND cf.unit_id = ? AND cf.deleted_at IS NULL AND cf.status = 'pendente') AS contas_pendentes
     FROM fornecedor f WHERE ${filtros.join(' AND ')} ORDER BY f.nome_busca LIMIT 500`, params
  );
}

async function salvarFornecedor(id, body, actor, scope) {
  return runTransaction(async (tx) => {
    const before = id ? await tx.get('SELECT * FROM fornecedor WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]) : null;
    if (id && !before) throw new AppError('Fornecedor nao encontrado', 404, 'FORNECEDOR_NAO_ENCONTRADO');
    const f = lerFornecedor({ ...(before || {}), ...body });
    const ativo = body.ativo === undefined ? (before ? before.ativo : 1) : (body.ativo ? 1 : 0);
    const repetido = await tx.get('SELECT id FROM fornecedor WHERE tenant_id = ? AND nome_busca = ? AND id <> ?', [scope.tenant_id, f.nome_busca, id || 0]);
    if (repetido) throw new AppError('Ja existe um fornecedor com este nome', 409, 'FORNECEDOR_REPETIDO', { id: repetido.id });
    const agora = new Date().toISOString();
    let alvo = id;
    if (id) {
      await tx.run('UPDATE fornecedor SET nome = ?, nome_busca = ?, documento = ?, telefone = ?, email = ?, observacao = ?, ativo = ?, atualizado_em = ? WHERE id = ?',
        [f.nome, f.nome_busca, f.documento, f.telefone, f.email, f.observacao, ativo, agora, id]);
    } else {
      const r = await tx.run('INSERT INTO fornecedor (tenant_id, nome, nome_busca, documento, telefone, email, observacao, ativo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [scope.tenant_id, f.nome, f.nome_busca, f.documento, f.telefone, f.email, f.observacao, ativo, agora]);
      alvo = r.lastID;
    }
    const after = await tx.get('SELECT * FROM fornecedor WHERE id = ?', [alvo]);
    await AuditService.logAction({ actor, action: id ? 'editar_fornecedor' : 'criar_fornecedor', module: 'contas_financeiras', recordType: 'fornecedor', recordId: alvo, before, after, ...scope }, tx);
    return after;
  });
}

// Fornecedor informado precisa ser da Rede; vazio volta null.
async function assertFornecedorDaRede(tx, fornecedorId, scope) {
  if (fornecedorId === undefined || fornecedorId === null || fornecedorId === '') return null;
  const id = Number(fornecedorId);
  const row = Number.isInteger(id) && id > 0 ? await tx.get('SELECT id FROM fornecedor WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]) : null;
  if (!row) throw new AppError('Fornecedor invalido para esta rede', 422, 'FORNECEDOR_INVALIDO');
  return row.id;
}

// ---------- Series ----------
const inserirDaSerie = (tx, s, parcela, vencimento, valor) => tx.run(
  `INSERT INTO conta_financeira
     (descricao, tipo, valor, data_lancamento, data_vencimento, status, plano_contas_id, observacao, documento, fornecedor_id,
      serie_id, parcela, parcelas, origem, tenant_id, unit_id, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, 'pendente', ?, ?, ?, ?, ?, ?, ?, 'conta_financeira', ?, ?, datetime('now'), datetime('now'))`,
  [s.descricao, s.tipo, valor, vencimento, vencimento, s.plano_contas_id, s.observacao, s.documento, s.fornecedor_id, s.id, parcela, s.parcelas, s.tenant_id, s.unit_id]
);

// Cria as contas que faltam da serie mensal ate `limite`. Mes fechado e
// pulado: a rotina nunca grava em periodo fechado.
async function completarMensal(tx, serie, limite) {
  const feitas = new Set((await tx.all('SELECT parcela FROM conta_financeira WHERE serie_id = ?', [serie.id])).map((r) => Number(r.parcela)));
  const ate = serie.fim && serie.fim < limite ? serie.fim : limite;
  let criadas = 0;
  for (let n = 1; ; n += 1) {
    const vencimento = somarMeses(serie.inicio, n - 1, serie.dia_vencimento);
    if (vencimento > ate) return criadas;
    if (feitas.has(n)) continue;
    if (await FechamentoMensalService.periodoFechadoPorData(vencimento, tx, serie)) continue;
    await inserirDaSerie(tx, serie, n, vencimento, serie.valor);
    criadas += 1;
  }
}

async function criarSerie(body = {}, actor, scope, categoriaDaRede) {
  const { modo } = body;
  if (!['parcelada', 'mensal'].includes(modo)) throw new AppError('Escolha parcelada ou mensal', 400, 'SERIE_MODO_INVALIDO');
  const descricao = texto(body.descricao, 200);
  const tipo = body.tipo === 'receita' ? 'receita' : 'despesa';
  const centavos = paraCentavos(body.valor);
  const inicio = body.primeiro_vencimento;
  const fim = body.fim || null;
  if (!descricao) throw new AppError('Informe a descricao', 400, 'SERIE_DESCRICAO_OBRIGATORIA');
  if (!centavos || centavos <= 0) throw new AppError('Informe um valor maior que zero, com ate duas casas', 400, 'SERIE_VALOR_INVALIDO');
  if (!dataValida(inicio)) throw new AppError('Informe o primeiro vencimento', 400, 'SERIE_VENCIMENTO_INVALIDO');
  if (fim && (!dataValida(fim) || fim < inicio)) throw new AppError('A data final vem depois do primeiro vencimento', 400, 'SERIE_FIM_INVALIDO');
  const parcelas = modo === 'parcelada' ? Number(body.parcelas) : null;
  if (modo === 'parcelada' && (!Number.isInteger(parcelas) || parcelas < 2 || parcelas > MAX_PARCELAS || centavos < parcelas)) {
    throw new AppError(`Informe de 2 a ${MAX_PARCELAS} parcelas`, 400, 'SERIE_PARCELAS_INVALIDAS');
  }
  return runTransaction(async (tx) => {
    const serie = {
      ...scope, modo, descricao, tipo, valor: deCentavos(centavos), parcelas, dia_vencimento: Number(inicio.slice(8)), inicio,
      fim: modo === 'mensal' ? fim : null, documento: texto(body.documento, 60), observacao: texto(body.observacao),
      fornecedor_id: await assertFornecedorDaRede(tx, body.fornecedor_id, scope),
      plano_contas_id: await categoriaDaRede(tx, body.plano_contas_id, scope),
    };
    await FechamentoMensalService.assertPeriodoEditavelPorData(inicio, 'criacao de contas em serie', tx, scope);
    const r = await tx.run(
      `INSERT INTO conta_serie (tenant_id, unit_id, modo, descricao, tipo, valor, parcelas, dia_vencimento, inicio, fim, fornecedor_id, plano_contas_id,
         documento, observacao, criado_por, criado_por_nome, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scope.tenant_id, scope.unit_id, modo, descricao, tipo, serie.valor, parcelas, serie.dia_vencimento, inicio, serie.fim, serie.fornecedor_id, serie.plano_contas_id,
        serie.documento, serie.observacao, actor?.id != null ? String(actor.id) : null, actor?.name || null, new Date().toISOString()]
    );
    serie.id = r.lastID;
    if (modo === 'parcelada') {
      const base = Math.floor(centavos / parcelas);
      for (let n = 1; n <= parcelas; n += 1) {
        const valor = deCentavos(n === 1 ? centavos - base * (parcelas - 1) : base);
        const vencimento = somarMeses(inicio, n - 1, serie.dia_vencimento);
        await FechamentoMensalService.assertPeriodoEditavelPorData(vencimento, 'criacao de contas em serie', tx, scope);
        await inserirDaSerie(tx, serie, n, vencimento, valor);
      }
    } else {
      await completarMensal(tx, serie, limiteDaRecorrencia(inicio));
    }
    const contas = await tx.all('SELECT id, parcela, parcelas, valor, data_vencimento FROM conta_financeira WHERE serie_id = ? ORDER BY parcela', [serie.id]);
    await AuditService.logAction({ actor, action: 'criar_conta_serie', module: 'contas_financeiras', recordType: 'conta_serie', recordId: serie.id, before: null, after: serie, metadata: { contas: contas.length }, ...scope }, tx);
    return { ...serie, contas };
  });
}

// Fim do mes seguinte ao atual; serie que comeca depois ganha a primeira conta.
function limiteDaRecorrencia(inicio) {
  const horizonte = fimDoMes(dataLocalISO(), 1);
  return inicio > horizonte ? inicio : horizonte;
}

// Rotina diaria: completa as recorrencias ativas de todas as unidades.
async function gerarRecorrentes() {
  const hoje = dataLocalISO();
  const series = await runQuery("SELECT * FROM conta_serie WHERE modo = 'mensal' AND status = 'ativa' AND (fim IS NULL OR fim >= ?)", [hoje]);
  let criadas = 0;
  for (const serie of series) {
    criadas += await runTransaction(async (tx) => {
      const atual = await tx.get("SELECT * FROM conta_serie WHERE id = ? AND status = 'ativa'", [serie.id]);
      if (!atual) return 0;
      const n = await completarMensal(tx, atual, limiteDaRecorrencia(atual.inicio));
      if (n) {
        await AuditService.logAction({ actor: ROTINA, action: 'gerar_contas_recorrentes', module: 'contas_financeiras', recordType: 'conta_serie', recordId: atual.id, metadata: { contas: n }, tenant_id: atual.tenant_id, unit_id: atual.unit_id }, tx);
      }
      return n;
    });
  }
  return { series: series.length, contas_criadas: criadas };
}

async function listarSeries(scope, { status } = {}) {
  const filtro = ['ativa', 'encerrada'].includes(status) ? 'AND s.status = ?' : '';
  return runQuery(
    `SELECT s.*, f.nome AS fornecedor_nome, pc.nome AS plano_nome,
            (SELECT COUNT(*) FROM conta_financeira c WHERE c.serie_id = s.id AND c.deleted_at IS NULL AND c.status = 'pago') AS pagas,
            (SELECT COUNT(*) FROM conta_financeira c WHERE c.serie_id = s.id AND c.deleted_at IS NULL AND c.status = 'pendente') AS pendentes,
            (SELECT MIN(c.data_vencimento) FROM conta_financeira c WHERE c.serie_id = s.id AND c.deleted_at IS NULL AND c.status = 'pendente') AS proximo_vencimento
     FROM conta_serie s
     LEFT JOIN fornecedor f ON f.id = s.fornecedor_id
     LEFT JOIN plano_contas pc ON pc.id = s.plano_contas_id AND pc.tenant_id = s.tenant_id
     WHERE s.tenant_id = ? AND s.unit_id = ? ${filtro}
     ORDER BY s.status, s.id DESC LIMIT 200`,
    [scope.tenant_id, scope.unit_id, ...(filtro ? [status] : [])]
  );
}

async function serieAtiva(tx, id, scope) {
  const serie = await tx.get('SELECT * FROM conta_serie WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
  if (!serie) throw new AppError('Serie nao encontrada', 404, 'SERIE_NAO_ENCONTRADA');
  if (serie.status !== 'ativa') throw new AppError('Serie ja encerrada', 409, 'SERIE_ENCERRADA');
  return serie;
}

// Contas da serie que ainda podem mudar: pendentes, de hoje em diante, em mes aberto.
async function futurasEditaveis(tx, serie, scope) {
  const hoje = dataLocalISO();
  const contas = await tx.all("SELECT * FROM conta_financeira WHERE serie_id = ? AND deleted_at IS NULL AND status = 'pendente' AND data_vencimento >= ? ORDER BY parcela", [serie.id, hoje]);
  const abertas = [];
  for (const c of contas) if (!(await FechamentoMensalService.periodoFechadoPorData(c.data_lancamento, tx, scope))) abertas.push(c);
  return abertas;
}

// Reajuste: vale para a serie e para as contas pendentes de hoje em diante.
async function reajustarSerie(id, body = {}, actor, scope) {
  const centavos = paraCentavos(body.valor);
  if (!centavos || centavos <= 0) throw new AppError('Informe um valor maior que zero, com ate duas casas', 400, 'SERIE_VALOR_INVALIDO');
  return runTransaction(async (tx) => {
    const serie = await serieAtiva(tx, id, scope);
    if (serie.modo !== 'mensal') throw new AppError('Reajuste vale para conta mensal; edite a parcela da compra', 409, 'SERIE_REAJUSTE_SO_MENSAL');
    const valor = deCentavos(centavos);
    const contas = await futurasEditaveis(tx, serie, scope);
    await tx.run('UPDATE conta_serie SET valor = ? WHERE id = ?', [valor, serie.id]);
    for (const c of contas) await tx.run("UPDATE conta_financeira SET valor = ?, updated_at = datetime('now') WHERE id = ?", [valor, c.id]);
    await AuditService.logAction({ actor, action: 'reajustar_conta_serie', module: 'contas_financeiras', recordType: 'conta_serie', recordId: serie.id, before: { valor: serie.valor }, after: { valor }, metadata: { contas: contas.map((c) => c.id) }, ...scope }, tx);
    return { id: serie.id, valor, contas_alteradas: contas.length };
  });
}

// Encerrar para de gerar. As pendentes futuras saem se o operador pedir; o que
// ja venceu e o que foi pago nao muda.
async function encerrarSerie(id, body = {}, actor, scope) {
  return runTransaction(async (tx) => {
    const serie = await serieAtiva(tx, id, scope);
    const contas = body.remover_pendentes ? await futurasEditaveis(tx, serie, scope) : [];
    await tx.run("UPDATE conta_serie SET status = 'encerrada', encerrado_por_nome = ?, encerrado_em = ? WHERE id = ?", [actor?.name || null, new Date().toISOString(), serie.id]);
    for (const c of contas) await tx.run("UPDATE conta_financeira SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?", [c.id]);
    await AuditService.logAction({ actor, action: 'encerrar_conta_serie', module: 'contas_financeiras', recordType: 'conta_serie', recordId: serie.id, before: { status: 'ativa' }, after: { status: 'encerrada' }, metadata: { contas_removidas: contas.map((c) => c.id) }, ...scope }, tx);
    return { id: serie.id, status: 'encerrada', contas_removidas: contas.length };
  });
}

// ---------- Vencimentos ----------
// Condicao de vencimento para a lista: { sql, params } ou null.
function filtroVencimento(valor) {
  const hoje = dataLocalISO();
  const pendente = "cf.status = 'pendente'";
  if (valor === 'vencidas') return { sql: `${pendente} AND ${VENCIMENTO} < ?`, params: [hoje] };
  if (valor === 'hoje') return { sql: `${pendente} AND ${VENCIMENTO} = ?`, params: [hoje] };
  if (valor === '7dias' || valor === '30dias') {
    return { sql: `${pendente} AND ${VENCIMENTO} BETWEEN ? AND ?`, params: [hoje, somarDias(hoje, valor === '7dias' ? 7 : 30)] };
  }
  const faixa = FAIXAS.find((f) => f.chave === valor);
  if (!faixa) return null;
  const ate = somarDias(hoje, -faixa.de);
  return faixa.ate === null
    ? { sql: `${pendente} AND ${VENCIMENTO} <= ?`, params: [ate] }
    : { sql: `${pendente} AND ${VENCIMENTO} BETWEEN ? AND ?`, params: [somarDias(hoje, -faixa.ate), ate] };
}

async function resumoPagar(scope) {
  const hoje = dataLocalISO();
  const linhas = await runQuery(
    `SELECT ${VENCIMENTO} AS vencimento, COUNT(*) AS quantidade, SUM(CAST(ROUND(cf.valor * 100) AS INTEGER)) AS centavos
     FROM conta_financeira cf
     WHERE cf.tenant_id = ? AND cf.unit_id = ? AND cf.deleted_at IS NULL AND cf.origem = 'conta_financeira' AND cf.tipo = 'despesa' AND cf.status = 'pendente'
     GROUP BY ${VENCIMENTO}`, [scope.tenant_id, scope.unit_id]
  );
  const soma = (teste) => {
    const sel = linhas.filter((l) => teste(diasEntre(String(l.vencimento).slice(0, 10), hoje)));
    return { quantidade: sel.reduce((t, l) => t + Number(l.quantidade), 0), valor: deCentavos(sel.reduce((t, l) => t + Number(l.centavos), 0)) };
  };
  return {
    data: hoje,
    vencidas: soma((atraso) => atraso > 0),
    faixas: FAIXAS.map((f) => ({ chave: f.chave, rotulo: f.rotulo, ...soma((atraso) => faixaDoAtraso(atraso)?.chave === f.chave) })),
    hoje: soma((atraso) => atraso === 0),
    proximos_7: soma((atraso) => atraso < 0 && atraso >= -7),
    proximos_30: soma((atraso) => atraso < 0 && atraso >= -30),
  };
}

// ---------- Comprovantes ----------
async function contaDaUnidade(tx, contaId, scope) {
  const conta = await tx.get("SELECT * FROM conta_financeira WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND origem = 'conta_financeira'", [contaId, scope.tenant_id, scope.unit_id]);
  if (!conta) throw new AppError('Conta nao encontrada', 404, 'CONTA_NAO_ENCONTRADA');
  return conta;
}

const COLUNAS_ANEXO = 'id, conta_id, nome, mime, tamanho, enviado_por_nome, enviado_em';

async function listarAnexos(contaId, scope) {
  await contaDaUnidade({ get: runGet }, contaId, scope);
  return runQuery(`SELECT ${COLUNAS_ANEXO} FROM conta_anexo WHERE conta_id = ? AND tenant_id = ? AND unit_id = ? AND removido_em IS NULL ORDER BY id`, [contaId, scope.tenant_id, scope.unit_id]);
}

async function registrarAnexo(contaId, { nome, arquivo, mime, tamanho }, actor, scope) {
  return runTransaction(async (tx) => {
    await contaDaUnidade(tx, contaId, scope);
    const r = await tx.run('INSERT INTO conta_anexo (tenant_id, unit_id, conta_id, nome, arquivo, mime, tamanho, enviado_por, enviado_por_nome, enviado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [scope.tenant_id, scope.unit_id, contaId, texto(nome, 150) || 'comprovante', arquivo, mime, tamanho, actor?.id != null ? String(actor.id) : null, actor?.name || null, new Date().toISOString()]);
    const anexo = await tx.get(`SELECT ${COLUNAS_ANEXO} FROM conta_anexo WHERE id = ?`, [r.lastID]);
    await AuditService.logAction({ actor, action: 'anexar_comprovante', module: 'contas_financeiras', recordType: 'conta_financeira', recordId: contaId, after: anexo, ...scope }, tx);
    return anexo;
  });
}

async function obterAnexo(contaId, anexoId, scope, tx = { get: runGet }) {
  const anexo = await tx.get('SELECT * FROM conta_anexo WHERE id = ? AND conta_id = ? AND tenant_id = ? AND unit_id = ? AND removido_em IS NULL', [anexoId, contaId, scope.tenant_id, scope.unit_id]);
  if (!anexo) throw new AppError('Comprovante nao encontrado', 404, 'ANEXO_NAO_ENCONTRADO');
  return anexo;
}

// Sai da lista, mas o arquivo e a linha ficam: comprovante e prova.
async function removerAnexo(contaId, anexoId, actor, scope) {
  return runTransaction(async (tx) => {
    const anexo = await obterAnexo(contaId, anexoId, scope, tx);
    await tx.run('UPDATE conta_anexo SET removido_em = ? WHERE id = ?', [new Date().toISOString(), anexo.id]);
    await AuditService.logAction({ actor, action: 'remover_comprovante', module: 'contas_financeiras', recordType: 'conta_financeira', recordId: contaId, before: { id: anexo.id, nome: anexo.nome }, ...scope }, tx);
    return { ok: true };
  });
}

module.exports = {
  FAIXAS, VENCIMENTO, faixaDoAtraso,
  listarFornecedores, salvarFornecedor, assertFornecedorDaRede,
  criarSerie, gerarRecorrentes, listarSeries, reajustarSerie, encerrarSerie,
  filtroVencimento, resumoPagar,
  listarAnexos, registrarAnexo, obterAnexo, removerAnexo,
};

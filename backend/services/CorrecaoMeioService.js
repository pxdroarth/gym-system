// Correcao do meio registrado (L04, sublote F; decisao 6 de 16/11/2026 e
// decisoes de 27/11 e 28/11/2026).
//
// Financeiro, admin ou dono corrigem o meio de um pagamento de mensalidade, de
// uma venda (redistribuindo os meios no mesmo total), de uma baixa de conta e
// das devolucoes de estorno (de pagamento e de venda), sempre com motivo e
// auditoria e somente com o mes do registro aberto. So se troca por meio
// valido: nunca se apaga o meio. Registro antigo sem meio pode ganhar um, com
// evidencia. Os valores nao mudam; muda so a distribuicao por meio.
//
// Se o registro esta num caixa ja encerrado, o resultado do caixa e
// recalculado com o meio correto e o resultado anterior fica no historico
// (CaixaService.recalcularEncerrado). A conferencia por meio do fechamento le
// os registros atuais e reflete a correcao sem passo adicional.
const { lerPaginacao, clausulaLimite, paramsLimite, paginado } = require('../utils/paginacao');
const { runQuery, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const FechamentoMensalService = require('./FechamentoMensalService');
const CaixaService = require('./CaixaService');
const VendaPagamentoService = require('./VendaPagamentoService');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');
const { PERMISSIONS, roleHasPermission } = require('../constants/userRoles');

const TIPOS = Object.freeze({
  PAGAMENTO: 'pagamento',
  VENDA: 'venda',
  BAIXA_CONTA: 'baixa_conta',
  DEVOLUCAO_PAGAMENTO: 'devolucao_pagamento',
  DEVOLUCAO_VENDA: 'devolucao_venda',
});

const MEIOS_PAGAMENTO = ['dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'transferencia'];
const MEIOS_VENDA = VendaPagamentoService.MEIOS_VALORES;
const MEIOS_BAIXA = [...MEIOS_PAGAMENTO, 'boleto'];

function exigirEscopo(scope) {
  if (!scope?.tenant_id || !scope?.unit_id) throw new AppError('Escopo de tenant/unidade nao resolvido', 401, 'SCOPE_REQUIRED');
  return scope;
}

function texto(v, max = 500) {
  return String(v ?? '').trim().slice(0, max);
}

function meioValido(meio, permitidos) {
  const m = String(meio || '').trim();
  if (!permitidos.includes(m)) {
    throw new AppError(`Meio invalido: use ${permitidos.join(', ')}`, 400, 'MEIO_INVALIDO', { meio: meio ?? null });
  }
  return m;
}

// Lista [{meio, valor}] -> [{meio, centavos}] com meios validos e valores positivos.
function itensValidos(lista, permitidos) {
  if (!Array.isArray(lista) || lista.length === 0 || lista.length > 10) {
    throw new AppError('Informe os valores por meio', 400, 'MEIOS_OBRIGATORIOS');
  }
  return lista.map((item, indice) => {
    const meio = meioValido(item?.meio, permitidos);
    const bruto = item?.valor;
    const c = typeof bruto === 'number' || typeof bruto === 'string' ? paraCentavos(bruto) : null;
    if (!Number.isInteger(c) || c <= 0) {
      throw new AppError('Valor por meio deve ser positivo, com no maximo duas casas decimais', 400, 'VALOR_INVALIDO', { indice, valor: bruto ?? null });
    }
    return { meio, centavos: c };
  });
}

const soma = (itens) => itens.reduce((s, i) => s + i.centavos, 0);

function exigirMesmoTotal(totalCentavos, itens) {
  const informado = soma(itens);
  if (informado !== totalCentavos) {
    throw new AppError('A correcao muda so o meio: os valores precisam somar o total do registro', 422, 'TOTAL_DIFERENTE', {
      total: deCentavos(totalCentavos), informado: deCentavos(informado),
    });
  }
}

function porMeio(itens) {
  const mapa = {};
  for (const i of itens) mapa[i.meio] = (mapa[i.meio] || 0) + i.centavos;
  return mapa;
}
function mesmaDistribuicao(a, b) {
  const ma = porMeio(a);
  const mb = porMeio(b);
  const chaves = new Set([...Object.keys(ma), ...Object.keys(mb)]);
  for (const k of chaves) if ((ma[k] || 0) !== (mb[k] || 0)) return false;
  return true;
}
const publicarItens = (itens) => itens.map((i) => ({ meio: i.meio, valor: deCentavos(i.centavos) }));

async function exigirMesAberto(tx, data, operacao, scope) {
  if (!data) return;
  await FechamentoMensalService.assertPeriodoEditavelPorData(String(data).slice(0, 10), operacao, tx, scope);
}

// Carrega o registro, o "antes" e aplica a troca. Cada tipo devolve
// { registroId, antes, depois, caixas, data } ou lanca.
const TRATADORES = {
  async [TIPOS.PAGAMENTO](tx, id, payload, scope) {
    const p = await tx.get('SELECT * FROM pagamento WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
    if (!p) throw new AppError('Pagamento nao encontrado', 404, 'PAGAMENTO_NAO_ENCONTRADO');
    const meio = meioValido(payload.meio, MEIOS_PAGAMENTO);
    if (p.forma_pagamento === meio) throw new AppError('O pagamento ja esta com esse meio', 409, 'MEIO_SEM_ALTERACAO');
    await exigirMesAberto(tx, p.data_pagamento, 'correcao do meio do pagamento', scope);
    await tx.run('UPDATE pagamento SET forma_pagamento = ? WHERE id = ?', [meio, p.id]);
    return {
      antes: { meio: p.forma_pagamento || null },
      depois: { meio },
      semMeioAntes: !p.forma_pagamento,
      caixas: p.caixa_id ? [p.caixa_id] : [],
      data: p.data_pagamento,
    };
  },

  async [TIPOS.VENDA](tx, id, payload, scope) {
    const v = await tx.get('SELECT * FROM venda_produto WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL', [id, scope.tenant_id, scope.unit_id]);
    if (!v) throw new AppError('Venda nao encontrada', 404, 'VENDA_NAO_ENCONTRADA');
    const novos = itensValidos(payload.itens, MEIOS_VENDA);
    exigirMesmoTotal(paraCentavos(v.valor_total), novos);
    const atuais = await tx.all(
      "SELECT * FROM venda_pagamento WHERE venda_id = ? AND tipo = 'recebimento' AND tenant_id = ? AND unit_id = ? ORDER BY id",
      [v.id, scope.tenant_id, scope.unit_id]
    );
    const antes = atuais.map((r) => ({ meio: r.meio, centavos: r.valor_centavos }));
    if (atuais.length && mesmaDistribuicao(antes, novos)) throw new AppError('A venda ja esta com esses meios', 409, 'MEIO_SEM_ALTERACAO');
    await exigirMesAberto(tx, v.data_operacao || v.data_venda, 'correcao do meio da venda', scope);
    const modelo = atuais[0] || {};
    await tx.run("DELETE FROM venda_pagamento WHERE venda_id = ? AND tipo = 'recebimento' AND tenant_id = ? AND unit_id = ?", [v.id, scope.tenant_id, scope.unit_id]);
    for (const item of novos) {
      await tx.run(
        `INSERT INTO venda_pagamento
          (tenant_id, unit_id, venda_id, venda_estorno_id, tipo, meio, valor_centavos, comprovante_referencia,
           registrado_por, registrado_por_nome, registrado_em, caixa_id)
         VALUES (?, ?, ?, NULL, 'recebimento', ?, ?, NULL, ?, ?, ?, ?)`,
        [scope.tenant_id, scope.unit_id, v.id, item.meio, item.centavos,
          modelo.registrado_por || null, modelo.registrado_por_nome || null, modelo.registrado_em || new Date().toISOString(), modelo.caixa_id || null]
      );
    }
    return {
      antes: { itens: publicarItens(antes) },
      depois: { itens: publicarItens(novos) },
      semMeioAntes: atuais.length === 0,
      caixas: modelo.caixa_id ? [modelo.caixa_id] : [],
      data: v.data_venda,
    };
  },

  async [TIPOS.BAIXA_CONTA](tx, id, payload, scope) {
    const c = await tx.get('SELECT * FROM conta_financeira WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL', [id, scope.tenant_id, scope.unit_id]);
    if (!c) throw new AppError('Conta financeira nao encontrada', 404, 'CONTA_NAO_ENCONTRADA');
    if (String(c.origem || '').trim() !== 'conta_financeira') {
      throw new AppError('Lancamento derivado: corrija o meio no registro de origem', 409, 'CONTA_FINANCEIRA_DERIVADA_PROTEGIDA');
    }
    if (c.status !== 'pago') throw new AppError('A conta nao esta baixada (paga)', 409, 'CONTA_NAO_BAIXADA');
    if (c.baixa_estorno_id) throw new AppError('A baixa desta conta foi estornada com ajuste no mes atual', 409, 'CONTA_BAIXA_JA_ESTORNADA');
    const meio = meioValido(payload.meio, MEIOS_BAIXA);
    if (c.baixa_meio === meio) throw new AppError('A baixa ja esta com esse meio', 409, 'MEIO_SEM_ALTERACAO');
    const dataBaixa = c.data_baixa || c.data_lancamento;
    await exigirMesAberto(tx, dataBaixa, 'correcao do meio da baixa', scope);
    if (c.data_lancamento && String(c.data_lancamento).slice(0, 7) !== String(dataBaixa).slice(0, 7)) {
      await exigirMesAberto(tx, c.data_lancamento, 'correcao do meio da baixa (mes da conta)', scope);
    }
    await tx.run('UPDATE conta_financeira SET baixa_meio = ?, updated_at = datetime(\'now\') WHERE id = ?', [meio, c.id]);
    return { antes: { meio: c.baixa_meio || null }, depois: { meio }, semMeioAntes: !c.baixa_meio, caixas: [], data: dataBaixa };
  },

  async [TIPOS.DEVOLUCAO_PAGAMENTO](tx, id, payload, scope) {
    const e = await tx.get("SELECT * FROM pagamento_estorno WHERE id = ? AND tenant_id = ? AND unit_id = ? AND status = 'executada'", [id, scope.tenant_id, scope.unit_id]);
    if (!e) throw new AppError('Estorno de pagamento executado nao encontrado', 404, 'ESTORNO_NAO_ENCONTRADO');
    const atuais = await tx.all('SELECT * FROM pagamento_devolucao WHERE pagamento_estorno_id = ? AND tenant_id = ? AND unit_id = ? ORDER BY id', [e.id, scope.tenant_id, scope.unit_id]);
    const novos = itensValidos(payload.itens, MEIOS_PAGAMENTO);
    exigirMesmoTotal(paraCentavos(e.valor_estornado), novos);
    const antes = atuais.map((r) => ({ meio: r.meio, centavos: r.valor_centavos }));
    if (atuais.length && mesmaDistribuicao(antes, novos)) throw new AppError('A devolucao ja esta com esses meios', 409, 'MEIO_SEM_ALTERACAO');
    await exigirMesAberto(tx, e.data_operacao, 'correcao do meio da devolucao', scope);
    const modelo = atuais[0] || {};
    await tx.run('DELETE FROM pagamento_devolucao WHERE pagamento_estorno_id = ? AND tenant_id = ? AND unit_id = ?', [e.id, scope.tenant_id, scope.unit_id]);
    for (const item of novos) {
      await tx.run(
        `INSERT INTO pagamento_devolucao
          (tenant_id, unit_id, pagamento_id, pagamento_estorno_id, meio, valor_centavos, comprovante_referencia,
           registrado_por, registrado_por_nome, registrado_em, caixa_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [scope.tenant_id, scope.unit_id, e.pagamento_id, e.id, item.meio, item.centavos, modelo.comprovante_referencia || e.devolucao_comprovante || null,
          modelo.registrado_por || e.executado_por, modelo.registrado_por_nome || e.executado_por_nome, modelo.registrado_em || e.executado_em, modelo.caixa_id || null]
      );
    }
    return {
      antes: { itens: publicarItens(antes) },
      depois: { itens: publicarItens(novos) },
      semMeioAntes: atuais.length === 0,
      caixas: modelo.caixa_id ? [modelo.caixa_id] : [],
      data: e.data_operacao,
    };
  },

  async [TIPOS.DEVOLUCAO_VENDA](tx, id, payload, scope) {
    const e = await tx.get("SELECT * FROM venda_estorno WHERE id = ? AND tenant_id = ? AND unit_id = ? AND status = 'executada'", [id, scope.tenant_id, scope.unit_id]);
    if (!e) throw new AppError('Estorno de venda executado nao encontrado', 404, 'ESTORNO_NAO_ENCONTRADO');
    const atuais = await tx.all(
      "SELECT * FROM venda_pagamento WHERE venda_estorno_id = ? AND tipo = 'devolucao' AND tenant_id = ? AND unit_id = ? ORDER BY id",
      [e.id, scope.tenant_id, scope.unit_id]
    );
    const venda = await tx.get('SELECT valor_total FROM venda_produto WHERE id = ?', [e.venda_id]);
    const total = atuais.length ? soma(atuais.map((r) => ({ centavos: r.valor_centavos }))) : paraCentavos(venda?.valor_total || 0);
    const novos = itensValidos(payload.itens, MEIOS_VENDA);
    exigirMesmoTotal(total, novos);
    const antes = atuais.map((r) => ({ meio: r.meio, centavos: r.valor_centavos }));
    if (atuais.length && mesmaDistribuicao(antes, novos)) throw new AppError('A devolucao ja esta com esses meios', 409, 'MEIO_SEM_ALTERACAO');
    await exigirMesAberto(tx, e.data_operacao || String(e.executado_em || '').slice(0, 10), 'correcao do meio da devolucao', scope);
    const modelo = atuais[0] || {};
    await tx.run("DELETE FROM venda_pagamento WHERE venda_estorno_id = ? AND tipo = 'devolucao' AND tenant_id = ? AND unit_id = ?", [e.id, scope.tenant_id, scope.unit_id]);
    for (const item of novos) {
      await tx.run(
        `INSERT INTO venda_pagamento
          (tenant_id, unit_id, venda_id, venda_estorno_id, tipo, meio, valor_centavos, comprovante_referencia,
           registrado_por, registrado_por_nome, registrado_em, caixa_id)
         VALUES (?, ?, ?, ?, 'devolucao', ?, ?, ?, ?, ?, ?, ?)`,
        [scope.tenant_id, scope.unit_id, e.venda_id, e.id, item.meio, item.centavos, modelo.comprovante_referencia || null,
          modelo.registrado_por || e.executado_por, modelo.registrado_por_nome || e.executado_por_nome, modelo.registrado_em || e.executado_em, modelo.caixa_id || null]
      );
    }
    return {
      antes: { itens: publicarItens(antes) },
      depois: { itens: publicarItens(novos) },
      semMeioAntes: atuais.length === 0,
      caixas: modelo.caixa_id ? [modelo.caixa_id] : [],
      data: e.data_operacao,
    };
  },
};

async function corrigir(payload = {}, actor, scope) {
  scope = exigirEscopo(scope);
  if (!actor?.id || !roleHasPermission(actor.role, PERMISSIONS.MEIO_CORRIGIR)) {
    throw new AppError('Somente financeiro, admin ou dono corrigem o meio registrado', 403, 'PERMISSAO_NEGADA');
  }
  const tipo = String(payload.tipo || '').trim();
  const tratador = TRATADORES[tipo];
  if (!tratador) throw new AppError(`Tipo invalido: use ${Object.values(TIPOS).join(', ')}`, 400, 'CORRECAO_TIPO_INVALIDO');
  const registroId = Number(payload.registro_id);
  if (!Number.isInteger(registroId) || registroId <= 0) throw new AppError('registro_id invalido', 400, 'REGISTRO_ID_INVALIDO');
  const motivo = texto(payload.motivo);
  if (motivo.length < 3) throw new AppError('Informe o motivo da correcao', 400, 'MOTIVO_OBRIGATORIO');
  const evidencia = texto(payload.evidencia) || null;

  return runTransaction(async (tx) => {
    const r = await tratador(tx, registroId, payload, scope);
    if (r.semMeioAntes && (!evidencia || evidencia.length < 3)) {
      throw new AppError('Registro sem meio: informe a evidencia do meio (comprovante, extrato ou anotacao)', 400, 'EVIDENCIA_OBRIGATORIA');
    }
    const caixasRecalculados = [];
    for (const caixaId of [...new Set(r.caixas)]) {
      const rec = await CaixaService.recalcularEncerrado(tx, caixaId, { motivo: `correcao de meio (${tipo} ${registroId}): ${motivo}`, actor }, scope);
      if (rec) caixasRecalculados.push(rec);
    }
    const agora = new Date().toISOString();
    const ins = await tx.run(
      `INSERT INTO correcao_meio (tenant_id, unit_id, tipo, registro_id, antes_json, depois_json, motivo, evidencia,
         caixas_recalculados_json, registrado_por, registrado_por_nome, registrado_por_papel, registrado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scope.tenant_id, scope.unit_id, tipo, registroId, JSON.stringify(r.antes), JSON.stringify(r.depois), motivo, evidencia,
        caixasRecalculados.length ? JSON.stringify(caixasRecalculados) : null, String(actor.id), actor.name || null, actor.role, agora]
    );
    const correcao = {
      id: ins.lastID, tipo, registro_id: registroId, antes: r.antes, depois: r.depois, motivo, evidencia,
      caixas_recalculados: caixasRecalculados, registrado_por: String(actor.id), registrado_por_nome: actor.name || null, registrado_em: agora,
    };
    await AuditService.logAction({
      actor,
      action: 'corrigir_meio',
      module: 'financeiro',
      recordType: tipo,
      recordId: registroId,
      before: r.antes,
      after: r.depois,
      metadata: { correcao_id: correcao.id, motivo, evidencia, caixas_recalculados: caixasRecalculados },
      tenant_id: scope.tenant_id,
      unit_id: scope.unit_id,
    }, tx);
    return correcao;
  });
}

async function listarItens(scope, filtros = {}, pag = null, consulta = {}) {
  scope = exigirEscopo(scope);
  const params = [scope.tenant_id, scope.unit_id];
  let where = 'WHERE tenant_id = ? AND unit_id = ?';
  if (filtros.tipo && Object.values(TIPOS).includes(filtros.tipo)) { where += ' AND tipo = ?'; params.push(filtros.tipo); }
  if (filtros.registro_id) { where += ' AND registro_id = ?'; params.push(Number(filtros.registro_id)); }
  Object.assign(consulta, { where, params });
  const rows = await runQuery(`SELECT * FROM correcao_meio ${where} ORDER BY id DESC ${clausulaLimite(pag)}`, paramsLimite(params, pag));
  const json = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  return rows.map((c) => ({
    id: c.id, tipo: c.tipo, registro_id: c.registro_id, antes: json(c.antes_json), depois: json(c.depois_json),
    motivo: c.motivo, evidencia: c.evidencia, caixas_recalculados: json(c.caixas_recalculados_json) || [],
    registrado_por: c.registrado_por, registrado_por_nome: c.registrado_por_nome, registrado_em: c.registrado_em,
  }));
}

async function listar(scope, filtros = {}) {
  const pag = lerPaginacao(filtros);
  const consulta = {};
  const itens = await listarItens(scope, filtros, pag, consulta);
  return paginado(runQuery, pag, `SELECT COUNT(*) AS total FROM correcao_meio ${consulta.where}`, consulta.params, itens);
}

module.exports = { TIPOS, corrigir, listar };

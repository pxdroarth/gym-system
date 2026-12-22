// Relatorios da unidade (bloco de 22/12/2026). Todos devolvem o mesmo formato
// (cartoes, colunas e linhas), usado pela tela, pela impressao e pelo CSV.
//
// Os totais usam as mesmas bases do Dashboard Financeiro e da conferencia por
// meio (FIN-01 e FIN-02): `smoke-relatorios` confere que os numeros batem.
const { runQuery } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AlunoConsultaService = require('./AlunoConsultaService');
const ContasPagarService = require('./ContasPagarService');
const { PERMISSIONS, roleHasPermission } = require('../constants/userRoles');
const { deCentavos } = require('../utils/dinheiro');
const { dataLocalISO } = require('../utils/dataLocal');
const { dataValida, somarDias, diasEntre } = require('../utils/calendario');

const LIMITE = 2000;
const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const cent = (coluna) => `CAST(ROUND(${coluna} * 100) AS INTEGER)`;
const soma = (linhas, campo) => linhas.reduce((t, l) => t + Number(l[campo] || 0), 0);
const reais = (linhas, ...campos) => linhas.map((l) => ({ ...l, ...Object.fromEntries(campos.map((c) => [c, deCentavos(l[c])])) }));
const col = (chave, rotulo, tipo = 'texto') => ({ chave, rotulo, tipo });
const cartao = (rotulo, valor, tipo = 'numero') => ({ rotulo, valor, tipo });
const escopo = (scope) => [scope.tenant_id, scope.unit_id];

function faixasDe(linhas, campoValor) {
  return ContasPagarService.FAIXAS.map((f) => {
    const da = linhas.filter((l) => ContasPagarService.faixaDoAtraso(l.dias_atraso)?.chave === f.chave);
    return cartao(f.rotulo, deCentavos(soma(da, campoValor)), 'moeda');
  });
}

async function inadimplencia(scope) {
  const hoje = dataLocalISO();
  const linhas = await runQuery(
    `SELECT a.id AS aluno_id, a.nome, a.matricula, a.telefone, COALESCE(pl.nome, 'Sem plano') AS plano,
            COUNT(*) AS mensalidades, MIN(d.vencimento) AS vencimento, SUM(d.saldo) AS saldo
     FROM (
       SELECT m.aluno_id, SUBSTR(m.vencimento, 1, 10) AS vencimento,
              ${cent('m.valor_cobrado')} - COALESCE((SELECT SUM(${cent('p.valor_pago')}) FROM pagamento p WHERE p.mensalidade_id = m.id AND p.estornado_em IS NULL), 0) AS saldo
       FROM mensalidade m
       WHERE m.tenant_id = ? AND m.unit_id = ? AND m.deleted_at IS NULL AND m.status IN ('em_aberto', 'parcial', 'vencido')
         AND m.vencimento IS NOT NULL AND m.vencimento <> '0000-00-00' AND SUBSTR(m.vencimento, 1, 10) < ?
     ) d
     JOIN aluno a ON a.id = d.aluno_id
     LEFT JOIN plano pl ON pl.id = a.plano_id AND pl.tenant_id = a.tenant_id
     WHERE d.saldo > 0
     GROUP BY a.id, a.nome, a.matricula, a.telefone, pl.nome
     ORDER BY MIN(d.vencimento), a.nome LIMIT ${LIMITE}`, [...escopo(scope), hoje]
  );
  const com = linhas.map((l) => ({ ...l, dias_atraso: diasEntre(l.vencimento, hoje) }));
  return {
    cartoes: [cartao('Alunos em atraso', com.length), cartao('Valor em atraso', deCentavos(soma(com, 'saldo')), 'moeda'), ...faixasDe(com, 'saldo')],
    colunas: [col('nome', 'Aluno'), col('matricula', 'Matrícula'), col('telefone', 'Telefone'), col('plano', 'Plano'), col('mensalidades', 'Mensalidades', 'numero'),
      col('vencimento', 'Vencida desde', 'data'), col('dias_atraso', 'Dias', 'numero'), col('saldo', 'Em atraso', 'moeda')],
    linhas: reais(com, 'saldo'),
  };
}

async function receitaPorPlano(scope, { de, ate }) {
  const linhas = await runQuery(
    `SELECT x.plano, SUM(x.pagamentos) AS pagamentos, COUNT(DISTINCT x.aluno_id) AS alunos, SUM(x.recebido) AS recebido, SUM(x.encargos) AS encargos, SUM(x.devolvido) AS devolvido
     FROM (
       SELECT COALESCE(pl.nome, 'Sem plano') AS plano, m.aluno_id, 1 AS pagamentos, ${cent('p.valor_pago')} AS recebido,
              COALESCE(p.multa_centavos, 0) + COALESCE(p.juros_centavos, 0) AS encargos, 0 AS devolvido
       FROM pagamento p LEFT JOIN mensalidade m ON m.id = p.mensalidade_id LEFT JOIN plano pl ON pl.id = m.plano_id
       WHERE p.tenant_id = ? AND p.unit_id = ? AND SUBSTR(p.data_pagamento, 1, 10) BETWEEN ? AND ?
       UNION ALL
       SELECT COALESCE(pl.nome, 'Sem plano'), NULL, 0, 0, 0, d.valor_centavos
       FROM pagamento_devolucao d JOIN pagamento_estorno e ON e.id = d.pagamento_estorno_id
       LEFT JOIN mensalidade m ON m.id = e.mensalidade_id LEFT JOIN plano pl ON pl.id = m.plano_id
       WHERE d.tenant_id = ? AND d.unit_id = ? AND SUBSTR(e.data_operacao, 1, 10) BETWEEN ? AND ?
     ) x GROUP BY x.plano ORDER BY SUM(x.recebido) DESC, x.plano`, [...escopo(scope), de, ate, ...escopo(scope), de, ate]
  );
  const com = linhas.map((l) => ({ ...l, liquido: Number(l.recebido) + Number(l.encargos) - Number(l.devolvido), ticket: Number(l.pagamentos) ? Math.round(Number(l.recebido) / Number(l.pagamentos)) : 0 }));
  return {
    cartoes: [cartao('Recebido', deCentavos(soma(com, 'recebido')), 'moeda'), cartao('Multa e juros', deCentavos(soma(com, 'encargos')), 'moeda'),
      cartao('Devolvido', deCentavos(soma(com, 'devolvido')), 'moeda'), cartao('Líquido', deCentavos(soma(com, 'liquido')), 'moeda')],
    colunas: [col('plano', 'Plano'), col('alunos', 'Alunos', 'numero'), col('pagamentos', 'Pagamentos', 'numero'), col('recebido', 'Recebido', 'moeda'), col('ticket', 'Ticket médio', 'moeda'),
      col('encargos', 'Multa e juros', 'moeda'), col('devolvido', 'Devolvido', 'moeda'), col('liquido', 'Líquido', 'moeda')],
    linhas: reais(com, 'recebido', 'encargos', 'devolvido', 'liquido', 'ticket'),
  };
}

async function vendas(scope, { de, ate }) {
  const linhas = await runQuery(
    `SELECT x.produto, SUM(x.vendas) AS vendas, SUM(x.quantidade) AS quantidade, SUM(x.vendido) AS vendido, SUM(x.estornado) AS estornado
     FROM (
       SELECT COALESCE(v.produto_nome, pr.nome, 'Produto removido') AS produto, 1 AS vendas, v.quantidade,
              ${cent('COALESCE(v.valor_total, v.quantidade * v.preco_unitario)')} AS vendido, 0 AS estornado
       FROM venda_produto v LEFT JOIN produto pr ON pr.id = v.produto_id
       WHERE v.tenant_id = ? AND v.unit_id = ? AND v.deleted_at IS NULL AND SUBSTR(COALESCE(v.data_operacao, v.data_venda), 1, 10) BETWEEN ? AND ?
       UNION ALL
       SELECT COALESCE(v.produto_nome, pr.nome, 'Produto removido'), 0, 0, 0, ${cent('e.valor_estornado')}
       FROM venda_estorno e JOIN venda_produto v ON v.id = e.venda_id LEFT JOIN produto pr ON pr.id = v.produto_id
       WHERE e.tenant_id = ? AND e.unit_id = ? AND e.status = 'executada' AND SUBSTR(e.data_operacao, 1, 10) BETWEEN ? AND ?
     ) x GROUP BY x.produto ORDER BY SUM(x.vendido) DESC, x.produto LIMIT ${LIMITE}`, [...escopo(scope), de, ate, ...escopo(scope), de, ate]
  );
  const com = linhas.map((l) => ({ ...l, liquido: Number(l.vendido) - Number(l.estornado) }));
  return {
    cartoes: [cartao('Vendas', soma(com, 'vendas')), cartao('Itens vendidos', soma(com, 'quantidade')), cartao('Vendido', deCentavos(soma(com, 'vendido')), 'moeda'),
      cartao('Líquido de estornos', deCentavos(soma(com, 'liquido')), 'moeda')],
    colunas: [col('produto', 'Produto'), col('vendas', 'Vendas', 'numero'), col('quantidade', 'Itens', 'numero'), col('vendido', 'Vendido', 'moeda'), col('estornado', 'Estornado', 'moeda'), col('liquido', 'Líquido', 'moeda')],
    linhas: reais(com, 'vendido', 'estornado', 'liquido'),
  };
}

async function frequencia(scope, { de, ate }) {
  const horas = await runQuery(
    `SELECT data_operacao AS dia, hora_operacao AS hora, SUM(CASE WHEN resultado = 'permitido' THEN 1 ELSE 0 END) AS permitidos, SUM(CASE WHEN resultado = 'permitido' THEN 0 ELSE 1 END) AS negados
     FROM acesso WHERE tenant_id = ? AND unit_id = ? AND data_operacao BETWEEN ? AND ? GROUP BY data_operacao, hora_operacao`, [...escopo(scope), de, ate]
  );
  const [{ alunos }] = await runQuery("SELECT COUNT(DISTINCT aluno_id) AS alunos FROM acesso WHERE tenant_id = ? AND unit_id = ? AND data_operacao BETWEEN ? AND ? AND resultado = 'permitido'", [...escopo(scope), de, ate]);
  const semana = DIAS_SEMANA.map((dia) => ({ dia, dias: new Set(), permitidos: 0, negados: 0, horas: {} }));
  const porHora = {};
  for (const h of horas) {
    const s = semana[new Date(`${h.dia}T00:00:00Z`).getUTCDay()];
    s.dias.add(h.dia);
    s.permitidos += Number(h.permitidos);
    s.negados += Number(h.negados);
    s.horas[h.hora] = (s.horas[h.hora] || 0) + Number(h.permitidos);
    porHora[h.hora] = (porHora[h.hora] || 0) + Number(h.permitidos);
  }
  const pico = (mapa) => {
    const [hora] = Object.entries(mapa).sort((a, b) => b[1] - a[1])[0] || [];
    return hora === undefined ? '—' : `${String(hora).padStart(2, '0')}h`;
  };
  const dias = new Set(horas.map((h) => h.dia)).size;
  const total = soma(semana, 'permitidos');
  return {
    cartoes: [cartao('Entradas permitidas', total), cartao('Média por dia aberto', dias ? Math.round(total / dias) : 0), cartao('Alunos que vieram', Number(alunos)), cartao('Hora de pico', pico(porHora), 'texto')],
    colunas: [col('dia', 'Dia da semana'), col('dias', 'Dias com movimento', 'numero'), col('permitidos', 'Permitidas', 'numero'), col('media', 'Média por dia', 'numero'), col('pico', 'Hora de pico'), col('negados', 'Negadas', 'numero')],
    linhas: semana.map((s) => ({ dia: s.dia, dias: s.dias.size, permitidos: s.permitidos, media: s.dias.size ? Math.round(s.permitidos / s.dias.size) : 0, pico: pico(s.horas), negados: s.negados })),
  };
}

async function ausentes(scope, { dias }) {
  const n = [7, 15, 30, 60].includes(Number(dias)) ? Number(dias) : 15;
  const hoje = dataLocalISO();
  const linhas = (await AlunoConsultaService.ausentes(scope, somarDias(hoje, -n), LIMITE))
    .map((l) => ({ ...l, aluno_id: l.id, dias_sem_vir: l.ultima_entrada ? diasEntre(l.ultima_entrada, hoje) : null }));
  return {
    parametros: { dias: n },
    cartoes: [cartao(`Ativos sem vir há mais de ${n} dias`, linhas.length), cartao('Nunca entraram', linhas.filter((l) => !l.ultima_entrada).length)],
    colunas: [col('nome', 'Aluno'), col('matricula', 'Matrícula'), col('telefone', 'Telefone'), col('plano_nome', 'Plano'), col('ultima_entrada', 'Última entrada', 'data'), col('dias_sem_vir', 'Dias sem vir', 'numero'), col('cobertura_data_fim', 'Pago até', 'data')],
    linhas,
  };
}

async function caixa(scope, { de, ate }) {
  const sessoes = await runQuery(
    `SELECT id, operador_nome, data_operacao, status, encerrado_por_nome, resultado_json, diferenca_total_centavos, tem_diferenca, conferido_por_nome
     FROM caixa_sessao WHERE tenant_id = ? AND unit_id = ? AND data_operacao BETWEEN ? AND ? ORDER BY data_operacao, id LIMIT ${LIMITE}`, [...escopo(scope), de, ate]
  );
  const linhas = sessoes.map((s) => {
    const meios = Object.values(JSON.parse(s.resultado_json || '{}').meios || {});
    const total = (campo) => (meios.length ? meios.reduce((t, m) => t + Math.round(Number(m[campo] || 0) * 100), 0) : null);
    return {
      caixa_id: s.id, data: s.data_operacao, operador: s.operador_nome, esperado: total('esperado'), contado: total('contado'),
      diferenca: s.status === 'encerrado' ? Number(s.diferenca_total_centavos || 0) : null,
      situacao: s.status === 'aberto' ? 'Aberto' : Number(s.tem_diferenca) ? (s.conferido_por_nome ? `Diferença conferida por ${s.conferido_por_nome}` : 'Diferença a conferir') : 'Sem diferença',
    };
  });
  const fora = linhas.filter((l) => l.diferenca);
  return {
    cartoes: [cartao('Caixas', linhas.length), cartao('Abertos', linhas.filter((l) => l.situacao === 'Aberto').length), cartao('Com diferença', fora.length), cartao('Diferença líquida', deCentavos(soma(fora, 'diferenca')), 'moeda')],
    colunas: [col('data', 'Data', 'data'), col('operador', 'Operador'), col('esperado', 'Esperado', 'moeda'), col('contado', 'Contado', 'moeda'), col('diferenca', 'Diferença', 'moeda'), col('situacao', 'Situação')],
    linhas: linhas.map((l) => ({ ...l, ...Object.fromEntries(['esperado', 'contado', 'diferenca'].map((c) => [c, l[c] === null ? null : deCentavos(l[c])])) })),
  };
}

async function contasPagar(scope, { ate }) {
  const hoje = dataLocalISO();
  const linhas = (await runQuery(
    `SELECT cf.id AS conta_id, cf.descricao, f.nome AS fornecedor, pc.nome AS categoria, SUBSTR(${ContasPagarService.VENCIMENTO}, 1, 10) AS vencimento, ${cent('cf.valor')} AS valor
     FROM conta_financeira cf LEFT JOIN fornecedor f ON f.id = cf.fornecedor_id LEFT JOIN plano_contas pc ON pc.id = cf.plano_contas_id AND pc.tenant_id = cf.tenant_id
     WHERE cf.tenant_id = ? AND cf.unit_id = ? AND cf.deleted_at IS NULL AND cf.origem = 'conta_financeira' AND cf.tipo = 'despesa' AND cf.status = 'pendente'
       AND SUBSTR(${ContasPagarService.VENCIMENTO}, 1, 10) <= ?
     ORDER BY ${ContasPagarService.VENCIMENTO}, cf.id LIMIT ${LIMITE}`, [...escopo(scope), ate]
  )).map((l) => ({ ...l, dias_atraso: Math.max(0, diasEntre(l.vencimento, hoje)) }));
  return {
    cartoes: [cartao('A pagar até a data final', deCentavos(soma(linhas, 'valor')), 'moeda'), cartao('Vencido', deCentavos(soma(linhas.filter((l) => l.dias_atraso), 'valor')), 'moeda'), ...faixasDe(linhas, 'valor')],
    colunas: [col('vencimento', 'Vencimento', 'data'), col('descricao', 'Descrição'), col('fornecedor', 'Fornecedor'), col('categoria', 'Categoria'), col('valor', 'Valor', 'moeda'), col('dias_atraso', 'Dias de atraso', 'numero')],
    linhas: reais(linhas, 'valor'),
  };
}

async function despesasPorCategoria(scope, { de, ate }) {
  const linhas = await runQuery(
    `SELECT COALESCE(pc.nome, 'Sem categoria') AS categoria, COUNT(*) AS lancamentos,
            SUM(CASE WHEN cf.status = 'pago' THEN ${cent('cf.valor')} ELSE 0 END) AS pago, SUM(CASE WHEN cf.status = 'pendente' THEN ${cent('cf.valor')} ELSE 0 END) AS pendente
     FROM conta_financeira cf LEFT JOIN plano_contas pc ON pc.id = cf.plano_contas_id AND pc.tenant_id = cf.tenant_id
     WHERE cf.tenant_id = ? AND cf.unit_id = ? AND cf.deleted_at IS NULL AND cf.tipo = 'despesa' AND (cf.origem IS NULL OR cf.origem IN ('conta_financeira', 'reversao_controlada'))
       AND SUBSTR(cf.data_lancamento, 1, 10) BETWEEN ? AND ?
     GROUP BY COALESCE(pc.nome, 'Sem categoria') ORDER BY 3 DESC, 1`, [...escopo(scope), de, ate]
  );
  return {
    cartoes: [cartao('Pago', deCentavos(soma(linhas, 'pago')), 'moeda'), cartao('Pendente', deCentavos(soma(linhas, 'pendente')), 'moeda')],
    colunas: [col('categoria', 'Categoria'), col('lancamentos', 'Lançamentos', 'numero'), col('pago', 'Pago', 'moeda'), col('pendente', 'Pendente', 'moeda')],
    linhas: reais(linhas, 'pago', 'pendente'),
  };
}

const OPERACAO = PERMISSIONS.RELATORIOS_VISUALIZAR;
const FINANCEIRO = PERMISSIONS.FINANCEIRO_ACESSAR;
// `periodo`: 'intervalo' (duas datas), 'ate' (so a final), 'dias' (sem vir) ou null (posicao de hoje).
const RELATORIOS = Object.freeze({
  inadimplencia: { titulo: 'Inadimplência', descricao: 'Quem está em atraso, há quantos dias e quanto deve.', grupo: 'Alunos', permissao: OPERACAO, periodo: null, gerar: inadimplencia },
  ausentes: { titulo: 'Alunos ausentes', descricao: 'Ativos que pararam de vir. Bom para ligar antes que cancelem.', grupo: 'Alunos', permissao: OPERACAO, periodo: 'dias', gerar: ausentes },
  frequencia: { titulo: 'Frequência', descricao: 'Movimento por dia da semana e hora de pico.', grupo: 'Alunos', permissao: OPERACAO, periodo: 'intervalo', gerar: frequencia },
  vendas: { titulo: 'Vendas por produto', descricao: 'O que mais vende, com os estornos do período.', grupo: 'Vendas', permissao: OPERACAO, periodo: 'intervalo', gerar: vendas },
  'receita-por-plano': { titulo: 'Receita por plano', descricao: 'Mensalidades recebidas, multa, juros e devoluções.', grupo: 'Financeiro', permissao: FINANCEIRO, periodo: 'intervalo', gerar: receitaPorPlano },
  'despesas-por-categoria': { titulo: 'Despesas por categoria', descricao: 'Pago e pendente em cada categoria do plano de contas.', grupo: 'Financeiro', permissao: FINANCEIRO, periodo: 'intervalo', gerar: despesasPorCategoria },
  'contas-a-pagar': { titulo: 'Contas a pagar', descricao: 'Pendentes e vencidas, por faixa de atraso.', grupo: 'Financeiro', permissao: FINANCEIRO, periodo: 'ate', gerar: contasPagar },
  caixa: { titulo: 'Caixas do período', descricao: 'Esperado, contado e diferença de cada turno.', grupo: 'Financeiro', permissao: FINANCEIRO, periodo: 'intervalo', gerar: caixa },
});

const catalogo = (papel) => Object.entries(RELATORIOS)
  .filter(([, r]) => roleHasPermission(papel, r.permissao))
  .map(([chave, r]) => ({ chave, titulo: r.titulo, descricao: r.descricao, grupo: r.grupo, periodo: r.periodo }));

async function gerar(chave, papel, scope, query = {}) {
  const rel = Object.hasOwn(RELATORIOS, chave) ? RELATORIOS[chave] : null;
  if (!rel) throw new AppError('Relatorio nao encontrado', 404, 'RELATORIO_NAO_ENCONTRADO');
  if (!roleHasPermission(papel, rel.permissao)) throw new AppError('Permissao negada para este relatorio', 403, 'PERMISSAO_NEGADA', { permission: rel.permissao, papel });
  const hoje = dataLocalISO();
  const de = query.data_inicial || `${hoje.slice(0, 8)}01`;
  const ate = query.data_final || hoje;
  if (rel.periodo === 'intervalo' || rel.periodo === 'ate') {
    if (!dataValida(ate) || (rel.periodo === 'intervalo' && (!dataValida(de) || de > ate))) throw new AppError('Periodo invalido', 400, 'PERIODO_INVALIDO');
  }
  const r = await rel.gerar(scope, { de, ate, dias: query.dias });
  return {
    chave, titulo: rel.titulo, periodo: rel.periodo,
    parametros: { ...(rel.periodo === 'intervalo' ? { data_inicial: de, data_final: ate } : rel.periodo === 'ate' ? { data_final: ate } : {}), ...(r.parametros || {}) },
    gerado_em: new Date().toISOString(), limitado: r.linhas.length >= LIMITE,
    cartoes: r.cartoes, colunas: r.colunas, linhas: r.linhas,
  };
}

module.exports = { RELATORIOS, catalogo, gerar };

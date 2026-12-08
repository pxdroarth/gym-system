// Smoke FIN-01 e FIN-03 · As telas do financeiro batem entre si (03/12/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev` e a API rodando sobre ela.
// Registra, no mes corrente da Matriz, um pagamento de mensalidade em Pix
// estornado e devolvido em Pix, uma venda em dois meios e duas baixas de conta.
// O dinheiro que de fato ficou na unidade e R$ 25,00 (0 + 30 + 10 - 15). A
// conferencia por meio do fechamento, os indicadores do Financeiro e o painel
// da Rede tem de mostrar a mesma variacao. Confere tambem que as receitas
// automaticas de mensalidade e de venda ficam na categoria de receita da
// propria Rede (FIN-03). Le o SQLite somente para conferir as categorias.
//
// Uso:
//   node tests/scripts/smoke-fin-telas-batem.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
// Variaveis: SEED_DEV_PASSWORD (dev12345).

const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASE = (args['base-url'] || process.env.SMOKE_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const DB_PATH = path.resolve(args.db || 'backend/academia.sqlite');
const PW = process.env.SEED_DEV_PASSWORD || 'dev12345';
const RUN = Date.now().toString(36);
const NOME = 'smoke-fin-telas-batem';

const sqlite3 = require(require.resolve('sqlite3', { paths: [process.cwd(), path.join(__dirname, '..', '..')] }));
const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY);
const q1 = (sql, p = []) => new Promise((ok, ko) => db.get(sql, p, (e, r) => (e ? ko(e) : ok(r))));

const resultados = {};
let atual = 'setup';
function grupo(nome) { atual = nome; resultados[nome] = resultados[nome] || { ok: 0, falhas: 0 }; console.log(`\n== ${nome}`); }
function check(label, cond, extra = '') {
  resultados[atual] = resultados[atual] || { ok: 0, falhas: 0 };
  if (cond) resultados[atual].ok += 1; else resultados[atual].falhas += 1;
  console.log(`${cond ? '[OK]     ' : '[FALHOU] '}${label}${extra !== '' ? ` - ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
}

async function req(method, p, { s, unit, body } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${s.token}`;
  if (unit) headers['X-Unit-Id'] = String(unit);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { s: r.status, j, code: j?.code || null, t };
}
async function login(l) {
  const r = await req('POST', '/auth/login', { body: { login: l, senha: PW } });
  if (r.s !== 200) throw new Error(`login ${l}: ${r.s} ${r.code}`);
  return { token: r.j.data.token, user: r.j.data.usuario, login: l };
}
const dado = (r) => r.j?.data || r.j;
const cent = (v) => Math.round(Number(v || 0) * 100);

(async () => {
  grupo('setup');
  const owner = await login('owner');
  const admin = await login('admin.academia');
  const financeiro = await login('financeiro');
  const recepcao = await login('recepcao');
  const matriz = Number(owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const [ano, mes] = hoje.split('-').map(Number);

  const fotografar = async () => {
    const conf = dado(await req('GET', `/fechamento-mensal/${ano}/${mes}`, { s: owner, unit: matriz })).analise.conferencia;
    const kpi = (await req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: owner, unit: matriz })).j;
    const rede = dado(await req('GET', '/tenant-dashboard/resumo', { s: owner, unit: matriz }));
    return { conferencia: cent(conf.total.liquido), indicadores: cent(kpi.lucro_real), rede: cent(rede.totais.saldo) };
  };
  const antes = await fotografar();
  check('setup: as tres telas respondem', Number.isFinite(antes.conferencia) && Number.isFinite(antes.indicadores) && Number.isFinite(antes.rede), antes);

  // Mensalidade de R$ 100 paga em Pix, estornada e devolvida em Pix.
  const planos = dado(await req('GET', '/planos', { s: owner, unit: matriz }));
  const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
  const aluno = dado(await req('POST', '/alunos', { s: owner, unit: matriz, body: { nome: `FIN Aluno ${RUN}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } }));
  const mens = dado(await req('POST', '/mensalidades', { s: owner, unit: matriz, body: { aluno_id: aluno.id, plano_id: plano.id, vencimento: hoje, valor_cobrado: 100 } }));
  const pag = await req('POST', '/pagamentos', { s: recepcao, unit: matriz, body: { mensalidade_id: mens.id, valor_pago: 100, forma_pagamento: 'pix' } });
  check('setup: pagamento de R$ 100 em Pix', pag.s === 201, `${pag.s} ${pag.code || ''}`);
  const pagamentoId = pag.j.pagamento?.id || pag.j.id;
  const pedido = (await req('POST', `/pagamentos/${pagamentoId}/estornos`, { s: recepcao, unit: matriz, body: { motivo: 'FIN telas batem' } })).j;
  await req('POST', `/pagamentos/estornos/${pedido.id}/aprovar`, { s: admin, unit: matriz });
  const ex = await req('POST', `/pagamentos/estornos/${pedido.id}/executar`, { s: financeiro, unit: matriz, body: { devolucoes: [{ meio: 'pix', valor: 100 }], devolucao_confirmada: true } });
  check('setup: estorno executado com devolucao de R$ 100 em Pix', ex.s === 200, `${ex.s} ${ex.code || ''} ${ex.j?.error || ''}`);

  // Venda de R$ 30 em dois meios.
  const fd = new FormData(); fd.append('nome', `FIN Produto ${RUN}`); fd.append('preco', '15'); fd.append('estoque', '10');
  const prod = await (await fetch(`${BASE}/produtos`, { method: 'POST', headers: { Authorization: `Bearer ${owner.token}`, 'X-Unit-Id': String(matriz) }, body: fd })).json();
  const venda = await req('POST', '/vendas-produtos', { s: recepcao, unit: matriz, body: { produto_id: prod.id, quantidade: 2, pagamentos: [{ meio: 'dinheiro', valor: 10 }, { meio: 'pix', valor: 20 }] } });
  check('setup: venda de R$ 30 em dinheiro e Pix', venda.s === 201, `${venda.s} ${venda.code || ''}`);
  const vendaId = dado(venda).id || dado(venda).venda?.id;

  // Contas: R$ 10 a receber em dinheiro e R$ 15 a pagar em Pix, ja baixadas.
  const conta = (tipo, valor, meio) => req('POST', '/contas-financeiras', { s: financeiro, unit: matriz, body: { descricao: `FIN ${tipo} ${RUN}`, tipo, valor, data_lancamento: hoje, status: 'pago', meio_baixa: meio } });
  check('setup: conta a receber de R$ 10 baixada', (await conta('receita', 10, 'dinheiro')).s === 201);
  check('setup: conta a pagar de R$ 15 baixada', (await conta('despesa', 15, 'pix')).s === 201);

  // ===================================================================
  grupo('FIN-01: as tres telas mostram a mesma variacao');
  const depois = await fotografar();
  const variacao = Object.fromEntries(Object.keys(depois).map((k) => [k, depois[k] - antes[k]]));
  check('conferencia por meio do fechamento: +R$ 25,00', variacao.conferencia === 2500, variacao);
  check('indicadores do Financeiro (lucro do mes): +R$ 25,00', variacao.indicadores === 2500, variacao);
  check('painel da Rede (saldo): +R$ 25,00', variacao.rede === 2500, variacao);
  check('as tres telas batem entre si', variacao.conferencia === variacao.indicadores && variacao.indicadores === variacao.rede, variacao);

  // ===================================================================
  grupo('FIN-03: receitas automaticas na categoria de receita da propria Rede');
  const categoria = (origem, origemId) => q1(
    `SELECT cf.tenant_id, pc.nome, pc.tipo, pc.tenant_id AS categoria_tenant
     FROM conta_financeira cf LEFT JOIN plano_contas pc ON pc.id = cf.plano_contas_id
     WHERE cf.origem = ? AND cf.origem_id = ? AND cf.deleted_at IS NULL`, [origem, origemId]
  );
  const catPag = await categoria('pagamento_mensalidade', pagamentoId);
  check('pagamento de mensalidade: categoria "Mensalidades", receita, da mesma Rede',
    catPag?.nome === 'Mensalidades' && catPag.tipo === 'receita' && catPag.categoria_tenant === catPag.tenant_id, catPag);
  const catVenda = await categoria('venda_produto', vendaId);
  check('venda de produto: categoria "Vendas de produtos", receita, da mesma Rede',
    catVenda?.nome === 'Vendas de produtos' && catVenda.tipo === 'receita' && catVenda.categoria_tenant === catVenda.tenant_id, catVenda);
  const erradas = await q1(
    `SELECT COUNT(*) AS n FROM conta_financeira cf
     WHERE cf.tipo = 'receita' AND cf.tenant_id IS NOT NULL
       AND cf.origem IN ('mensalidade', 'pagamento_mensalidade', 'venda_produto')
       AND NOT EXISTS (SELECT 1 FROM plano_contas pc WHERE pc.id = cf.plano_contas_id AND pc.tenant_id = cf.tenant_id AND pc.tipo = 'receita')`
  );
  check('nenhuma receita automatica com categoria de despesa, de outra Rede ou sem categoria (lancamentos antigos corrigidos)', erradas.n === 0, erradas);
  const duplicadas = await q1(
    `SELECT COUNT(*) AS n FROM (
       SELECT tenant_id, nome FROM plano_contas WHERE tipo = 'receita' AND nome IN ('Mensalidades', 'Vendas de produtos')
       GROUP BY tenant_id, nome HAVING COUNT(*) > 1)`
  );
  check('cada Rede tem uma unica categoria "Mensalidades" e uma unica "Vendas de produtos"', duplicadas.n === 0, duplicadas);

  let ok = 0; let falhas = 0;
  console.log('\nResumo por grupo:');
  for (const [nome, x] of Object.entries(resultados)) {
    ok += x.ok; falhas += x.falhas;
    console.log(`  ${nome}: ${x.ok}/${x.ok + x.falhas}`);
  }
  db.close();
  console.log(`[${NOME}] ${ok}/${ok + falhas} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error(`[${NOME}] erro`, e);
  process.exit(1);
});

// Smoke FIN-11 e FIN-12 · Dia da operacao no fuso da academia e cobranca com
// vencimento em mes fechado (07/12/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev`. Sobe a API dentro deste
// processo, com o relogio do Node simulado em janeiro e fevereiro de 2027
// (fora das datas do seed), e opera pelas rotas reais na Matriz:
//
// FIN-11: venda as 22h30 de 31/01/2027 no horario da academia (01/02 em UTC).
//   A venda pertence a 31/01: aparece na conferencia de janeiro e nao na de
//   fevereiro, no filtro de vendas do dia 31 e nos indicadores do mes. O
//   pagamento de mensalidade no mesmo horario tambem fica em 31/01.
// FIN-12: aluno com vencimento no dia 25 quita a primeira cobranca em janeiro;
//   em 03/02, com janeiro fechado, a cobranca do ciclo 25/01 a 24/02 vence em
//   01/02 (primeiro dia aberto). O ciclo e o dia de vencimento nao mudam.
//
// Uso (na raiz do repo, API parada):
//   node tests/scripts/smoke-fin-11-12-datas.js [--porta=3391]
// Variaveis: SEED_DEV_PASSWORD (dev12345).

'use strict';

const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PORTA = Number(args.porta || 3391);
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const NOME = 'smoke-fin-11-12-datas';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; o relogio simulado anda meses.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = 'silent';

const DataReal = Date;
let agoraMs = DataReal.parse('2027-01-20T08:00:00-03:00');
class DataSimulada extends DataReal {
  constructor(...a) { if (a.length) super(...a); else super(agoraMs); }
  static now() { return agoraMs; }
}
global.Date = DataSimulada;
const relogio = (dia, hora) => { agoraMs = DataReal.parse(`${dia}T${hora}:00-03:00`); };

const resultados = {};
let atual = 'setup';
function grupo(nome) { atual = nome; resultados[nome] = resultados[nome] || { ok: 0, falhas: 0 }; console.log(`\n== ${nome}`); }
function check(label, cond, extra = '') {
  resultados[atual] = resultados[atual] || { ok: 0, falhas: 0 };
  if (cond) resultados[atual].ok += 1; else resultados[atual].falhas += 1;
  console.log(`${cond ? '[OK]     ' : '[FALHOU] '}${label}${extra !== '' ? ` - ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
}

const BASE = `http://127.0.0.1:${PORTA}`;
const sessoes = {};
async function req(metodo, rota, { s, unit, body, idem } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${sessoes[s].token}`;
  if (unit) headers['X-Unit-Id'] = String(unit);
  if (idem) headers['Idempotency-Key'] = randomUUID();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + rota, { method: metodo, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { s: r.status, j, d: j?.data || j, code: j?.code || null, t };
}
async function exigir(resposta, esperado, contexto) {
  const r = await resposta;
  const ok = Array.isArray(esperado) ? esperado.includes(r.s) : r.s === esperado;
  if (!ok) throw new Error(`${contexto}: esperado ${esperado}, veio ${r.s} ${r.code || ''} ${String(r.j?.error || r.j?.message || r.t).slice(0, 200)}`);
  return r;
}
async function login(nome) {
  const r = await exigir(req('POST', '/auth/login', { body: { login: nome, senha: SENHA } }), 200, `login ${nome}`);
  sessoes[nome] = { token: r.j.data.token, user: r.j.data.usuario };
}
async function esperarApi() {
  for (let i = 0; i < 100; i += 1) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return; } catch { /* subindo */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error('API nao subiu');
}
const cent = (v) => Math.round(Number(v || 0) * 100);
const contagem = (valores) => ({ dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0, ...valores });
// Entrada em dinheiro da conferencia por meio (vendas, mensalidades e contas).
const dinheiroVendas = (conf) => cent((conf?.meios || []).find((m) => m.meio === 'dinheiro')?.entrada ?? 0);

(async () => {
  require(path.join(__dirname, '..', '..', 'backend', 'server'));
  await esperarApi();
  grupo('setup');
  for (const l of ['owner', 'admin.academia', 'financeiro', 'recepcao']) await login(l);
  const matriz = Number(sessoes.owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const planos = (await exigir(req('GET', '/planos', { s: 'owner', unit: matriz }), 200, 'planos')).d;
  const basico = planos.find((p) => p.nome === 'Plano Basico');
  const produtos = (await exigir(req('GET', '/produtos', { s: 'owner', unit: matriz }), 200, 'produtos')).d;
  const produto = produtos.find((p) => Number(p.estoque) > 2);
  check('seed com plano basico e produto em estoque', Boolean(basico && produto));
  await exigir(req('PATCH', '/caixa/politica', { s: 'owner', unit: matriz, body: { caixa_obrigatorio: true } }), 200, 'politica de caixa');

  // ------------------------------------------------ aluno e primeira cobranca
  relogio('2027-01-20', '09:00');
  const caixa1 = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', unit: matriz, body: { troco_inicial: 100 } }), [200, 201], 'abrir caixa 20/01')).d;
  const aluno = (await exigir(req('POST', '/alunos', {
    s: 'recepcao', unit: matriz,
    body: { nome: `Aluno FIN12 ${randomUUID().slice(0, 6)}`, data_nascimento: '1990-05-10', plano_id: basico.id, dia_vencimento: 25, status: 'ativo', email: `fin12.${Date.now()}@smoke.local` },
  }), 201, 'cadastrar aluno')).d;
  const previa1 = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id } }), 200, 'previa 1');
  const cob1 = (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id, previa: previa1.j } }), [200, 201], 'emitir 1')).d;
  await exigir(req('POST', '/pagamentos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { mensalidade_id: cob1.id, valor_pago: Number(cob1.valor_cobrado), forma_pagamento: 'pix' },
  }), 201, 'pagar cobranca 1');
  relogio('2027-01-20', '18:00');
  await exigir(req('POST', `/caixa/${caixa1.id}/encerrar`, { s: 'recepcao', unit: matriz, body: { contagem: contagem({ dinheiro: 100, pix: Number(cob1.valor_cobrado) }) } }), 200, 'encerrar caixa 20/01');

  // ------------------------------------------------ FIN-11: venda as 22h30 de 31/01
  grupo('FIN-11: dia da operacao no fuso da academia');
  relogio('2027-01-31', '21:00');
  const confJanAntes = (await exigir(req('GET', '/fechamento-mensal/2027/1', { s: 'owner', unit: matriz }), 200, 'jan antes')).d.analise.conferencia;
  const confFevAntes = (await exigir(req('GET', '/fechamento-mensal/2027/2', { s: 'owner', unit: matriz }), 200, 'fev antes')).d.analise.conferencia;
  const kpiAntes = (await exigir(req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: 'owner', unit: matriz }), 200, 'kpi antes')).j;
  const caixa2 = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', unit: matriz, body: { troco_inicial: 100 } }), [200, 201], 'abrir caixa 31/01')).d;
  check('caixa aberto as 21h de 31/01 tem data de operacao 31/01', String(caixa2.data_operacao) === '2027-01-31', caixa2.data_operacao);

  relogio('2027-01-31', '22:30');
  const valorVenda = Number(produto.preco);
  const venda = (await exigir(req('POST', '/vendas-produtos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { produto_id: produto.id, quantidade: 1, pagamentos: [{ meio: 'dinheiro', valor: valorVenda }] },
  }), 201, 'venda 22h30')).d;
  const vendaId = venda.id || venda.venda?.id || venda.data?.id;

  const doDia = (await exigir(req('GET', '/vendas-produtos?data_inicial=2027-01-31&data_final=2027-01-31&limite=100', { s: 'owner', unit: matriz }), 200, 'vendas do dia 31')).j;
  const listaDoDia = doDia.vendas;
  const registro = (Array.isArray(listaDoDia) ? listaDoDia : []).find((v) => Number(v.id) === Number(vendaId));
  check('venda das 22h30 aparece no filtro do dia 31/01', Boolean(registro), { vendaId });
  check('data_operacao da venda = 2027-01-31', registro?.data_operacao === '2027-01-31', registro?.data_operacao);
  check('data_venda continua sendo o instante em UTC (01/02 01:30)', String(registro?.data_venda || '').startsWith('2027-02-01 01:30'), registro?.data_venda);

  const confJan = (await exigir(req('GET', '/fechamento-mensal/2027/1', { s: 'owner', unit: matriz }), 200, 'jan depois')).d.analise.conferencia;
  const confFev = (await exigir(req('GET', '/fechamento-mensal/2027/2', { s: 'owner', unit: matriz }), 200, 'fev depois')).d.analise.conferencia;
  check('conferencia de janeiro recebe a venda em dinheiro', dinheiroVendas(confJan) - dinheiroVendas(confJanAntes) === cent(valorVenda),
    { antes: dinheiroVendas(confJanAntes), depois: dinheiroVendas(confJan), venda: cent(valorVenda) });
  check('conferencia de fevereiro nao recebe a venda', dinheiroVendas(confFev) === dinheiroVendas(confFevAntes),
    { antes: dinheiroVendas(confFevAntes), depois: dinheiroVendas(confFev) });
  const kpi = (await exigir(req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: 'owner', unit: matriz }), 200, 'kpi depois')).j;
  check('indicadores do mes (janeiro, as 22h30 de 31/01) somam a venda', cent(kpi.lucro_real) - cent(kpiAntes.lucro_real) === cent(valorVenda),
    { antes: kpiAntes.lucro_real, depois: kpi.lucro_real });

  relogio('2027-01-31', '22:50');
  const encerrado = (await exigir(req('POST', `/caixa/${caixa2.id}/encerrar`, { s: 'recepcao', unit: matriz, body: { contagem: contagem({ dinheiro: 100 + valorVenda }) } }), 200, 'encerrar caixa 31/01')).d;
  check('a venda das 22h30 entra no caixa do turno de 31/01 sem diferenca', !encerrado.tem_diferenca, encerrado.resultado || encerrado);

  // ------------------------------------------------ FIN-12: janeiro fechado
  grupo('FIN-12: cobranca com vencimento em mes fechado');
  relogio('2027-02-03', '09:00');
  let fechar = await req('POST', '/fechamento-mensal/2027/1/fechar', { s: 'admin.academia', unit: matriz });
  if (fechar.s === 409 && fechar.code === 'FECHAMENTO_COM_DIVERGENCIA') {
    fechar = await req('POST', '/fechamento-mensal/2027/1/fechar', {
      s: 'admin.academia', unit: matriz,
      body: { ressalva: { motivo: 'Smoke FIN-12', evidencia: 'Divergencias de base do seed', responsavel_id: sessoes.financeiro.user.id } },
    });
  }
  await exigir(Promise.resolve(fechar), 200, 'fechar janeiro');

  const previa2 = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id } }), 200, 'previa 2');
  check('previa mostra vencimento em 01/02 (primeiro dia aberto)', previa2.j?.vencimento === '2027-02-01', previa2.j?.vencimento);
  check('previa informa o vencimento original do ciclo (25/01)', previa2.j?.vencimento_original === '2027-01-25', previa2.j?.vencimento_original);
  const cob2r = await req('POST', '/mensalidades/padrao', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id, previa: previa2.j } });
  check('emissao aceita com janeiro fechado (antes: 423 PERIODO_FECHADO)', [200, 201].includes(cob2r.s), { status: cob2r.s, code: cob2r.code });
  const cob2 = cob2r.d || {};
  check('cobranca vence em 01/02', String(cob2.vencimento || '').slice(0, 10) === '2027-02-01', cob2.vencimento);
  check('ciclo coberto continua 25/01 a 24/02', String(cob2.data_inicio || '').slice(0, 10) === '2027-01-25' && String(cob2.data_fim || '').slice(0, 10) === '2027-02-24',
    { inicio: cob2.data_inicio, fim: cob2.data_fim });
  const alunoDepois = (await exigir(req('GET', `/alunos/${aluno.id}`, { s: 'recepcao', unit: matriz }), 200, 'aluno depois')).d;
  check('dia de vencimento do aluno continua 25', Number((alunoDepois.aluno || alunoDepois).dia_vencimento) === 25, (alunoDepois.aluno || alunoDepois).dia_vencimento);

  // Mes aberto: nada muda.
  relogio('2027-02-26', '09:00');
  const previa3 = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id } }), 200, 'previa 3');
  check('com o mes aberto, o vencimento segue o dia 25 e nao ha ajuste', !previa3.j?.vencimento_original, previa3.j);

  // ------------------------------------------------ resumo
  console.log('\nResumo por grupo:');
  let total = 0; let falhas = 0;
  for (const [g, r] of Object.entries(resultados)) { console.log(`  ${g}: ${r.ok}/${r.ok + r.falhas}`); total += r.ok + r.falhas; falhas += r.falhas; }
  console.log(`[${NOME}] ${total - falhas}/${total} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(`[${NOME}] ERRO: ${e.stack || e.message}`); process.exit(1); });

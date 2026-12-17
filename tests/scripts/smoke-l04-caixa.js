// Smoke L04 · Caixa do turno por operador (sublote E; decisoes de 27/11/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev` e a API rodando sobre ela.
// O smoke liga a exigencia de caixa na Matriz, abre, movimenta, encerra e
// confere caixas, registra pagamentos, uma venda e uma devolucao, confere o
// reflexo no fechamento mensal e, ao final, desliga a exigencia e deixa todos
// os caixas do smoke encerrados e conferidos. Le o SQLite so para conferir.
//
// Uso:
//   node tests/scripts/smoke-l04-caixa.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
// Variaveis: SEED_DEV_PASSWORD (dev12345).

const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASE = (args['base-url'] || process.env.SMOKE_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const DB_PATH = path.resolve(args.db || 'backend/academia.sqlite');
const PW = process.env.SEED_DEV_PASSWORD || 'dev12345';
const RUN = Date.now().toString(36);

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
const zero = { dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0 };

(async () => {
  grupo('setup');
  const owner = await login('owner');
  const admin = await login('admin.academia');
  const gestor = await login('gestor');
  const financeiro = await login('financeiro');
  const recepcao = await login('recepcao');
  const operador = await login('operador');
  const matriz = Number(owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const filial = Number(owner.user.allowedUnits.find((u) => u.codigo === 'filial').id);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const [ano, mes] = hoje.split('-').map(Number);
  const C = '/caixa';
  const caixasDoSmoke = [];

  const planos = dado(await req('GET', '/planos', { s: owner, unit: matriz }));
  const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
  const aluno = dado(await req('POST', '/alunos', { s: owner, unit: matriz, body: { nome: `L04E Aluno ${RUN}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } }));
  const mens = dado(await req('POST', '/mensalidades', { s: owner, unit: matriz, body: { aluno_id: aluno.id, plano_id: plano.id, vencimento: hoje, valor_cobrado: 300, motivo_desconto: 'n/a' } }));
  const fd = new FormData(); fd.append('nome', `L04E Produto ${RUN}`); fd.append('preco', '15'); fd.append('estoque', '10');
  const prod = await (await fetch(`${BASE}/produtos`, { method: 'POST', headers: { Authorization: `Bearer ${owner.token}`, 'X-Unit-Id': String(matriz) }, body: fd })).json();
  const pagar = (s, valor, meio) => req('POST', '/pagamentos', { s, unit: matriz, body: { mensalidade_id: mens.id, valor_pago: valor, ...(meio ? { forma_pagamento: meio } : {}) } });
  const vender = (s) => req('POST', '/vendas-produtos', { s, unit: matriz, body: { produto_id: prod.id, quantidade: 1, pagamentos: [{ meio: 'dinheiro', valor: 15 }] } });
  const contar = async (tabela) => (await q1(`SELECT COUNT(*) AS n FROM ${tabela}`)).n;

  let r = await req('GET', `${C}/politica`, { s: recepcao, unit: matriz });
  check('base de desenvolvimento: exigencia desligada', r.s === 200 && r.j.caixa_obrigatorio === false, r.j);
  r = await req('PATCH', `${C}/politica`, { s: admin, unit: matriz, body: { caixa_obrigatorio: true } });
  check('admin configura a exigencia -> 403', r.s === 403, `${r.s} ${r.code || ''}`);
  r = await req('PATCH', `${C}/politica`, { s: owner, unit: matriz, body: { caixa_obrigatorio: true } });
  check('dono liga a exigencia na Matriz', r.s === 200 && r.j.caixa_obrigatorio === true, `${r.s} ${r.code || ''}`);
  r = await req('GET', `${C}/politica`, { s: owner, unit: filial });
  check('Filial continua sem exigencia', r.s === 200 && r.j.caixa_obrigatorio === false);

  // ===================================================================
  grupo('Sem caixa aberto nao recebe');
  let [pag0, ven0] = [await contar('pagamento'), await contar('venda_produto')];
  r = await pagar(recepcao, 50, 'dinheiro');
  check('pagamento sem caixa -> 409 CAIXA_FECHADO sem gravar', r.s === 409 && r.code === 'CAIXA_FECHADO' && (await contar('pagamento')) === pag0, `${r.s} ${r.code || ''}`);
  const estoqueAntes = (await q1('SELECT estoque FROM produto WHERE id = ?', [prod.id])).estoque;
  r = await vender(recepcao);
  check('venda sem caixa -> 409 CAIXA_FECHADO sem baixar estoque', r.s === 409 && r.code === 'CAIXA_FECHADO' && (await contar('venda_produto')) === ven0
    && (await q1('SELECT estoque FROM produto WHERE id = ?', [prod.id])).estoque === estoqueAntes, `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Abertura');
  r = await req('POST', `${C}/abrir`, { s: operador, unit: matriz, body: { troco_inicial: 10 } });
  check('operador de acesso abre caixa -> 403', r.s === 403, `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/abrir`, { s: recepcao, unit: matriz, body: { troco_inicial: -1 } });
  check('troco negativo -> 400 CAIXA_TROCO_INVALIDO', r.s === 400 && r.code === 'CAIXA_TROCO_INVALIDO', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/abrir`, { s: recepcao, unit: matriz, body: { troco_inicial: 100 } });
  check('recepcao abre com R$ 100 de troco -> 201', r.s === 201 && r.j.status === 'aberto' && r.j.troco_inicial === 100 && r.j.data_operacao === hoje, `${r.s} ${r.code || ''}`);
  const cx1 = r.j; caixasDoSmoke.push(cx1.id);
  r = await req('POST', `${C}/abrir`, { s: recepcao, unit: matriz, body: { troco_inicial: 0 } });
  check('segundo caixa da mesma pessoa -> 409 CAIXA_JA_ABERTO', r.s === 409 && r.code === 'CAIXA_JA_ABERTO', `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Recebimentos vinculados ao caixa');
  pag0 = await contar('pagamento');
  r = await pagar(recepcao, 10);
  check('pagamento sem meio com caixa -> 400 FORMA_PAGAMENTO_OBRIGATORIA sem gravar', r.s === 400 && r.code === 'FORMA_PAGAMENTO_OBRIGATORIA' && (await contar('pagamento')) === pag0, `${r.s} ${r.code || ''}`);
  const pDin = (await pagar(recepcao, 50, 'dinheiro')).j;
  const pPix = (await pagar(recepcao, 30, 'pix')).j;
  await pagar(recepcao, 20, 'cartao_debito');
  const vendaOk = await vender(recepcao);
  check('venda com caixa aberto -> 201', vendaOk.s === 201, `${vendaOk.s} ${vendaOk.code || ''}`);
  const vinc = await q1('SELECT COUNT(*) AS n FROM pagamento WHERE caixa_id = ?', [cx1.id]);
  const vincV = await q1("SELECT COUNT(*) AS n FROM venda_pagamento WHERE caixa_id = ? AND tipo = 'recebimento'", [cx1.id]);
  check('3 pagamentos e 1 recebimento de venda vinculados ao caixa', vinc.n === 3 && vincV.n === 1, [vinc.n, vincV.n]);
  r = await req('GET', `${C}/atual`, { s: recepcao, unit: matriz });
  check('caixa atual sem o esperado (contagem cega) e com a quantidade de lancamentos', r.s === 200 && r.j.caixa?.id === cx1.id && r.j.caixa.resultado === undefined
    && !('esperado' in r.j.caixa) && r.j.caixa.lancamentos.dinheiro === 2 && r.j.caixa.lancamentos.pix === 1, r.j.caixa?.lancamentos);

  // ===================================================================
  grupo('Sangria e reforco');
  r = await req('POST', `${C}/${cx1.id}/movimentos`, { s: recepcao, unit: matriz, body: { tipo: 'sangria', valor: 300, motivo: 'deposito' } });
  check('sangria acima do dinheiro disponivel -> 422', r.s === 422 && r.code === 'SANGRIA_ACIMA_DO_DISPONIVEL', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/movimentos`, { s: recepcao, unit: matriz, body: { tipo: 'sangria', valor: 60, motivo: '' } });
  check('sangria sem motivo -> 400', r.s === 400 && r.code === 'MOTIVO_OBRIGATORIO', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/movimentos`, { s: gestor, unit: matriz, body: { tipo: 'sangria', valor: 10, motivo: 'teste' } });
  check('movimento no caixa de outra pessoa -> 403', r.s === 403 && r.code === 'CAIXA_DE_OUTRO_OPERADOR', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/movimentos`, { s: recepcao, unit: matriz, body: { tipo: 'sangria', valor: 60, motivo: 'Deposito no cofre' } });
  check('sangria de R$ 60 -> 201', r.s === 201, `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/movimentos`, { s: recepcao, unit: matriz, body: { tipo: 'reforco', valor: 10, motivo: 'Troco extra' } });
  check('reforco de R$ 10 -> 201', r.s === 201, `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Devolucao entra no caixa de quem executa');
  r = await req('POST', `${C}/abrir`, { s: financeiro, unit: matriz, body: { troco_inicial: 0 } });
  const cxFin = r.j; caixasDoSmoke.push(cxFin.id);
  const pidDin = pDin.pagamento?.id || pDin.id;
  const ped = (await req('POST', `/pagamentos/${pidDin}/estornos`, { s: recepcao, unit: matriz, body: { motivo: 'L04E' } })).j;
  await req('POST', `/pagamentos/estornos/${ped.id}/aprovar`, { s: admin, unit: matriz });
  r = await req('POST', `/pagamentos/estornos/${ped.id}/executar`, { s: financeiro, unit: matriz, body: { devolucoes: [{ meio: 'dinheiro', valor: 50 }], devolucao_confirmada: true } });
  const dev = await q1('SELECT caixa_id FROM pagamento_devolucao WHERE pagamento_estorno_id = ?', [ped.id]);
  check('devolucao de R$ 50 vinculada ao caixa do financeiro', r.s === 200 && dev?.caixa_id === cxFin.id, [r.s, dev?.caixa_id]);

  // ===================================================================
  grupo('Encerramento com diferenca');
  r = await req('POST', `${C}/${cx1.id}/encerrar`, { s: recepcao, unit: matriz, body: { contagem: { dinheiro: 110, pix: 30 } } });
  check('contagem incompleta -> 400 CAIXA_CONTAGEM_OBRIGATORIA', r.s === 400 && r.code === 'CAIXA_CONTAGEM_OBRIGATORIA', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/encerrar`, { s: gestor, unit: matriz, body: { contagem: zero } });
  check('gestor encerra caixa de outra pessoa sem motivo -> 400', r.s === 400 && r.code === 'MOTIVO_OBRIGATORIO', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/encerrar`, { s: recepcao, unit: matriz, body: { contagem: { dinheiro: 110, pix: 30, cartao_credito: 0, cartao_debito: 20, transferencia: 0 }, observacao: 'faltou troco' } });
  const res = r.j?.resultado;
  const linha = (m) => res?.meios.find((x) => x.meio === m);
  // Dinheiro: 100 troco + 50 pagamento + 15 venda + 10 reforco - 60 sangria = 115 (o estorno saiu do caixa do financeiro).
  check('recepcao encerra -> 200 com esperado por meio', r.s === 200 && r.j.status === 'encerrado' && linha('dinheiro')?.esperado === 115
    && linha('pix')?.esperado === 30 && linha('cartao_debito')?.esperado === 20 && linha('cartao_credito')?.esperado === 0, res?.meios);
  check('diferenca de -R$ 5 no dinheiro', linha('dinheiro')?.diferenca === -5 && r.j.tem_diferenca === true && r.j.diferenca_total === -5, [linha('dinheiro')?.diferenca, r.j?.diferenca_total]);
  check('resultado guarda troco, reforcos e sangrias', res?.troco_inicial === 100 && res.reforcos === 10 && res.sangrias === 60, res);
  r = await pagar(recepcao, 10, 'pix');
  check('depois de encerrar, novo recebimento -> 409 CAIXA_FECHADO', r.s === 409 && r.code === 'CAIXA_FECHADO', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/encerrar`, { s: recepcao, unit: matriz, body: { contagem: zero } });
  check('encerrar de novo -> 409 CAIXA_ENCERRADO', r.s === 409 && r.code === 'CAIXA_ENCERRADO', `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Reflexo no fechamento mensal');
  r = await req('GET', `/fechamento-mensal/${ano}/${mes}`, { s: financeiro, unit: matriz });
  const chaves = (r.j?.analise?.inconsistencias || []).map((i) => i.chave);
  check('diferenca nao conferida e caixa aberto viram divergencias', chaves.includes(`caixa_diferenca_nao_conferida:${cx1.id}`) && chaves.includes(`caixa_aberto:${cxFin.id}`), chaves);

  // ===================================================================
  grupo('Conferencia');
  r = await req('POST', `${C}/${cx1.id}/conferir`, { s: recepcao, unit: matriz, body: { explicacao: 'x' } });
  check('recepcao confere -> 403', r.s === 403, `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/conferir`, { s: financeiro, unit: matriz, body: { explicacao: '' } });
  check('sem explicacao -> 400', r.s === 400 && r.code === 'CAIXA_EXPLICACAO_OBRIGATORIA', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/conferir`, { s: financeiro, unit: matriz, body: { explicacao: 'Troco dado a mais; recepcao orientada' } });
  check('financeiro confere a diferenca -> 200', r.s === 200 && r.j.conferido_por === String(financeiro.user.id), `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx1.id}/conferir`, { s: owner, unit: matriz, body: { explicacao: 'de novo' } });
  check('conferir de novo -> 409 CAIXA_JA_CONFERIDO', r.s === 409 && r.code === 'CAIXA_JA_CONFERIDO', `${r.s} ${r.code || ''}`);
  // Caixa do financeiro: esperado dinheiro -50 (so a devolucao); conta 0 -> diferenca +50.
  r = await req('POST', `${C}/${cxFin.id}/encerrar`, { s: financeiro, unit: matriz, body: { contagem: zero } });
  check('financeiro encerra o proprio caixa com diferenca', r.s === 200 && r.j.tem_diferenca === true, `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cxFin.id}/conferir`, { s: financeiro, unit: matriz, body: { explicacao: 'Devolucao paga com dinheiro do cofre' } });
  check('quem operou nao confere o proprio caixa -> 403 CAIXA_AUTOCONFERENCIA', r.s === 403 && r.code === 'CAIXA_AUTOCONFERENCIA', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cxFin.id}/conferir`, { s: admin, unit: matriz, body: { explicacao: 'Devolucao paga com dinheiro do cofre' } });
  check('admin confere o caixa do financeiro -> 200', r.s === 200, `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Caixa esquecido aberto');
  r = await req('POST', `${C}/abrir`, { s: recepcao, unit: matriz, body: { troco_inicial: 20 } });
  const cx2 = r.j; caixasDoSmoke.push(cx2.id);
  r = await req('POST', `${C}/${cx2.id}/encerrar`, { s: financeiro, unit: matriz, body: { contagem: { ...zero, dinheiro: 20 }, motivo: 'esqueceu' } });
  check('financeiro nao encerra caixa de outra pessoa -> 403', r.s === 403 && r.code === 'CAIXA_DE_OUTRO_OPERADOR', `${r.s} ${r.code || ''}`);
  r = await req('POST', `${C}/${cx2.id}/encerrar`, { s: gestor, unit: matriz, body: { contagem: { ...zero, dinheiro: 20 }, motivo: 'Recepcao saiu sem encerrar' } });
  check('gestor encerra com motivo, sem diferenca -> 200', r.s === 200 && r.j.encerrado_por === String(gestor.user.id) && r.j.encerramento_motivo === 'Recepcao saiu sem encerrar' && r.j.tem_diferenca === false, `${r.s} ${r.code || ''}`);
  const aud = await q1("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'encerrar_caixa_de_outro'");
  check('auditoria encerrar_caixa_de_outro', aud.n >= 1);

  // ===================================================================
  grupo('Listagem e escopo');
  r = await req('GET', C, { s: recepcao, unit: matriz });
  check('recepcao ve so os proprios caixas', r.s === 200 && r.j.every((c) => c.operador_id === String(recepcao.user.id)) && r.j.some((c) => c.id === cx1.id), r.j?.length);
  r = await req('GET', C, { s: financeiro, unit: matriz });
  check('financeiro ve os caixas da unidade', r.s === 200 && [cx1.id, cxFin.id, cx2.id].every((id) => r.j.some((c) => c.id === id)), r.j?.length);
  // Paginacao (16/12/2026): com `pagina`, a lista vem com total e pagina.
  r = await req('GET', `${C}?pagina=1&limite=2`, { s: financeiro, unit: matriz });
  const p1 = r.j;
  r = await req('GET', `${C}?pagina=2&limite=2`, { s: financeiro, unit: matriz });
  check('lista paginada: 2 por pagina, total e paginas sem repetir', p1?.data?.length === 2 && p1.total >= 3 && p1.pagina === 1 && p1.limite === 2
    && r.j?.pagina === 2 && r.j.data.length >= 1 && r.j.data.every((c) => !p1.data.some((x) => x.id === c.id)), { total: p1?.total, p2: r.j?.data?.length });
  r = await req('GET', `${C}/${cx1.id}`, { s: financeiro, unit: matriz });
  check('detalhe traz resultado e movimentos', r.s === 200 && r.j.resultado?.meios?.length === 5 && r.j.movimentos.length === 2, r.j?.movimentos?.length);
  r = await req('GET', `${C}/${cxFin.id}`, { s: recepcao, unit: matriz });
  check('recepcao nao ve caixa de outra pessoa -> 404', r.s === 404, `${r.s} ${r.code || ''}`);
  r = await req('GET', `${C}/${cx1.id}`, { s: owner, unit: filial });
  check('caixa da Matriz pela Filial -> 404', r.s === 404, `${r.s} ${r.code || ''}`);
  r = await req('GET', `/fechamento-mensal/${ano}/${mes}`, { s: financeiro, unit: matriz });
  const restantes = (r.j?.analise?.inconsistencias || []).filter((i) => i.modulo === 'caixa' && caixasDoSmoke.includes(i.registro_id));
  check('sem divergencias de caixa do smoke no fechamento', restantes.length === 0, restantes);

  // ===================================================================
  grupo('Limpeza');
  r = await req('PATCH', `${C}/politica`, { s: owner, unit: matriz, body: { caixa_obrigatorio: false } });
  check('dono desliga a exigencia', r.s === 200 && r.j.caixa_obrigatorio === false);
  r = await pagar(recepcao, 10, 'pix');
  check('sem exigencia, recebe sem caixa', r.s === 201, `${r.s} ${r.code || ''}`);

  let ok = 0; let falhas = 0;
  console.log('\nResumo por grupo:');
  for (const [nome, x] of Object.entries(resultados)) {
    ok += x.ok; falhas += x.falhas;
    console.log(`  ${nome}: ${x.ok}/${x.ok + x.falhas}`);
  }
  db.close();
  console.log(`[smoke-l04-caixa] ${ok}/${ok + falhas} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error('[smoke-l04-caixa] erro', e);
  process.exit(1);
});

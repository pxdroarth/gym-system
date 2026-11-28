// Smoke L04 · Correcao do meio registrado (sublote F; decisoes de 28/11/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev` e a API rodando sobre ela.
// O smoke liga a exigencia de caixa na Matriz, registra um pagamento com meio
// errado num caixa que e encerrado, corrige o meio e confere o recalculo do
// caixa; corrige venda, baixa de conta e devolucoes de estorno; fecha e reabre
// 07/2032 para a trava de periodo. Ao final desliga a exigencia e deixa os
// caixas do smoke encerrados e conferidos. Le o SQLite so para conferir.
//
// Uso:
//   node tests/scripts/smoke-l04-correcao-meio.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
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
const qa = (sql, p = []) => new Promise((ok, ko) => db.all(sql, p, (e, r) => (e ? ko(e) : ok(r))));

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
  const matriz = Number(owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const filial = Number(owner.user.allowedUnits.find((u) => u.codigo === 'filial').id);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const corrigir = (s, body, unit = matriz) => req('POST', '/correcoes-meio', { s, unit, body });
  const contar = async () => (await q1('SELECT COUNT(*) AS n FROM correcao_meio')).n;

  let r = await req('PATCH', '/caixa/politica', { s: owner, unit: matriz, body: { caixa_obrigatorio: true } });
  check('setup: exigencia de caixa ligada na Matriz', r.s === 200);
  const planos = dado(await req('GET', '/planos', { s: owner, unit: matriz }));
  const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
  const aluno = dado(await req('POST', '/alunos', { s: owner, unit: matriz, body: { nome: `L04F Aluno ${RUN}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } }));
  const mens = dado(await req('POST', '/mensalidades', { s: owner, unit: matriz, body: { aluno_id: aluno.id, plano_id: plano.id, vencimento: hoje, valor_cobrado: 200 } }));
  const fd = new FormData(); fd.append('nome', `L04F Produto ${RUN}`); fd.append('preco', '7.5'); fd.append('estoque', '20');
  const prod = await (await fetch(`${BASE}/produtos`, { method: 'POST', headers: { Authorization: `Bearer ${owner.token}`, 'X-Unit-Id': String(matriz) }, body: fd })).json();

  // ===================================================================
  grupo('Pagamento com meio errado num caixa encerrado');
  const cx = (await req('POST', '/caixa/abrir', { s: recepcao, unit: matriz, body: { troco_inicial: 0 } })).j;
  const pag = (await req('POST', '/pagamentos', { s: recepcao, unit: matriz, body: { mensalidade_id: mens.id, valor_pago: 40, forma_pagamento: 'pix' } })).j;
  const pid = pag.pagamento?.id || pag.id;
  r = await req('POST', `/caixa/${cx.id}/encerrar`, { s: recepcao, unit: matriz, body: { contagem: { ...zero, dinheiro: 40 } } });
  check('caixa encerra com +R$ 40 em dinheiro e -R$ 40 no Pix', r.s === 200 && r.j.tem_diferenca === true
    && r.j.resultado.meios.find((m) => m.meio === 'dinheiro').diferenca === 40 && r.j.resultado.meios.find((m) => m.meio === 'pix').diferenca === -40, r.j?.resultado?.meios);

  const base = { tipo: 'pagamento', registro_id: pid, meio: 'dinheiro', motivo: 'Aluno pagou em dinheiro; lancado como Pix' };
  const c0 = await contar();
  for (const [label, s, body, status, code] of [
    ['recepcao corrige', recepcao, base, 403, null],
    ['gestor corrige', gestor, base, 403, null],
    ['sem motivo', financeiro, { ...base, motivo: '' }, 400, 'MOTIVO_OBRIGATORIO'],
    ['meio invalido', financeiro, { ...base, meio: 'cheque' }, 400, 'MEIO_INVALIDO'],
    ['mesmo meio', financeiro, { ...base, meio: 'pix' }, 409, 'MEIO_SEM_ALTERACAO'],
    ['tipo invalido', financeiro, { ...base, tipo: 'mensalidade' }, 400, 'CORRECAO_TIPO_INVALIDO'],
    ['pagamento da Matriz pela Filial', owner, base, 404, 'PAGAMENTO_NAO_ENCONTRADO'],
  ]) {
    const x = await corrigir(s, body, label.includes('Filial') ? filial : matriz);
    check(`${label} -> ${status}${code ? ` ${code}` : ''} sem gravar`, x.s === status && (!code || x.code === code)
      && (await contar()) === c0 && (await q1('SELECT forma_pagamento FROM pagamento WHERE id = ?', [pid])).forma_pagamento === 'pix', `${x.s} ${x.code || ''}`);
  }
  r = await corrigir(financeiro, base);
  check('financeiro corrige para dinheiro -> 201', r.s === 201 && r.j.antes.meio === 'pix' && r.j.depois.meio === 'dinheiro', `${r.s} ${r.code || ''}`);
  check('pagamento gravado com o meio correto', (await q1('SELECT forma_pagamento FROM pagamento WHERE id = ?', [pid])).forma_pagamento === 'dinheiro');
  check('caixa recalculado: diferenca zerada', r.j?.caixas_recalculados?.[0]?.caixa_id === cx.id && r.j.caixas_recalculados[0].tem_diferenca === false, r.j?.caixas_recalculados);
  const caixaDepois = (await req('GET', `/caixa/${cx.id}`, { s: financeiro, unit: matriz })).j;
  check('caixa guarda o resultado anterior no historico', caixaDepois.tem_diferenca === false && caixaDepois.recalculos?.length === 1
    && caixaDepois.recalculos[0].resultado_anterior.meios.find((m) => m.meio === 'pix').diferenca === -40, caixaDepois.recalculos?.length);
  const [ano, mes] = hoje.split('-').map(Number);
  const fech = (await req('GET', `/fechamento-mensal/${ano}/${mes}`, { s: financeiro, unit: matriz })).j;
  check('caixa sai das divergencias do fechamento', !fech.analise.inconsistencias.some((i) => i.chave === `caixa_diferenca_nao_conferida:${cx.id}`));
  const aud = await q1("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'corrigir_meio' AND record_id = ?", [pid]);
  check('auditoria corrigir_meio', aud.n === 1);

  // ===================================================================
  grupo('Venda: redistribui os meios no mesmo total');
  const cx2 = (await req('POST', '/caixa/abrir', { s: recepcao, unit: matriz, body: { troco_inicial: 0 } })).j;
  const venda = (await req('POST', '/vendas-produtos', { s: recepcao, unit: matriz, body: { produto_id: prod.id, quantidade: 2, pagamentos: [{ meio: 'pix', valor: 15 }] } })).j;
  r = await corrigir(admin, { tipo: 'venda', registro_id: venda.id, itens: [{ meio: 'dinheiro', valor: 5 }, { meio: 'pix', valor: 9 }], motivo: 'parte em dinheiro' });
  check('total diferente -> 422 TOTAL_DIFERENTE', r.s === 422 && r.code === 'TOTAL_DIFERENTE', `${r.s} ${r.code || ''}`);
  r = await corrigir(admin, { tipo: 'venda', registro_id: venda.id, itens: [{ meio: 'pix', valor: 15 }], motivo: 'igual' });
  check('mesma distribuicao -> 409 MEIO_SEM_ALTERACAO', r.s === 409 && r.code === 'MEIO_SEM_ALTERACAO', `${r.s} ${r.code || ''}`);
  r = await corrigir(admin, { tipo: 'venda', registro_id: venda.id, itens: [{ meio: 'dinheiro', valor: 5 }, { meio: 'pix', valor: 10 }], motivo: 'Cliente pagou R$ 5 em dinheiro' });
  const itensVenda = await qa("SELECT meio, valor_centavos, caixa_id FROM venda_pagamento WHERE venda_id = ? AND tipo = 'recebimento' ORDER BY meio", [venda.id]);
  check('admin corrige a venda -> 201 e os itens ficam no mesmo caixa', r.s === 201 && itensVenda.length === 2 && itensVenda[0].meio === 'dinheiro' && itensVenda[0].valor_centavos === 500
    && itensVenda.every((i) => i.caixa_id === cx2.id), itensVenda);
  check('caixa aberto nao precisa de recalculo', (r.j?.caixas_recalculados || []).length === 0);
  const vendaApi = (await req('GET', `/vendas-produtos/${venda.id}`, { s: financeiro, unit: matriz })).j;
  check('a venda mostra os meios corrigidos', vendaApi.meios?.some((m) => m.meio === 'dinheiro' && m.recebido === 5), vendaApi.meios);

  // ===================================================================
  grupo('Baixa de conta');
  const conta = async (status, extra = {}) => (await req('POST', '/contas-financeiras', { s: financeiro, unit: matriz, body: { descricao: `L04F conta ${RUN} ${Math.random()}`, tipo: 'despesa', valor: 80, data_lancamento: hoje, status, ...extra } })).j.id;
  const cPix = await conta('pago', { meio_baixa: 'pix' });
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: cPix, meio: 'boleto', motivo: 'Paga por boleto' });
  check('baixa de Pix para boleto -> 201', r.s === 201 && (await q1('SELECT baixa_meio FROM conta_financeira WHERE id = ?', [cPix])).baixa_meio === 'boleto', `${r.s} ${r.code || ''}`);
  const cSem = await conta('pago');
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: cSem, meio: 'transferencia', motivo: 'Meio identificado' });
  check('baixa sem meio sem evidencia -> 400 EVIDENCIA_OBRIGATORIA', r.s === 400 && r.code === 'EVIDENCIA_OBRIGATORIA' && (await q1('SELECT baixa_meio FROM conta_financeira WHERE id = ?', [cSem])).baixa_meio === null, `${r.s} ${r.code || ''}`);
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: cSem, meio: 'transferencia', motivo: 'Meio identificado', evidencia: 'Extrato bancario de hoje' });
  check('baixa sem meio com evidencia -> 201', r.s === 201 && r.j.antes.meio === null && r.j.evidencia === 'Extrato bancario de hoje', `${r.s} ${r.code || ''}`);
  const cPend = await conta('pendente');
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: cPend, meio: 'pix', motivo: 'x x' });
  check('conta pendente -> 409 CONTA_NAO_BAIXADA', r.s === 409 && r.code === 'CONTA_NAO_BAIXADA', `${r.s} ${r.code || ''}`);
  const derivada = await q1("SELECT id FROM conta_financeira WHERE origem = 'venda_produto' AND unit_id = ? AND deleted_at IS NULL LIMIT 1", [matriz]);
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: derivada.id, meio: 'pix', motivo: 'x x' });
  check('lancamento derivado -> 409', r.s === 409 && r.code === 'CONTA_FINANCEIRA_DERIVADA_PROTEGIDA', `${r.s} ${r.code || ''}`);

  // ===================================================================
  grupo('Devolucoes de estorno');
  const pag2 = (await req('POST', '/pagamentos', { s: recepcao, unit: matriz, body: { mensalidade_id: mens.id, valor_pago: 30, forma_pagamento: 'pix' } })).j;
  const pid2 = pag2.pagamento?.id || pag2.id;
  const ped = (await req('POST', `/pagamentos/${pid2}/estornos`, { s: recepcao, unit: matriz, body: { motivo: 'L04F' } })).j;
  await req('POST', `/pagamentos/estornos/${ped.id}/aprovar`, { s: admin, unit: matriz });
  await req('POST', `/pagamentos/estornos/${ped.id}/executar`, { s: financeiro, unit: matriz, body: { devolucoes: [{ meio: 'pix', valor: 30 }], devolucao_confirmada: true } });
  r = await corrigir(owner, { tipo: 'devolucao_pagamento', registro_id: ped.id, itens: [{ meio: 'dinheiro', valor: 30 }], motivo: 'Devolvido em dinheiro' });
  const devP = await qa('SELECT meio, valor_centavos FROM pagamento_devolucao WHERE pagamento_estorno_id = ?', [ped.id]);
  check('devolucao de estorno de pagamento corrigida para dinheiro', r.s === 201 && devP.length === 1 && devP[0].meio === 'dinheiro' && devP[0].valor_centavos === 3000, devP);

  const venda2 = (await req('POST', '/vendas-produtos', { s: recepcao, unit: matriz, body: { produto_id: prod.id, quantidade: 1, pagamentos: [{ meio: 'pix', valor: 7.5 }] } })).j;
  const pedV = (await req('POST', `/vendas-produtos/${venda2.id}/estornos`, { s: recepcao, unit: matriz, body: { motivo: 'L04F venda' } })).j;
  await req('POST', `/vendas-produtos/estornos/${pedV.id}/aprovar`, { s: gestor, unit: matriz });
  r = await req('POST', `/vendas-produtos/estornos/${pedV.id}/executar`, { s: recepcao, unit: matriz, body: { itens: [{ produto_id: prod.id, quantidade_reposta: 1 }], devolucoes: [{ meio: 'pix', valor: 7.5 }], devolucao_confirmada: true } });
  check('setup: estorno de venda executado', r.s === 200, `${r.s} ${r.code || ''}`);
  r = await corrigir(financeiro, { tipo: 'devolucao_venda', registro_id: pedV.id, itens: [{ meio: 'dinheiro', valor: 7.5 }], motivo: 'Devolvido em dinheiro' });
  const devV = await qa("SELECT meio, valor_centavos, caixa_id FROM venda_pagamento WHERE venda_estorno_id = ? AND tipo = 'devolucao'", [pedV.id]);
  check('devolucao de estorno de venda corrigida e mantida no caixa', r.s === 201 && devV.length === 1 && devV[0].meio === 'dinheiro' && devV[0].caixa_id === cx2.id, devV);

  // ===================================================================
  grupo('Mes fechado');
  const cFut = await conta('pago', { meio_baixa: 'pix', data_lancamento: '2032-07-10' });
  r = await req('POST', '/fechamento-mensal/2032/7/fechar', { s: owner, unit: matriz });
  check('setup: 07/2032 fechado', r.s === 200, `${r.s} ${r.code || ''}`);
  r = await corrigir(financeiro, { tipo: 'baixa_conta', registro_id: cFut, meio: 'dinheiro', motivo: 'Correcao em mes fechado' });
  check('mes da conta fechado -> 423 PERIODO_FECHADO sem gravar', r.s === 423 && r.code === 'PERIODO_FECHADO' && (await q1('SELECT baixa_meio FROM conta_financeira WHERE id = ?', [cFut])).baixa_meio === 'pix', `${r.s} ${r.code || ''}`);
  r = await req('POST', '/fechamento-mensal/2032/7/reabrir', { s: owner, unit: matriz, body: { motivo: 'L04F: limpeza' } });
  check('limpeza: 07/2032 reaberto', r.s === 200);

  // ===================================================================
  grupo('Historico');
  r = await req('GET', `/correcoes-meio?tipo=pagamento&registro_id=${pid}`, { s: financeiro, unit: matriz });
  check('historico da correcao do pagamento', r.s === 200 && r.j.length === 1 && r.j[0].motivo === base.motivo && r.j[0].caixas_recalculados.length === 1, r.j?.length);
  r = await req('GET', '/correcoes-meio', { s: recepcao, unit: matriz });
  check('recepcao nao lista correcoes -> 403', r.s === 403);
  r = await req('GET', '/correcoes-meio', { s: owner, unit: filial });
  check('Filial nao ve as correcoes da Matriz', r.s === 200 && !r.j.some((c) => c.registro_id === pid && c.tipo === 'pagamento'));

  // ===================================================================
  grupo('Limpeza');
  await req('POST', `/caixa/${cx2.id}/encerrar`, { s: recepcao, unit: matriz, body: { contagem: zero } });
  const pend = (await req('GET', '/caixa?status=pendentes', { s: owner, unit: matriz })).j || [];
  for (const c of pend.filter((x) => x.status === 'encerrado')) {
    await req('POST', `/caixa/${c.id}/conferir`, { s: String(c.operador_id) === String(admin.user.id) ? owner : admin, unit: matriz, body: { explicacao: 'L04F: limpeza' } });
  }
  r = await req('PATCH', '/caixa/politica', { s: owner, unit: matriz, body: { caixa_obrigatorio: false } });
  check('exigencia desligada e caixas do smoke sem pendencia', r.s === 200 && ((await req('GET', '/caixa?status=pendentes', { s: owner, unit: matriz })).j || []).every((c) => ![cx.id, cx2.id].includes(c.id)));

  let ok = 0; let falhas = 0;
  console.log('\nResumo por grupo:');
  for (const [nome, x] of Object.entries(resultados)) {
    ok += x.ok; falhas += x.falhas;
    console.log(`  ${nome}: ${x.ok}/${x.ok + x.falhas}`);
  }
  db.close();
  console.log(`[smoke-l04-correcao-meio] ${ok}/${ok + falhas} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error('[smoke-l04-correcao-meio] erro', e);
  process.exit(1);
});

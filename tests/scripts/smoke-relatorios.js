// Smoke dos relatorios (bloco de 22/12/2026): os totais batem com o Dashboard
// Financeiro e com as listas; permissao por relatorio; escopo da unidade.
// Le a base que estiver no ar (semeada ou a ficticia). Nao grava nada.
//   node tests/scripts/smoke-relatorios.js --base-url=http://localhost:3001 --db=backend/academia.sqlite [--de=AAAA-MM-DD --ate=AAAA-MM-DD]
const { grupo, check, req, login, unidade, abrirBanco, hoje, rodar } = require('./lib/smoke');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const perto = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

rodar('smoke-relatorios', async () => {
  const s = Object.fromEntries(await Promise.all(['owner', 'admin.academia', 'gestor', 'financeiro', 'recepcao', 'operador'].map(async (l) => [l, await login(l)])));
  const matriz = unidade(s.owner, 'matriz');
  const filial = unidade(s.owner, 'filial');
  const db = abrirBanco();
  const ate = args.ate || hoje();
  const de = args.de || `${ate.slice(0, 4)}-01-01`;
  const P = `?data_inicial=${de}&data_final=${ate}`;
  const rel = async (chave, q = P, quem = 'owner', unit = matriz) => req('GET', `/relatorios/${chave}${q}`, { s: s[quem], unit });
  const cartao = (r, rotulo) => r.j.cartoes.find((c) => c.rotulo === rotulo)?.valor;
  const somar = (r, campo) => r.j.linhas.reduce((t, l) => t + Number(l[campo] || 0), 0);

  grupo('Permissao');
  const todos = ['inadimplencia', 'ausentes', 'frequencia', 'vendas', 'receita-por-plano', 'despesas-por-categoria', 'contas-a-pagar', 'caixa'];
  const esperado = { owner: todos, 'admin.academia': todos, financeiro: todos, gestor: todos.slice(0, 4), recepcao: [], operador: [] };
  for (const [quem, lista] of Object.entries(esperado)) {
    const cat = await req('GET', '/relatorios', { s: s[quem], unit: matriz });
    const status = [];
    for (const chave of todos) status.push((await rel(chave, P, quem)).s);
    check(`${quem}: catalogo e API concordam`, cat.j.map((c) => c.chave).join() === lista.join() && status.every((x, i) => x === (lista.includes(todos[i]) ? 200 : 403)), { cat: cat.j, status });
  }
  check('sem sessao -> 401', (await req('GET', '/relatorios/caixa')).s === 401);
  check('relatorio inexistente -> 404', (await rel('constructor')).s === 404);
  check('periodo invertido -> 400', (await rel('vendas', '?data_inicial=2026-02-01&data_final=2026-01-01')).s === 400);

  for (const [nome, unit] of [['Matriz', matriz], ['Filial', filial]]) {
    grupo(`Totais · ${nome}`);
    const kpi = (await req('GET', `/dashboard/financeiro/kpis?periodo=personalizado&data_inicio=${de}&data_fim=${ate}`, { s: s.owner, unit })).j;
    const k = kpi.data || kpi;
    let r = await rel('receita-por-plano', P, 'owner', unit);
    const pagamentos = await db.get('SELECT COALESCE(SUM(CAST(ROUND(valor_pago * 100) AS INTEGER)), 0) AS c, COUNT(*) AS n FROM pagamento WHERE unit_id = ? AND SUBSTR(data_pagamento, 1, 10) BETWEEN ? AND ?', [unit, de, ate]);
    check('receita por plano = pagamentos do banco', perto(cartao(r, 'Recebido'), pagamentos.c / 100) && somar(r, 'pagamentos') === Number(pagamentos.n), r.j.cartoes);
    check('multa e juros = dashboard', perto(cartao(r, 'Multa e juros'), k.encargos_recebidos), [cartao(r, 'Multa e juros'), k.encargos_recebidos]);
    check('linhas somam o cartao', perto(somar(r, 'liquido'), cartao(r, 'Líquido')));
    r = await rel('vendas', P, 'owner', unit);
    check('vendas = dashboard', perto(cartao(r, 'Vendido'), k.vendas_recebidas), [cartao(r, 'Vendido'), k.vendas_recebidas]);
    r = await rel('despesas-por-categoria', P, 'owner', unit);
    check('despesas pagas e pendentes = dashboard', perto(cartao(r, 'Pago'), k.despesas_pagas) && perto(cartao(r, 'Pendente'), k.despesas_a_pagar), [r.j.cartoes, k.despesas_pagas, k.despesas_a_pagar]);
    r = await rel('contas-a-pagar', `?data_final=2099-12-31`, 'owner', unit);
    const resumo = (await req('GET', '/contas-financeiras/resumo-pagar', { s: s.owner, unit })).j;
    check('vencido = cartao de contas a pagar', perto(cartao(r, 'Vencido'), resumo.vencidas.valor) && resumo.faixas.every((f) => perto(cartao(r, f.rotulo), f.valor)), [r.j.cartoes, resumo]);
    r = await rel('frequencia', P, 'owner', unit);
    const acessos = (await req('GET', `/acessos?pagina=1&limite=1&data_inicial=${de}&data_final=${ate}`, { s: s.owner, unit })).j;
    check('frequencia = resumo de acessos', cartao(r, 'Entradas permitidas') === acessos.resumo.permitidos && somar(r, 'negados') === acessos.resumo.negados, [r.j.cartoes, acessos.resumo]);
    r = await rel('caixa', P, 'owner', unit);
    const caixas = await db.get("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status = 'encerrado' THEN diferenca_total_centavos ELSE 0 END), 0) AS d FROM caixa_sessao WHERE unit_id = ? AND data_operacao BETWEEN ? AND ?", [unit, de, ate]);
    check('caixas e diferenca = banco', cartao(r, 'Caixas') === Number(caixas.n) && perto(cartao(r, 'Diferença líquida'), caixas.d / 100), [r.j.cartoes, caixas]);
    r = await rel('inadimplencia', '', 'owner', unit);
    const saldo = await db.get(`SELECT COALESCE(SUM(CASE WHEN x.s > 0 THEN x.s ELSE 0 END), 0) AS c FROM (SELECT CAST(ROUND(m.valor_cobrado * 100) AS INTEGER) - COALESCE((SELECT SUM(CAST(ROUND(p.valor_pago * 100) AS INTEGER)) FROM pagamento p WHERE p.mensalidade_id = m.id AND p.estornado_em IS NULL), 0) AS s
      FROM mensalidade m WHERE m.unit_id = ? AND m.deleted_at IS NULL AND m.status IN ('em_aberto','parcial','vencido') AND m.vencimento <> '0000-00-00' AND SUBSTR(m.vencimento, 1, 10) < ?) x`, [unit, hoje()]);
    check('inadimplencia = saldo do banco, e faixas somam', perto(cartao(r, 'Valor em atraso'), saldo.c / 100) && perto(r.j.cartoes.slice(2).reduce((t, c) => t + c.valor, 0), saldo.c / 100), [r.j.cartoes, saldo]);
    r = await rel('ausentes', '?dias=15', 'owner', unit);
    const ativos = (await req('GET', '/alunos?pagina=1&limite=1&status=ativo', { s: s.owner, unit })).j.total;
    check('ausentes: so ativos, sem vir ha mais de 15 dias', r.s === 200 && r.j.linhas.length <= ativos && r.j.linhas.every((l) => l.dias_sem_vir === null || l.dias_sem_vir > 15), r.j.cartoes);
  }
});

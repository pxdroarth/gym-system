// Smoke de concorrencia com DUAS APIs sobre o mesmo banco (L13): reenvio do
// mesmo pagamento, saldo, ultimo item do estoque, caixa e cobranca do ciclo.
// Vale para PostgreSQL e SQLite. Base descartavel.
//   node tests/scripts/smoke-concorrencia.js --base-url=http://localhost:3001 --base-url-2=http://localhost:3002
const { BASE, RUN, grupo, check, login, unidade, hoje, rodar } = require('./lib/smoke');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASES = [BASE, (args['base-url-2'] || BASE).replace(/\/$/, '')];

rodar('smoke-concorrencia', async () => {
  const owner = await login('owner');
  const recepcao = await login('recepcao');
  const matriz = unidade(owner, 'matriz');
  const chamar = async (base, method, p, { s = owner, body, chave, form } = {}) => {
    const headers = { Authorization: `Bearer ${s.token}`, 'X-Unit-Id': String(matriz), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(chave ? { 'Idempotency-Key': chave } : {}) };
    const r = await fetch(base + p, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
    const j = await r.json().catch(() => null);
    return { s: r.status, j: j?.data || j, code: j?.code };
  };
  const muitas = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(BASES[i % 2], i)));
  const contar = (rs) => rs.reduce((m, r) => ({ ...m, [r.s]: (m[r.s] || 0) + 1 }), {});
  check('as duas APIs respondem', (await Promise.all(BASES.map((b) => fetch(`${b}/health`)))).every((r) => r.ok), BASES);

  const planos = (await chamar(BASE, 'GET', '/planos')).j;
  const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
  const novoAluno = async (nome) => (await chamar(BASE, 'POST', '/alunos', { body: { nome: `${nome} ${RUN}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } })).j;
  const mensalidade = async (aluno, valor) => (await chamar(BASE, 'POST', '/mensalidades', { body: { aluno_id: aluno.id, plano_id: plano.id, vencimento: hoje(), valor_cobrado: valor, motivo_desconto: 'teste' } })).j;

  grupo('Mesmo pagamento reenviado 10 vezes');
  const a1 = await novoAluno('Concorre A');
  const m1 = await mensalidade(a1, 100);
  let rs = await muitas(10, (b) => chamar(b, 'POST', '/pagamentos', { s: recepcao, chave: `conc-${RUN}`, body: { mensalidade_id: m1.id, valor_pago: 100, forma_pagamento: 'pix' } }));
  check('um 201 e nove repeticoes 200, com o mesmo pagamento', contar(rs)[201] === 1 && contar(rs)[200] === 9 && new Set(rs.map((r) => r.j.pagamento?.id || r.j.pagamento_id || r.j.id)).size === 1, contar(rs));

  grupo('Dez pagamentos diferentes no mesmo saldo');
  const a2 = await novoAluno('Concorre B');
  const m2 = await mensalidade(a2, 100);
  rs = await muitas(10, (b, i) => chamar(b, 'POST', '/pagamentos', { s: recepcao, chave: `saldo-${RUN}-${i}`, body: { mensalidade_id: m2.id, valor_pago: 40, forma_pagamento: 'dinheiro' } }));
  const pagos = (await chamar(BASE, 'GET', `/pagamentos/aluno/${a2.id}`)).j.reduce((t, p) => t + Number(p.valor_pago), 0);
  check('so dois de R$ 40 cabem em R$ 100', contar(rs)[201] === 2 && pagos === 80, [contar(rs), pagos]);

  grupo('Oito vendas para tres itens em estoque');
  const form = new FormData(); form.append('nome', `Concorre ${RUN}`); form.append('preco', '10'); form.append('estoque', '3');
  const produto = (await chamar(BASE, 'POST', '/produtos', { form })).j;
  rs = await muitas(8, (b, i) => chamar(b, 'POST', '/vendas-produtos', { s: recepcao, chave: `venda-${RUN}-${i}`, body: { produto_id: produto.id, quantidade: 1, pagamentos: [{ meio: 'pix', valor: 10 }] } }));
  const estoque = Number((await chamar(BASE, 'GET', `/produtos/${produto.id}`)).j.estoque);
  check('tres vendas e estoque zero, nunca negativo', contar(rs)[201] === 3 && estoque === 0, [contar(rs), estoque]);

  grupo('Cobranca padrao do mesmo ciclo');
  const a3 = await novoAluno('Concorre C');
  const previa = (await chamar(BASE, 'POST', '/mensalidades/padrao/previa', { s: recepcao, body: { aluno_id: a3.id } })).j;
  rs = await muitas(6, (b) => chamar(b, 'POST', '/mensalidades/padrao', { s: recepcao, body: { aluno_id: a3.id, previa } }));
  const doAluno = (await chamar(BASE, 'GET', `/mensalidades/aluno/${a3.id}?limite=50`)).j;
  check('uma cobranca so', (doAluno.mensalidades || doAluno).length === 1 && rs.every((r) => r.s < 500), [contar(rs), doAluno.total]);

  grupo('Abrir o proprio caixa seis vezes');
  rs = await muitas(6, (b) => chamar(b, 'POST', '/caixa/abrir', { s: recepcao, body: { troco_inicial: 50 } }));
  check('um caixa aberto e cinco recusas 409', contar(rs)[201] + (contar(rs)[200] || 0) === 1 && contar(rs)[409] === 5, contar(rs));
  const { caixa } = (await chamar(BASE, 'GET', '/caixa/atual', { s: recepcao })).j;
  const fim = await chamar(BASE, 'POST', `/caixa/${caixa.id}/encerrar`, { s: recepcao, body: { contagem: { dinheiro: 50, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0 } } });
  check('caixa do teste encerrado', fim.s === 200, fim);

  grupo('Leituras durante a rajada');
  const inicio = Date.now();
  rs = await muitas(60, (b, i) => chamar(b, 'GET', ['/painel', '/alunos?pagina=1', '/acessos?pagina=1'][i % 3]));
  check('60 leituras simultaneas sem erro', contar(rs)[200] === 60, contar(rs));
  console.log(`         ${Date.now() - inicio} ms no total`);
});

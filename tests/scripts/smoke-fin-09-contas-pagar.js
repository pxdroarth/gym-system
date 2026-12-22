// Smoke FIN-09 · contas a pagar completas (bloco de 22/12/2026): fornecedor,
// parcelas, recorrencia, comprovante, vencidas por faixa, escopo e permissao.
// Base DESCARTAVEL (`npm run db:seed:dev`) e API no ar sobre ela.
//   node tests/scripts/smoke-fin-09-contas-pagar.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
const { RUN, grupo, check, req, login, unidade, abrirBanco, hoje, somarDias, rodar } = require('./lib/smoke');
const { somarMeses, fimDoMes } = require('../../backend/utils/calendario');

rodar('smoke-fin-09', async () => {
  const C = '/contas-financeiras';
  const owner = await login('owner');
  const financeiro = await login('financeiro');
  const recepcao = await login('recepcao');
  const matriz = unidade(owner, 'matriz');
  const filial = unidade(owner, 'filial');
  const db = abrirBanco();
  const H = hoje();
  const f = (method, p, body, s = financeiro, unit = matriz) => req(method, C + p, { s, unit, body });
  const categoria = (await req('GET', '/plano-contas', { s: financeiro, unit: matriz })).j.find((p) => p.tipo === 'despesa').id;
  const base = { tipo: 'despesa', plano_contas_id: categoria };

  grupo('Calendario');
  check('dia 31 cai no ultimo dia do mes curto', somarMeses('2026-01-31', 1) === '2026-02-28' && somarMeses('2026-01-31', 2) === '2026-03-31');
  check('virada de ano', somarMeses('2026-12-15', 1) === '2027-01-15' && fimDoMes('2026-12-10', 1) === '2027-01-31');

  grupo('Fornecedor');
  let r = await f('POST', '/fornecedores', { nome: `Água & Luz ${RUN}`, documento: '12.345.678/0001-95', telefone: '11999990000' });
  check('cria com CNPJ so com digitos', r.s === 201 && r.j.documento === '12345678000195', r.j);
  const forn = r.j;
  r = await f('POST', '/fornecedores', { nome: `agua & luz ${RUN}` });
  check('mesmo nome sem acento -> 409', r.s === 409 && r.code === 'FORNECEDOR_REPETIDO', r.t);
  r = await f('POST', '/fornecedores', { nome: 'X', documento: '123' });
  check('documento de tamanho errado -> 400', r.s === 400 && r.code === 'FORNECEDOR_DOCUMENTO_INVALIDO', r.t);
  r = await f('GET', `/fornecedores?termo=${encodeURIComponent('agua')}`);
  check('busca sem acento encontra', r.j.some((x) => x.id === forn.id));
  r = await f('GET', '/fornecedores', undefined, recepcao);
  check('recepcao -> 403', r.s === 403, r.s);

  grupo('Parcelada');
  r = await f('POST', '/series', { ...base, modo: 'parcelada', descricao: `Esteira ${RUN}`, valor: 1000, parcelas: 3, primeiro_vencimento: H, fornecedor_id: forn.id, documento: 'NF 10' });
  check('cria 3 parcelas', r.s === 201 && r.j.contas.length === 3, r.t);
  check('centavo que sobra fica na primeira e a soma fecha', r.j.contas.map((c) => c.valor).join() === '333.34,333.33,333.33', r.j.contas);
  check('vencimentos mensais', r.j.contas.map((c) => c.data_vencimento).join() === [0, 1, 2].map((n) => somarMeses(H, n)).join(), r.j.contas);
  const parcelada = r.j;
  r = await f('GET', `?fornecedor_id=${forn.id}&ordem=vencimento`);
  check('lista por fornecedor traz nome, parcela e vencimento', r.j.total === 3 && r.j.data[0].fornecedor_nome === forn.nome && r.j.data[0].parcela === 1 && r.j.data[0].vencimento === H, r.j.data[0]);
  r = await f('POST', '/series', { ...base, modo: 'parcelada', descricao: 'x', valor: 10, parcelas: 1, primeiro_vencimento: H });
  check('uma parcela -> 400', r.s === 400 && r.code === 'SERIE_PARCELAS_INVALIDAS');
  r = await f('POST', '/series', { ...base, modo: 'parcelada', descricao: 'x', valor: 10.005, parcelas: 2, primeiro_vencimento: H });
  check('valor com tres casas -> 400', r.s === 400 && r.code === 'SERIE_VALOR_INVALIDO');
  r = await f('PATCH', `/series/${parcelada.id}`, { valor: 5 });
  check('reajuste de parcelamento -> 409', r.s === 409 && r.code === 'SERIE_REAJUSTE_SO_MENSAL');

  grupo('Mensal');
  r = await f('POST', '/series', { ...base, modo: 'mensal', descricao: `Aluguel ${RUN}`, valor: 2500, primeiro_vencimento: H });
  const mensal = r.j;
  const esperado = [H, somarMeses(H, 1)].filter((d) => d <= fimDoMes(H, 1));
  check('gera ate o fim do mes seguinte', r.s === 201 && r.j.contas.map((c) => c.data_vencimento).join() === esperado.join(), r.t);
  const { gerarRecorrentes } = require('../../backend/services/ContasPagarService');
  let g = await gerarRecorrentes();
  const contarSerie = async (id) => Number((await db.get('SELECT COUNT(*) AS n FROM conta_financeira WHERE serie_id = ?', [id])).n);
  check('rotina repetida nao duplica', (await contarSerie(mensal.id)) === esperado.length, g);
  const ultima = mensal.contas[mensal.contas.length - 1];
  r = await f('DELETE', `/${ultima.id}`, {});
  check('apaga a conta de um mes', r.s === 200, r.t);
  g = await gerarRecorrentes();
  check('rotina nao recria o mes apagado', (await contarSerie(mensal.id)) === esperado.length, g);
  const n = `Internet ${RUN}`;
  const internet = (await f('POST', '/series', { ...base, modo: 'mensal', descricao: n, valor: 100, primeiro_vencimento: H })).j;
  await db.run('DELETE FROM conta_financeira WHERE serie_id = ? AND parcela = 2', [internet.id]);
  await Promise.all([gerarRecorrentes(), gerarRecorrentes()]);
  check('rotina concorrente completa so o que falta', (await contarSerie(internet.id)) === esperado.length);
  r = await f('PATCH', `/series/${internet.id}`, { valor: 120.5 });
  check('reajuste muda as pendentes de hoje em diante', r.s === 200 && r.j.contas_alteradas === esperado.length, r.t);
  check('valor novo gravado', Number((await db.get('SELECT MIN(valor) AS v FROM conta_financeira WHERE serie_id = ?', [internet.id])).v) === 120.5);
  const paga = (await db.get('SELECT id FROM conta_financeira WHERE serie_id = ? AND parcela = 1', [internet.id])).id;
  await f('PATCH', `/${paga}/status`, { status: 'pago', meio_baixa: 'pix' });
  r = await f('POST', `/series/${internet.id}/encerrar`, { remover_pendentes: true });
  check('encerrar remove so as pendentes futuras', r.s === 200 && r.j.contas_removidas === esperado.length - 1, r.t);
  check('a paga continua', (await db.get('SELECT status, deleted_at FROM conta_financeira WHERE id = ?', [paga])).deleted_at === null);
  r = await f('POST', `/series/${internet.id}/encerrar`, {});
  check('encerrar de novo -> 409', r.s === 409 && r.code === 'SERIE_ENCERRADA');

  grupo('Vencidas por faixa');
  const antes = (await f('GET', '/resumo-pagar')).j;
  const atrasos = [1, 7, 8, 30, 31, 60, 61];
  for (const dias of atrasos) {
    // Vencimento no passado com lancamento de hoje: nao depende de mes aberto.
    r = await f('POST', '', { ...base, descricao: `Atraso ${dias} ${RUN}`, valor: 10, data_lancamento: H, data_vencimento: somarDias(H, -dias), status: 'pendente' });
    if (r.s !== 201) check(`cria conta com ${dias} dias de atraso`, false, r.t);
  }
  const depois = (await f('GET', '/resumo-pagar')).j;
  const dif = (chave) => depois.faixas.find((x) => x.chave === chave).quantidade - antes.faixas.find((x) => x.chave === chave).quantidade;
  check('limites das faixas: 2, 2, 2 e 1', ['1-7', '8-30', '31-60', '60+'].map(dif).join() === '2,2,2,1', depois.faixas);
  check('total vencido soma as faixas', depois.vencidas.quantidade === depois.faixas.reduce((t, x) => t + x.quantidade, 0) && Math.abs(depois.vencidas.valor - depois.faixas.reduce((t, x) => t + x.valor, 0)) < 0.005);
  for (const chave of ['vencidas', '1-7', '8-30', '31-60', '60+', 'hoje', '7dias', '30dias']) {
    r = await f('GET', `?tipo=despesa&vencimento=${encodeURIComponent(chave)}&perPage=100`);
    const cartao = { vencidas: depois.vencidas, hoje: depois.hoje, '7dias': null, '30dias': null }[chave];
    const alvo = cartao === undefined ? depois.faixas.find((x) => x.chave === chave) : cartao;
    if (alvo) check(`lista "${chave}" bate com o cartao`, r.j.total === alvo.quantidade, `${r.j.total} x ${alvo.quantidade}`);
    else check(`lista "${chave}" responde`, r.s === 200);
  }

  grupo('Comprovante');
  const conta = parcelada.contas[0].id;
  const anexar = (conteudo, nome, s = financeiro, unit = matriz, id = conta) => {
    const form = new FormData();
    form.append('arquivo', new Blob([conteudo]), nome);
    return req('POST', `${C}/${id}/anexos`, { s, unit, form });
  };
  r = await anexar('%PDF-1.4 teste', 'nota março.pdf');
  check('anexa PDF e guarda o nome com acento', r.s === 201 && r.j.mime === 'application/pdf' && r.j.nome === 'nota março.pdf', r.t);
  const anexo = r.j;
  check('resposta nao expoe o caminho do arquivo', !('arquivo' in anexo));
  r = await anexar('<script>alert(1)</script>', 'falso.pdf');
  check('conteudo que nao e PDF nem imagem -> 400', r.s === 400 && r.code === 'ANEXO_TIPO_INVALIDO', r.t);
  r = await req('GET', `${C}/${conta}/anexos/${anexo.id}`, { s: financeiro, unit: matriz, bruto: true });
  check('baixa o mesmo conteudo, com nosniff', r.s === 200 && r.buf.toString() === '%PDF-1.4 teste' && r.headers.get('x-content-type-options') === 'nosniff');
  r = await req('GET', `${C}/${conta}/anexos/${anexo.id}`, { unit: matriz });
  check('sem sessao -> 401', r.s === 401, r.s);
  r = await req('GET', `${C}/${conta}/anexos/${anexo.id}`, { s: owner, unit: filial });
  check('pela outra unidade -> 404', r.s === 404, r.s);
  r = await f('DELETE', `/${conta}/anexos/${anexo.id}`);
  check('remove da lista e mantem a linha', r.s === 200 && (await f('GET', `/${conta}/anexos`)).j.length === 0 && Boolean((await db.get('SELECT removido_em FROM conta_anexo WHERE id = ?', [anexo.id])).removido_em));

  grupo('Escopo e fechamento');
  r = await f('GET', '/series', undefined, owner, filial);
  check('serie da Matriz nao aparece na Filial', !r.j.some((x) => x.id === mensal.id));
  r = await f('PATCH', `/series/${mensal.id}`, { valor: 1 }, owner, filial);
  check('reajuste pela outra unidade -> 404', r.s === 404);
  r = await f('POST', '/series', { ...base, modo: 'mensal', descricao: 'x', valor: 1, primeiro_vencimento: H, fornecedor_id: 999999 });
  check('fornecedor inexistente -> 422 sem gravar', r.s === 422 && r.code === 'FORNECEDOR_INVALIDO', r.t);
  await db.run("INSERT INTO fechamento_mensal (ano, mes, status, tenant_id, unit_id) VALUES (2019, 3, 'fechado', (SELECT tenant_id FROM unit WHERE id = ?), ?)", [matriz, matriz]);
  r = await f('POST', '/series', { ...base, modo: 'parcelada', descricao: `Fechado ${RUN}`, valor: 30, parcelas: 3, primeiro_vencimento: '2019-02-10' });
  check('parcela em mes fechado -> 423 e nada grava', r.s === 423 && !(await db.get('SELECT id FROM conta_serie WHERE descricao = ?', [`Fechado ${RUN}`])), `${r.s} ${r.code}`);
  const aud = await db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action IN ('criar_conta_serie','reajustar_conta_serie','encerrar_conta_serie','criar_fornecedor','anexar_comprovante','remover_comprovante') AND actor_name IS NOT NULL");
  check('tudo na auditoria', Number(aud.n) >= 8, aud);
  for (const c of await db.all('SELECT id FROM conta_financeira WHERE descricao LIKE ? AND deleted_at IS NULL', [`Atraso % ${RUN}`])) await f('DELETE', `/${c.id}`, {});
});

// Smoke do bloco 2 (22/12/2026): login protegido, minha conta, motivo da conta
// master, liberacao manual, unidades, conferencia do caixa, verificacao dos logs
// e paginacao. Base DESCARTAVEL (ver tests/README.md).
//   node tests/scripts/smoke-bloco2.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
const { BASE, RUN, grupo, check, req, login, loginMaster, unidade, abrirBanco, hoje, somarDias, rodar } = require('./lib/smoke');

const NOVA = `nova-senha-${RUN}`;

rodar('smoke-bloco2', async () => {
  const db = abrirBanco();
  const owner = await login('owner');
  const matriz = unidade(owner, 'matriz');
  const filial = Number(owner.user.allowedUnits.find((u) => Number(u.id) !== matriz).id);
  const em = (s, unit = matriz) => ({ s, unit });
  const [admin, gestor, recepcao, financeiro, operador, master] = [await login('admin.academia'), await login('gestor'), await login('recepcao'), await login('financeiro'), await login('operador'), await loginMaster()];
  const criar = async (papel, nome, unidades = [matriz]) => {
    const r = await req('POST', '/usuarios-internos', { ...em(owner), body: { nome: `B2 ${nome}`, login: `b2.${nome}.${RUN}`, senha: `inicial-${RUN}`, papel, unit_ids: unidades } });
    if (r.s !== 201) throw new Error(`criar ${nome}: ${r.s} ${r.t}`);
    return { id: r.j.data.id, login: `b2.${nome}.${RUN}`, senha: `inicial-${RUN}` };
  };

  grupo('Login: limite de tentativas');
  const alvo = await criar('recepcao', 'alvo');
  const errar = (l, senha = 'errada') => req('POST', '/auth/login', { body: { login: l, senha } });
  const primeira = await errar(alvo.login);
  const fantasma = await errar(`nao.existe.${RUN}`);
  check('conta existente e inexistente recebem a mesma resposta', primeira.s === 401 && fantasma.s === 401 && primeira.j.error === fantasma.j.error && primeira.code === fantasma.code, [primeira.t, fantasma.t]);
  for (let i = 0; i < 3; i += 1) await errar(alvo.login);
  check('com 4 erros a senha certa ainda entra e zera a conta', (await errar(alvo.login, alvo.senha)).s === 200);
  for (let i = 0; i < 5; i += 1) await errar(alvo.login);
  let r = await errar(alvo.login, alvo.senha);
  check('depois de 5 erros nem a senha certa entra -> 429', r.s === 429 && r.code === 'LOGIN_BLOQUEADO_TEMPORARIAMENTE' && r.j.details.tentar_em_segundos > 0, r.t);
  check('o bloqueio e daquela conta: outra entra normalmente', (await errar('gestor', process.env.SEED_DEV_PASSWORD || 'dev12345')).s === 200);
  await db.run('UPDATE login_tentativa SET criada_em = ? WHERE login = ?', [new Date(Date.now() - 16 * 60000).toISOString(), alvo.login]);
  check('passados 15 minutos, entra', (await errar(alvo.login, alvo.senha)).s === 200);
  const parado = await criar('recepcao', 'parado');
  await req('PATCH', `/usuarios-internos/${parado.id}/status`, { ...em(owner), body: { status: 'inativo' } });
  r = await errar(parado.login);
  check('conta inativa com senha errada nao se revela', r.s === 401 && r.j.error === fantasma.j.error, r.t);
  check('JSON quebrado -> 400, sem erro 500', (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"login":' })).status === 400);

  const rajada = await criar('recepcao', 'rajada');
  const tiros = await Promise.all(Array.from({ length: 25 }, () => errar(rajada.login)));
  check('25 tentativas ao mesmo tempo: no maximo 5 chegam a conferir a senha', tiros.filter((x) => x.s === 401).length <= 5 && tiros.every((x) => [401, 429].includes(x.s)), tiros.map((x) => x.s).join());
  await db.run('DELETE FROM login_tentativa WHERE login = ?', [rajada.login]);
  check('esperado: quem ja entrou por este endereco nao e trancado por erros de outro lugar', (await errar(rajada.login, rajada.senha)).s === 200);
  for (let i = 0; i < 25; i += 1) await db.run('INSERT INTO login_tentativa (login, ip, sucesso, criada_em) VALUES (?, ?, 0, ?)', [rajada.login, `198.51.100.${i}`, new Date().toISOString()]);
  check('25 erros de outros enderecos nao trancam a pessoa', (await errar(rajada.login, rajada.senha)).s === 200);
  await db.run('DELETE FROM login_tentativa WHERE login = ? AND sucesso = 1', [rajada.login]);
  check('num endereco novo, a conta atacada fica fechada', (await errar(rajada.login, rajada.senha)).s === 429);
  await db.run('UPDATE usuario_interno SET email = ? WHERE id = ?', [`rajada.${RUN}@teste.local`, rajada.id]);
  await db.run('DELETE FROM login_tentativa WHERE login = ?', [rajada.login]);
  for (let i = 0; i < 3; i += 1) await errar(rajada.login);
  for (let i = 0; i < 2; i += 1) await errar(`rajada.${RUN}@teste.local`);
  check('login e e-mail da mesma conta somam no mesmo limite', (await errar(rajada.login)).s === 429);

  grupo('Quem ve o que e o que vaza');
  for (const p of ['/pagamentos', '/mensalidades', '/mensalidades/vigentes', '/mensalidades/alunos', '/mensalidades/aluno/1', '/pagamentos/aluno/1']) check(`operador de acesso nao ve ${p} -> 403`, (await req('GET', p, em(operador))).s === 403);
  check('recepcao continua vendo', (await req('GET', '/pagamentos', em(recepcao))).s === 200 && (await req('GET', '/mensalidades/aluno/1', em(recepcao))).s === 200);
  check('endereco ou cookie malformado -> erro do pedido, nao do servidor', (await fetch(`${BASE}/alunos/%`)).status === 400 && (await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { Cookie: 'academia_sa_refresh=%' } })).status === 401);
  check('fechar um mes do ano 1 -> 400', (await req('POST', '/fechamento-mensal/1/1/fechar', { ...em(owner), body: {} })).code === 'PERIODO_INVALIDO');
  const antesDaChuva = Number((await db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth_token_rejected'")).n);
  await Promise.all(Array.from({ length: 60 }, (_, i) => fetch(`${BASE}/alunos`, { headers: { Authorization: `Bearer inventado${i}` } })));
  check('chuva de tokens inventados nao enche a auditoria', Number((await db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth_token_rejected'")).n) - antesDaChuva <= 20);

  grupo('Minha conta');
  const a = await login(alvo.login, alvo.senha);
  const b = await login(alvo.login, alvo.senha);
  r = await req('GET', '/auth/sessoes', { s: b });
  check('lista as proprias sessoes e marca a atual', r.s === 200 && r.j.data.length >= 2 && r.j.data.filter((x) => x.atual).length === 1 && !/hash|token/i.test(r.t), r.t);
  const outra = r.j.data.find((x) => !x.atual);
  check('sessao de outra pessoa -> 404', (await req('DELETE', `/auth/sessoes/${outra.id}`, { s: recepcao })).s === 404);
  for (const x of r.j.data.filter((y) => !y.atual)) await req('DELETE', `/auth/sessoes/${x.id}`, { s: b });
  check('sessao encerrada para de funcionar; a atual continua', (await req('GET', '/auth/me', { s: a })).s === 401 && (await req('GET', '/auth/me', { s: b })).s === 200);
  const trocar = (s, atual, nova) => req('POST', '/auth/senha', { s, body: { senha_atual: atual, senha_nova: nova } });
  check('senha atual errada -> recusada', [400, 401].includes((await trocar(b, 'errada', NOVA)).s));
  check('senha curta, comum ou igual ao login -> 400', (await trocar(b, alvo.senha, 'curta')).code === 'SENHA_CURTA' && (await trocar(b, alvo.senha, 'Senha123')).code === 'SENHA_FRACA' && (await trocar(b, alvo.senha, alvo.login)).code === 'SENHA_FRACA');
  const c = await login(alvo.login, alvo.senha);
  check('troca a senha', (await trocar(b, alvo.senha, NOVA)).s === 200);
  check('as outras sessoes caem e a senha velha nao entra', (await req('GET', '/auth/me', { s: c })).s === 401 && (await req('GET', '/auth/me', { s: b })).s === 200 && (await errar(alvo.login, alvo.senha)).s === 401 && (await errar(alvo.login, NOVA)).s === 200);
  check('criar usuario com senha fraca -> 400', (await req('POST', '/usuarios-internos', { ...em(owner), body: { nome: 'X Fraco', login: `b2.fraco.${RUN}`, senha: '12345678', papel: 'recepcao', unit_ids: [matriz] } })).code === 'SENHA_FRACA');

  grupo('Senha temporaria');
  check('gestor nao gera senha -> 403', (await req('POST', `/usuarios-internos/${alvo.id}/senha-temporaria`, { ...em(gestor), body: {} })).s === 403);
  check('admin nao gera senha do dono -> 403', (await req('POST', `/usuarios-internos/${owner.user.id}/senha-temporaria`, { ...em(admin), body: {} })).s === 403);
  check('dono nao gera a da conta master -> recusado', [403, 404].includes((await req('POST', `/usuarios-internos/${master.user.id}/senha-temporaria`, { ...em(owner), body: {} })).s));
  r = await req('POST', `/usuarios-internos/${alvo.id}/senha-temporaria`, { ...em(owner), body: {} });
  const temporaria = r.j?.data?.senha_temporaria;
  check('dono gera; a sessao aberta cai', r.s === 200 && temporaria?.length >= 12 && (await req('GET', '/auth/me', { s: b })).s === 401, r.t);
  const t = await login(alvo.login, temporaria);
  check('com a temporaria, so a troca de senha funciona', t.user.trocar_senha && (await req('GET', '/alunos', em(t))).code === 'TROCAR_SENHA' && (await req('GET', '/auth/me', { s: t })).s === 200);
  check('nao vale repetir a temporaria', (await trocar(t, temporaria, temporaria)).s === 400);
  check('trocou, liberou', (await trocar(t, temporaria, `${NOVA}-2`)).s === 200 && (await req('GET', '/alunos', em(t))).s === 200);
  const trilha = await db.all('SELECT * FROM audit_log WHERE created_at >= ?', [new Date(Date.now() - 3600000).toISOString().slice(0, 19).replace('T', ' ')]);
  check('nenhuma senha na auditoria', !trilha.some((x) => [temporaria, NOVA, alvo.senha].some((senha) => JSON.stringify(x).includes(senha))));
  r = await req('POST', `/usuarios-internos/${alvo.id}/encerrar-sessoes`, { ...em(owner), body: {} });
  check('dono encerra as sessoes da pessoa', r.s === 200 && (await req('GET', '/auth/me', { s: t })).s === 401, r.t);

  grupo('Conta master: motivo antes do dinheiro');
  const dinheiro = ['/caixa', '/pendencias', '/mensalidades', '/vendas-produtos', '/vendasProdutos', '/dashboard/financeiro', '/contas-financeiras', '/contasFinanceiras', '/fechamento-mensal', '/tenant-dashboard', '/relatorios/inadimplencia', '/vendas-produtos/estornos', '/pagamentos/estornos', '/financeiro/ativos', '/financeiro/orcamento', '/correcoes-meio'];
  const m = em(master);
  const antes = await Promise.all(dinheiro.map((p) => req('GET', p, m)));
  check('sem motivo, toda rota de dinheiro -> 428', antes.every((x) => x.s === 428 && x.code === 'MOTIVO_DO_ACESSO'), antes.map((x, i) => `${dinheiro[i]} ${x.s}`));
  check('sem motivo, cadastro e configuracao seguem', (await req('GET', '/alunos?pagina=1', m)).s === 200 && (await req('GET', '/caixa/politica', m)).s === 200 && (await req('GET', '/politicas', m)).s === 200);
  check('motivo curto -> 400', (await req('POST', '/suporte/acesso', { ...m, body: { motivo: 'ver' } })).s === 400);
  check('dono nao usa a porta da conta master', (await req('POST', '/suporte/acesso', { ...em(owner), body: { motivo: 'motivo qualquer aqui' } })).s === 403);
  check('com motivo, abre', (await req('POST', '/suporte/acesso', { ...m, body: { motivo: `Chamado do dono ${RUN}` } })).s === 201 && (await req('GET', '/caixa', m)).s === 200);
  check('outra sessao da conta master precisa de outro motivo', (await req('GET', '/caixa', em(await loginMaster()))).s === 428);
  r = await req('GET', '/audit-logs?limit=50', em(owner));
  check('o dono ve o motivo no historico', r.s === 200 && r.t.includes(`Chamado do dono ${RUN}`), r.s);
  await db.run('UPDATE suporte_acesso SET expira_em = ?', [new Date(Date.now() - 1000).toISOString()]);
  check('vencida a hora, pede de novo', (await req('GET', '/caixa', m)).s === 428);
  check('o dono nunca precisa de motivo', (await req('GET', '/caixa', em(owner))).s === 200);

  grupo('Liberacao manual');
  const bloqueado = (await db.all("SELECT a.id FROM aluno a WHERE a.unit_id = ? AND a.status = 'ativo' ORDER BY a.id", [matriz])).map((x) => Number(x.id));
  let negado = null;
  for (const id of bloqueado) { r = await req('POST', '/acessos', { ...em(recepcao), body: { aluno_id: id } }); if (r.j?.avaliacao?.ok === false) { negado = id; break; } }
  const liberar = (s, body = {}) => req('POST', '/acessos', { ...em(s), body: { aluno_id: negado, liberacao_manual: true, ...body } });
  check('recepcao sem motivo -> recusado', (await liberar(recepcao)).s === 400);
  check('financeiro nao libera -> 403', (await liberar(financeiro, { motivo: 'cliente pediu' })).s === 403);
  check('recepcao e gestor liberam com motivo', (await liberar(recepcao, { motivo: 'pagou em dinheiro agora' })).s < 300 && (await liberar(gestor, { motivo: 'visita do personal' })).s < 300);
  const metodos = (valor) => req('PATCH', '/politicas/acesso.metodos', { ...em(owner), body: { valor } });
  r = await metodos(['facial', 'cartao']);
  check('dono desliga a liberacao manual', r.s === 200, r.t);
  check('com a regra desligada, ninguem libera', (await liberar(gestor, { motivo: 'visita do personal' })).code === 'LIBERACAO_MANUAL_DESLIGADA');
  await db.run("DELETE FROM politica_unidade WHERE chave = 'acesso.metodos'");

  grupo('Unidades');
  for (const [nome, s] of [['admin', admin], ['gestor', gestor], ['recepcao', recepcao], ['financeiro', financeiro], ['operador', operador]]) {
    r = await req('POST', '/units', { ...em(s), body: { nome: `Proibida ${nome}` } });
    check(`${nome} nao cria unidade -> 403`, r.s === 403, r.t);
  }
  r = await req('POST', '/units', { ...em(owner), body: { nome: `Unidade ${RUN}` } });
  const nova = Number(r.j?.id);
  check('dono cria', r.s === 201 && nova > 0, r.t);
  check('mesmo nome -> 409', (await req('POST', '/units', { ...em(owner), body: { nome: `Unidade ${RUN}` } })).s === 409);
  check('o dono entra nela, vazia; a recepcao nao', (await req('GET', '/alunos?pagina=1', em(owner, nova))).j?.total === 0 && (await req('GET', '/alunos', em(recepcao, nova))).s === 403);
  check('conta master cria', (await req('POST', '/units', { ...m, body: { nome: `Master ${RUN}` } })).s === 201);

  grupo('Conferencia do caixa');
  const ontem = somarDias(hoje(), -1);
  check('recepcao nao ve a conferencia -> 403', (await req('GET', '/caixa/conferencia-do-dia', em(recepcao))).s === 403);
  check('dia invalido -> 400', (await req('GET', '/caixa/conferencia-do-dia?dia=2026-02-31', em(owner))).s === 400);
  r = await req('POST', '/caixa/abrir', { ...em(owner, nova), body: { troco_inicial: 50 } });
  await db.run('UPDATE caixa_sessao SET data_operacao = ? WHERE unit_id = ?', [ontem, nova]);
  r = await req('GET', '/caixa/conferencia-do-dia', em(owner, nova));
  check('caixa esquecido aparece', r.s === 200 && r.j.dia === ontem && !r.j.ok && r.j.itens[0].tipo === 'caixa_aberto' && r.j.itens[0].quantidade === 1, r.t);
  check('nao vaza para outra unidade', !(await req('GET', '/caixa/conferencia-do-dia', em(owner, filial))).t.includes('"quantidade":1,"caixas":[{"id":' + r.j.itens[0].caixas[0].id));
  r = await req('POST', '/rotinas/conferencia_caixa/executar', { s: master });
  check('a rotina aponta a unidade, sem valores', r.s === 201 && r.j.status === 'achados' && r.j.detalhe.achados.some((x) => x.id === `unidade_${nova}`) && !/R\$|valor/.test(r.t), r.t);

  grupo('Verificacao dos logs');
  await db.run('DELETE FROM login_tentativa');
  await db.run('DELETE FROM erro_sistema');
  const agora = new Date().toISOString();
  for (let i = 0; i < 12; i += 1) await db.run('INSERT INTO login_tentativa (login, ip, sucesso, criada_em) VALUES (?, ?, 0, ?)', [`atacado.${RUN}`, '203.0.113.9', agora]);
  await db.run('INSERT INTO login_tentativa (login, ip, sucesso, criada_em) VALUES (?, ?, 0, ?)', ['velha', '203.0.113.9', '2026-01-01T00:00:00.000Z']);
  await db.run('INSERT INTO erro_sistema (criado_em, metodo, rota, nome, mensagem) VALUES (?, ?, ?, ?, ?)', [agora, 'GET', '/teste', 'Error', 'x']);
  r = await req('POST', '/rotinas/verificacao_logs/executar', { s: master });
  const ids = (r.j?.detalhe?.achados || []).map((x) => x.id);
  check('acha a serie de senhas erradas e o erro do sistema', r.s === 201 && r.j.status === 'achados' && ids.includes('login_conta') && ids.includes('erros'), r.t);
  check('apaga tentativa com mais de 30 dias', !(await db.get("SELECT id FROM login_tentativa WHERE login = 'velha'")));
  await db.run('DELETE FROM login_tentativa');
  await db.run('DELETE FROM erro_sistema');

  grupo('Paginacao no servidor');
  const form = (nome, estoque) => { const f = new FormData(); f.append('nome', nome); f.append('preco', '10'); f.append('estoque', String(estoque)); return f; };
  for (const [nome, estoque] of [[`Água ${RUN}`, 3], [`AGUA DE COCO ${RUN}`, 0], [`Barra ${RUN}`, 50]]) await req('POST', '/produtos', { ...em(owner), form: form(nome, estoque) });
  r = await req('GET', `/produtos?pagina=1&limite=1&q=agua`, em(owner));
  check('produtos: pagina, total e busca sem acento', r.j.data.length === 1 && r.j.total >= 2 && r.j.limite === 1 && r.j.resumo.produtos >= 3, r.t);
  check('produtos: filtro de estoque zerado', (await req('GET', '/produtos?pagina=1&nivel=zerado&limite=100', em(owner))).j.data.every((x) => Number(x.estoque) === 0));
  check('sem pagina, continua a lista simples', Array.isArray((await req('GET', '/produtos', em(owner))).j) && Array.isArray((await req('GET', '/planos', em(owner))).j) && Array.isArray((await req('GET', '/plano-contas', em(owner))).j) && Array.isArray((await req('GET', '/pendencias', em(owner))).j));
  for (const p of ['/planos', '/plano-contas', '/pendencias', '/usuarios-internos']) {
    r = await req('GET', `${p}?pagina=1&limite=2`, em(owner));
    const r2 = await req('GET', `${p}?pagina=2&limite=2`, em(owner));
    const idDe = (x) => x.id || x.mensalidade_id;
    check(`${p}: no maximo 2 por pagina e sem repetir`, r.s === 200 && r.j.data.length <= 2 && Number.isInteger(r.j.total) && !r2.j.data.some((x) => r.j.data.map(idDe).includes(idDe(x))), r.t.slice(0, 200));
  }

  grupo('No ar');
  r = await req('GET', '/health/completo');
  check('saude com o banco', r.s === 200 && r.j.banco === 'ok' && r.j.versao.startsWith('0.9'), r.t);
  await db.close();
});

// Smoke da central de integracoes (22/12/2026): equipamentos, credenciais,
// passagens, chave, reenvio, isolamento e permissoes. Base DESCARTAVEL.
//   node tests/scripts/smoke-integracoes.js --base-url=http://localhost:3001 [--base-url-2=...] --db=backend/academia.sqlite
const { BASE, RUN, grupo, check, req, login, unidade, abrirBanco, rodar } = require('./lib/smoke');

const BASE2 = process.argv.find((a) => a.startsWith('--base-url-2='))?.split('=')[1] || BASE;

rodar('smoke-integracoes', async () => {
  const db = abrirBanco();
  const owner = await login('owner');
  const matriz = unidade(owner, 'matriz');
  const filial = Number(owner.user.allowedUnits.find((u) => Number(u.id) !== matriz).id);
  const em = (s, unit = matriz) => ({ s, unit });
  const [admin, gestor, recepcao, financeiro, operador] = [await login('admin.academia'), await login('gestor'), await login('recepcao'), await login('financeiro'), await login('operador')];
  const equipamento = (corpo, s = owner, unit = matriz) => req('POST', '/integracoes/equipamentos', { ...em(s, unit), body: { nome: `Eq ${RUN}`, tipo: 'catraca', sentido: 'entrada', ...corpo } });
  const passar = (chave, corpo, base = BASE) => fetch(`${base}/integracoes/equipamento/passagens`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Equipamento-Chave': chave }, body: JSON.stringify(corpo) })
    .then(async (r) => ({ s: r.status, j: await r.json() }));
  const alunos = (await db.all("SELECT id, nome FROM aluno WHERE unit_id = ? AND status = 'ativo' ORDER BY id", [matriz]));
  let emDia = null; let semCobertura = null;
  for (const a of alunos) { const r = await req('POST', '/acessos', { ...em(owner), body: { aluno_id: a.id } }); if (r.j?.avaliacao?.ok) emDia = emDia || a; else semCobertura = semCobertura || a; }
  await db.run('DELETE FROM access_events'); await db.run('DELETE FROM access_credentials');

  grupo('Permissoes');
  for (const [nome, s] of [['gestor', gestor], ['recepcao', recepcao], ['financeiro', financeiro], ['operador', operador]]) check(`${nome} nao cadastra equipamento -> 403`, (await equipamento({ conector: 'simulador' }, s)).s === 403);
  check('financeiro nao ve a central -> 403', (await req('GET', '/integracoes/monitor', em(financeiro))).s === 403);
  check('operador acompanha, mas nao cadastra credencial', (await req('GET', '/integracoes/monitor', em(operador))).s === 200 && (await req('GET', '/integracoes/alunos', em(operador))).s === 403);
  check('sem sessao -> 401', (await req('GET', '/integracoes/equipamentos')).s === 401);

  grupo('Equipamentos');
  let r = await equipamento({ nome: `Simulada ${RUN}`, conector: 'simulador' }, admin);
  const sim = r.j; check('admin cadastra a catraca simulada, sem chave', r.s === 201 && sim.simulado && sim.conexao === 'online' && !sim.chave, r.t);
  r = await equipamento({ nome: `Leitor ${RUN}`, conector: 'http', sentido: 'ambos', ip: '192.168.0.20', porta: '8080' });
  const leitor = r.j; const chave = leitor.chave;
  check('HTTP devolve a chave uma vez e fica aguardando sinal', r.s === 201 && /^gs_[0-9a-f]{40,}$/.test(chave) && leitor.conexao === 'sem_sinal', r.t);
  r = await req('GET', '/integracoes/equipamentos', em(owner));
  check('a lista nao mostra a chave nem o hash', !r.t.includes(chave) && !r.t.includes('chave_hash'));
  check('chave fora do banco e da auditoria', !JSON.stringify(await db.all('SELECT * FROM access_devices')).includes(chave) && !JSON.stringify(await db.all("SELECT * FROM audit_log WHERE module = 'integracoes'")).includes(chave));
  r = await equipamento({ conector: 'tcp', ip: '10.0.0.5', porta: 3000 });
  check('TCP/IP so guarda o cadastro', r.j.conexao === 'aguardando_programa_local' && (await req('POST', `/integracoes/equipamentos/${r.j.id}/testar`, em(owner))).code === 'EQUIPAMENTO_AGUARDANDO_PROGRAMA');
  for (const [nome, corpo] of [['IP', { conector: 'http', ip: 'http://x/y' }], ['porta', { conector: 'http', porta: '99999' }], ['conector', { conector: '__proto__' }], ['nome', { conector: 'http', nome: ' ' }], ['sentido', { conector: 'http', sentido: 'lado' }]]) check(`${nome} invalido -> 400`, (await equipamento(corpo)).s === 400);
  check('outra unidade nao ve nem mexe', !(await req('GET', '/integracoes/equipamentos', em(owner, filial))).t.includes(RUN) && (await req('PATCH', `/integracoes/equipamentos/${sim.id}`, { ...em(owner, filial), body: { nome: 'Invadida' } })).s === 404 && (await req('DELETE', `/integracoes/equipamentos/${sim.id}`, em(owner, filial))).s === 404);

  grupo('Credenciais');
  const credencial = (aluno, corpo, s = recepcao, unit = matriz) => req('POST', `/integracoes/alunos/${aluno.id}/credenciais`, { ...em(s, unit), body: corpo });
  check('biometria sem autorizacao do aluno -> 400', (await credencial(emDia, { tipo: 'facial', equipamento_id: sim.id })).code === 'CONSENTIMENTO_OBRIGATORIO');
  check('consentimento "sim" em texto nao vale', (await credencial(emDia, { tipo: 'facial', equipamento_id: sim.id, consentimento: 'sim' })).s === 400);
  r = await credencial(emDia, { tipo: 'facial', equipamento_id: sim.id, consentimento: true });
  check('facial no simulador ja fica ativa', r.s === 201 && r.j.situacao === 'ativo' && Boolean(r.j.consentimento_em), r.t);
  check('segunda facial do mesmo aluno -> 409', (await credencial(emDia, { tipo: 'facial', equipamento_id: sim.id, consentimento: true })).code === 'CREDENCIAL_JA_EXISTE');
  r = await credencial(emDia, { tipo: 'digital', equipamento_id: leitor.id, consentimento: true });
  check('digital em equipamento real fica pendente, com o codigo da pessoa', r.s === 201 && r.j.situacao === 'pendente' && r.j.codigo === String(emDia.id), r.t);
  const cartao = `C${RUN}77`;
  r = await credencial(emDia, { tipo: 'cartao', identificador: ` ${cartao.toLowerCase()} ` });
  const doCartao = r.j;
  check('cartao guarda so o final', r.s === 201 && r.j.final === cartao.toUpperCase().slice(-4) && !JSON.stringify(await db.all('SELECT * FROM access_credentials')).toUpperCase().includes(cartao.toUpperCase()), r.t);
  check('cartao de outra pessoa -> 409 com o nome', (await credencial(semCobertura, { tipo: 'cartao', identificador: cartao })).code === 'CREDENCIAL_EM_USO');
  check('aluno de outra unidade -> 404', (await credencial(emDia, { tipo: 'qrcode' }, owner, filial)).s === 404);
  r = await credencial(semCobertura, { tipo: 'qrcode' });
  const qr = r.j.codigo;
  check('QR sorteado, nao previsivel', r.s === 201 && qr.length >= 24);
  r = await req('GET', '/integracoes/alunos?falta=facial&limite=100', em(recepcao));
  check('filtro "falta facial"', r.s === 200 && !r.j.data.some((x) => x.id === emDia.id) && r.j.data.some((x) => x.id === semCobertura.id) && r.j.resumo.por_metodo.facial === 1, r.t.slice(0, 200));

  grupo('Passagens');
  r = await passar(chave, { tipo: 'cartao', identificador: cartao, sentido: 'entrada', id_passagem: `a${RUN}` });
  check('cartao em dia libera', r.s === 200 && r.j.decisao === 'liberado' && r.j.repetida === false, r.j);
  const entradas = async () => Number((await db.get('SELECT COUNT(*) AS n FROM acesso WHERE aluno_id = ?', [emDia.id])).n);
  const n1 = await entradas();
  const rajada = await Promise.all(Array.from({ length: 12 }, (_, i) => passar(chave, { tipo: 'cartao', identificador: cartao, sentido: 'entrada', id_passagem: `r${RUN}` }, i % 2 ? BASE2 : BASE)));
  check('12 reenvios ao mesmo tempo = uma entrada', (await entradas()) === n1 + 1 && rajada.every((x) => [200, 409].includes(x.s)) && rajada.filter((x) => x.s === 200 && x.j.repetida === false).length === 1, rajada.map((x) => x.s));
  check('reenvio depois recebe a mesma decisao', (await passar(chave, { tipo: 'cartao', identificador: cartao, sentido: 'entrada', id_passagem: `r${RUN}` })).j.repetida === true);
  r = await passar(chave, { tipo: 'qrcode', identificador: qr, sentido: 'entrada' });
  check('aluno sem cobertura e negado, com orientacao', r.j.decisao === 'negado' && r.j.mensagem === 'Procure a recepção', r.j);
  check('a resposta ao equipamento nao traz cadastro do aluno', !('aluno' in r.j) && !JSON.stringify(r.j).includes('matricula'));
  check('saida e sempre livre e nao vira entrada', (await passar(chave, { tipo: 'qrcode', identificador: qr, sentido: 'saida' })).j.decisao === 'liberado' && !(await db.get("SELECT id FROM access_events WHERE sentido = 'saida' AND acesso_id IS NOT NULL")));
  check('desconhecido e negado', (await passar(chave, { tipo: 'cartao', identificador: 'NAOEXISTE', sentido: 'entrada' })).j.motivo === 'credencial_desconhecida');
  check('entrada sem sentido, tipo ou identificador -> 400', (await passar(chave, { tipo: 'cartao', identificador: cartao })).s === 400 && (await passar(chave, { tipo: 'iris', identificador: '1', sentido: 'entrada' })).s === 400 && (await passar(chave, { tipo: 'cartao', sentido: 'entrada' })).s === 400);
  r = await passar(chave, { tipo: 'digital', identificador: String(emDia.id), sentido: 'entrada' });
  check('primeira leitura ativa a digital pendente', r.j.decisao === 'liberado' && (await db.get("SELECT status FROM access_credentials WHERE tipo = 'digital' AND aluno_id = ?", [emDia.id])).status === 'ativo', r.j);
  r = await req('GET', '/acessos?pagina=1&limite=1', em(owner));
  check('historico mostra o equipamento', r.j.data[0].equipamento_nome === `Leitor ${RUN}`, r.t);

  grupo('Teste e simulacao pela tela');
  const n2 = await entradas();
  r = await req('POST', `/integracoes/equipamentos/${sim.id}/teste-de-leitura`, { ...em(recepcao), body: { aluno_id: emDia.id, tipo: 'facial' } });
  check('testar a facial nao vira entrada', r.s === 200 && r.j.decisao === 'liberado' && r.j.teste && (await entradas()) === n2, r.t);
  r = await req('POST', `/integracoes/equipamentos/${sim.id}/passagem-simulada`, { ...em(recepcao), body: { aluno_id: emDia.id, tipo: 'facial' } });
  check('passagem simulada vira entrada', r.s === 201 && (await entradas()) === n2 + 1, r.t);
  check('a tela nao finge passagem em equipamento real', (await req('POST', `/integracoes/equipamentos/${leitor.id}/passagem-simulada`, { ...em(owner), body: { tipo: 'cartao', identificador: cartao } })).code === 'TESTE_SO_NO_EQUIPAMENTO');
  await req('PATCH', `/integracoes/equipamentos/${sim.id}`, { ...em(owner), body: { simulado_fora: true } });
  check('queda simulada recusa a passagem', (await req('POST', `/integracoes/equipamentos/${sim.id}/passagem-simulada`, { ...em(recepcao), body: { aluno_id: emDia.id, tipo: 'facial' } })).code === 'EQUIPAMENTO_FORA_DO_AR');

  grupo('Regras e desligamento');
  await req('PATCH', '/politicas/acesso.metodos', { ...em(owner), body: { valor: ['facial'] } });
  check('forma desligada nega e nao aceita cadastro', (await passar(chave, { tipo: 'cartao', identificador: cartao, sentido: 'entrada' })).j.motivo === 'metodo_desligado' && (await credencial(semCobertura, { tipo: 'cartao', identificador: 'NOVO1234' })).code === 'METODO_DESLIGADO');
  await db.run("DELETE FROM politica_unidade WHERE chave = 'acesso.metodos'");
  r = await req('DELETE', `/integracoes/credenciais/${doCartao.id}`, em(recepcao));
  check('cartao removido para de entrar', r.s === 200 && (await passar(chave, { tipo: 'cartao', identificador: cartao, sentido: 'entrada' })).j.motivo === 'credencial_desconhecida');
  r = await req('POST', `/integracoes/equipamentos/${leitor.id}/chave`, em(owner));
  check('chave nova derruba a antiga', (await passar(chave, { tipo: 'cartao', identificador: 'X123', sentido: 'entrada' })).s === 401 && (await passar(r.j.chave, { tipo: 'cartao', identificador: 'X123', sentido: 'entrada' })).s === 200);
  check('chave do equipamento nao abre o resto da API', (await fetch(`${BASE}/alunos`, { headers: { 'X-Equipamento-Chave': r.j.chave } })).status === 401);
  await req('PATCH', `/integracoes/equipamentos/${leitor.id}`, { ...em(owner), body: { status: 'inativo' } });
  check('desativado nao decide', (await passar(r.j.chave, { tipo: 'cartao', identificador: 'X123', sentido: 'entrada' })).s === 409);
  await req('DELETE', `/integracoes/equipamentos/${leitor.id}`, em(owner));
  check('removido -> chave morta, historico fica', (await passar(r.j.chave, { tipo: 'cartao', identificador: 'X123', sentido: 'entrada' })).s === 401 && (await req('GET', '/integracoes/passagens', em(owner))).t.includes(`Leitor ${RUN}`));
  await req('DELETE', `/integracoes/equipamentos/${sim.id}`, em(owner));
  await db.close();
});

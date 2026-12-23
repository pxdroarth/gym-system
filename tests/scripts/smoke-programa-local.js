// Smoke do programa local da academia (23/12/2026): chave do computador, copia de
// 24 horas, decisao sem internet, reenvio sem duplicar e chave cancelada. Usa o
// programa de verdade (desktop/local) contra a API. Base DESCARTAVEL.
//   node tests/scripts/smoke-programa-local.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { BASE, RUN, grupo, check, req, login, unidade, abrirBanco, rodar } = require('./lib/smoke');
const { criarPrograma } = require('../../desktop/local/programa');
const { criarServidor } = require('../../desktop/local/servidor');

const HORA = 3600000;
const pastas = [];
const novaPasta = () => { const p = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-local-')); pastas.push(p); return p; };

rodar('smoke-programa-local', async () => {
  const db = abrirBanco();
  const owner = await login('owner');
  const matriz = unidade(owner, 'matriz');
  const filial = Number(owner.user.allowedUnits.find((u) => Number(u.id) !== matriz).id);
  const em = (s, unit = matriz) => ({ s, unit });
  const [gestor, recepcao, operador, financeiro] = [await login('gestor'), await login('recepcao'), await login('operador'), await login('financeiro')];
  const conectar = (nome, s = owner, unit = matriz) => req('POST', '/integracoes/computadores', { ...em(s, unit), body: { nome } });
  const politica = async (chave, valor) => { const x = await req('PATCH', `/politicas/${chave}`, { ...em(owner), body: { valor } }); if (x.s !== 200) throw new Error(`politica ${chave}: ${x.t}`); };
  const plano = await db.get('SELECT id FROM plano ORDER BY id LIMIT 1');
  const vizinho = await req('POST', '/alunos', { ...em(owner, filial), body: { nome: `Vizinho ${RUN}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } });
  if (vizinho.s >= 300) throw new Error(`aluno da filial: ${vizinho.t}`);
  const deFora = (await db.get('SELECT id FROM aluno WHERE unit_id = ? ORDER BY id DESC LIMIT 1', [filial])).id;
  const alunos = await db.all("SELECT id, nome, matricula, plano_id FROM aluno WHERE unit_id = ? AND status = 'ativo' ORDER BY id", [matriz]);
  const daApi = new Map();
  let emDia = null; let barrado = null;
  for (const a of alunos) { const r = await req('POST', '/acessos', { ...em(owner), body: { aluno_id: a.id } }); daApi.set(Number(a.id), r.j?.avaliacao); if (r.j?.avaliacao?.ok) emDia = emDia || a; else if (['mensalidade_vencida', 'sem_cobertura_paga_vigente', 'sem_mensalidade_vigente'].includes(r.j?.avaliacao?.motivo)) barrado = barrado || a; }
  await db.run('DELETE FROM access_events'); await db.run('DELETE FROM access_credentials');

  // Internet e relogio de mentira, para cair, voltar e passar o tempo.
  const rede = { ligada: true, pedidos: 0, perderResposta: false };
  const tempo = { extra: 0 };
  const buscar = async (url, opcoes) => {
    if (!rede.ligada) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    rede.pedidos += 1;
    const r = await fetch(url, opcoes);
    if (rede.perderResposta) { await r.text(); throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }
    return r;
  };
  const chaveBanco = crypto.randomBytes(32).toString('hex');
  const avisos = [];
  const abrir = (chave, pasta, extra = {}) => criarPrograma({ pasta, chaveBanco, api: BASE, chave, unidadeId: matriz, buscar, versao: 'teste', sistema: 'smoke', relogio: () => Date.now() + tempo.extra, aviso: (m) => avisos.push(m), ...extra });

  grupo('Permissoes e chave');
  for (const [nome, s] of [['gestor', gestor], ['recepcao', recepcao], ['operador', operador], ['financeiro', financeiro]]) check(`${nome} nao conecta computador -> 403`, (await conectar('Tentativa', s)).s === 403);
  check('recepcao acompanha os computadores; financeiro nao', (await req('GET', '/integracoes/computadores', em(recepcao))).s === 200 && (await req('GET', '/integracoes/computadores', em(financeiro))).s === 403);
  let r = await conectar(`Recepcao ${RUN}`);
  const pc = r.j;
  check('dono conecta e recebe a chave uma vez', r.s === 201 && /^gp_[0-9a-f]{40,}$/.test(pc.chave) && pc.conexao === 'sem_sinal', r.t);
  check('chave fora da lista, do banco e da auditoria', !(await req('GET', '/integracoes/computadores', em(owner))).t.includes(pc.chave)
    && !JSON.stringify(await db.all('SELECT * FROM programa_local')).includes(pc.chave) && !JSON.stringify(await db.all("SELECT * FROM audit_log WHERE record_type = 'programa_local'")).includes(pc.chave));
  const comChave = (chave, metodo, caminho, corpo) => fetch(`${BASE}/integracoes/programa${caminho}`, { method: metodo, headers: { 'Content-Type': 'application/json', 'X-Programa-Chave': chave }, body: corpo ? JSON.stringify(corpo) : undefined }).then(async (x) => ({ s: x.status, j: await x.json() }));
  check('sem chave ou com chave errada -> 401', (await comChave('', 'POST', '/sincronizar', {})).s === 401 && (await comChave(`gp_${'0'.repeat(64)}`, 'POST', '/sincronizar', {})).j.code === 'PROGRAMA_CHAVE_INVALIDA');
  check('chave do computador nao abre o resto da API', (await fetch(`${BASE}/alunos`, { headers: { 'X-Programa-Chave': pc.chave, Authorization: `Bearer ${pc.chave}` } })).status === 401);
  check('outra unidade nao ve nem desconecta', !(await req('GET', '/integracoes/computadores', em(owner, filial))).t.includes(RUN) && (await req('DELETE', `/integracoes/computadores/${pc.id}`, em(owner, filial))).s === 404);

  grupo('Copia de acesso');
  const leitor = (await req('POST', '/integracoes/equipamentos', { ...em(owner), body: { nome: `Leitor ${RUN}`, conector: 'http', tipo: 'catraca', sentido: 'ambos' } })).j;
  const cartao = `L${RUN}42`; const cartaoBarrado = `B${RUN}43`;
  await req('POST', `/integracoes/alunos/${emDia.id}/credenciais`, { ...em(recepcao), body: { tipo: 'cartao', identificador: cartao } });
  await req('POST', `/integracoes/alunos/${barrado.id}/credenciais`, { ...em(recepcao), body: { tipo: 'cartao', identificador: cartaoBarrado } });
  r = await comChave(pc.chave, 'POST', '/sincronizar', {});
  const copia = r.j.copia;
  check('copia traz so nome, matricula e decisao', r.s === 200 && copia.alunos.length > 0 && copia.alunos.every((a) => Object.keys(a).sort().join() === 'i,j,m,n'), Object.keys(copia.alunos[0]));
  check('sem telefone, CPF, valor nem vencimento', !/"[^"]*(telefone|cpf|email|valor|vencimento|nascimento|foto)[^"]*":/i.test(JSON.stringify(copia)));
  check('cartao vai em codigo e a chave geral nao vai', copia.credenciais.length === 2 && copia.credenciais.every(([, h]) => /^u1:[0-9a-f]{64}$/.test(h)) && copia.chave_credencial.length === 64 && !JSON.stringify(copia).includes(cartao));
  const divergentes = copia.alunos.filter((a) => { const v = daApi.get(a.i); const t = a.j.find(([ate]) => ate * 1000 > Date.now()); return !v || (t[1] === 1) !== v.ok || t[2] !== (v.motivo || null); });
  check(`a copia decide igual a API para os ${copia.alunos.length} alunos`, copia.alunos.length === daApi.size && divergentes.length === 0, divergentes.slice(0, 3));
  check('so alunos da unidade', !JSON.stringify(copia).includes(`Vizinho ${RUN}`) && !(await db.all('SELECT id FROM aluno WHERE unit_id = ?', [filial])).some((a) => copia.alunos.some((x) => x.i === Number(a.id))));
  check('vale 24 horas', Date.parse(r.j.valida_ate) - Date.parse(r.j.servidor_agora) === 24 * HORA);
  check('sem mudanca, nao manda de novo', (await comChave(pc.chave, 'POST', '/sincronizar', { versao_copia: r.j.versao_copia })).j.mudou === false);
  const outra = (await conectar(`Filial ${RUN}`, owner, filial)).j;
  check('cada unidade tem a sua chave de cartao', (await comChave(outra.chave, 'POST', '/sincronizar', {})).j.copia.chave_credencial !== copia.chave_credencial);
  check('aluno de outra unidade -> 404', (await comChave(outra.chave, 'GET', `/alunos/${emDia.id}`)).s === 404);

  grupo('Decisao local, com e sem internet');
  const pasta = novaPasta();
  let p = abrir(pc.chave, pasta);
  await p.iniciar();
  check('sincronizou ao abrir', p.situacao().ligacao === 'online' && p.situacao().validade === 'valida' && p.situacao().unidade.id === matriz, p.situacao());
  const servidor = criarServidor({ programa: p, porta: 0, versao: 'teste' });
  const porta = await servidor.abrir();
  const passar = (corpo, chave = leitor.chave) => fetch(`http://127.0.0.1:${porta}/integracoes/equipamento/passagens`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Equipamento-Chave': chave }, body: JSON.stringify({ tipo: 'cartao', sentido: 'entrada', ...corpo }) }).then(async (x) => ({ s: x.status, j: await x.json() }));
  const nEntradas = async (id = emDia.id) => Number((await db.get('SELECT COUNT(*) AS n FROM acesso WHERE aluno_id = ?', [id])).n);
  const base0 = await nEntradas();
  r = await passar({ identificador: cartao, id_passagem: 'on1' });
  check('com internet libera na hora', r.s === 200 && r.j.decisao === 'liberado' && r.j.mensagem.startsWith('Bem-vindo'), r.j);
  rede.ligada = false;
  await p.sincronizar();
  check('percebe a queda', p.situacao().ligacao === 'offline');
  const tempos = [];
  for (let i = 0; i < 40; i += 1) { const t = performance.now(); await passar({ identificador: i % 2 ? cartao : cartaoBarrado, id_passagem: `off${i}` }); tempos.push(performance.now() - t); }
  tempos.sort((a, b) => a - b);
  check(`sem internet, decide em menos de 500 ms (p95 ${tempos[37].toFixed(0)} ms)`, tempos[37] < 500);
  check('sem internet, barra quem nao esta em dia', (await passar({ identificador: cartaoBarrado, id_passagem: 'off0' })).j.decisao === 'negado');
  check('cartao desconhecido -> negado', (await passar({ identificador: 'NAOEXISTE1' })).j.motivo === 'credencial_desconhecida');
  check('saida libera sem contar entrada', (await passar({ identificador: cartao, sentido: 'saida', id_passagem: 'sai1' })).j.mensagem === 'Até logo');
  const rajada = await Promise.all(Array.from({ length: 10 }, () => passar({ identificador: cartao, id_passagem: 'rajada' })));
  check('10 avisos iguais = uma entrada', rajada.filter((x) => !x.j.repetida).length === 1 && new Set(rajada.map((x) => x.j.id)).size === 1);
  check('chave de equipamento errada -> 401', (await passar({ identificador: cartao }, `gs_${'0'.repeat(64)}`)).s === 401);
  check('tipo invalido -> 400; corpo grande -> 413', (await passar({ identificador: cartao, tipo: 'senha' })).s === 400 && (await passar({ identificador: 'x'.repeat(20000) })).s === 413);
  check('nada subiu ainda', (await nEntradas()) === base0 && p.situacao().pendentes === 44, p.situacao().pendentes);

  grupo('Recepcao sem internet');
  const parte = emDia.nome.split(' ')[0].toLowerCase();
  check('acha por nome e por matricula', p.buscarAlunos(parte).alunos.some((a) => a.id === emDia.id && a.entra) && (!emDia.matricula || p.buscarAlunos(emDia.matricula).alunos.some((a) => a.id === emDia.id)));
  check('acha pelo cartao digitado', p.buscarAlunos(cartao).por_cartao === true && p.buscarAlunos(cartao).alunos[0].id === emDia.id);
  const recusa = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
  check('nao registra quem esta barrado', recusa(() => p.registrarEntrada({ aluno_id: barrado.id })) === 'ENTRADA_BLOQUEADA');
  check('liberar exige motivo e quem atendeu', recusa(() => p.liberar({ aluno_id: barrado.id, motivo: 'oi', operador: 'Ana' })) === 'MOTIVO_OBRIGATORIO' && recusa(() => p.liberar({ aluno_id: barrado.id, motivo: 'pagou no balcao', operador: '' })) === 'OPERADOR_OBRIGATORIO');
  check('liberar quem ja entra nao faz sentido', recusa(() => p.liberar({ aluno_id: emDia.id, motivo: 'motivo valido', operador: 'Ana' })) === 'SEM_BLOQUEIO');
  const l1 = p.liberar({ aluno_id: barrado.id, motivo: 'pagou no balcao', operador: 'Ana' });
  check('clique duplo nao libera duas vezes', p.liberar({ aluno_id: barrado.id, motivo: 'pagou no balcao', operador: 'Ana' }).id === l1.id);
  p.registrarEntrada({ aluno_id: emDia.id, operador: 'Ana' });

  grupo('Desligar no meio da queda');
  await servidor.fechar(); await p.parar();
  const cru = Buffer.concat(fs.readdirSync(pasta, { recursive: true }).map((f) => path.join(pasta, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f)));
  check('no disco, nada legivel (nome, cartao, chave)', ![emDia.nome, barrado.nome, cartao, pc.chave, 'pagou no balcao', copia.chave_credencial].some((t) => cru.includes(Buffer.from(t))));
  p = abrir(pc.chave, pasta);
  await p.iniciar();
  check('reabriu sem internet com a copia e a fila', p.situacao().ligacao === 'offline' && p.situacao().validade === 'valida' && p.situacao().pendentes === 46, p.situacao());

  grupo('A internet volta');
  rede.ligada = true; rede.perderResposta = true;
  await p.sincronizar();
  check('a central recebeu, mas a resposta se perdeu: continua na fila', p.situacao().pendentes === 46 && (await nEntradas()) > base0);
  rede.perderResposta = false;
  await Promise.all([p.sincronizar(), p.sincronizar()]);
  check('fila vazia', p.situacao().pendentes === 0 && p.situacao().recusadas === 0, p.situacao());
  // on1 + 20 da queda + rajada + recepcao = 23 do aluno em dia; saida nao conta.
  check('cada entrada subiu uma vez so', (await nEntradas()) === base0 + 23, (await nEntradas()) - base0);
  const linhas = await db.all('SELECT * FROM access_events WHERE unit_id = ?', [matriz]);
  check('eventos sem repeticao, com a hora da passagem', linhas.length === 46 && new Set(linhas.map((l) => l.correlation_id)).size === 46 && linhas.every((l) => l.received_at && !Number.isNaN(Date.parse(l.received_at))), linhas.length);
  const reenvio = await fetch(`${BASE}/integracoes/equipamento/passagens`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Equipamento-Chave': leitor.chave }, body: JSON.stringify({ tipo: 'cartao', identificador: cartao, sentido: 'entrada', id_passagem: 'off1' }) }).then((x) => x.json());
  check('mesma passagem direto na central -> repetida', reenvio.repetida === true && (await nEntradas()) === base0 + 23);
  const manual = await db.get("SELECT * FROM audit_log WHERE action = 'acesso_liberado_manual' AND actor_id = ?", [`programa_local:${pc.id}`]);
  check('liberacao manual na auditoria, com motivo e quem atendeu', manual && JSON.parse(manual.metadata_json).motivo === 'pagou no balcao' && manual.actor_name === 'Ana (sem internet)', manual);
  const doBalcao = await db.get("SELECT * FROM acesso WHERE operador_nome = 'Ana (sem internet)' AND aluno_id = ?", [barrado.id]);
  check('entrada liberada aparece no historico como permitida', doBalcao?.resultado === 'permitido');
  check('a tela mostra o computador no ar e sem fila', (await req('GET', '/integracoes/computadores', em(owner))).j.computadores.some((c) => Number(c.id) === Number(pc.id) && c.conexao === 'online' && c.pendentes === 0));
  check('monitor mostra a passagem da queda', (await req('GET', '/integracoes/passagens?limite=5', em(owner))).j.total === 46);

  grupo('Quem acabou de pagar');
  const barradoAntes = p.buscarAlunos(cartaoBarrado).alunos[0];
  await politica('acesso.inadimplente_modo', 'avisar');
  const s2 = criarServidor({ programa: p, porta: 0, versao: 'teste' }); const porta2 = await s2.abrir();
  const direto = await fetch(`http://127.0.0.1:${porta2}/api/integracoes/equipamento/passagens`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Equipamento-Chave': leitor.chave }, body: JSON.stringify({ tipo: 'cartao', identificador: cartaoBarrado, sentido: 'entrada' }) }).then((x) => x.json());
  check('negado na copia, confere na hora com a central', barradoAntes.entra === false && direto.decisao === 'liberado', direto);
  await politica('acesso.inadimplente_modo', 'bloquear');
  await s2.fechar();
  await p.sincronizar();

  grupo('24 horas');
  rede.ligada = false;
  tempo.extra = 23.9 * HORA; await p.sincronizar();
  check('23h54 depois, ainda decide', p.situacao().validade === 'valida' && p.buscarAlunos(cartao).alunos.length === 1);
  tempo.extra = 24.1 * HORA; p.expurgar();
  check('24h06 depois, ninguem entra sozinho', p.situacao().validade === 'copia_vencida' && p.buscarAlunos(parte).alunos.every((a) => !a.entra && a.motivo === 'copia_vencida'));
  check('vencida: cartoes saem do computador', p.buscarAlunos(cartao).por_cartao === false);
  check('vencida: so com liberacao manual', recusa(() => p.registrarEntrada({ aluno_id: emDia.id })) === 'ENTRADA_BLOQUEADA' && p.liberar({ aluno_id: emDia.id, motivo: 'sem internet ha um dia', operador: 'Ana' }).decisao === 'liberado');
  tempo.extra = 9 * 24 * HORA; p.expurgar();
  check('uma semana depois, os nomes tambem saem', p.situacao().alunos === 0 && p.situacao().validade === 'sem_copia');
  tempo.extra = 0; rede.ligada = true;
  await p.sincronizar();
  check('voltou a internet: copia inteira de novo', p.situacao().validade === 'valida' && p.situacao().alunos === copia.alunos.length, p.situacao());
  await p.sincronizar(); rede.ligada = false;
  tempo.extra = -5 * HORA;
  check('relogio atrasado para esticar o prazo nao funciona', p.situacao().validade === 'relogio_errado' && p.buscarAlunos(cartao).alunos.every((a) => !a.entra));
  tempo.extra = 0; rede.ligada = true;

  grupo('TCP/IP e entradas recusadas');
  const falsa = net.createServer((c) => c.end()); await new Promise((ok) => { falsa.listen(0, '127.0.0.1', ok); });
  const tcp = (await req('POST', '/integracoes/equipamentos', { ...em(owner), body: { nome: `TCP ${RUN}`, conector: 'tcp', tipo: 'catraca', sentido: 'entrada', ip: '127.0.0.1', porta: falsa.address().port } })).j;
  const conexaoTcp = async () => (await req('GET', '/integracoes/equipamentos', em(owner))).j.find((e) => Number(e.id) === Number(tcp.id)).conexao;
  check('com computador conectado, TCP espera o primeiro sinal', (await conexaoTcp()) === 'sem_sinal');
  await p.sincronizar(); await p.conferirEquipamentos(); await p.sincronizar();
  check('o programa local confere que ele responde', (await conexaoTcp()) === 'online');
  falsa.close();
  const entrada = (extra) => ({ id: crypto.randomUUID(), em: new Date().toISOString(), origem: 'recepcao', tipo: 'recepcao', decisao: 'liberado', aluno_id: emDia.id, ...extra });
  const lote = [entrada({ aluno_id: deFora }), entrada({ em: new Date(Date.now() + 2 * HORA).toISOString() }), entrada({ em: 'ontem' }), entrada({ decisao: 'talvez' }), entrada({ tipo: 'manual', manual: { motivo: '' } }), entrada({ origem: 'equipamento', tipo: 'cartao', equipamento_id: 999999 }), null, entrada({})];
  r = await comChave(pc.chave, 'POST', '/entradas', { entradas: lote });
  check('recusa outra unidade, hora no futuro, sem motivo e lixo; aceita a boa', r.s === 200 && r.j.resultados.map((x) => x.situacao[2]).join('') === 'cccccccg', r.j);
  check('mais de 200 por vez -> 400', (await comChave(pc.chave, 'POST', '/entradas', { entradas: Array(201).fill({}) })).s === 400);

  grupo('Banco local com defeito');
  await p.parar();
  fs.writeFileSync(path.join(pasta, 'local.sqlite'), crypto.randomBytes(8192));
  for (const f of ['-wal', '-shm']) fs.rmSync(path.join(pasta, `local.sqlite${f}`), { force: true });
  rede.ligada = false;
  p = abrir(pc.chave, pasta); await p.iniciar();
  check('volta da copia de seguranca local', p.situacao().alunos > 0 && avisos.some((a) => a.includes('defeito')), p.situacao());
  await p.parar(); rede.ligada = true;
  p = abrir(pc.chave, pasta, { chaveBanco: crypto.randomBytes(32).toString('hex') });
  check('sem a chave do Windows, o arquivo nao abre', p.situacao().alunos === 0);
  await p.parar();

  grupo('Desconectar o computador');
  p = abrir(pc.chave, pasta); await p.iniciar();
  check('gestor nao desconecta', (await req('DELETE', `/integracoes/computadores/${pc.id}`, em(gestor))).s === 403);
  check('dono desconecta', (await req('DELETE', `/integracoes/computadores/${pc.id}`, em(owner))).s === 200);
  await p.sincronizar();
  check('o programa apaga a copia na hora', p.situacao().ligacao === 'cancelado' && p.situacao().alunos === 0 && p.situacao().validade === 'sem_copia', p.situacao());
  await p.parar();
  p = abrir(pc.chave, pasta); check('e nao volta ao reabrir', p.situacao().alunos === 0); await p.parar();
  check('nao entra mais na lista', !(await req('GET', '/integracoes/computadores', em(owner))).t.includes(`Recepcao ${RUN}`));

  for (const x of pastas) fs.rmSync(x, { recursive: true, force: true });
});

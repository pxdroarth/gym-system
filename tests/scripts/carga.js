// Teste de carga (ADR-008): 50 pessoas usando a mesma rede, com pausa de 1 a 3
// segundos entre um clique e outro, como no balcao. Metas: 95% das leituras em
// ate 300 ms, 95% das gravacoes em ate 800 ms e menos de 0,1% de erro.
// Base DESCARTAVEL: grava entradas e contatos. Use a base do ano ficticio.
//   node tests/scripts/carga.js --base-url=http://localhost:3001 [--usuarios=50] [--segundos=60] [--senha=dev12345]
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASE = args['base-url'] || 'http://localhost:3001';
const USUARIOS = Number(args.usuarios || 50);
const SEGUNDOS = Number(args.segundos || 60);
const SENHA = args.senha || process.env.SEED_DEV_PASSWORD || 'dev12345';
const METAS = { leitura: 300, gravacao: 800, erro: 0.001 };

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const sorteio = (lista) => lista[Math.floor(Math.random() * lista.length)];
const medidas = [];

async function pedir(sessao, metodo, rota, corpo, nome = rota) {
  const inicio = performance.now();
  let status = 0;
  let json = null;
  try {
    const r = await fetch(BASE + rota, {
      method: metodo, signal: AbortSignal.timeout(20000),
      headers: { ...(sessao ? { Authorization: `Bearer ${sessao.token}`, 'X-Unit-Id': String(sessao.unidade) } : {}), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    status = r.status;
    json = await r.json().catch(() => null);
  } catch { status = 0; }
  if (sessao) medidas.push({ tipo: metodo === 'GET' ? 'leitura' : 'gravacao', nome: `${metodo} ${nome}`, ms: performance.now() - inicio, ok: status >= 200 && status < 400 });
  return { status, json };
}

const p = (valores, q) => { const o = [...valores].sort((a, b) => a - b); return o.length ? o[Math.min(o.length - 1, Math.ceil(q * o.length) - 1)] : 0; };

async function pessoa(sessao, ate) {
  await espera(Math.random() * 2000);
  while (Date.now() < ate) {
    const aluno = sorteio(sessao.alunos);
    const acao = Math.random();
    if (acao < 0.15) await pedir(sessao, 'POST', '/acessos', { aluno_id: aluno.id });
    else if (acao < 0.2) await pedir(sessao, 'POST', '/pendencias/contatos', { aluno_id: aluno.id, canal: 'presencial', observacao: 'Teste de carga' });
    else {
      const [rota, nome] = sorteio([
        ['/painel'], [`/alunos?pagina=${1 + Math.floor(Math.random() * 5)}&limite=20`, '/alunos (pagina)'], [`/alunos?termo=${encodeURIComponent(aluno.nome.slice(0, 4))}&pagina=1&limite=8`, '/alunos (busca)'],
        [`/alunos/${aluno.id}`, '/alunos/:id'], [`/mensalidades?aluno_id=${aluno.id}&page=1&limit=10`, '/mensalidades'], ['/acessos?pagina=1&limite=20', '/acessos'],
        ['/produtos?pagina=1&limite=20', '/produtos'], ['/planos'], ['/caixa/atual'], ['/pendencias?pagina=1&limite=10', '/pendencias'], ['/integracoes/monitor'],
      ]);
      await pedir(sessao, 'GET', rota, null, nome || rota);
    }
    await espera(1000 + Math.random() * 2000);
  }
}

(async () => {
  const sessoes = [];
  for (const login of ['owner', 'admin.academia', 'gestor', 'recepcao']) {
    const r = await pedir(null, 'POST', '/auth/login', { login, senha: SENHA });
    if (r.status !== 200) throw new Error(`Login ${login}: HTTP ${r.status}`);
    const { token, usuario } = r.json.data;
    const s = { token, unidade: usuario.currentUnit.id };
    s.alunos = (await pedir(s, 'GET', '/alunos?pagina=1&limite=100')).json.data || (await pedir(s, 'GET', '/alunos?pagina=1&limite=100')).json.alunos;
    if (!s.alunos?.length) throw new Error(`Sem alunos para ${login}`);
    sessoes.push(s);
  }
  medidas.length = 0;
  console.log(`${USUARIOS} pessoas por ${SEGUNDOS} s em ${BASE}...`);
  const ate = Date.now() + SEGUNDOS * 1000;
  await Promise.all(Array.from({ length: USUARIOS }, (_, i) => pessoa(sessoes[i % sessoes.length], ate)));

  const nomes = [...new Set(medidas.map((m) => m.nome))].sort();
  console.table(nomes.map((nome) => { const l = medidas.filter((m) => m.nome === nome); const t = l.map((m) => m.ms); return { pedido: nome, vezes: l.length, 'metade (ms)': Math.round(p(t, 0.5)), '95% (ms)': Math.round(p(t, 0.95)), 'pior (ms)': Math.round(Math.max(...t)), erros: l.filter((m) => !m.ok).length }; }));
  const p95 = (tipo) => Math.round(p(medidas.filter((m) => m.tipo === tipo).map((m) => m.ms), 0.95));
  const erro = medidas.filter((m) => !m.ok).length / medidas.length;
  const ok = p95('leitura') <= METAS.leitura && p95('gravacao') <= METAS.gravacao && erro < METAS.erro;
  console.log(`${medidas.length} pedidos (${(medidas.length / SEGUNDOS).toFixed(0)}/s) · leituras 95% em ${p95('leitura')} ms (meta ${METAS.leitura}) · gravacoes 95% em ${p95('gravacao')} ms (meta ${METAS.gravacao}) · erros ${(erro * 100).toFixed(2)}%`);
  console.log(ok ? 'DENTRO DAS METAS' : 'FORA DAS METAS');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(1); });

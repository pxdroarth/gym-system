// Smoke L04 · Estorno de baixa em mes fechado vira ajuste no mes atual
// (sublote G; decisao 5 de 16/11/2026 e decisoes de 28/11/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev` e a API rodando sobre ela.
// O smoke cria contas "L04G ..." na Matriz com data em meses passados sem
// movimento (marco a maio de 2021), da baixa, solicita e aprova estornos,
// fecha esses meses e executa os estornos. Fecha e reabre o mes corrente para
// testar a trava do ajuste. Ao final, reabre todos os meses que fechou. Le o
// SQLite somente para conferir os efeitos.
//
// Uso:
//   node tests/scripts/smoke-l04-estorno-baixa-ajuste.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
// Variaveis: SEED_DEV_PASSWORD (dev12345).

const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const BASE = (args['base-url'] || process.env.SMOKE_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const DB_PATH = path.resolve(args.db || 'backend/academia.sqlite');
const PW = process.env.SEED_DEV_PASSWORD || 'dev12345';
const RUN = Date.now().toString(36);
const NOME = 'smoke-l04-estorno-baixa-ajuste';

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

async function foto(contaId) {
  const [c, e, n, a] = await Promise.all([
    q1('SELECT status, data_baixa, baixa_meio, baixa_estorno_id FROM conta_financeira WHERE id = ?', [contaId]),
    q1("SELECT GROUP_CONCAT(id || ':' || status) AS e FROM conta_baixa_estorno WHERE conta_id = ?", [contaId]),
    q1('SELECT COUNT(*) AS n FROM conta_financeira'),
    q1("SELECT COUNT(*) AS n FROM audit_log WHERE record_type = 'conta_baixa_estorno'"),
  ]);
  return JSON.stringify({ c, e: e.e, contas: n.n, a: a.n });
}
async function semEfeito(label, contaId, chamada, status, codigo) {
  const antes = await foto(contaId);
  const r = await chamada();
  const depois = await foto(contaId);
  check(`${label} -> ${status}${codigo ? ` ${codigo}` : ''}`, r.s === status && (!codigo || r.code === codigo), `${r.s} ${r.code || ''} ${r.j?.error || ''}`.trim());
  check(`${label}: nada gravado`, antes === depois, antes === depois ? '' : `antes=${antes} depois=${depois}`);
  return r;
}

const reais = (v) => Math.round(Number(v || 0) * 100);

(async () => {
  grupo('setup');
  const owner = await login('owner');
  const admin = await login('admin.academia');
  const financeiro = await login('financeiro');
  const recepcao = await login('recepcao');
  const matriz = Number(owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const filial = Number(owner.user.allowedUnits.find((u) => u.codigo === 'filial').id);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const [anoAtual, mesAtual] = hoje.split('-').map(Number);
  const C = '/contas-financeiras';
  const fechados = [];
  const fechar = async (ano, mes) => {
    const r = await req('POST', `/fechamento-mensal/${ano}/${mes}/fechar`, { s: owner, unit: matriz });
    if (r.s === 200) fechados.push([ano, mes]);
    return r;
  };
  const reabrir = (ano, mes) => req('POST', `/fechamento-mensal/${ano}/${mes}/reabrir`, { s: owner, unit: matriz, body: { motivo: 'L04G: fim do smoke' } });
  let seq = 0;
  async function contaPaga(data, { tipo = 'despesa', valor = 150, meio = 'pix' } = {}) {
    seq += 1;
    const r = await req('POST', C, { s: financeiro, unit: matriz, body: { descricao: `L04G conta ${seq} ${RUN}`, tipo, valor, data_lancamento: data, status: 'pago', ...(meio ? { meio_baixa: meio } : {}) } });
    if (r.s !== 201) throw new Error(`conta: ${r.s} ${r.code} ${r.t}`);
    return r.j.id;
  }
  async function pedidoAprovado(contaId) {
    const s1 = await req('POST', `${C}/${contaId}/estornos-baixa`, { s: financeiro, unit: matriz, body: { motivo: 'Baixa lancada em duplicidade' } });
    const a = await req('POST', `${C}/estornos-baixa/${s1.j.id}/aprovar`, { s: admin, unit: matriz });
    if (s1.s !== 201 || a.s !== 200) throw new Error(`pedido: ${s1.s} ${a.s} ${a.code}`);
    return s1.j.id;
  }
  const executar = (s, eid, body, unit = matriz) => req('POST', `${C}/estornos-baixa/${eid}/executar`, { s, unit, body });
  const contaDb = (id) => q1('SELECT * FROM conta_financeira WHERE id = ?', [id]);
  const kpis = async () => (await req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: owner, unit: matriz })).j;
  const conferencia = async () => (await req('GET', `/fechamento-mensal/${anoAtual}/${mesAtual}`, { s: owner, unit: matriz })).j?.analise?.conferencia;
  const meioConf = (conf, meio) => conf.meios.find((m) => m.meio === meio);
  const rede = async () => { const r = await req('GET', '/tenant-dashboard/resumo', { s: owner, unit: matriz }); return r.j?.data || r.j; };

  try {
    // Contas pagas em marco e abril de 2021; pedidos aprovados antes de fechar.
    const cDesp = await contaPaga('2021-03-10', { tipo: 'despesa', valor: 150, meio: 'pix' });
    const cRec = await contaPaga('2021-03-15', { tipo: 'receita', valor: 80, meio: 'boleto' });
    const cSem = await contaPaga('2021-04-05', { tipo: 'despesa', valor: 40, meio: null });
    const cTrava = await contaPaga('2021-04-20', { tipo: 'despesa', valor: 25, meio: 'dinheiro' });
    const eDesp = await pedidoAprovado(cDesp);
    const eRec = await pedidoAprovado(cRec);
    const eSem = await pedidoAprovado(cSem);
    const eTrava = await pedidoAprovado(cTrava);
    let r = await fechar(2021, 3);
    check('setup: 03/2021 fechado na Matriz', r.s === 200, `${r.s} ${r.code || ''}`);
    r = await fechar(2021, 4);
    check('setup: 04/2021 fechado na Matriz', r.s === 200, `${r.s} ${r.code || ''}`);
    const kpiAntes = await kpis();
    const confAntes = await conferencia();
    const redeAntes = await rede();

    // ===================================================================
    grupo('Previsao do modo na fila');
    r = await req('GET', `${C}/estornos-baixa?conta_id=${cDesp}`, { s: financeiro, unit: matriz });
    const previsto = r.j?.find((e) => e.id === eDesp);
    check('pedido aprovado com mes fechado: modo previsto ajuste', previsto?.modo_previsto === 'ajuste' && previsto.periodos_fechados.includes('2021-03'), previsto);

    // ===================================================================
    grupo('Recusas sem gravar');
    await semEfeito('recepcao executa', cDesp, () => executar(recepcao, eDesp, { valor_continua_devido: false }), 403);
    await semEfeito('pedido da Matriz pela Filial', cDesp, () => executar(owner, eDesp, { valor_continua_devido: false }, filial), 404);
    await semEfeito('sem dizer se o valor continua devido', cDesp, () => executar(financeiro, eDesp, {}), 400, 'VALOR_DEVIDO_OBRIGATORIO');
    await semEfeito('meio invalido no ajuste', cDesp, () => executar(financeiro, eDesp, { valor_continua_devido: false, meio_ajuste: 'cheque', motivo_meio: 'teste' }), 400, 'BAIXA_MEIO_INVALIDO');
    await semEfeito('outro meio sem motivo', cDesp, () => executar(financeiro, eDesp, { valor_continua_devido: false, meio_ajuste: 'dinheiro' }), 400, 'MOTIVO_MEIO_OBRIGATORIO');
    r = await fechar(anoAtual, mesAtual);
    check(`setup: mes atual ${mesAtual}/${anoAtual} fechado`, r.s === 200, `${r.s} ${r.code || ''}`);
    await semEfeito('mes atual tambem fechado', cTrava, () => executar(financeiro, eTrava, { valor_continua_devido: false }), 423, 'PERIODO_FECHADO');
    r = await reabrir(anoAtual, mesAtual);
    check('setup: mes atual reaberto', r.s === 200, `${r.s} ${r.code || ''}`);
    fechados.splice(fechados.findIndex(([a, m]) => a === anoAtual && m === mesAtual), 1);

    // ===================================================================
    grupo('Despesa estornada: ajuste sem valor devido');
    const antesDesp = await contaDb(cDesp);
    r = await executar(financeiro, eDesp, { valor_continua_devido: false });
    check('executa -> 200 modo ajuste', r.s === 200 && r.j.modo === 'ajuste' && r.j.ajuste && !r.j.nova_conta, `${r.s} ${r.code || ''} ${r.j?.modo}`);
    const orig = await contaDb(cDesp);
    check('baixa original intacta (status, data, meio, valor)', orig.status === 'pago' && orig.data_baixa === antesDesp.data_baixa
      && orig.baixa_meio === 'pix' && Number(orig.valor) === 150 && orig.data_lancamento === '2021-03-10', orig);
    check('original marcada como estornada', orig.baixa_estorno_id === eDesp && Boolean(orig.baixa_estornada_em), orig);
    const aj = await contaDb(r.j.ajuste.id);
    check('ajuste: receita de 150 hoje, pago, no meio da baixa', aj.tipo === 'receita' && Number(aj.valor) === 150 && aj.data_lancamento === hoje
      && aj.status === 'pago' && aj.data_baixa === hoje && aj.baixa_meio === 'pix', aj);
    check('ajuste vinculado ao pedido', aj.origem === 'ajuste_estorno_baixa' && aj.origem_id === eDesp && /#\d+/.test(aj.observacao || ''), aj);
    const ped = await q1('SELECT * FROM conta_baixa_estorno WHERE id = ?', [eDesp]);
    check('pedido executado com modo, ajuste e meio', ped.status === 'executada' && ped.modo === 'ajuste' && ped.ajuste_conta_id === aj.id
      && ped.nova_conta_id === null && ped.ajuste_meio === 'pix' && ped.valor_continua_devido === 0 && ped.data_operacao === hoje, ped);
    const aud = await q1("SELECT metadata_json AS m FROM audit_log WHERE record_type = 'conta_baixa_estorno' AND record_id = ? AND action = 'executar_estorno_baixa_conta'", [String(eDesp)]);
    const meta = JSON.parse(aud?.m || '{}');
    check('auditoria com modo, periodos fechados e ajuste', meta.modo === 'ajuste' && meta.periodos_fechados?.includes('2021-03') && meta.ajuste?.conta_id === aj.id, meta.modo);
    r = await req('GET', `${C}?descricao=L04G conta 1 ${RUN}&perPage=50`, { s: financeiro, unit: matriz });
    const linha = r.j?.data?.find((x) => x.id === cDesp);
    check('lista de contas: original com data do estorno e sem o ajuste', linha?.baixa_estornada_data === hoje && linha?.baixa_ajuste_conta_id === aj.id
      && !r.j.data.some((x) => x.id === aj.id), linha);

    // ===================================================================
    grupo('Nada mais muda na conta estornada');
    await semEfeito('nova solicitacao na original', cDesp, () => req('POST', `${C}/${cDesp}/estornos-baixa`, { s: financeiro, unit: matriz, body: { motivo: 'de novo' } }), 409, 'CONTA_BAIXA_JA_ESTORNADA');
    await semEfeito('corrigir meio da original', cDesp, () => req('POST', '/correcoes-meio', { s: financeiro, unit: matriz, body: { tipo: 'baixa_conta', registro_id: cDesp, meio: 'dinheiro', motivo: 'teste' } }), 409, 'CONTA_BAIXA_JA_ESTORNADA');
    await semEfeito('corrigir meio do ajuste', cDesp, () => req('POST', '/correcoes-meio', { s: financeiro, unit: matriz, body: { tipo: 'baixa_conta', registro_id: aj.id, meio: 'dinheiro', motivo: 'teste' } }), 409, 'CONTA_FINANCEIRA_DERIVADA_PROTEGIDA');
    await semEfeito('repetir a execucao', cDesp, () => executar(financeiro, eDesp, { valor_continua_devido: false }), 409, 'ESTORNO_JA_EXECUTADO');

    // ===================================================================
    grupo('Receita estornada: valor devido e outro meio');
    r = await executar(admin, eRec, { valor_continua_devido: true, meio_ajuste: 'pix', motivo_meio: 'Boleto devolvido ao cliente por Pix' });
    check('executa -> 200 com nova conta', r.s === 200 && r.j.modo === 'ajuste' && r.j.nova_conta, `${r.s} ${r.code || ''}`);
    const ajRec = await contaDb(r.j.ajuste.id);
    check('ajuste: despesa de 80 hoje em Pix', ajRec.tipo === 'despesa' && Number(ajRec.valor) === 80 && ajRec.baixa_meio === 'pix' && ajRec.data_lancamento === hoje, ajRec);
    const nova = await contaDb(r.j.nova_conta.id);
    check('nova conta pendente a receber no mes atual', nova.tipo === 'receita' && nova.status === 'pendente' && Number(nova.valor) === 80
      && nova.data_lancamento === hoje && nova.origem === 'conta_financeira' && nova.data_baixa === null, nova);
    check('nova conta cita a original e o pedido', (nova.observacao || '').includes(`#${cRec}`) && (nova.observacao || '').includes(`#${eRec}`), nova.observacao);
    const pedRec = await q1('SELECT * FROM conta_baixa_estorno WHERE id = ?', [eRec]);
    check('pedido guarda meio trocado, motivo e nova conta', pedRec.ajuste_meio === 'pix' && pedRec.ajuste_meio_motivo === 'Boleto devolvido ao cliente por Pix'
      && pedRec.nova_conta_id === nova.id && pedRec.valor_continua_devido === 1, pedRec);
    check('original a receber segue paga com boleto', (await contaDb(cRec)).baixa_meio === 'boleto' && (await contaDb(cRec)).status === 'pago');

    // ===================================================================
    grupo('Baixa sem meio');
    r = await executar(financeiro, eSem, { valor_continua_devido: false });
    const ajSem = r.j?.ajuste ? await contaDb(r.j.ajuste.id) : null;
    check('ajuste sem meio quando a baixa nao tinha meio', r.s === 200 && ajSem?.baixa_meio === null && ajSem?.tipo === 'receita', `${r.s} ${r.code || ''}`);

    // ===================================================================
    grupo('Estornos e ajustes nos numeros do mes atual');
    const kpiDepois = await kpis();
    check('KPIs: entradas de ajuste +190 (150 + 40)', reais(kpiDepois.estornos_ajustes.entradas) - reais(kpiAntes.estornos_ajustes.entradas) === 19000, kpiDepois.estornos_ajustes);
    check('KPIs: saidas de ajuste +80', reais(kpiDepois.estornos_ajustes.saidas) - reais(kpiAntes.estornos_ajustes.saidas) === 8000, kpiDepois.estornos_ajustes);
    check('KPIs: receitas avulsas e despesas pagas sem o ajuste', reais(kpiDepois.receitas_avulsas) === reais(kpiAntes.receitas_avulsas)
      && reais(kpiDepois.despesas_pagas) === reais(kpiAntes.despesas_pagas), { antes: kpiAntes.receitas_avulsas, depois: kpiDepois.receitas_avulsas });
    check('KPIs: saldo do periodo +110', reais(kpiDepois.lucro_real) - reais(kpiAntes.lucro_real) === 11000, { antes: kpiAntes.lucro_real, depois: kpiDepois.lucro_real });
    const confDepois = await conferencia();
    const pixA = meioConf(confAntes, 'pix'); const pixD = meioConf(confDepois, 'pix');
    check('conferencia: Pix com +150 de entrada e +80 de saida de ajuste', reais(pixD.ajustes_entrada) - reais(pixA.ajustes_entrada) === 15000
      && reais(pixD.ajustes_saida) - reais(pixA.ajustes_saida) === 8000, { antes: pixA, depois: pixD });
    check('conferencia: ajuste sem meio aparece a parte', confDepois.sem_meio_registrado.ajustes.quantidade - confAntes.sem_meio_registrado.ajustes.quantidade === 1, confDepois.sem_meio_registrado.ajustes);
    check('conferencia: linha Estornos e ajustes', reais(confDepois.estornos_ajustes.liquido) - reais(confAntes.estornos_ajustes.liquido) === 11000, confDepois.estornos_ajustes);
    const redeDepois = await rede();
    check('painel da Rede: estornos e ajustes +110 e receitas sem o ajuste', reais(redeDepois.totais.estornos_ajustes) - reais(redeAntes.totais.estornos_ajustes) === 11000
      && reais(redeDepois.totais.receitas) === reais(redeAntes.totais.receitas), redeDepois.totais);
    check('painel da Rede: saldo inclui o ajuste', reais(redeDepois.totais.saldo) - reais(redeAntes.totais.saldo) === 11000);

    // ===================================================================
    grupo('Mes fechado preservado');
    r = await req('GET', '/fechamento-mensal/2021/3', { s: owner, unit: matriz });
    check('03/2021 continua fechado', ['fechado', 'fechado_com_inconsistencias'].includes(r.j?.fechamento?.status), r.j?.fechamento?.status);
    const somaMarco = await q1("SELECT COUNT(*) AS n, SUM(valor) AS v FROM conta_financeira WHERE tenant_id = (SELECT tenant_id FROM unit WHERE id = ?) AND unit_id = ? AND DATE(data_lancamento) BETWEEN '2021-03-01' AND '2021-03-31' AND deleted_at IS NULL", [matriz, matriz]);
    check('lancamentos de 03/2021 nao mudaram (as duas contas do smoke)', somaMarco.n === 2 && reais(somaMarco.v) === 23000, somaMarco);

    // ===================================================================
    grupo('Mes aberto segue voltando a pendente');
    const cAberta = await contaPaga(hoje, { valor: 30 });
    const eAberta = await pedidoAprovado(cAberta);
    r = await req('GET', `${C}/estornos-baixa?conta_id=${cAberta}`, { s: financeiro, unit: matriz });
    check('modo previsto volta a pendente', r.j?.[0]?.modo_previsto === 'volta_pendente', r.j?.[0]?.modo_previsto);
    r = await executar(financeiro, eAberta);
    const cA = await contaDb(cAberta);
    check('executa sem corpo -> conta volta a pendente, sem ajuste', r.s === 200 && r.j.modo === 'volta_pendente' && !r.j.ajuste && cA.status === 'pendente' && cA.baixa_estorno_id === null, `${r.s} ${r.code || ''}`);
  } finally {
    grupo('limpeza');
    for (const [ano, mes] of fechados.reverse()) {
      const r = await reabrir(ano, mes);
      check(`reabre ${mes}/${ano}`, r.s === 200, `${r.s} ${r.code || ''}`);
    }
  }

  let ok = 0; let falhas = 0;
  console.log('\nResumo por grupo:');
  for (const [nome, x] of Object.entries(resultados)) {
    ok += x.ok; falhas += x.falhas;
    console.log(`  ${nome}: ${x.ok}/${x.ok + x.falhas}`);
  }
  db.close();
  console.log(`[${NOME}] ${ok}/${ok + falhas} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error(`[${NOME}] erro`, e);
  process.exit(1);
});

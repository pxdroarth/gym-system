// Smoke FIN-10 · Multa e juros por atraso (08/12/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev`. Sobe a API dentro deste
// processo, com o relogio do Node simulado em marco de 2027 (fora das datas do
// seed e dos outros smokes com relogio), e opera pelas rotas reais na Matriz:
//
// - configuracao por unidade: so o dono altera, limites de 2% (multa) e 1% ao
//   mes (juros), multa e juros ligam separadamente;
// - cobranca vencida em 10/03 paga em duas partes: a primeira em 20/03 com
//   multa sobre o valor pago e juros pro-rata de 10 dias; a segunda em 25/03
//   com a dispensa da recepcao (motivo obrigatorio);
// - a tela confere o encargo antes de receber (409 se mudou);
// - o encargo vira receita separada ("Multas e juros"), entra no caixa do turno,
//   na conferencia por meio do mes e nos indicadores;
// - o estorno do primeiro pagamento devolve tambem o encargo.
//
// Uso (na raiz do repo, API parada):
//   node tests/scripts/smoke-fin-10-encargos-datas.js [--porta=3392]
// Variaveis: SEED_DEV_PASSWORD (dev12345).

'use strict';

const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PORTA = Number(args.porta || 3392);
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const NOME = 'smoke-fin-10-encargos-datas';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; o relogio simulado anda meses.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = 'silent';

const DataReal = Date;
let agoraMs = DataReal.parse('2027-03-10T08:00:00-03:00');
class DataSimulada extends DataReal {
  constructor(...a) { if (a.length) super(...a); else super(agoraMs); }
  static now() { return agoraMs; }
}
global.Date = DataSimulada;
const relogio = (dia, hora) => { agoraMs = DataReal.parse(`${dia}T${hora}:00-03:00`); };

const resultados = {};
let atual = 'setup';
function grupo(nome) { atual = nome; resultados[nome] = resultados[nome] || { ok: 0, falhas: 0 }; console.log(`\n== ${nome}`); }
function check(label, cond, extra = '') {
  resultados[atual] = resultados[atual] || { ok: 0, falhas: 0 };
  if (cond) resultados[atual].ok += 1; else resultados[atual].falhas += 1;
  console.log(`${cond ? '[OK]     ' : '[FALHOU] '}${label}${extra !== '' ? ` - ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
}

const BASE = `http://127.0.0.1:${PORTA}`;
const sessoes = {};
async function req(metodo, rota, { s, unit, body, idem } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${sessoes[s].token}`;
  if (unit) headers['X-Unit-Id'] = String(unit);
  if (idem) headers['Idempotency-Key'] = typeof idem === 'string' ? idem : randomUUID();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + rota, { method: metodo, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { s: r.status, j, d: j?.data || j, code: j?.code || null, t };
}
async function exigir(resposta, esperado, contexto) {
  const r = await resposta;
  const ok = Array.isArray(esperado) ? esperado.includes(r.s) : r.s === esperado;
  if (!ok) throw new Error(`${contexto}: esperado ${esperado}, veio ${r.s} ${r.code || ''} ${String(r.j?.error || r.j?.message || r.t).slice(0, 200)}`);
  return r;
}
async function login(nome) {
  const r = await exigir(req('POST', '/auth/login', { body: { login: nome, senha: SENHA } }), 200, `login ${nome}`);
  sessoes[nome] = { token: r.j.data.token, user: r.j.data.usuario };
}
async function esperarApi() {
  for (let i = 0; i < 100; i += 1) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return; } catch { /* subindo */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error('API nao subiu');
}
const cent = (v) => Math.round(Number(v || 0) * 100);
const reais = (c) => Math.round(c) / 100;
const contagem = (valores) => ({ dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0, ...valores });
const linhaMeio = (conf, meio) => (conf?.meios || []).find((m) => m.meio === meio) || {};

(async () => {
  require(path.join(__dirname, '..', '..', 'backend', 'server'));
  await esperarApi();
  const { runGet, runQuery } = require(path.join(__dirname, '..', '..', 'backend', 'dbHelper'));
  const { runConsistencyDiagnostics } = require(path.join(__dirname, '..', '..', 'backend', 'services', 'ConsistencyDiagnosticService'));
  const achados = async () => Object.fromEntries((await runConsistencyDiagnostics({ db: { all: runQuery } })).payload.checks.map((c) => [c.id, c.total]));
  const achadosAntes = await achados();

  grupo('Configuracao por unidade');
  for (const l of ['owner', 'admin.academia', 'financeiro', 'recepcao', 'gestor']) await login(l);
  const matriz = Number(sessoes.owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const planos = (await exigir(req('GET', '/planos', { s: 'owner', unit: matriz }), 200, 'planos')).d;
  const basico = planos.find((p) => p.nome === 'Plano Basico');
  await exigir(req('PATCH', '/caixa/politica', { s: 'owner', unit: matriz, body: { caixa_obrigatorio: true } }), 200, 'politica de caixa');

  const inicial = await req('GET', '/units/encargos', { s: 'recepcao', unit: matriz });
  check('recepcao le a configuracao; vem desligada com padrao 2% e 1%', inicial.s === 200 && !inicial.j.multa_ativa && !inicial.j.juros_ativo
    && inicial.j.multa_percentual === 2 && inicial.j.juros_mensal_percentual === 1, inicial.j);
  const negado = await req('PATCH', '/units/encargos', { s: 'admin.academia', unit: matriz, body: { multa_ativa: true } });
  check('so o dono altera (admin recebe 403)', negado.s === 403, { status: negado.s });
  const acima = await req('PATCH', '/units/encargos', { s: 'owner', unit: matriz, body: { multa_ativa: true, multa_percentual: 3 } });
  check('multa acima de 2% e recusada', acima.s === 400 && acima.code === 'ENCARGO_PERCENTUAL_INVALIDO', { status: acima.s, code: acima.code });
  const jurosAcima = await req('PATCH', '/units/encargos', { s: 'owner', unit: matriz, body: { juros_ativo: true, juros_mensal_percentual: 1.5 } });
  check('juros acima de 1% ao mes sao recusados', jurosAcima.s === 400, { status: jurosAcima.s });
  const ligado = await exigir(req('PATCH', '/units/encargos', {
    s: 'owner', unit: matriz, body: { multa_ativa: true, multa_percentual: 2, juros_ativo: true, juros_mensal_percentual: 1 },
  }), 200, 'ligar encargos');
  check('dono liga multa 2% e juros 1% ao mes', ligado.j.multa_ativa && ligado.j.juros_ativo, ligado.j);

  // ------------------------------------------------ cobranca vencida em 10/03
  relogio('2027-03-10', '09:00');
  const aluno = (await exigir(req('POST', '/alunos', {
    s: 'recepcao', unit: matriz,
    body: { nome: `Aluno FIN10 ${randomUUID().slice(0, 6)}`, data_nascimento: '1992-04-10', plano_id: basico.id, dia_vencimento: 10, status: 'ativo', email: `fin10.${Date.now()}@smoke.local` },
  }), 201, 'cadastrar aluno')).d;
  const previa = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id } }), 200, 'previa');
  const cob = (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', unit: matriz, body: { aluno_id: aluno.id, previa: previa.j } }), [200, 201], 'emitir')).d;
  const valorCent = cent(cob.valor_cobrado);
  check('cobranca emitida com vencimento 10/03', String(cob.vencimento).slice(0, 10) === '2027-03-10', cob.vencimento);

  const noPrazo = (await exigir(req('GET', `/pagamentos/encargos?mensalidade_id=${cob.id}`, { s: 'recepcao', unit: matriz }), 200, 'simular no prazo')).j;
  check('no dia do vencimento nao ha encargo', noPrazo.dias_atraso === 0 && noPrazo.encargos === 0, noPrazo);

  // ------------------------------------------------ 1o pagamento: 20/03, metade
  grupo('Pagamento parcial com atraso');
  relogio('2027-03-20', '10:00');
  const caixa = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', unit: matriz, body: { troco_inicial: 100 } }), [200, 201], 'abrir caixa 20/03')).d;
  const metadeCent = Math.round(valorCent / 2);
  const multaEsperada = Math.round(metadeCent * 2 / 100);
  const jurosEsperados = Math.round(metadeCent * 1 / 100 * 10 / 30);
  const sim = (await exigir(req('GET', `/pagamentos/encargos?mensalidade_id=${cob.id}&valor=${reais(metadeCent)}`, { s: 'recepcao', unit: matriz }), 200, 'simular')).j;
  check('simulacao: 10 dias de atraso', sim.dias_atraso === 10, sim.dias_atraso);
  check('multa de 2% sobre o valor pago', cent(sim.multa) === multaEsperada, { sistema: sim.multa, esperado: reais(multaEsperada) });
  check('juros de 1% ao mes pro-rata por 10 dias sobre o valor pago', cent(sim.juros) === jurosEsperados, { sistema: sim.juros, esperado: reais(jurosEsperados) });
  const encargosCent = multaEsperada + jurosEsperados;

  const errado = await req('POST', '/pagamentos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { mensalidade_id: cob.id, valor_pago: reais(metadeCent), forma_pagamento: 'dinheiro', encargos_previstos: reais(encargosCent + 1) },
  });
  check('encargo diferente do mostrado na tela e recusado (409 ENCARGOS_ALTERADOS)', errado.s === 409 && errado.code === 'ENCARGOS_ALTERADOS', { status: errado.s, code: errado.code });

  const pg1 = (await exigir(req('POST', '/pagamentos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { mensalidade_id: cob.id, valor_pago: reais(metadeCent), forma_pagamento: 'dinheiro', encargos_previstos: sim.encargos },
  }), 201, 'pagamento 1')).j;
  check('pagamento registra multa, juros e total recebido', cent(pg1.multa) === multaEsperada && cent(pg1.juros) === jurosEsperados
    && cent(pg1.total_recebido) === metadeCent + encargosCent, pg1);
  check('o encargo nao abate a mensalidade (saldo = valor - metade)', cent(pg1.saldo_em_aberto) === valorCent - metadeCent, pg1.saldo_em_aberto);
  const lanc = await runGet(
    `SELECT cf.valor, cf.data_lancamento, pc.nome AS categoria FROM conta_financeira cf LEFT JOIN plano_contas pc ON pc.id = cf.plano_contas_id
     WHERE cf.origem = 'encargo_atraso' AND cf.origem_id = ? AND cf.deleted_at IS NULL`, [pg1.id]);
  check('encargo vira receita separada na categoria "Multas e juros"', lanc && cent(lanc.valor) === encargosCent && lanc.categoria === 'Multas e juros'
    && String(lanc.data_lancamento).slice(0, 10) === '2027-03-20', lanc);

  // ------------------------------------------------ 2o pagamento: 25/03, dispensa
  grupo('Dispensa pela recepcao');
  relogio('2027-03-25', '10:00');
  const restoCent = valorCent - metadeCent;
  const semMotivo = await req('POST', '/pagamentos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { mensalidade_id: cob.id, valor_pago: reais(restoCent), forma_pagamento: 'dinheiro', dispensar_encargos: true, encargos_previstos: 0 },
  });
  check('dispensa sem motivo e recusada (422)', semMotivo.s === 422 && semMotivo.code === 'MOTIVO_DISPENSA_OBRIGATORIO', { status: semMotivo.s, code: semMotivo.code });
  const pg2 = (await exigir(req('POST', '/pagamentos', {
    s: 'recepcao', unit: matriz, idem: true,
    body: { mensalidade_id: cob.id, valor_pago: reais(restoCent), forma_pagamento: 'dinheiro', dispensar_encargos: true, motivo_dispensa: 'Atraso combinado com o gestor', encargos_previstos: 0 },
  }), 201, 'pagamento 2')).j;
  check('pagamento com dispensa: sem multa e juros, mensalidade quitada', pg2.encargos === 0 && pg2.encargo_dispensado === true && pg2.status_mensalidade === 'pago', pg2);
  const pg2Banco = await runGet('SELECT encargo_dispensado, encargo_dispensa_motivo, encargo_calculado_centavos, dias_atraso FROM pagamento WHERE id = ?', [pg2.id]);
  check('dispensa fica registrada com motivo e o valor que seria cobrado', pg2Banco.encargo_dispensado === 1 && pg2Banco.encargo_dispensa_motivo === 'Atraso combinado com o gestor'
    && pg2Banco.encargo_calculado_centavos > 0 && pg2Banco.dias_atraso === 15, pg2Banco);

  // ------------------------------------------------ caixa, conferencia, indicadores
  grupo('Caixa, conferencia e indicadores');
  relogio('2027-03-25', '20:00');
  const fechado = (await exigir(req('POST', `/caixa/${caixa.id}/encerrar`, {
    s: 'recepcao', unit: matriz, body: { contagem: contagem({ dinheiro: reais(10000 + metadeCent + encargosCent + restoCent) }) },
  }), 200, 'encerrar caixa')).d;
  check('caixa do turno espera mensalidade + multa + juros (sem diferenca)', !fechado.tem_diferenca, fechado.resultado || fechado);
  const conf = (await exigir(req('GET', '/fechamento-mensal/2027/3', { s: 'owner', unit: matriz }), 200, 'conferencia marco')).d.analise.conferencia;
  const dinheiro = linhaMeio(conf, 'dinheiro');
  check('conferencia de marco: encargos em dinheiro separados da mensalidade', cent(dinheiro.encargos_entrada) === encargosCent
    && cent(dinheiro.mensalidades_entrada) === valorCent, { encargos: dinheiro.encargos_entrada, mensalidades: dinheiro.mensalidades_entrada });
  const kpi = (await exigir(req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: 'owner', unit: matriz }), 200, 'kpi')).j;
  check('indicadores de marco mostram multa e juros recebidos', cent(kpi.encargos_recebidos) === encargosCent, kpi.encargos_recebidos);

  // ------------------------------------------------ estorno devolve o encargo
  grupo('Estorno devolve multa e juros');
  relogio('2027-03-26', '10:00');
  const pedido = (await exigir(req('POST', `/pagamentos/${pg1.id}/estornos`, { s: 'gestor', unit: matriz, body: { motivo: 'Pagamento lancado no aluno errado' } }), [200, 201], 'solicitar estorno')).d;
  const pedidoId = pedido.estorno?.id || pedido.id;
  check('pedido de estorno registra o valor integral recebido', cent(pedido.estorno?.valor_estornado ?? pedido.valor_estornado) === metadeCent + encargosCent,
    pedido.estorno?.valor_estornado ?? pedido.valor_estornado);
  await exigir(req('POST', `/pagamentos/estornos/${pedidoId}/aprovar`, { s: 'admin.academia', unit: matriz }), 200, 'aprovar estorno');
  const soMensalidade = await req('POST', `/pagamentos/estornos/${pedidoId}/executar`, {
    s: 'financeiro', unit: matriz, body: { devolucoes: [{ meio: 'dinheiro', valor: reais(metadeCent) }], devolucao_confirmada: true },
  });
  check('devolver so a mensalidade e recusado (o estorno inclui o encargo)', soMensalidade.s === 422 && soMensalidade.code === 'DEVOLUCAO_DIFERENTE_DO_TOTAL', { status: soMensalidade.s, code: soMensalidade.code });
  const kpiAntes = (await exigir(req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: 'owner', unit: matriz }), 200, 'kpi antes')).j;
  const ex = await exigir(req('POST', `/pagamentos/estornos/${pedidoId}/executar`, {
    s: 'financeiro', unit: matriz, body: { devolucoes: [{ meio: 'dinheiro', valor: reais(metadeCent + encargosCent) }], devolucao_confirmada: true },
  }), 200, 'executar estorno');
  check('estorno executado com a devolucao integral', ex.s === 200);
  const inversos = await runGet(
    `SELECT COUNT(*) AS n, COALESCE(SUM(cf.valor), 0) AS total FROM conta_financeira cf
     JOIN reversao_controlada r ON r.id = cf.origem_id
     WHERE cf.origem = 'reversao_controlada' AND cf.tipo = 'despesa' AND r.registro_origem_id = ? AND r.modulo = 'pagamentos'`, [String(pg1.id)]);
  check('duas contrapartidas: mensalidade e encargo', inversos.n === 2 && cent(inversos.total) === metadeCent + encargosCent, inversos);
  const kpiDepois = (await exigir(req('GET', '/dashboard/financeiro/kpis?periodo=mensal', { s: 'owner', unit: matriz }), 200, 'kpi depois')).j;
  check('indicadores: despesas sobem pelo valor devolvido (mensalidade + encargo)',
    cent(kpiDepois.despesas_pagas) - cent(kpiAntes.despesas_pagas) === metadeCent + encargosCent,
    { antes: kpiAntes.despesas_pagas, depois: kpiDepois.despesas_pagas });
  const confDepois = (await exigir(req('GET', '/fechamento-mensal/2027/3', { s: 'owner', unit: matriz }), 200, 'conferencia depois')).d.analise.conferencia;
  check('conferencia: a devolucao sai em dinheiro com o encargo', cent(linhaMeio(confDepois, 'dinheiro').mensalidades_saida) === metadeCent + encargosCent,
    linhaMeio(confDepois, 'dinheiro').mensalidades_saida);
  const achadosDepois = await achados();
  // So as verificacoes de lancamento e valor; aluno sem cobertura e cobranca
  // em aberto depois do estorno sao o efeito esperado.
  const FINANCEIRAS = ['conta_financeira_derivada_duplicada', 'pagamento_valor_status_inconsistente', 'pagamentos_acima_do_valor_cobrado',
    'registros_sem_escopo', 'mensalidade_paga_vigente_sem_conta_financeira', 'conta_financeira_mensalidade_sem_mensalidade_ativa'];
  const novos = FINANCEIRAS.filter((id) => (achadosDepois[id] || 0) > (achadosAntes[id] || 0));
  check('diagnostico de consistencia nao acusa lancamento duplicado nem valor inconsistente', novos.length === 0, novos);

  // ------------------------------------------------ multa e juros separados
  grupo('Multa e juros ligam separadamente');
  await exigir(req('PATCH', '/units/encargos', { s: 'owner', unit: matriz, body: { juros_ativo: false } }), 200, 'desligar juros');
  relogio('2027-03-26', '11:00');
  const cob2 = await runGet("SELECT id FROM mensalidade WHERE aluno_id = ? AND status IN ('em_aberto', 'parcial') ORDER BY id DESC LIMIT 1", [aluno.id]);
  if (cob2) {
    const soMulta = (await exigir(req('GET', `/pagamentos/encargos?mensalidade_id=${cob2.id}`, { s: 'recepcao', unit: matriz }), 200, 'simular so multa')).j;
    check('com os juros desligados, so a multa e calculada', soMulta.juros === 0 && soMulta.multa > 0, soMulta);
  } else {
    check('mensalidade reaberta pelo estorno para simular', false);
  }
  await exigir(req('PATCH', '/units/encargos', { s: 'owner', unit: matriz, body: { multa_ativa: false } }), 200, 'desligar multa');

  console.log('\nResumo por grupo:');
  let total = 0; let falhas = 0;
  for (const [g, r] of Object.entries(resultados)) { console.log(`  ${g}: ${r.ok}/${r.ok + r.falhas}`); total += r.ok + r.falhas; falhas += r.falhas; }
  console.log(`[${NOME}] ${total - falhas}/${total} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(`[${NOME}] ERRO: ${e.stack || e.message}`); process.exit(1); });

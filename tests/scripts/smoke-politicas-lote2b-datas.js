// Smoke · Politicas da unidade, 2o lote, parte B (10/12/2026): cancelamento
// e trancamento.
//
// Base DESCARTAVEL criada com `npm run db:seed:dev`. Sobe a API dentro deste
// processo, com o relogio do Node entre julho e setembro de 2027 (fora das
// datas do seed e dos outros smokes com relogio), e opera pelas rotas reais na
// Matriz: a recepcao pede, o gestor aprova ou recusa; aviso previo cobrando o
// proximo ciclo; multa de fidelidade como cobranca avulsa paga na recepcao, na
// categoria "Multa de cancelamento"; acesso ate o fim do ultimo ciclo cobrado
// e inativo depois; trancamento com minimo por pedido, maximo por ano, exigencia
// de estar em dia, vencimento adiado e entrada barrada no periodo.
//
// Uso (na raiz do repo, API parada):
//   node tests/scripts/smoke-politicas-lote2b-datas.js [--porta=3395]
// Variaveis: SEED_DEV_PASSWORD (dev12345).

'use strict';

const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PORTA = Number(args.porta || 3395);
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const NOME = 'smoke-politicas-lote2b-datas';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; o relogio simulado anda meses.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = 'silent';

const DataReal = Date;
let agoraMs = DataReal.parse('2027-07-05T08:00:00-03:00');
class DataSimulada extends DataReal {
  constructor(...a) { if (a.length) super(...a); else super(agoraMs); }
  static now() { return agoraMs; }
}
global.Date = DataSimulada;
const relogio = (dia, hora = '09:00') => { agoraMs = DataReal.parse(`${dia}T${hora}:00-03:00`); };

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
let matriz = null;
async function req(metodo, rota, { s, body, idem } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${sessoes[s].token}`;
  if (matriz) headers['X-Unit-Id'] = String(matriz);
  if (idem) headers['Idempotency-Key'] = randomUUID();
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
const contagem = (valores) => ({ dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0, ...valores });
const politica = (chave, valor) => exigir(req('PATCH', `/politicas/${chave}`, { s: 'owner', body: { valor } }), 200, `politica ${chave}`);
const acesso = async (alunoId) => (await exigir(req('POST', '/acessos', { s: 'recepcao', body: { aluno_id: alunoId } }), 201, 'acesso')).j.avaliacao;

(async () => {
  require(path.join(__dirname, '..', '..', 'backend', 'server'));
  await esperarApi();
  const { runGet } = require(path.join(__dirname, '..', '..', 'backend', 'dbHelper'));
  for (const l of ['owner', 'gestor', 'recepcao']) await login(l);
  matriz = Number(sessoes.owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  await exigir(req('PATCH', '/caixa/politica', { s: 'owner', body: { caixa_obrigatorio: false } }), 200, 'politica de caixa');
  const basico = (await exigir(req('GET', '/planos', { s: 'owner' }), 200, 'planos')).d.find((p) => p.nome === 'Plano Basico');
  const novoAluno = async (nome, plano, dia) => (await exigir(req('POST', '/alunos', {
    s: 'recepcao', body: { nome: `${nome} ${randomUUID().slice(0, 6)}`, data_nascimento: '1991-01-01', plano_id: plano.id, dia_vencimento: dia, status: 'ativo' },
  }), 201, `cadastrar ${nome}`)).d;
  const emitir = async (alunoId) => {
    const p = (await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: alunoId } }), 200, 'previa')).j;
    return (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', body: { aluno_id: alunoId, previa: p } }), [200, 201], 'emitir')).d;
  };
  const pagar = (m) => exigir(req('POST', '/pagamentos', { s: 'recepcao', idem: true, body: { mensalidade_id: m.id, valor_pago: Number(m.valor_cobrado), forma_pagamento: 'pix' } }), 201, `pagar ${m.id}`);
  const pedir = (body) => req('POST', '/solicitacoes-aluno', { s: 'recepcao', body });
  const alunoDb = (id) => runGet('SELECT * FROM aluno WHERE id = ?', [id]);

  // ------------------------------------------------ cancelamento com aviso e fidelidade
  grupo('Cancelamento: aviso previo e multa de fidelidade');
  const fiel = (await exigir(req('POST', '/planos', {
    s: 'owner', body: { nome: `Plano Fiel ${randomUUID().slice(0, 6)}`, valor_base: 100, duracao_em_dias: 30, quantidade_max_pessoas: 1, compartilhado: false, fidelidade_meses: 12, multa_fidelidade_percentual: 30 },
  }), [200, 201], 'plano fiel')).d;
  relogio('2027-07-05', '09:00');
  const ana = await novoAluno('Ana Fiel', fiel, 5);
  const c1 = await emitir(ana.id);
  await pagar(c1);
  check('primeiro ciclo pago (05/07 a 04/08)', c1.data_inicio === '2027-07-05' && c1.data_fim === '2027-08-04', { ini: c1.data_inicio, fim: c1.data_fim });
  await politica('contrato.aviso_previo_dias', 10);
  relogio('2027-07-28', '10:00');
  const curto = await pedir({ aluno_id: ana.id, tipo: 'cancelamento', motivo: 'x' });
  check('pedido sem motivo e recusado', curto.s === 400 && curto.code === 'MOTIVO_OBRIGATORIO', curto.s);
  const pedido = await exigir(pedir({ aluno_id: ana.id, tipo: 'cancelamento', motivo: 'Mudou de cidade' }), 201, 'pedir cancelamento');
  const pv = pedido.j.previa;
  check('aviso de 10 dias com 8 para o vencimento: cobra o proximo ciclo (05/08 a 04/09)', pv.proximo_ciclo_cobrado?.data_inicio === '2027-08-05'
    && pv.proximo_ciclo_cobrado?.data_fim === '2027-09-04' && pv.acesso_ate === '2027-09-04', pv);
  check('multa: 12 meses de fidelidade, 2 cumpridos, 30% de 10 x R$ 100 = R$ 300', pv.multa?.meses_cumpridos === 2 && pv.multa?.meses_restantes === 10 && pv.multa?.valor === 300, pv.multa);
  const dup = await pedir({ aluno_id: ana.id, tipo: 'trancamento', inicio: '2027-07-30', dias: 7, motivo: 'Outro pedido' });
  check('segundo pedido com um pendente: recusado', dup.s === 409 && dup.code === 'SOLICITACAO_PENDENTE', dup.s);
  const semPermissao = await req('POST', `/solicitacoes-aluno/${pedido.j.solicitacao.id}/aprovar`, { s: 'recepcao', body: {} });
  check('recepcao nao aprova', semPermissao.s === 403, semPermissao.s);
  const fila = (await exigir(req('GET', '/solicitacoes-aluno?status=solicitada', { s: 'gestor' }), 200, 'fila')).d;
  check('o pedido aparece na fila do gestor com o nome do aluno', fila.some((s) => s.id === pedido.j.solicitacao.id && s.aluno_nome === ana.nome), fila.length);
  const aprovado = await exigir(req('POST', `/solicitacoes-aluno/${pedido.j.solicitacao.id}/aprovar`, { s: 'gestor', body: {} }), 200, 'aprovar');
  const criadas = aprovado.j.resultado.cobrancas_criadas;
  check('aprovacao cria a cobranca do ciclo do aviso e a multa', criadas.length === 2 && criadas[0].tipo === 'aviso_previo_cancelamento' && criadas[0].valor === 100
    && criadas[1].tipo === 'multa_cancelamento' && criadas[1].valor === 300 && criadas[1].vencimento === '2027-09-04', criadas);
  check('pedido aprovado com quem decidiu', aprovado.j.solicitacao.status === 'aprovada' && aprovado.j.solicitacao.decidido_por_papel === 'gestor', aprovado.j.solicitacao);
  check('aluno com cancelamento em 04/09, ainda ativo', (await alunoDb(ana.id)).cancelamento_efetivo_em === '2027-09-04' && (await alunoDb(ana.id)).status === 'ativo');
  const aviso = await runGet('SELECT * FROM mensalidade WHERE id = ?', [criadas[0].id]);
  await pagar(aviso);
  relogio('2027-09-03', '10:00');
  let a = await acesso(ana.id);
  check('03/09, multa em aberto e ainda no prazo: entra (a multa nao e ciclo)', a.resultado === 'permitido', a.motivo);
  const multa = await runGet('SELECT * FROM mensalidade WHERE id = ?', [criadas[1].id]);
  await pagar(multa);
  const lanc = await runGet(
    "SELECT pc.nome FROM conta_financeira l JOIN plano_contas pc ON pc.id = l.plano_contas_id WHERE l.descricao LIKE ? ORDER BY l.id DESC LIMIT 1",
    [`%multa de cancelamento ${multa.id}`]
  ).catch(() => null);
  check('pagamento da multa entra na categoria "Multa de cancelamento"', lanc?.nome === 'Multa de cancelamento', lanc);
  relogio('2027-09-04', '20:00');
  a = await acesso(ana.id);
  check('04/09, ultimo dia do ultimo ciclo: entra', a.resultado === 'permitido', a.motivo);
  relogio('2027-09-05', '07:00');
  const depois = await req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: ana.id } });
  check('05/09: nenhum ciclo novo depois do cancelamento', depois.s === 409 && depois.code === 'ALUNO_COM_CANCELAMENTO', `${depois.s} ${depois.code}`);
  a = await acesso(ana.id);
  check('05/09: barrado como contrato cancelado e aluno inativo', a.resultado === 'negado' && a.motivo === 'contrato_cancelado' && (await alunoDb(ana.id)).status === 'inativo', a.motivo);
  await politica('contrato.aviso_previo_dias', 0);

  // ------------------------------------------------ recusa e cancelamento simples
  grupo('Cancelamento: recusa e sem aviso');
  relogio('2027-07-10', '09:00');
  const bia = await novoAluno('Bia Basico', basico, 10);
  const b1 = await emitir(bia.id);
  await pagar(b1);
  relogio('2027-07-20', '09:00');
  const p1 = await exigir(pedir({ aluno_id: bia.id, tipo: 'cancelamento', motivo: 'Sem tempo' }), 201, 'pedido bia');
  const recusaSemMotivo = await req('POST', `/solicitacoes-aluno/${p1.j.solicitacao.id}/recusar`, { s: 'gestor', body: {} });
  check('recusa sem motivo: 400', recusaSemMotivo.s === 400, recusaSemMotivo.s);
  const recusa = await exigir(req('POST', `/solicitacoes-aluno/${p1.j.solicitacao.id}/recusar`, { s: 'gestor', body: { motivo: 'Aluna vai conversar com o professor' } }), 200, 'recusar');
  check('recusado: pedido fechado e aluno sem cancelamento', recusa.j.solicitacao.status === 'recusada' && !(await alunoDb(bia.id)).cancelamento_efetivo_em);
  const deNovo = await req('POST', `/solicitacoes-aluno/${p1.j.solicitacao.id}/aprovar`, { s: 'gestor', body: {} });
  check('pedido ja decidido nao muda', deNovo.s === 409, deNovo.s);
  const p2 = await exigir(pedir({ aluno_id: bia.id, tipo: 'cancelamento', motivo: 'Decidiu sair' }), 201, 'pedido bia 2');
  const ap2 = await exigir(req('POST', `/solicitacoes-aluno/${p2.j.solicitacao.id}/aprovar`, { s: 'owner', body: {} }), 200, 'aprovar bia');
  check('sem aviso e sem fidelidade: so vale ate o fim do ciclo pago, sem cobranca nova', ap2.j.resultado.cobrancas_criadas.length === 0
    && ap2.j.calculo.efetivo_em === b1.data_fim && !ap2.j.calculo.multa, ap2.j.calculo);

  // ------------------------------------------------ trancamento
  grupo('Trancamento');
  relogio('2027-07-12', '09:00');
  const caio = await novoAluno('Caio Tranca', basico, 12);
  const k1 = await emitir(caio.id);
  await pagar(k1);
  check('ciclo pago de 12/07 a 11/08', k1.data_inicio === '2027-07-12' && k1.data_fim === '2027-08-11', { ini: k1.data_inicio, fim: k1.data_fim });
  const poucos = await pedir({ aluno_id: caio.id, tipo: 'trancamento', inicio: '2027-07-15', dias: 5, motivo: 'Viagem' });
  check('menos de 7 dias: recusado', poucos.s === 400 && poucos.code === 'TRANCAMENTO_DIAS_INVALIDO', poucos.s);
  const passado = await pedir({ aluno_id: caio.id, tipo: 'trancamento', inicio: '2027-07-01', dias: 10, motivo: 'Viagem' });
  check('inicio no passado: recusado', passado.s === 400 && passado.code === 'TRANCAMENTO_INICIO_INVALIDO', passado.s);
  const demais = await pedir({ aluno_id: caio.id, tipo: 'trancamento', inicio: '2027-07-15', dias: 61, motivo: 'Viagem' });
  check('acima de 60 dias no ano: recusado', demais.s === 422 && demais.code === 'TRANCAMENTO_ACIMA_DO_LIMITE', demais.s);
  const t1 = await exigir(pedir({ aluno_id: caio.id, tipo: 'trancamento', inicio: '2027-07-15', dias: 20, motivo: 'Cirurgia no joelho' }), 201, 'pedir trancamento');
  check('previa: ciclo vai ate 31/08 e o vencimento passa para o dia 1', t1.j.previa.ciclo.data_fim_nova === '2027-08-31' && t1.j.previa.dia_vencimento_novo === 1, t1.j.previa);
  await exigir(req('POST', `/solicitacoes-aluno/${t1.j.solicitacao.id}/aprovar`, { s: 'gestor', body: {} }), 200, 'aprovar trancamento');
  const ciclo = await runGet('SELECT data_fim FROM mensalidade WHERE id = ?', [k1.id]);
  const caioDb = await alunoDb(caio.id);
  check('aprovado: ciclo estendido, vencimento no dia 1, trancado de 15/07 a 03/08', ciclo.data_fim === '2027-08-31' && Number(caioDb.dia_vencimento) === 1
    && caioDb.trancado_inicio === '2027-07-15' && caioDb.trancado_fim === '2027-08-03', { ciclo, caioDb: { d: caioDb.dia_vencimento, i: caioDb.trancado_inicio, f: caioDb.trancado_fim } });
  relogio('2027-07-14', '09:00');
  a = await acesso(caio.id);
  check('14/07, antes do trancamento: entra', a.resultado === 'permitido', a.motivo);
  relogio('2027-07-20', '09:00');
  a = await acesso(caio.id);
  check('20/07, trancado: barrado', a.resultado === 'negado' && a.motivo === 'aluno_trancado', a.motivo);
  relogio('2027-08-20', '09:00');
  a = await acesso(caio.id);
  check('20/08, depois do trancamento e dentro do ciclo estendido: entra', a.resultado === 'permitido', a.motivo);
  const resto = await pedir({ aluno_id: caio.id, tipo: 'trancamento', inicio: '2027-08-22', dias: 45, motivo: 'Outra viagem' });
  check('ja usou 20 dias: 45 passam do limite (restam 40)', resto.s === 422 && resto.j?.details?.restantes === 40, resto.j);
  const proximo = (await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: caio.id } }), 200, 'previa caio')).j;
  check('proximo ciclo comeca em 01/09', proximo.proximo_vencimento === '2027-09-01', proximo);

  // Paginacao (16/12/2026): com `pagina`, a fila vem com total e pagina, sem repetir pedido.
  {
    const a = await req('GET', `/solicitacoes-aluno?pagina=1&limite=1`, { s: 'gestor' });
    const b = await req('GET', `/solicitacoes-aluno?pagina=2&limite=1`, { s: 'gestor' });
    check('fila paginada: 1 por pagina, total e paginas diferentes', a.s === 200 && a.j?.data?.length === 1 && a.j.total >= 2 && a.j.pagina === 1 && a.j.limite === 1
      && b.j?.pagina === 2 && b.j.data.length === 1 && b.j.data[0].id !== a.j.data[0].id, { total: a.j?.total });
  }
  grupo('Trancamento com atraso');
  relogio('2027-07-01', '09:00');
  const davi = await novoAluno('Davi Atraso', basico, 1);
  await emitir(davi.id);
  relogio('2027-07-10', '09:00');
  const atraso = await pedir({ aluno_id: davi.id, tipo: 'trancamento', inicio: '2027-07-12', dias: 10, motivo: 'Viagem' });
  check('com mensalidade em atraso: recusado', atraso.s === 422 && atraso.code === 'TRANCAMENTO_COM_ATRASO', atraso.s);

  console.log('\nResumo por grupo:');
  let total = 0; let falhas = 0;
  for (const [g, r] of Object.entries(resultados)) { console.log(`  ${g}: ${r.ok}/${r.ok + r.falhas}`); total += r.ok + r.falhas; falhas += r.falhas; }
  console.log(`[${NOME}] ${total - falhas}/${total} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(`[${NOME}] ERRO: ${e.stack || e.message}`); process.exit(1); });

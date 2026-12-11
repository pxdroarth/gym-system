// Smoke · Politicas da unidade, 2o lote, parte A (10/12/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev`. Sobe a API dentro deste
// processo, com o relogio do Node em maio de 2027 (fora das datas do seed e
// dos outros smokes com relogio), e opera pelas rotas reais na Matriz:
// horario de acesso por plano (faixas por dia da semana; fora delas, barrado
// e liberacao manual), validacao da fidelidade no plano e o proporcional da
// primeira matricula desligado (mes cheio, vencimento no dia da matricula).
//
// Uso (na raiz do repo, API parada):
//   node tests/scripts/smoke-politicas-lote2-datas.js [--porta=3394]
// Variaveis: SEED_DEV_PASSWORD (dev12345).

'use strict';

const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PORTA = Number(args.porta || 3394);
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const NOME = 'smoke-politicas-lote2-datas';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; o relogio simulado anda meses.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = 'silent';

const DataReal = Date;
let agoraMs = DataReal.parse('2027-05-03T08:00:00-03:00');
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
  for (const l of ['owner', 'recepcao']) await login(l);
  matriz = Number(sessoes.owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  await exigir(req('PATCH', '/caixa/politica', { s: 'owner', body: { caixa_obrigatorio: false } }), 200, 'politica de caixa');
  const novoPlano = async (dados) => req('POST', '/planos', {
    s: 'owner', body: { nome: `Plano ${randomUUID().slice(0, 6)}`, valor_base: 100, duracao_em_dias: 30, quantidade_max_pessoas: 1, compartilhado: false, ...dados },
  });

  // ------------------------------------------------ plano: validacao
  grupo('Plano: fidelidade e horario');
  const multaSemFidelidade = await novoPlano({ fidelidade_meses: 0, multa_fidelidade_percentual: 10 });
  check('multa sem fidelidade e recusada', multaSemFidelidade.s === 400, multaSemFidelidade.s);
  const multaAlta = await novoPlano({ fidelidade_meses: 12, multa_fidelidade_percentual: 120 });
  check('multa acima de 100% e recusada', multaAlta.s === 400, multaAlta.s);
  const faixaInvertida = await novoPlano({ horario_acesso: { 1: [['12:00', '06:00']] } });
  check('faixa com fim antes do inicio e recusada', faixaInvertida.s === 400 && faixaInvertida.j?.code === 'HORARIO_ACESSO_INVALIDO', faixaInvertida.s);
  const manha = (await exigir(novoPlano({
    fidelidade_meses: 12, multa_fidelidade_percentual: 30,
    horario_acesso: { 1: [['06:00', '12:00']], 2: [['06:00', '12:00']], 3: [['06:00', '12:00']], 4: [['06:00', '12:00']], 5: [['06:00', '12:00']], 6: [['08:00', '12:00']] },
  }), [200, 201], 'plano manha')).d;
  check('plano com fidelidade de 12 meses, multa de 30% e horario seg-sab', manha.fidelidade_meses === 12 && manha.multa_fidelidade_percentual === 30
    && JSON.parse(manha.horario_acesso_json)['6'][0][0] === '08:00', manha);
  const editado = (await exigir(req('PUT', `/planos/${manha.id}`, { s: 'owner', body: { nome: manha.nome, valor_base: 100 } }), 200, 'editar sem horario no corpo')).j;
  check('editar o plano sem mandar o horario mantem o horario', editado.horario_acesso_json === manha.horario_acesso_json, editado.horario_acesso_json);

  // ------------------------------------------------ acesso por horario
  grupo('Acesso pelo horario do plano');
  relogio('2027-05-03', '09:00'); // segunda-feira
  const aluno = (await exigir(req('POST', '/alunos', {
    s: 'recepcao', body: { nome: `Aluno Manha ${randomUUID().slice(0, 6)}`, data_nascimento: '1990-02-02', plano_id: manha.id, dia_vencimento: 3, status: 'ativo' },
  }), 201, 'cadastrar aluno')).d;
  const previa = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: aluno.id } }), 200, 'previa');
  const cob = (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', body: { aluno_id: aluno.id, previa: previa.j } }), [200, 201], 'emitir')).d;
  await exigir(req('POST', '/pagamentos', { s: 'recepcao', idem: true, body: { mensalidade_id: cob.id, valor_pago: Number(cob.valor_cobrado), forma_pagamento: 'pix' } }), 201, 'pagar');
  let a = await acesso(aluno.id);
  check('segunda 09h, dentro da faixa: entra', a.resultado === 'permitido', a.motivo);
  relogio('2027-05-03', '12:00');
  a = await acesso(aluno.id);
  check('segunda 12h00, fim da faixa (exclusive): barrado', a.resultado === 'negado' && a.motivo === 'fora_do_horario_plano', a);
  relogio('2027-05-08', '07:30'); // sabado
  a = await acesso(aluno.id);
  check('sabado 07h30, antes das 08h: barrado com a faixa do dia', a.resultado === 'negado' && a.pendencia?.faixas_do_dia?.[0] === '08:00–12:00', a.pendencia);
  relogio('2027-05-09', '10:00'); // domingo
  a = await acesso(aluno.id);
  check('domingo: fechado', a.resultado === 'negado' && a.pendencia?.dia === 'domingo' && a.pendencia?.faixas_do_dia?.length === 0, a.pendencia);
  const manual = await exigir(req('POST', '/acessos', { s: 'owner', body: { aluno_id: aluno.id, liberacao_manual: true, motivo: 'Aula especial de domingo' } }), 201, 'liberacao manual');
  check('fora do horario, a liberacao manual com motivo funciona', manual.j?.avaliacao?.status === 'liberado_manual' && manual.j?.avaliacao?.motivo_bloqueio_original === 'fora_do_horario_plano', manual.j?.avaliacao);

  // ------------------------------------------------ pro-rata desligado
  grupo('Primeira matricula sem proporcional');
  const basico = (await exigir(req('GET', '/planos', { s: 'owner' }), 200, 'planos')).d.find((p) => p.nome === 'Plano Basico');
  await exigir(req('PATCH', '/politicas/cobranca.prorata_primeira_matricula', { s: 'owner', body: { valor: false } }), 200, 'desligar proporcional');
  relogio('2027-05-04', '10:00');
  const novo = (await exigir(req('POST', '/alunos', {
    s: 'recepcao', body: { nome: `Aluno Cheio ${randomUUID().slice(0, 6)}`, data_nascimento: '1990-03-03', plano_id: basico.id, dia_vencimento: 20, status: 'ativo' },
  }), 201, 'cadastrar aluno 2')).d;
  const p2 = (await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: novo.id } }), 200, 'previa 2')).j;
  check('previa: mes cheio a partir de hoje, vencimento passa para o dia 4', p2.politica === 'primeira_integral' && p2.vencimento === '2027-05-04'
    && p2.data_fim === '2027-06-03' && p2.dia_vencimento_novo === 4 && p2.dia_vencimento_anterior === 20, p2);
  const c2 = (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', body: { aluno_id: novo.id, previa: p2 } }), [200, 201], 'emitir 2')).d;
  check('cobranca no valor cheio do plano', Number(c2.valor_cobrado) === Number(basico.valor_base), { cobrado: c2.valor_cobrado, plano: basico.valor_base });
  const aluno2 = (await exigir(req('GET', `/alunos/${novo.id}`, { s: 'recepcao' }), 200, 'aluno 2')).d;
  check('dia de vencimento do aluno passou a ser 4', Number((aluno2.aluno || aluno2).dia_vencimento) === 4, (aluno2.aluno || aluno2).dia_vencimento);
  await exigir(req('PATCH', '/politicas/cobranca.prorata_primeira_matricula', { s: 'owner', body: { valor: true } }), 200, 'religar proporcional');
  relogio('2027-05-04', '11:00');
  const novo3 = (await exigir(req('POST', '/alunos', {
    s: 'recepcao', body: { nome: `Aluno Proporcional ${randomUUID().slice(0, 6)}`, data_nascimento: '1990-04-04', plano_id: basico.id, dia_vencimento: 20, status: 'ativo' },
  }), 201, 'cadastrar aluno 3')).d;
  const p3 = (await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: novo3.id } }), 200, 'previa 3')).j;
  check('com o proporcional ligado: proporcional ate o dia 20, sem mudar o vencimento', p3.politica === 'primeira_proporcional' && p3.data_fim === '2027-05-19' && !p3.dia_vencimento_novo, p3);

  console.log('\nResumo por grupo:');
  let total = 0; let falhas = 0;
  for (const [g, r] of Object.entries(resultados)) { console.log(`  ${g}: ${r.ok}/${r.ok + r.falhas}`); total += r.ok + r.falhas; falhas += r.falhas; }
  console.log(`[${NOME}] ${total - falhas}/${total} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(`[${NOME}] ERRO: ${e.stack || e.message}`); process.exit(1); });

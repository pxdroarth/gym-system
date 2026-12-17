// Smoke · Politicas da unidade (09/12/2026).
//
// Base DESCARTAVEL criada com `npm run db:seed:dev`. Sobe a API dentro deste
// processo, com o relogio do Node em abril de 2027 (fora das datas do seed e
// dos outros smokes com relogio), e opera pelas rotas reais na Matriz:
// catalogo e permissao (so o dono altera), tolerancia de atraso e "deixar
// entrar e avisar" no acesso, desconto maximo por perfil, diferenca de caixa
// tolerada, troco sugerido, prazo para pedir estorno (venda e pagamento) e
// campos obrigatorios do cadastro. No fim, devolve as politicas ao padrao.
//
// Uso (na raiz do repo, API parada):
//   node tests/scripts/smoke-politicas-datas.js [--porta=3393]
// Variaveis: SEED_DEV_PASSWORD (dev12345).

'use strict';

const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PORTA = Number(args.porta || 3393);
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const NOME = 'smoke-politicas-datas';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; o relogio simulado anda meses.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = 'silent';

const DataReal = Date;
let agoraMs = DataReal.parse('2027-04-01T08:00:00-03:00');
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
async function login(nome, senha = SENHA) {
  const r = await exigir(req('POST', '/auth/login', { body: { login: nome, senha } }), 200, `login ${nome}`);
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
  for (const l of ['owner', 'admin.academia', 'gestor', 'recepcao']) await login(l);
  matriz = Number(sessoes.owner.user.allowedUnits.find((u) => u.codigo === 'matriz').id);
  const planos = (await exigir(req('GET', '/planos', { s: 'owner' }), 200, 'planos')).d;
  const basico = planos.find((p) => p.nome === 'Plano Basico');
  const produto = (await exigir(req('GET', '/produtos', { s: 'owner' }), 200, 'produtos')).d.find((p) => Number(p.estoque) > 3);
  await exigir(req('PATCH', '/caixa/politica', { s: 'owner', body: { caixa_obrigatorio: true } }), 200, 'politica de caixa');
  const novoAluno = async (dados = {}) => (await exigir(req('POST', '/alunos', {
    s: 'recepcao',
    body: { nome: `Aluno Politica ${randomUUID().slice(0, 6)}`, data_nascimento: '1991-03-03', plano_id: basico.id, dia_vencimento: 1, status: 'ativo', ...dados },
  }), 201, 'cadastrar aluno')).d;
  const emitir = async (aluno) => {
    const previa = await exigir(req('POST', '/mensalidades/padrao/previa', { s: 'recepcao', body: { aluno_id: aluno.id } }), 200, 'previa');
    return (await exigir(req('POST', '/mensalidades/padrao', { s: 'recepcao', body: { aluno_id: aluno.id, previa: previa.j } }), [200, 201], 'emitir')).d;
  };

  // ------------------------------------------------ catalogo
  grupo('Catalogo e permissao');
  const lista = (await exigir(req('GET', '/politicas', { s: 'recepcao' }), 200, 'listar')).j;
  const valor = (chave) => lista.find((p) => p.chave === chave)?.valor;
  check('recepcao le o catalogo com as politicas', Array.isArray(lista) && lista.length >= 9, lista.map?.((p) => p.chave));
  check('padroes reproduzem a regra atual', valor('acesso.tolerancia_dias') === 0 && valor('acesso.inadimplente_modo') === 'bloquear'
    && valor('caixa.diferenca_tolerada') === 0 && valor('estornos.prazo_dias') === 0 && valor('cadastro.telefone_obrigatorio') === false
    && Object.values(valor('descontos.maximo_por_perfil')).every((v) => v === null));
  const admin = await req('PATCH', '/politicas/acesso.tolerancia_dias', { s: 'admin.academia', body: { valor: 2 } });
  check('admin nao altera (403)', admin.s === 403, admin.s);
  // Conta master (10/12/2026): o admin da plataforma tambem altera.
  await login('admin', process.env.BOOTSTRAP_ADMIN_PASSWORD || 'admin123');
  const master = await req('PATCH', '/politicas/estornos.prazo_dias', { s: 'admin', body: { valor: 0 } });
  check('admin da plataforma (conta master) altera', master.s === 200 && master.j?.alterada_por, { s: master.s, por: master.j?.alterada_por });
  const masterCaixa = await req('PATCH', '/caixa/politica', { s: 'admin', body: { caixa_obrigatorio: false } });
  check('conta master altera a exigencia de caixa', masterCaixa.s === 200, masterCaixa.s);
  const fora = await req('PATCH', '/politicas/acesso.tolerancia_dias', { s: 'owner', body: { valor: 31 } });
  check('tolerancia acima de 30 dias e recusada (400)', fora.s === 400 && fora.code === 'POLITICA_VALOR_INVALIDO', { s: fora.s, code: fora.code });
  const desconhecida = await req('PATCH', '/politicas/nao.existe', { s: 'owner', body: { valor: 1 } });
  check('politica desconhecida (404)', desconhecida.s === 404, desconhecida.s);

  // ------------------------------------------------ acesso
  grupo('Acesso: tolerancia e aviso');
  relogio('2027-04-01', '07:00');
  const caixaAbril = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', body: { troco_inicial: 100 } }), [200, 201], 'abrir caixa 01/04')).d;
  const devedor = await novoAluno();
  const cobranca = await emitir(devedor);
  check('cobranca vence em 01/04', String(cobranca.vencimento).slice(0, 10) === '2027-04-01', cobranca.vencimento);
  relogio('2027-04-03');
  let a = await acesso(devedor.id);
  check('sem tolerancia: 2 dias de atraso e barrado', a.resultado === 'negado', a.motivo);
  await politica('acesso.tolerancia_dias', 3);
  a = await acesso(devedor.id);
  check('tolerancia de 3 dias: entra com aviso', a.resultado === 'permitido' && a.motivo === 'tolerancia_atraso' && a.pendencia?.entra_ate === '2027-04-04', a);
  relogio('2027-04-05');
  a = await acesso(devedor.id);
  check('depois da tolerancia: barrado', a.resultado === 'negado', a.motivo);
  await politica('acesso.inadimplente_modo', 'avisar');
  a = await acesso(devedor.id);
  check('modo "avisar": inadimplente entra com aviso', a.resultado === 'permitido' && a.motivo === 'inadimplente_com_aviso' && a.motivo_original, a);
  await politica('acesso.inadimplente_modo', 'bloquear');
  await politica('acesso.tolerancia_dias', 0);

  // ------------------------------------------------ desconto
  grupo('Desconto maximo por perfil');
  const semDesconto = (await exigir(req('POST', '/planos/preview-cobertura', {
    s: 'admin.academia', body: { aluno_id: devedor.id, plano_id: basico.id, data_inicio: '2027-04-05' },
  }), 200, 'preview sem desconto')).j;
  const base = Number(semDesconto.valor_base || basico.valor);
  await politica('descontos.maximo_por_perfil', { recepcao: 5, financeiro: null, gestor: 10, admin: 20 });
  // Hoje so admin e dono dao desconto manual (permissao de contratar/renovar).
  const alto = await req('POST', '/planos/preview-cobertura', {
    s: 'admin.academia', body: { aluno_id: devedor.id, plano_id: basico.id, data_inicio: '2027-04-05', desconto_manual: Math.round(base * 0.3 * 100) / 100 },
  });
  check('admin com 30% de desconto e recusado (limite 20%)', alto.s === 403 && alto.code === 'DESCONTO_ACIMA_DO_LIMITE', { s: alto.s, code: alto.code });
  const ok = await req('POST', '/planos/preview-cobertura', {
    s: 'admin.academia', body: { aluno_id: devedor.id, plano_id: basico.id, data_inicio: '2027-04-05', desconto_manual: Math.round(base * 0.15 * 100) / 100 },
  });
  check('admin com 15% de desconto passa', ok.s === 200, { s: ok.s, code: ok.code });
  const dono = await req('POST', '/planos/preview-cobertura', {
    s: 'owner', body: { aluno_id: devedor.id, plano_id: basico.id, data_inicio: '2027-04-05', desconto_manual: Math.round(base * 0.5 * 100) / 100 },
  });
  check('dono nao tem limite (50%)', dono.s === 200, { s: dono.s, code: dono.code });

  // ------------------------------------------------ caixa
  grupo('Caixa: diferenca tolerada e troco sugerido');
  await politica('caixa.diferenca_tolerada', 1);
  relogio('2027-04-05', '20:00');
  const pequeno = (await exigir(req('POST', `/caixa/${caixaAbril.id}/encerrar`, { s: 'recepcao', body: { contagem: contagem({ dinheiro: 99.5 }) } }), 200, 'encerrar com 0,50 a menos')).d;
  check('R$ 0,50 a menos com tolerancia de R$ 1,00: caixa sem diferenca', !pequeno.tem_diferenca && pequeno.resultado?.diferenca_tolerada === 1, pequeno.resultado || pequeno);
  relogio('2027-04-06', '07:00');
  const cx2 = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', body: { troco_inicial: 100 } }), [200, 201], 'abrir caixa 06/04')).d;
  relogio('2027-04-06', '08:00');
  const grande = (await exigir(req('POST', `/caixa/${cx2.id}/encerrar`, { s: 'recepcao', body: { contagem: contagem({ dinheiro: 98 }) } }), 200, 'encerrar com 2,00 a menos')).d;
  check('R$ 2,00 a menos: caixa com diferenca', grande.tem_diferenca === true, grande.resultado || grande);
  await politica('caixa.troco_inicial_padrao', 150);
  const troco = (await exigir(req('GET', '/politicas', { s: 'recepcao' }), 200, 'listar')).j.find((p) => p.chave === 'caixa.troco_inicial_padrao');
  check('troco sugerido salvo e lido pela recepcao', troco.valor === 150 && troco.personalizada, troco);

  // ------------------------------------------------ prazo de estorno
  grupo('Prazo para pedir estorno');
  relogio('2027-04-08', '07:00');
  const cx3 = (await exigir(req('POST', '/caixa/abrir', { s: 'recepcao', body: { troco_inicial: 0 } }), [200, 201], 'abrir caixa 08/04')).d;
  relogio('2027-04-08', '10:00');
  const venda = (await exigir(req('POST', '/vendas-produtos', {
    s: 'recepcao', idem: true, body: { produto_id: produto.id, quantidade: 1, pagamentos: [{ meio: 'dinheiro', valor: Number(produto.preco) }] },
  }), 201, 'venda 08/04')).d;
  const pagamento = (await exigir(req('POST', '/pagamentos', {
    s: 'recepcao', idem: true, body: { mensalidade_id: cobranca.id, valor_pago: Number(cobranca.valor_cobrado), forma_pagamento: 'pix' },
  }), 201, 'pagamento 08/04')).j;
  relogio('2027-04-08', '20:00');
  await exigir(req('POST', `/caixa/${cx3.id}/encerrar`, {
    s: 'recepcao', body: { contagem: contagem({ dinheiro: Number(produto.preco), pix: Number(cobranca.valor_cobrado) }) },
  }), 200, 'encerrar 08/04');
  await politica('estornos.prazo_dias', 5);
  relogio('2027-04-20');
  const vendaFora = await req('POST', `/vendas-produtos/${venda.id || venda.venda?.id}/estornos`, { s: 'recepcao', body: { motivo: 'Cliente desistiu' } });
  check('estorno de venda depois de 5 dias e recusado (422)', vendaFora.s === 422 && vendaFora.code === 'ESTORNO_FORA_DO_PRAZO', { s: vendaFora.s, code: vendaFora.code });
  const pagFora = await req('POST', `/pagamentos/${pagamento.id}/estornos`, { s: 'gestor', body: { motivo: 'Pagamento duplicado' } });
  check('estorno de pagamento depois de 5 dias e recusado (422)', pagFora.s === 422 && pagFora.code === 'ESTORNO_FORA_DO_PRAZO', { s: pagFora.s, code: pagFora.code });
  relogio('2027-04-12');
  const pagDentro = await req('POST', `/pagamentos/${pagamento.id}/estornos`, { s: 'gestor', body: { motivo: 'Pagamento duplicado' } });
  check('dentro do prazo (4 dias): pedido aceito', [200, 201].includes(pagDentro.s), { s: pagDentro.s, code: pagDentro.code });

  // ------------------------------------------------ cadastro
  grupo('Campos obrigatorios do cadastro');
  await politica('cadastro.telefone_obrigatorio', true);
  const semTelefone = await req('POST', '/alunos', {
    s: 'recepcao', body: { nome: 'Sem Telefone', data_nascimento: '1990-01-01', plano_id: basico.id, dia_vencimento: 5, status: 'ativo' },
  });
  check('telefone obrigatorio: cadastro sem telefone e recusado', semTelefone.s === 400 && semTelefone.code === 'ALUNO_CAMPO_OBRIGATORIO', { s: semTelefone.s, code: semTelefone.code });
  const comTelefone = await novoAluno({ telefone: '(85) 99999-0000' });
  check('com telefone, cadastro aceito', Boolean(comTelefone?.id));
  await politica('cadastro.email_obrigatorio', true);
  const edicao = await req('PUT', `/alunos/${comTelefone.id}`, {
    s: 'recepcao', body: { nome: comTelefone.nome, data_nascimento: '1991-03-03', plano_id: basico.id, dia_vencimento: 1, telefone: '(85) 99999-0000' },
  });
  check('e-mail obrigatorio: edicao de aluno sem e-mail e recusada', edicao.s === 400 && edicao.code === 'ALUNO_CAMPO_OBRIGATORIO', { s: edicao.s, code: edicao.code });

  // ------------------------------------------------ padrao
  for (const [chave, v] of [['cadastro.telefone_obrigatorio', false], ['cadastro.email_obrigatorio', false], ['estornos.prazo_dias', 0],
    ['caixa.diferenca_tolerada', 0], ['caixa.troco_inicial_padrao', 0], ['descontos.maximo_por_perfil', { recepcao: null, financeiro: null, gestor: null, admin: null }]]) {
    await politica(chave, v);
  }

  console.log('\nResumo por grupo:');
  let total = 0; let falhas = 0;
  for (const [g, r] of Object.entries(resultados)) { console.log(`  ${g}: ${r.ok}/${r.ok + r.falhas}`); total += r.ok + r.falhas; falhas += r.falhas; }
  console.log(`[${NOME}] ${total - falhas}/${total} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(`[${NOME}] ERRO: ${e.stack || e.message}`); process.exit(1); });

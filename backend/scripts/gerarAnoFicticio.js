// L07.1 · Gerador de um ano de operacao ficticia (decisoes do dono de 07/12/2026).
//
// Uso (na raiz do projeto, numa base DESCARTAVEL ja semeada com db:seed:dev):
//   node backend/scripts/gerarAnoFicticio.js
//   node backend/scripts/gerarAnoFicticio.js --inicio=2025-12-01 --fim=2026-11-30 --escala=1 --semente=20251201
//
// Como funciona:
// - Sobe a propria API neste processo e opera pelas rotas reais, com o perfil
//   de cada acao (recepcao abre e fecha o caixa, recebe e vende; financeiro
//   paga contas e confere; admin aprova estornos; dono fecha o mes). Assim os
//   dados passam pelas regras do sistema: caixa, idempotencia, estoque,
//   periodos fechados, auditoria.
// - O relogio do Node e substituido por um relogio simulado que anda dia a dia
//   do inicio ao fim. Colunas de controle gravadas pelo SQLite com
//   datetime('now') (created_at, updated_at) ficam com a data real.
// - Semente fixa: a mesma semente gera o mesmo ano.
// - Ao final grava o gabarito (falhas plantadas e dinheiro esperado por meio,
//   mes e unidade), conferido por tests/scripts/smoke-l071-gabarito.js.
//
// Recusa NODE_ENV=production, base sem o seed de desenvolvimento e base que ja
// tenha recebido este gerador.

'use strict';

if (process.env.NODE_ENV === 'production') {
  console.error('[gerador] recusado: NODE_ENV=production');
  process.exit(1);
}

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const INICIO = args.inicio || '2025-12-01';
const FIM = args.fim || '2026-11-30';
const ESCALA = Number(args.escala || 1);
const SEMENTE = Number(args.semente || 20251201);
const PORTA = Number(args.porta || 3390);
const GABARITO = path.resolve(args.gabarito || 'backend/academia.sqlite.gabarito.json');
const SENHA = process.env.SEED_DEV_PASSWORD || 'dev12345';
const MARCA = 'ficticio.l071';

process.env.PORT = String(PORTA);
process.env.APP_TIMEZONE = process.env.APP_TIMEZONE || 'America/Sao_Paulo';
// A sessao expira pelo relogio real do SQLite; com o relogio simulado no
// passado, a validade precisa cobrir o ano inteiro.
process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES = String(60 * 24 * 1000);
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';

// ---------------------------------------------------------------- relogio
const DataReal = Date;
let agoraMs = DataReal.parse(`${INICIO}T08:00:00-03:00`);
class DataSimulada extends DataReal {
  constructor(...a) { if (a.length) super(...a); else super(agoraMs); }
  static now() { return agoraMs; }
}
global.Date = DataSimulada;
function relogio(dia, hora = '08:00') { agoraMs = DataReal.parse(`${dia}T${hora}:00-03:00`); }

// ---------------------------------------------------------------- aleatorio
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEMENTE);
const sorte = (p) => rnd() < p;
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const escolher = (lista) => lista[Math.floor(rnd() * lista.length)];
function ponderado(opcoes) {
  const total = opcoes.reduce((s, [, p]) => s + p, 0);
  let x = rnd() * total;
  for (const [valor, p] of opcoes) { x -= p; if (x <= 0) return valor; }
  return opcoes[opcoes.length - 1][0];
}

// ---------------------------------------------------------------- datas
const somarDias = (iso, n) => { const d = new DataReal(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mesDe = (iso) => iso.slice(0, 7);
const diaDoMes = (iso) => Number(iso.slice(8, 10));
const ultimoDia = (iso) => { const [a, m] = iso.split('-').map(Number); return new DataReal(DataReal.UTC(a, m, 0)).getUTCDate(); };
const diaSemana = (iso) => new DataReal(`${iso}T12:00:00Z`).getUTCDay();
const cent = (v) => Math.round(Number(v || 0) * 100);
const reais = (c) => Math.round(c) / 100;

// ---------------------------------------------------------------- nomes
const PRIMEIROS = ['Ana', 'Bruno', 'Carla', 'Daniel', 'Eduarda', 'Felipe', 'Gabriela', 'Henrique', 'Isabela', 'João', 'Larissa', 'Marcos', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sabrina', 'Tiago', 'Vanessa', 'Wesley', 'Yasmin', 'Lucas', 'Mariana', 'Pedro', 'Camila', 'Rodrigo', 'Beatriz', 'Gustavo', 'Letícia', 'Vinícius', 'Juliana', 'André', 'Fernanda', 'Diego', 'Renata', 'Caio', 'Aline', 'Matheus', 'Priscila', 'Leonardo'];
const SOBRENOMES = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Freitas', 'Gomes', 'Holanda', 'Lima', 'Moura', 'Nogueira', 'Oliveira', 'Pereira', 'Queiroz', 'Rocha', 'Sampaio', 'Teixeira', 'Vasconcelos', 'Xavier', 'Bezerra', 'Cavalcante', 'Farias', 'Maia', 'Pinheiro', 'Sales', 'Brito', 'Castro', 'Monteiro', 'Rezende', 'Siqueira'];
let seqNome = 0;
function nomeFicticio() {
  seqNome += 1;
  return `${escolher(PRIMEIROS)} ${escolher(SOBRENOMES)} ${escolher(SOBRENOMES)}`;
}

// ---------------------------------------------------------------- http
const BASE = `http://127.0.0.1:${PORTA}`;
const sessoes = {};
async function req(metodo, rota, { s, unit, body, idem } = {}) {
  const headers = {};
  if (s) headers.Authorization = `Bearer ${sessoes[s].token}`;
  if (unit) headers['X-Unit-Id'] = String(unit);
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
async function login(loginNome) {
  const r = await exigir(req('POST', '/auth/login', { body: { login: loginNome, senha: SENHA } }), 200, `login ${loginNome}`);
  sessoes[loginNome] = { token: r.j.data.token, user: r.j.data.usuario };
  return sessoes[loginNome];
}

// ---------------------------------------------------------------- gabarito
const gabarito = {
  versao: 1,
  gerado_por: 'backend/scripts/gerarAnoFicticio.js',
  semente: SEMENTE,
  escala: ESCALA,
  periodo: { inicio: INICIO, fim: FIM },
  unidades: {},
  falhas: { caixa_diferenca: [], caixa_esquecido: [], estornos_pagamento: [], estornos_venda: [], estornos_baixa: [], inadimplentes: [], evasao: [], retorno: [] },
  // Comportamentos do sistema encontrados durante a geracao, para decisao do dono.
  achados: { cobranca_bloqueada_mes_fechado: [] },
  esperado: { conferencia: {} },
  // Conferencia por meio de cada mes antes do gerador (dados do seed, datados
  // pelo dia real da semeadura). O sistema deve mostrar base + gerado.
  base: { conferencia: {} },
  fechamentos: [],
  totais: { alunos: 0, pagamentos: 0, vendas: 0, acessos: 0, contas: 0, caixas: 0 },
};
const MEIOS = ['dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'transferencia', 'boleto'];
function contaEsperada(unidade, mes) {
  const chave = `${unidade}|${mes}`;
  if (!gabarito.esperado.conferencia[chave]) {
    gabarito.esperado.conferencia[chave] = Object.fromEntries(MEIOS.map((m) => [m, { entrada: 0, saida: 0 }]));
  }
  return gabarito.esperado.conferencia[chave];
}
function lancarEsperado(unidade, dia, meio, tipo, valorCent) {
  if (!meio) return;
  contaEsperada(unidade, mesDe(dia))[meio][tipo] += valorCent;
}

// ---------------------------------------------------------------- unidades
const UNIDADES = {
  matriz: { recepcao: 'recepcao', alunosAlvo: Math.round(250 * ESCALA), vendasDia: 7 * ESCALA, financeiro: 'financeiro', aprovador: 'admin.academia', fecha: 'admin.academia', solicitante: 'gestor', responsavelRessalva: 'financeiro', gestorAluno: 'gestor' },
  filial: { recepcao: 'recepcao.filial', alunosAlvo: Math.round(120 * ESCALA), vendasDia: 3 * ESCALA, financeiro: 'owner', aprovador: 'owner', fecha: 'owner', solicitante: 'recepcao.filial', responsavelRessalva: 'owner', gestorAluno: 'owner' },
};
const DESPESAS_FIXAS = [
  ['Aluguel', 5, { matriz: 6500, filial: 3800 }, 'boleto'],
  ['Funcionários', 5, { matriz: 9800, filial: 5200 }, 'transferencia'],
  ['Energia', 10, { matriz: 2100, filial: 1300 }, 'boleto'],
  ['Água', 10, { matriz: 420, filial: 260 }, 'boleto'],
  ['Limpeza', 12, { matriz: 380, filial: 210 }, 'pix'],
];

// ---------------------------------------------------------------- estado
const estado = { alunos: [], caixas: {}, produtos: {}, planos: {}, pagamentosDoDia: {}, vendasDoDia: {}, contasPagas: {}, falhasPlanejadas: {} };
const MEIO_PAGAMENTO = () => ponderado([['pix', 45], ['cartao_debito', 20], ['cartao_credito', 20], ['dinheiro', 15]]);
const MEIO_VENDA = () => ponderado([['pix', 40], ['dinheiro', 30], ['cartao_debito', 20], ['cartao_credito', 10]]);

function caixaVazio() { return { dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0 }; }

async function abrirCaixa(u, dia) {
  const cfg = UNIDADES[u];
  if (estado.caixas[u]) return; // caixa esquecido aberto: a recepcao segue nele ate o gestor encerrar
  relogio(dia, '06:30');
  const r = await exigir(req('POST', '/caixa/abrir', { s: cfg.recepcao, unit: gabarito.unidades[u].id, body: { troco_inicial: 100 } }), [200, 201], `abrir caixa ${u} ${dia}`);
  estado.caixas[u] = { id: r.d.id, dia, esperado: { ...caixaVazio(), dinheiro: 10000 } };
  gabarito.totais.caixas += 1;
}

async function encerrarCaixa(u, dia, { faltando = 0 } = {}) {
  const cfg = UNIDADES[u];
  const cx = estado.caixas[u];
  relogio(dia, '22:00');
  const contagem = Object.fromEntries(Object.entries(cx.esperado).map(([m, c]) => [m, reais(m === 'dinheiro' ? c - faltando : c)]));
  const r = await exigir(req('POST', `/caixa/${cx.id}/encerrar`, { s: cfg.recepcao, unit: gabarito.unidades[u].id, body: { contagem } }), 200, `encerrar caixa ${u} ${dia}`);
  if (Boolean(r.d.tem_diferenca) !== (faltando > 0)) {
    throw new Error(`caixa ${cx.id} ${u} ${dia}: diferenca inesperada ${JSON.stringify(r.d.resultado || r.d)}`);
  }
  estado.caixas[u] = null;
  return cx.id;
}

// ---------------------------------------------------------------- alunos
const PERFIS = [['pontual', 70], ['atrasa', 15], ['parcial', 5], ['inadimplente', 4], ['evasao', 4], ['retorno', 2]];

async function cadastrarAluno(u, dia) {
  const cfg = UNIDADES[u];
  const plano = sorte(0.15) ? estado.planos[u].trimestral : estado.planos[u].basico;
  const nome = nomeFicticio();
  const ano = entre(1970, 2007);
  const nascimento = `${ano}-${String(entre(1, 12)).padStart(2, '0')}-${String(entre(1, 28)).padStart(2, '0')}`;
  const diaVencimento = escolher([5, 10, 10, 15, 20, 25]);
  relogio(dia, `${String(entre(7, 20)).padStart(2, '0')}:${String(entre(0, 59)).padStart(2, '0')}`);
  const r = await exigir(req('POST', '/alunos', {
    s: cfg.recepcao, unit: gabarito.unidades[u].id,
    body: {
      nome, data_nascimento: nascimento,
      plano_id: plano.id, dia_vencimento: diaVencimento, status: 'ativo',
      telefone: `(85) 9${entre(8000, 9999)}-${entre(1000, 9999)}`, email: `aluno${seqNome}@${MARCA}`,
    },
  }), 201, `cadastrar aluno ${u}`);
  const perfil = ponderado(PERFIS);
  const aluno = {
    id: r.d.id, nome, u, plano, perfil, entrada: dia, ativo: true, nascimento, diaVencimento,
    paraDePagarEm: perfil === 'inadimplente' ? somarDias(dia, entre(60, 200)) : null,
    saiEm: ['evasao', 'retorno'].includes(perfil) ? somarDias(dia, entre(45, 220)) : null,
    voltaEm: null,
    frequencia: ponderado([[0.2, 30], [0.35, 45], [0.5, 25]]),
    cobrancaAberta: null,
  };
  if (perfil === 'retorno' && aluno.saiEm) aluno.voltaEm = somarDias(aluno.saiEm, entre(40, 90));
  estado.alunos.push(aluno);
  gabarito.totais.alunos += 1;
  await emitirCobranca(aluno, dia);
  return aluno;
}

async function emitirCobranca(aluno, dia) {
  const cfg = UNIDADES[aluno.u];
  const unit = gabarito.unidades[aluno.u].id;
  const previa = await exigir(req('POST', '/mensalidades/padrao/previa', { s: cfg.recepcao, unit, body: { aluno_id: aluno.id } }), 200, `previa ${aluno.id}`);
  const tentativa = await req('POST', '/mensalidades/padrao', { s: cfg.recepcao, unit, body: { aluno_id: aluno.id, previa: previa.j } });
  if (tentativa.s === 423 && tentativa.code === 'PERIODO_FECHADO') {
    // Achado: o ciclo seguinte vence num mes ja fechado (aluno quitou com
    // atraso depois do fechamento) e o sistema nao emite a cobranca.
    gabarito.achados.cobranca_bloqueada_mes_fechado.push({
      aluno_id: aluno.id, unidade: aluno.u, data: dia, vencimento_proposto: previa.j?.vencimento || null, mensagem: tentativa.j?.error || null,
    });
    aluno.emissaoBloqueada = true;
    return;
  }
  const r = await exigir(Promise.resolve(tentativa), [200, 201], `emitir ${aluno.id}`);
  aluno.cobrancaAberta = { id: r.d.id, valor: cent(r.d.valor_cobrado), pago: cent(r.d.valor_pago || 0), vencimento: r.d.vencimento, fim: r.d.data_fim };
  // Pagamento previsto conforme o perfil.
  const atraso = aluno.perfil === 'atrasa' ? entre(3, 12) : entre(0, 2);
  aluno.pagarEm = somarDias(String(r.d.vencimento || dia).slice(0, 10) < dia ? dia : String(r.d.vencimento).slice(0, 10), atraso);
}

async function receber(aluno, dia, valorCent) {
  const u = aluno.u;
  const cfg = UNIDADES[u];
  const meio = MEIO_PAGAMENTO();
  relogio(dia, `${String(entre(7, 21)).padStart(2, '0')}:${String(entre(0, 59)).padStart(2, '0')}`);
  const r = await exigir(req('POST', '/pagamentos', {
    s: cfg.recepcao, unit: gabarito.unidades[u].id, idem: true,
    body: { mensalidade_id: aluno.cobrancaAberta.id, valor_pago: reais(valorCent), forma_pagamento: meio },
  }), 201, `pagamento aluno ${aluno.id}`);
  estado.caixas[u].esperado[meio] += valorCent;
  lancarEsperado(u, dia, meio, 'entrada', valorCent);
  aluno.cobrancaAberta.pago += valorCent;
  gabarito.totais.pagamentos += 1;
  const pagamento = r.d.pagamento || r.d;
  (estado.pagamentosDoDia[u] = estado.pagamentosDoDia[u] || []).push({ id: pagamento.id, valorCent, meio, aluno, dia });
  return { pagamento, meio };
}

async function rotinaAluno(aluno, dia) {
  if (!aluno.ativo) {
    if (aluno.voltaEm && dia >= aluno.voltaEm) {
      relogio(dia, '10:00');
      await exigir(req('PUT', `/alunos/${aluno.id}`, {
        s: UNIDADES[aluno.u].gestorAluno, unit: gabarito.unidades[aluno.u].id,
        body: { nome: aluno.nome, status: 'ativo', dia_vencimento: aluno.diaVencimento, plano_id: aluno.plano.id, data_nascimento: aluno.nascimento },
      }), 200, `retorno ${aluno.id}`);
      aluno.ativo = true; aluno.voltaEm = null;
      gabarito.falhas.retorno.push({ aluno_id: aluno.id, unidade: aluno.u, data: dia });
      await emitirCobranca(aluno, dia);
    }
    return;
  }
  if (aluno.saiEm && dia >= aluno.saiEm) {
    relogio(dia, '10:00');
    await exigir(req('PUT', `/alunos/${aluno.id}`, {
      s: UNIDADES[aluno.u].gestorAluno, unit: gabarito.unidades[aluno.u].id,
      body: { nome: aluno.nome, status: 'inativo', dia_vencimento: aluno.diaVencimento, plano_id: aluno.plano.id, data_nascimento: aluno.nascimento },
    }), 200, `evasao ${aluno.id}`);
    aluno.ativo = false; aluno.saiEm = null;
    gabarito.falhas.evasao.push({ aluno_id: aluno.id, unidade: aluno.u, data: dia });
    return;
  }
  const cob = aluno.cobrancaAberta;
  const inadimplente = aluno.paraDePagarEm && dia >= aluno.paraDePagarEm;
  if (inadimplente && !aluno.marcadoInadimplente) {
    aluno.marcadoInadimplente = true;
    gabarito.falhas.inadimplentes.push({ aluno_id: aluno.id, unidade: aluno.u, desde: dia });
  }
  // Pagamento da cobranca em aberto.
  if (cob && cob.pago < cob.valor && !inadimplente && dia >= aluno.pagarEm) {
    const falta = cob.valor - cob.pago;
    const parcela = aluno.perfil === 'parcial' && cob.pago === 0 ? Math.round(falta / 2) : falta;
    await receber(aluno, dia, parcela);
    if (cob.pago < cob.valor) aluno.pagarEm = somarDias(dia, entre(5, 10));
  }
  // Proxima cobranca: emitida no dia seguinte ao fim do ciclo pago.
  if (!aluno.emissaoBloqueada && cob && cob.pago >= cob.valor && cob.fim && dia > String(cob.fim).slice(0, 10)) {
    await emitirCobranca(aluno, dia);
  }
  if (inadimplente && cob && cob.pago >= cob.valor && cob.fim && dia > String(cob.fim).slice(0, 10) && !aluno.cobrancaVencidaEmitida) {
    aluno.cobrancaVencidaEmitida = true;
  }
  // Entrada na academia (fim de semana com menos movimento).
  const p = aluno.frequencia * (diaSemana(dia) === 0 ? 0.2 : diaSemana(dia) === 6 ? 0.5 : 1);
  if (sorte(p)) {
    relogio(dia, `${String(ponderado([[6, 3], [7, 3], [8, 2], [12, 1], [17, 3], [18, 4], [19, 3], [20, 2]])).padStart(2, '0')}:${String(entre(0, 59)).padStart(2, '0')}`);
    await exigir(req('POST', '/acessos', { s: UNIDADES[aluno.u].recepcao, unit: gabarito.unidades[aluno.u].id, body: { aluno_id: aluno.id } }), 201, `acesso ${aluno.id}`);
    gabarito.totais.acessos += 1;
  }
}

// ---------------------------------------------------------------- vendas
async function vender(u, dia) {
  const cfg = UNIDADES[u];
  const produto = escolher(estado.produtos[u]);
  const quantidade = sorte(0.8) ? 1 : 2;
  const total = cent(produto.preco) * quantidade;
  const dividir = sorte(0.1) && total >= 1000;
  const m1 = MEIO_VENDA();
  const pagamentos = dividir
    ? [{ meio: 'dinheiro', valor: reais(Math.round(total / 2)) }, { meio: m1 === 'dinheiro' ? 'pix' : m1, valor: reais(total - Math.round(total / 2)) }]
    : [{ meio: m1, valor: reais(total) }];
  // Vendas das 7h as 20h59 (horario de funcionamento simulado).
  relogio(dia, `${String(entre(7, 20)).padStart(2, '0')}:${String(entre(0, 59)).padStart(2, '0')}`);
  const r = await req('POST', '/vendas-produtos', { s: cfg.recepcao, unit: gabarito.unidades[u].id, idem: true, body: { produto_id: produto.id, quantidade, pagamentos } });
  if (r.s === 400 && r.code === 'ESTOQUE_INSUFICIENTE') return null;
  await exigir(Promise.resolve(r), 201, `venda ${u} ${dia}`);
  for (const p of pagamentos) {
    estado.caixas[u].esperado[p.meio] += cent(p.valor);
    lancarEsperado(u, dia, p.meio, 'entrada', cent(p.valor));
  }
  gabarito.totais.vendas += 1;
  const venda = { id: (r.d.venda || r.d).id, pagamentos, produto, quantidade, dia };
  (estado.vendasDoDia[u] = estado.vendasDoDia[u] || []).push(venda);
  return venda;
}

async function reporEstoque(u, dia) {
  relogio(dia, '07:00');
  for (const p of estado.produtos[u]) {
    await exigir(req('PATCH', `/produtos/${p.id}/estoque`, { s: 'owner', unit: gabarito.unidades[u].id, body: { estoque: 200 } }), 200, `repor ${p.id}`);
  }
}

// ---------------------------------------------------------------- contas
async function pagarContasDoDia(u, dia) {
  const cfg = UNIDADES[u];
  for (const [nome, diaVenc, valores, meio] of DESPESAS_FIXAS) {
    if (diaDoMes(dia) !== diaVenc) continue;
    const variacao = nome === 'Energia' || nome === 'Água' ? 1 + (rnd() - 0.5) * 0.2 : 1;
    const valorCent = Math.round(valores[u] * variacao * 100);
    relogio(dia, '10:30');
    await exigir(req('POST', '/contas-financeiras', {
      s: cfg.financeiro, unit: gabarito.unidades[u].id,
      body: { descricao: `${nome} ${mesDe(dia)}`, tipo: 'despesa', valor: reais(valorCent), data_lancamento: dia, status: 'pago', meio_baixa: meio },
    }), 201, `conta ${nome} ${u} ${dia}`);
    lancarEsperado(u, dia, meio, 'saida', valorCent);
    gabarito.totais.contas += 1;
    (estado.contasPagas[u] = estado.contasPagas[u] || []).push({ nome, dia, valorCent, meio });
  }
}

// ---------------------------------------------------------------- falhas plantadas
// Por unidade e por mes, sorteadas no inicio de cada mes:
// - 2 dias com dinheiro faltando no caixa (R$ 5 a R$ 80); um e conferido pelo
//   financeiro no dia seguinte, o outro fica sem conferencia e o fechamento
//   precisa acusa-lo;
// - em meses alternados, o caixa do ultimo dia fica esquecido aberto; a
//   recepcao segue nele e o gestor so o encerra depois de o fechamento acusar;
// - 1 estorno de pagamento e 1 estorno de venda no mes;
// - na Matriz, um estorno de baixa de conta com o mes aberto (marco) e outro
//   com o mes da conta ja fechado (julho), que vira ajuste no mes atual.
function planejarMes(u, mes) {
  const ultimo = ultimoDia(`${mes}-01`);
  const diaQualquer = () => `${mes}-${String(entre(2, ultimo - 2)).padStart(2, '0')}`;
  const d1 = diaQualquer(); let d2 = diaQualquer(); while (d2 === d1) d2 = diaQualquer();
  const indice = Number(mes.slice(5, 7)) + (u === 'filial' ? 1 : 0);
  estado.falhasPlanejadas[`${u}|${mes}`] = {
    faltando: { [d1]: { valorCent: entre(5, 80) * 100, conferir: true }, [d2]: { valorCent: entre(5, 80) * 100, conferir: false } },
    esquecido: indice % 2 === 0 ? `${mes}-${String(ultimo).padStart(2, '0')}` : null,
    estornoPagamento: diaQualquer(),
    estornoVenda: diaQualquer(),
    estornoBaixaAberta: u === 'matriz' && mes.endsWith('-03') ? `${mes}-20` : null,
    estornoBaixaFechada: u === 'matriz' && mes.endsWith('-07') ? `${mes}-15` : null,
  };
}
const plano = (u, dia) => estado.falhasPlanejadas[`${u}|${mesDe(dia)}`] || {};

async function conferirCaixasPendentes(u, dia) {
  for (const f of gabarito.falhas.caixa_diferenca.filter((x) => x.unidade === u && x.conferir && !x.conferido_em && x.data < dia)) {
    relogio(dia, '10:00');
    await exigir(req('POST', `/caixa/${f.caixa_id}/conferir`, {
      s: UNIDADES[u].financeiro, unit: gabarito.unidades[u].id,
      body: { explicacao: `Troco dado a mais; diferenca de R$ ${reais(f.valor_faltante_cent).toFixed(2)} reposta pela operadora` },
    }), 200, `conferir caixa ${f.caixa_id}`);
    f.conferido_em = dia;
  }
}

async function encerrarDoDia(u, dia) {
  const pl = plano(u, dia);
  if (pl.esquecido === dia) {
    gabarito.falhas.caixa_esquecido.push({ unidade: u, caixa_id: estado.caixas[u].id, data_abertura: estado.caixas[u].dia, mes: mesDe(estado.caixas[u].dia) });
    return; // ninguem encerra
  }
  const falta = pl.faltando?.[dia];
  if (falta && estado.caixas[u].dia === dia) {
    const caixaId = await encerrarCaixa(u, dia, { faltando: falta.valorCent });
    gabarito.falhas.caixa_diferenca.push({ unidade: u, caixa_id: caixaId, data: dia, mes: mesDe(dia), valor_faltante_cent: falta.valorCent, conferir: falta.conferir });
    return;
  }
  // O caixa esquecido so e encerrado pelo gestor no dia do fechamento.
  if (gabarito.falhas.caixa_esquecido.some((x) => x.unidade === u && x.caixa_id === estado.caixas[u].id)) return;
  await encerrarCaixa(u, dia);
}

async function encerrarEsquecido(u, dia) {
  const esquecido = gabarito.falhas.caixa_esquecido.find((x) => x.unidade === u && x.caixa_id === estado.caixas[u]?.id);
  if (!esquecido) return;
  const cx = estado.caixas[u];
  relogio(dia, '05:45');
  const contagem = Object.fromEntries(Object.entries(cx.esperado).map(([m, c]) => [m, reais(c)]));
  const quem = u === 'matriz' ? 'gestor' : 'owner';
  await exigir(req('POST', `/caixa/${cx.id}/encerrar`, {
    s: quem, unit: gabarito.unidades[u].id, body: { contagem, motivo: 'Caixa esquecido aberto pela recepcao; encerrado na conferencia do fechamento' },
  }), 200, `encerrar esquecido ${cx.id}`);
  esquecido.encerrado_por = quem;
  esquecido.encerrado_em = dia;
  estado.caixas[u] = null;
}

async function estornarPagamento(u, dia) {
  const candidatos = (estado.pagamentosDoDia[u] || []).filter((p) => p.dia === dia && p.aluno.ativo);
  if (!candidatos.length) return false;
  const pg = escolher(candidatos);
  const cfg = UNIDADES[u];
  const unit = gabarito.unidades[u].id;
  relogio(dia, '15:00');
  const pedido = await exigir(req('POST', `/pagamentos/${pg.id}/estornos`, { s: cfg.solicitante, unit, body: { motivo: 'Aluno desistiu da matricula no mesmo dia' } }), [200, 201], `solicitar estorno pagamento ${pg.id}`);
  relogio(dia, '15:30');
  await exigir(req('POST', `/pagamentos/estornos/${pedido.d.id}/aprovar`, { s: cfg.aprovador, unit }), 200, `aprovar estorno pagamento ${pg.id}`);
  const outroMeio = sorte(0.3) && pg.meio !== 'dinheiro';
  const meioDevolucao = outroMeio ? 'dinheiro' : pg.meio;
  relogio(dia, '16:00');
  const ex = await exigir(req('POST', `/pagamentos/estornos/${pedido.d.id}/executar`, {
    s: cfg.financeiro, unit,
    body: {
      devolucoes: [{ meio: meioDevolucao, valor: reais(pg.valorCent) }], devolucao_confirmada: true,
      ...(outroMeio ? { motivo_troca_meio: 'Aluno preferiu receber em especie', comprovante_referencia: `recibo-${pg.id}` } : {}),
    },
  }), 200, `executar estorno pagamento ${pg.id}`);
  lancarEsperado(u, dia, meioDevolucao, 'saida', pg.valorCent);
  gabarito.falhas.estornos_pagamento.push({
    unidade: u, data: dia, pagamento_id: pg.id, aluno_id: pg.aluno.id, valor_cent: pg.valorCent, meio_original: pg.meio, meio_devolucao: meioDevolucao,
    acesso_depois: ex.d.acesso?.status || null,
  });
  // O aluno desistiu: sai da academia.
  pg.aluno.cobrancaAberta.pago -= pg.valorCent;
  pg.aluno.saiEm = dia;
  return true;
}

async function estornarVenda(u, dia) {
  const candidatas = (estado.vendasDoDia[u] || []).filter((v) => v.dia === dia);
  if (!candidatas.length) return false;
  const v = escolher(candidatas);
  const cfg = UNIDADES[u];
  const unit = gabarito.unidades[u].id;
  relogio(dia, '20:30');
  const pedido = await exigir(req('POST', `/vendas-produtos/${v.id}/estornos`, { s: cfg.recepcao, unit, body: { motivo: 'Produto com defeito devolvido pelo cliente' } }), [200, 201], `solicitar estorno venda ${v.id}`);
  relogio(dia, '20:40');
  await exigir(req('POST', `/vendas-produtos/estornos/${pedido.d.id}/aprovar`, { s: cfg.aprovador, unit }), 200, `aprovar estorno venda ${v.id}`);
  relogio(dia, '20:50');
  await exigir(req('POST', `/vendas-produtos/estornos/${pedido.d.id}/executar`, {
    s: cfg.financeiro, unit,
    body: {
      itens: [{ produto_id: v.produto.id, quantidade_reposta: v.quantidade }],
      devolucoes: v.pagamentos.map((x) => ({ meio: x.meio, valor: x.valor })),
      devolucao_confirmada: true,
    },
  }), 200, `executar estorno venda ${v.id}`);
  for (const x of v.pagamentos) lancarEsperado(u, dia, x.meio, 'saida', cent(x.valor));
  gabarito.falhas.estornos_venda.push({ unidade: u, data: dia, venda_id: v.id, valor_cent: v.pagamentos.reduce((t, x) => t + cent(x.valor), 0), meios: v.pagamentos.map((x) => x.meio) });
  return true;
}

async function estornarBaixa(u, dia, { mesFechado }) {
  const unit = gabarito.unidades[u].id;
  const mesConta = mesFechado ? mesDe(somarDias(`${mesDe(dia)}-01`, -1)) : mesDe(dia);
  const conta = (estado.contasPagas[u] || []).find((c) => c.nome === 'Limpeza' && mesDe(c.dia) === mesConta);
  if (!conta) throw new Error(`sem conta de Limpeza em ${mesConta} para estornar`);
  relogio(dia, '11:00');
  const lista = (await exigir(req('GET', `/contas-financeiras?descricao=${encodeURIComponent(`Limpeza ${mesConta}`)}&perPage=5`, { s: 'financeiro', unit }), 200, 'buscar conta')).j.data;
  const contaId = lista[0].id;
  const pedido = await exigir(req('POST', `/contas-financeiras/${contaId}/estornos-baixa`, { s: 'financeiro', unit, body: { motivo: 'Pagamento lancado em duplicidade pelo fornecedor' } }), 201, `solicitar estorno baixa ${contaId}`);
  await exigir(req('POST', `/contas-financeiras/estornos-baixa/${pedido.d.id}/aprovar`, { s: 'admin.academia', unit }), 200, `aprovar estorno baixa ${contaId}`);
  const ex = await exigir(req('POST', `/contas-financeiras/estornos-baixa/${pedido.d.id}/executar`, {
    s: 'financeiro', unit, body: mesFechado ? { valor_continua_devido: true, meio_ajuste: conta.meio } : {},
  }), 200, `executar estorno baixa ${contaId}`);
  if (mesFechado) {
    // Ajuste no mes atual: a despesa estornada vira entrada no meio da baixa.
    lancarEsperado(u, dia, conta.meio, 'entrada', conta.valorCent);
  } else {
    // Mes aberto: a conta volta a pendente e a saida some do mes.
    contaEsperada(u, mesDe(conta.dia))[conta.meio].saida -= conta.valorCent;
  }
  gabarito.falhas.estornos_baixa.push({ unidade: u, data: dia, conta_id: contaId, mes_da_conta: mesConta, valor_cent: conta.valorCent, modo: ex.d.modo, nova_conta_id: ex.d.nova_conta?.id || null });
  // A conta volta a ser paga dias depois (no mes aberto, a propria conta; no
  // fechado, a nova conta pendente).
  estado.repagar = estado.repagar || [];
  estado.repagar.push({ u, dia: somarDias(dia, 3), contaId: mesFechado ? ex.d.nova_conta.id : contaId, valorCent: conta.valorCent, meio: conta.meio });
  return true;
}

async function repagarContas(u, dia) {
  for (const c of (estado.repagar || []).filter((x) => x.u === u && x.dia === dia)) {
    relogio(dia, '10:45');
    await exigir(req('PATCH', `/contas-financeiras/${c.contaId}/status`, { s: 'financeiro', unit: gabarito.unidades[u].id, body: { status: 'pago', meio_baixa: c.meio } }), 200, `repagar conta ${c.contaId}`);
    lancarEsperado(u, dia, c.meio, 'saida', c.valorCent);
  }
}

async function falhasDoDia(u, dia) {
  const pl = plano(u, dia);
  if (pl.estornoPagamento === dia && !(await estornarPagamento(u, dia))) pl.estornoPagamento = somarDias(dia, 1);
  if (pl.estornoVenda === dia && !(await estornarVenda(u, dia))) pl.estornoVenda = somarDias(dia, 1);
  if (pl.estornoBaixaAberta === dia) await estornarBaixa(u, dia, { mesFechado: false });
  if (pl.estornoBaixaFechada === dia) await estornarBaixa(u, dia, { mesFechado: true });
}

// ---------------------------------------------------------------- fechamento
async function fotografarBase(meses) {
  for (const u of Object.keys(UNIDADES)) {
    for (const mes of meses) {
      const [a, m] = mes.split('-').map(Number);
      const r = await exigir(req('GET', `/fechamento-mensal/${a}/${m}`, { s: 'owner', unit: gabarito.unidades[u].id }), 200, `base ${u} ${mes}`);
      gabarito.base.conferencia[`${u}|${mes}`] = Object.fromEntries(
        r.d.analise.conferencia.meios.map((x) => [x.meio, { entrada: cent(x.entrada), saida: cent(x.saida) }])
      );
      gabarito.base.divergencias = gabarito.base.divergencias || {};
      gabarito.base.divergencias[`${u}|${mes}`] = (r.d.analise.inconsistencias || []).map((i) => i.chave || `${i.tipo}:${i.registro_id}`);
    }
  }
}

function conferirMes(u, mes, conferencia) {
  const chave = `${u}|${mes}`;
  const esperado = contaEsperada(u, mes);
  const base = gabarito.base.conferencia[chave] || {};
  const diferencas = [];
  for (const x of conferencia.meios) {
    for (const tipo of ['entrada', 'saida']) {
      const quer = (base[x.meio]?.[tipo] || 0) + esperado[x.meio][tipo];
      if (cent(x[tipo]) !== quer) diferencas.push({ meio: x.meio, tipo, sistema: cent(x[tipo]), esperado: quer });
    }
  }
  return diferencas;
}

async function fecharMes(u, mes, diaFechamento) {
  const cfg = UNIDADES[u];
  const unit = gabarito.unidades[u].id;
  const [a, m] = mes.split('-').map(Number);
  relogio(diaFechamento, '09:00');
  const situacao = await exigir(req('GET', `/fechamento-mensal/${a}/${m}`, { s: cfg.fecha, unit }), 200, `situacao ${u} ${mes}`);
  const diferencas = conferirMes(u, mes, situacao.d.analise.conferencia);
  if (diferencas.length) throw new Error(`conferencia de ${u} ${mes} nao bate com o gabarito: ${JSON.stringify(diferencas)}`);
  const detectadas = (situacao.d.analise?.inconsistencias || []).map((i) => i.chave || `${i.tipo}:${i.registro_id}`);
  const plantadas = [
    ...gabarito.falhas.caixa_diferenca.filter((f) => f.unidade === u && f.mes === mes && !f.conferido_em).map((f) => `caixa_diferenca_nao_conferida:${f.caixa_id}`),
    ...gabarito.falhas.caixa_esquecido.filter((f) => f.unidade === u && f.mes === mes).map((f) => `caixa_aberto:${f.caixa_id}`),
    ...(gabarito.base.divergencias?.[`${u}|${mes}`] || []),
  ];
  const faltou = plantadas.filter((x) => !detectadas.includes(x));
  const sobrou = detectadas.filter((x) => !plantadas.includes(x));
  if (faltou.length || sobrou.length) {
    throw new Error(`divergencias de ${u} ${mes} nao batem com o gabarito: nao acusadas ${JSON.stringify(faltou)}, acusadas a mais ${JSON.stringify(sobrou)}`);
  }
  // O gestor encerra o caixa esquecido depois que o fechamento o acusou.
  await encerrarEsquecido(u, diaFechamento);
  relogio(diaFechamento, '09:10');
  let r = await req('POST', `/fechamento-mensal/${a}/${m}/fechar`, { s: cfg.fecha, unit });
  let comRessalva = false;
  const restantes = detectadas.filter((x) => !x.startsWith('caixa_aberto:'));
  if (r.s === 409 && r.code === 'FECHAMENTO_COM_DIVERGENCIA') {
    comRessalva = true;
    const ressalva = {
      motivo: `Divergencias do mes ${mes} em acompanhamento`,
      evidencia: `Gerador L07.1, falhas plantadas: ${restantes.join(', ')}`.slice(0, 480),
      responsavel_id: sessoes[cfg.responsavelRessalva].user.id,
    };
    r = await req('POST', `/fechamento-mensal/${a}/${m}/fechar`, { s: cfg.fecha, unit, body: { ressalva } });
  }
  await exigir(Promise.resolve(r), 200, `fechar ${u} ${mes}`);
  gabarito.fechamentos.push({ unidade: u, mes, divergencias_detectadas: detectadas, com_ressalva: comRessalva });
  console.log(`[gerador] fechado ${u} ${mes}: ${detectadas.length ? `com ressalva (${detectadas.join(', ')})` : 'sem divergencia'}`);
}

// ---------------------------------------------------------------- principal
async function esperarApi() {
  for (let i = 0; i < 100; i += 1) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return; } catch { /* subindo */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error('API nao subiu');
}

async function principal() {
  require('../server');
  await esperarApi();
  const { runGet } = require('../dbHelper');
  const jaGerado = await runGet('SELECT COUNT(*) AS n FROM aluno WHERE email LIKE ?', [`%@${MARCA}`]);
  if (jaGerado.n > 0) throw new Error('esta base ja recebeu o gerador L07.1; use uma base nova semeada');

  for (const l of ['owner', 'admin.academia', 'gestor', 'financeiro', 'recepcao', 'recepcao.filial']) await login(l);
  for (const unit of sessoes.owner.user.allowedUnits) {
    if (UNIDADES[unit.codigo]) gabarito.unidades[unit.codigo] = { id: Number(unit.id), nome: unit.nome };
  }
  for (const u of Object.keys(UNIDADES)) {
    const unit = gabarito.unidades[u].id;
    await exigir(req('PATCH', '/caixa/politica', { s: 'owner', unit, body: { caixa_obrigatorio: true } }), 200, `politica caixa ${u}`);
    const planos = (await exigir(req('GET', '/planos', { s: 'owner', unit }), 200, 'planos')).d;
    estado.planos[u] = {
      basico: planos.find((p) => p.nome === 'Plano Basico'),
      trimestral: planos.find((p) => p.nome === 'Plano Trimestral'),
    };
    estado.produtos[u] = (await exigir(req('GET', '/produtos', { s: 'owner', unit }), 200, 'produtos')).d;
    if (!estado.planos[u].basico || !estado.produtos[u].length) throw new Error(`seed incompleto na unidade ${u}`);
  }

  // Base inicial: 55% dos alunos ja estao na academia no primeiro dia; o
  // restante entra ao longo do ano.
  const dias = [];
  for (let d = INICIO; d <= FIM; d = somarDias(d, 1)) dias.push(d);
  const agenda = {};
  for (const u of Object.keys(UNIDADES)) {
    const alvo = UNIDADES[u].alunosAlvo;
    const iniciais = Math.round(alvo * 0.55);
    agenda[u] = {};
    for (let i = 0; i < alvo; i += 1) {
      const dia = i < iniciais ? INICIO : dias[entre(1, dias.length - 1)];
      agenda[u][dia] = (agenda[u][dia] || 0) + 1;
    }
  }

  const meses = [...new Set(dias.map(mesDe))];
  await fotografarBase(meses);

  let mesAnterior = null;
  for (const dia of dias) {
    if (diaDoMes(dia) === 1) {
      for (const u of Object.keys(UNIDADES)) { planejarMes(u, mesDe(dia)); await reporEstoque(u, dia); }
    }
    // O mes anterior fecha no dia 3, antes da abertura do caixa.
    if (diaDoMes(dia) === 3 && mesAnterior) {
      for (const u of Object.keys(UNIDADES)) await fecharMes(u, mesAnterior, dia);
    }
    for (const u of Object.keys(UNIDADES)) {
      estado.pagamentosDoDia[u] = []; estado.vendasDoDia[u] = [];
      await conferirCaixasPendentes(u, dia);
      await abrirCaixa(u, dia);
      for (let i = 0; i < (agenda[u][dia] || 0); i += 1) await cadastrarAluno(u, dia);
      for (const aluno of estado.alunos.filter((a) => a.u === u)) await rotinaAluno(aluno, dia);
      const vendas = Math.max(0, Math.round(UNIDADES[u].vendasDia * (diaSemana(dia) === 0 ? 0.3 : 1) + (rnd() - 0.5) * 4));
      for (let i = 0; i < vendas; i += 1) await vender(u, dia);
      await pagarContasDoDia(u, dia);
      await repagarContas(u, dia);
      await falhasDoDia(u, dia);
      await encerrarDoDia(u, dia);
    }
    if (diaDoMes(dia) === ultimoDia(dia)) mesAnterior = mesDe(dia);
    if (diaDoMes(dia) === 1 || dia === FIM) {
      console.log(`[gerador] ${dia} alunos=${gabarito.totais.alunos} pagamentos=${gabarito.totais.pagamentos} vendas=${gabarito.totais.vendas} acessos=${gabarito.totais.acessos}`);
    }
  }
  // O ultimo mes fecha no primeiro dia seguinte ao periodo.
  const fechamentoFinal = somarDias(FIM, 1);
  for (const u of Object.keys(UNIDADES)) {
    await conferirCaixasPendentes(u, fechamentoFinal);
    await fecharMes(u, mesDe(FIM), fechamentoFinal);
  }

  // No gabarito, o esperado fica em reais e ja somado a base do seed.
  for (const chave of Object.keys(gabarito.esperado.conferencia)) {
    const c = gabarito.esperado.conferencia[chave];
    const b = gabarito.base.conferencia[chave] || {};
    for (const m of MEIOS) {
      c[m].entrada = reais(c[m].entrada + (b[m]?.entrada || 0));
      c[m].saida = reais(c[m].saida + (b[m]?.saida || 0));
    }
  }
  fs.writeFileSync(GABARITO, JSON.stringify(gabarito, null, 2));
  console.log(`[gerador] concluido: ${JSON.stringify(gabarito.totais)}; gabarito em ${GABARITO}`);
}

principal().then(() => process.exit(0)).catch((e) => {
  console.error('[gerador] erro', e);
  try { fs.writeFileSync(`${GABARITO}.parcial`, JSON.stringify(gabarito, null, 2)); } catch { /* sem gabarito */ }
  process.exit(1);
});

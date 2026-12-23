// Copia de acesso da unidade para o programa local (ADR-003, 23/12/2026).
//
// O programa local nao conhece mensalidade, plano nem politica. Ele recebe, por
// aluno, a decisao ja tomada para cada trecho de hoje e de amanha ("ate 23:59
// entra; depois, mensalidade vencida"). Assim a regra continua escrita uma vez
// so, no AccessService, e nenhum valor em dinheiro sai para a recepcao.
const crypto = require('crypto');
const { runQuery, runGet } = require('../dbHelper');
const AccessService = require('./AccessService');
const HorarioPlanoService = require('./HorarioPlanoService');
const PendenciaService = require('./PendenciaService');
const PoliticaService = require('./PoliticaService');
const { VINCULO_STATUS } = require('../constants/domainStates');
const { dataLocalISO, instanteDeHorarioLocal } = require('../utils/dataLocal');
const { somarDias } = require('../utils/calendario');

// Avaliar amanha nao pode encerrar hoje o contrato de ninguem.
const FONTE_LEITURA = { ...AccessService.FONTE_BANCO, encerrarContrato: async () => {} };
const VALIDADE_MS = 24 * 60 * 60 * 1000;
const escopo = (s) => [s.tenant_id, s.unit_id];
const agrupar = (linhas, campo) => {
  const mapa = new Map();
  for (const l of linhas) { const k = Number(l[campo]); if (!mapa.has(k)) mapa.set(k, []); mapa.get(k).push(l); }
  return mapa;
};

// Mesmos dados que o AccessService leria aluno por aluno, em seis consultas.
async function carregarFonte(scope) {
  const p = escopo(scope);
  const [alunos, vinculos, mensalidades, planos, tolerancia, modo] = await Promise.all([
    runQuery('SELECT * FROM aluno WHERE tenant_id = ? AND unit_id = ?', p),
    runQuery("SELECT aluno_id, responsavel_id, COALESCE(status, 'ativo') AS status FROM plano_associado WHERE COALESCE(status, 'ativo') != ? AND tenant_id = ? AND unit_id = ? ORDER BY id", [VINCULO_STATUS.ENCERRADO, ...p]),
    runQuery(
      `SELECT id, aluno_id, status, vencimento, data_inicio, data_fim, valor_cobrado FROM mensalidade
       WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND COALESCE(politica_emissao, '') <> 'multa_cancelamento'
       ORDER BY DATE(COALESCE(vencimento, data_fim, data_inicio, '1900-01-01')) DESC, id DESC`, p),
    runQuery('SELECT id, horario_acesso_json FROM plano WHERE tenant_id = ? AND horario_acesso_json IS NOT NULL', [scope.tenant_id]),
    PoliticaService.obter(scope, 'acesso.tolerancia_dias'),
    PoliticaService.obter(scope, 'acesso.inadimplente_modo'),
  ]);
  const porAluno = agrupar(mensalidades, 'aluno_id');
  const vinculoDe = agrupar(vinculos, 'aluno_id');
  const alunoDe = new Map(alunos.map((a) => [Number(a.id), a]));
  const horarios = new Map(planos.map((x) => [Number(x.id), x.horario_acesso_json]));
  const politicas = { 'acesso.tolerancia_dias': tolerancia, 'acesso.inadimplente_modo': modo };
  const cobertura = await PendenciaService.dadosDaCobertura(mensalidades.filter(PendenciaService.podeTerCoberturaProporcional).map((m) => m.id));
  return {
    alunos,
    fonte: {
      aluno: async (id) => alunoDe.get(Number(id)),
      vinculo: async (id) => vinculoDe.get(Number(id))?.[0],
      mensalidades: async (id) => porAluno.get(Number(id)) || [],
      cobertura: (lista, hoje) => PendenciaService.aplicarCoberturaProporcional(lista, hoje, cobertura),
      politica: async (chave) => politicas[chave],
      horarioDoPlano: async (id) => horarios.get(Number(id)),
      encerrarContrato: async () => {}, // montar a copia so le
    },
    horarios,
  };
}

const meiaNoite = (dia) => instanteDeHorarioLocal(`${dia}T00:00`) || instanteDeHorarioLocal(`${dia}T01:00`);

// [{ ate, aberto }] do plano em cada dia. Os cortes vem das faixas; quem diz se
// esta aberto e o proprio HorarioPlanoService.
function trechosDoPlano(texto, dias) {
  const horario = HorarioPlanoService.ler(texto);
  if (!horario) return null;
  return dias.map(({ dia, inicio, fim }) => {
    const { dia: semana } = HorarioPlanoService.momentoLocal(new Date(inicio.getTime() + 12 * 3600000));
    const cortes = (horario[String(semana)] || []).flat().filter((h) => h !== '24:00' && h !== '00:00').map((h) => instanteDeHorarioLocal(`${dia}T${h}`)).filter(Boolean);
    const pontos = [inicio, ...cortes, fim].map(Number).sort((a, b) => a - b).filter((v, i, l) => i === 0 || v !== l[i - 1]);
    return pontos.slice(1).map((ate, i) => ({ ate, aberto: !HorarioPlanoService.foraDoHorario(texto, new Date(pontos[i])) }));
  });
}

// Trechos de um aluno: [[ate (segundos), entra (1 ou 0), motivo]], do inicio de
// hoje ao fim de amanha.
async function trechosDoAluno(aluno, dias, planos, scope, fonte) {
  const saida = [];
  const juntar = (ate, ok, motivo) => {
    const ultimo = saida.at(-1);
    const novo = [Math.round(ate / 1000), ok ? 1 : 0, motivo || null];
    if (ultimo && ultimo[1] === novo[1] && ultimo[2] === novo[2]) ultimo[0] = novo[0]; else saida.push(novo);
  };
  for (const [i, { fim, meio }] of dias.entries()) {
    const a = await AccessService.avaliarDia(aluno.id, { scope, agora: meio, fonte });
    const horario = a.ok && a.aluno?.plano_id ? planos.get(Number(a.aluno.plano_id)) : null;
    if (!horario) juntar(Number(fim), a.ok, a.motivo);
    else for (const t of horario[i]) juntar(t.ate, t.aberto, t.aberto ? a.motivo : 'fora_do_horario_plano');
  }
  return saida;
}

function diasDaCopia(agora) {
  const hoje = dataLocalISO(agora);
  return [hoje, somarDias(hoje, 1)].map((dia) => {
    const inicio = meiaNoite(dia);
    return { dia, inicio, fim: meiaNoite(somarDias(dia, 1)), meio: new Date(inicio.getTime() + 12 * 3600000) };
  });
}

const publicarAluno = (a, trechos) => ({ i: Number(a.id), n: a.nome, m: a.matricula || null, j: trechos });

async function montarAlunos(scope, agora = new Date()) {
  const { alunos, fonte, horarios } = await carregarFonte(scope);
  const dias = diasDaCopia(agora);
  const planos = new Map([...horarios].map(([id, texto]) => [id, trechosDoPlano(texto, dias)]).filter(([, t]) => t));
  // Quem saiu da academia nao vai para a recepcao, a nao ser que ainda tenha
  // cartao ou biometria ativos: ai a catraca precisa saber que nao entra.
  const comCredencial = new Set((await runQuery('SELECT DISTINCT aluno_id FROM access_credentials WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL', escopo(scope))).map((c) => Number(c.aluno_id)));
  const saida = [];
  for (const a of alunos) {
    if (String(a.status || '').toLowerCase() !== 'ativo' && !comCredencial.has(Number(a.id))) continue;
    saida.push(publicarAluno(a, await trechosDoAluno(a, dias, planos, scope, fonte)));
  }
  return saida.sort((x, y) => x.i - y.i);
}

// Um aluno so, na hora: usado quando a catraca nega e a internet esta no ar.
async function montarUmAluno(scope, alunoId, agora = new Date()) {
  const aluno = await runGet('SELECT id, nome, matricula, plano_id FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(alunoId) || 0, ...escopo(scope)]);
  if (!aluno) return null;
  const dias = diasDaCopia(agora);
  const plano = aluno.plano_id ? await runGet('SELECT horario_acesso_json FROM plano WHERE id = ? AND tenant_id = ?', [aluno.plano_id, scope.tenant_id]) : null;
  const trechos = trechosDoPlano(plano?.horario_acesso_json, dias);
  return publicarAluno(aluno, await trechosDoAluno(aluno, dias, new Map(trechos ? [[Number(aluno.plano_id), trechos]] : []), scope, FONTE_LEITURA));
}

const versaoDe = (copia) => crypto.createHash('sha256').update(JSON.stringify(copia)).digest('hex').slice(0, 32);

module.exports = { VALIDADE_MS, montarAlunos, montarUmAluno, versaoDe };

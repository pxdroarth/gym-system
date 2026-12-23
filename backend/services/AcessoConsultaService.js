// Consulta de entradas (bloco de 22/12/2026): filtro por aluno, periodo e
// resultado, com pagina, totais e hora de pico calculados no banco.
const { runQuery, runGet } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AlunoConsultaService = require('./AlunoConsultaService');
const { dataLocalISO } = require('../utils/dataLocal');
const { lerPaginacao } = require('../utils/paginacao');

const ORIGEM = `
  FROM acesso ac
  LEFT JOIN aluno a ON a.id = ac.aluno_id AND a.tenant_id = ac.tenant_id AND a.unit_id = ac.unit_id
`;
// Entrada por equipamento nao tem operador: mostra o nome do equipamento.
const CAMPOS = `ac.*, a.nome AS aluno_nome, a.matricula AS aluno_matricula,
  (SELECT d.nome FROM access_events e JOIN access_devices d ON d.id = e.device_id WHERE e.acesso_id = ac.id LIMIT 1) AS equipamento_nome`;
const ORDEM = (sentido) => `ORDER BY ac.data_operacao ${sentido}, datetime(ac.data_hora) ${sentido}, ac.id ${sentido}`;

function dia(valor, nome) {
  if (valor === undefined || valor === null || valor === '') return null;
  const texto = String(valor);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(Date.parse(texto))) {
    throw new AppError(`${nome} invalida (AAAA-MM-DD)`, 400, 'PERIODO_INVALIDO');
  }
  return texto;
}

function montarFiltro(scope, filtros = {}) {
  const partes = ['ac.tenant_id = ?', 'ac.unit_id = ?'];
  const params = [scope.tenant_id, scope.unit_id];
  const unico = dia(filtros.data, 'data');
  const de = unico || dia(filtros.data_inicial, 'data_inicial');
  const ate = unico || dia(filtros.data_final, 'data_final');
  if (de) { partes.push('ac.data_operacao >= ?'); params.push(de); }
  if (ate) { partes.push('ac.data_operacao <= ?'); params.push(ate); }
  if (['permitido', 'negado'].includes(filtros.resultado)) { partes.push('ac.resultado = ?'); params.push(filtros.resultado); }
  if (Number(filtros.aluno_id)) { partes.push('ac.aluno_id = ?'); params.push(Number(filtros.aluno_id)); }
  const termo = AlunoConsultaService.filtroTermo(filtros.termo);
  return { where: `WHERE ${partes.join(' AND ')}${termo.sql}`, params: [...params, ...termo.params] };
}

async function resumir({ where, params }) {
  const linhas = await runQuery(
    `SELECT ac.hora_operacao AS hora, ac.resultado, COUNT(*) AS total ${ORIGEM} ${where} GROUP BY ac.hora_operacao, ac.resultado`, params
  );
  const horas = new Map();
  let permitidos = 0;
  let total = 0;
  for (const l of linhas) {
    const n = Number(l.total);
    total += n;
    if (l.resultado === 'permitido') permitidos += n;
    if (l.hora === null || l.hora === undefined) continue;
    const h = horas.get(l.hora) || { hora: Number(l.hora), permitidos: 0, negados: 0 };
    h[l.resultado === 'permitido' ? 'permitidos' : 'negados'] += n;
    horas.set(l.hora, h);
  }
  const porHora = [...horas.values()].sort((a, b) => a.hora - b.hora);
  const pico = porHora.reduce((m, h) => (!m || h.permitidos + h.negados > m.permitidos + m.negados ? h : m), null);
  return { total, permitidos, negados: total - permitidos, hora_pico: pico ? pico.hora : null, por_hora: porHora };
}

async function listar(scope, filtros = {}) {
  const pag = lerPaginacao(filtros);
  const filtro = montarFiltro(scope, filtros);
  const sentido = filtros.ordem === 'asc' ? 'ASC' : 'DESC';
  if (!pag) return runQuery(`SELECT ${CAMPOS} ${ORIGEM} ${filtro.where} ${ORDEM(sentido)} LIMIT 200`, filtro.params);
  const resumo = await resumir(filtro);
  const data = await runQuery(`SELECT ${CAMPOS} ${ORIGEM} ${filtro.where} ${ORDEM(sentido)} LIMIT ? OFFSET ?`, [...filtro.params, pag.limite, pag.offset]);
  return { data, total: resumo.total, pagina: pag.pagina, limite: pag.limite, resumo };
}

// Painel inicial da unidade numa chamada so.
async function painel(scope) {
  const hoje = dataLocalISO();
  const [alunos, semCobertura, acessosHoje, ultimos] = await Promise.all([
    AlunoConsultaService.resumo(scope),
    AlunoConsultaService.semCobertura(scope, 3),
    resumir(montarFiltro(scope, { data: hoje })),
    runQuery(`SELECT ${CAMPOS} ${ORIGEM} WHERE ac.tenant_id = ? AND ac.unit_id = ? ${ORDEM('DESC')} LIMIT 6`, [scope.tenant_id, scope.unit_id]),
  ]);
  return { data: hoje, alunos, sem_cobertura: semCobertura, acessos_hoje: acessosHoje, ultimos_acessos: ultimos };
}

async function obter(scope, id) {
  return runGet('SELECT * FROM acesso WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
}

module.exports = { listar, painel, obter, montarFiltro };

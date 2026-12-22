// Consulta de alunos (bloco de 22/12/2026): situacao operacional e cobertura
// calculadas no banco, com busca, filtros, pagina e totais. Antes a tela
// baixava todos os alunos e todas as entradas da unidade para filtrar.
const { runQuery, runGet } = require('../dbHelper');
const { dataLocalISO } = require('../utils/dataLocal');
const { lerPaginacao } = require('../utils/paginacao');
const { normalizarBusca, contem } = require('../utils/busca');

const COM_DIA = 'WITH dia_operacional(hoje) AS (VALUES (?))';

const responsavelIdExpr = 'COALESCE(pa.responsavel_id, a.id)';
const coberturaInicioExpr = `
  COALESCE(
    NULLIF(NULLIF(m.data_inicio, ''), '0000-00-00'),
    NULLIF(NULLIF(m.vencimento, ''), '0000-00-00')
  )
`;
const coberturaFimExpr = `
  COALESCE(
    NULLIF(NULLIF(m.data_fim, ''), '0000-00-00'),
    NULLIF(NULLIF(m.vencimento, ''), '0000-00-00')
  )
`;

const coberturaPagaVigenteWhere = `
  m.aluno_id = ${responsavelIdExpr}
  AND m.tenant_id = a.tenant_id
  AND m.unit_id = a.unit_id
  AND m.status = 'pago'
  AND m.deleted_at IS NULL
  AND ${coberturaInicioExpr} IS NOT NULL
  AND ${coberturaFimExpr} IS NOT NULL
  AND (
    NULLIF(NULLIF(m.data_inicio, ''), '0000-00-00') IS NULL
    OR NULLIF(NULLIF(m.data_fim, ''), '0000-00-00') IS NULL
    OR DATE(${coberturaInicioExpr}) <= dia_operacional.hoje
  )
  AND DATE(${coberturaFimExpr}) >= dia_operacional.hoje
`;

const coberturaPagaVigenteOrder = `
  ORDER BY DATE(${coberturaFimExpr}) DESC, DATE(${coberturaInicioExpr}) DESC, m.id DESC
`;

const debitoVencido = `
  m.deleted_at IS NULL
  AND (
    m.status = 'vencido'
    OR (m.status IN ('em_aberto', 'parcial') AND DATE(NULLIF(m.vencimento, '0000-00-00')) < dia_operacional.hoje)
  )
`;

const mensalidadesAluno = `
  m.aluno_id = ${responsavelIdExpr} AND m.tenant_id = a.tenant_id AND m.unit_id = a.unit_id
`;

const statusMensalidadeExpr = `
  CASE
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${mensalidadesAluno} AND ${debitoVencido}) THEN 'atrasado'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${coberturaPagaVigenteWhere}) THEN 'em_dia'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${mensalidadesAluno} AND m.deleted_at IS NULL AND m.status = 'parcial') THEN 'parcial'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${mensalidadesAluno} AND m.deleted_at IS NULL AND m.status = 'em_aberto') THEN 'em_aberto'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${mensalidadesAluno} AND m.deleted_at IS NULL) THEN 'sem_cobertura_vigente'
    ELSE 'sem_mensalidade'
  END
`;

const statusOperacionalExpr = `
  CASE
    WHEN COALESCE(a.status, 'ativo') != 'ativo' OR pa.status = 'pendente_regularizacao' THEN 'inativo'
    WHEN EXISTS (
      SELECT 1 FROM aluno ar
      WHERE ar.id = pa.responsavel_id AND ar.tenant_id = a.tenant_id AND ar.unit_id = a.unit_id
        AND COALESCE(ar.status, 'ativo') != 'ativo'
    ) THEN 'inativo'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${mensalidadesAluno} AND ${debitoVencido}) THEN 'inativo'
    WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${coberturaPagaVigenteWhere}) THEN 'ativo'
    ELSE 'inativo'
  END
`;

const CAMPOS_E_ORIGEM = `
  SELECT a.*, pa.responsavel_id,
         CASE WHEN pa.responsavel_id IS NOT NULL THEN 1 ELSE 0 END AS eh_vinculado,
         ${statusMensalidadeExpr} AS mensalidade_status,
         ${statusOperacionalExpr} AS status_ativo,
         CASE
           WHEN EXISTS (
             SELECT 1
             FROM mensalidade m
             WHERE ${coberturaPagaVigenteWhere}
           ) THEN 1
           ELSE 0
         END AS cobertura_paga_vigente,
         CASE
           WHEN EXISTS (
             SELECT 1
             FROM mensalidade m
             WHERE ${coberturaPagaVigenteWhere}
           ) THEN 'cobertura_paga_vigente'
           ELSE 'sem_cobertura_paga_vigente'
         END AS cobertura_status,
         (
           SELECT m.id
           FROM mensalidade m
           WHERE ${coberturaPagaVigenteWhere}
           ${coberturaPagaVigenteOrder}
           LIMIT 1
         ) AS cobertura_mensalidade_id,
         (
           SELECT ${coberturaInicioExpr}
           FROM mensalidade m
           WHERE ${coberturaPagaVigenteWhere}
           ${coberturaPagaVigenteOrder}
           LIMIT 1
         ) AS cobertura_data_inicio,
         (
           SELECT ${coberturaFimExpr}
           FROM mensalidade m
           WHERE ${coberturaPagaVigenteWhere}
           ${coberturaPagaVigenteOrder}
           LIMIT 1
         ) AS cobertura_data_fim,
         CASE
           WHEN EXISTS (
             SELECT 1
             FROM mensalidade m
             WHERE ${coberturaPagaVigenteWhere}
           ) THEN 'mensalidade_paga_vigente'
           ELSE 'sem_mensalidade_paga_vigente'
         END AS cobertura_motivo,
         COALESCE(p.nome, 'Sem plano') AS plano_nome
  FROM aluno a
  CROSS JOIN dia_operacional
  LEFT JOIN plano_associado pa ON pa.aluno_id = a.id AND pa.tenant_id = a.tenant_id AND pa.unit_id = a.unit_id AND COALESCE(pa.status, 'ativo') != 'encerrado'
  LEFT JOIN plano p ON a.plano_id = p.id AND p.tenant_id = a.tenant_id
`;

const DO_ESCOPO = 'WHERE a.tenant_id = ? AND a.unit_id = ?';

// Nome (sem acento), matricula ou telefone.
function filtroTermo(termo) {
  const texto = normalizarBusca(termo);
  if (!texto) return { sql: '', params: [] };
  const digitos = texto.replace(/\D/g, '');
  const partes = ["COALESCE(a.nome_busca, LOWER(a.nome)) LIKE ? ESCAPE '\\'", "CAST(a.matricula AS TEXT) LIKE ? ESCAPE '\\'"];
  const params = [contem(texto), contem(texto)];
  if (digitos.length >= 4) {
    partes.push("REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(a.telefone, ''), '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?");
    params.push(`%${digitos}%`);
  }
  return { sql: ` AND (${partes.join(' OR ')})`, params };
}

async function pesquisar(scope, { termo, pagina = 1, limite = 15 } = {}) {
  const pag = lerPaginacao({ pagina: pagina || 1, limite: Math.min(50, Number(limite) || 15) });
  const filtro = filtroTermo(termo);
  const params = [scope.tenant_id, scope.unit_id, ...filtro.params];
  const { total } = await runGet(`SELECT COUNT(*) AS total FROM aluno a ${DO_ESCOPO}${filtro.sql}`, params);
  const alunos = await runQuery(
    `${COM_DIA} ${CAMPOS_E_ORIGEM} ${DO_ESCOPO}${filtro.sql} ORDER BY a.nome ASC, a.id ASC LIMIT ? OFFSET ?`,
    [dataLocalISO(), ...params, pag.limite, pag.offset]
  );
  return { alunos, total: Number(total), pagina: pag.pagina, limite: pag.limite };
}

// Totais da unidade inteira, sem os filtros da tela.
async function resumo(scope) {
  const r = await runGet(
    `${COM_DIA}
     SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN s.situacao = 'ativo' THEN 1 ELSE 0 END), 0) AS ativos,
            COALESCE(SUM(s.coberto), 0) AS com_cobertura
     FROM (
       SELECT ${statusOperacionalExpr} AS situacao,
              CASE WHEN EXISTS (SELECT 1 FROM mensalidade m WHERE ${coberturaPagaVigenteWhere}) THEN 1 ELSE 0 END AS coberto
       FROM aluno a
       CROSS JOIN dia_operacional
       LEFT JOIN plano_associado pa ON pa.aluno_id = a.id AND pa.tenant_id = a.tenant_id AND pa.unit_id = a.unit_id AND COALESCE(pa.status, 'ativo') != 'encerrado'
       ${DO_ESCOPO}
     ) s`,
    [dataLocalISO(), scope.tenant_id, scope.unit_id]
  );
  const total = Number(r.total);
  const ativos = Number(r.ativos);
  const cobertos = Number(r.com_cobertura);
  return { total, ativos, inativos: total - ativos, com_cobertura: cobertos, sem_cobertura: total - cobertos };
}

async function listar(scope, filtros = {}) {
  const pag = lerPaginacao(filtros);
  const base = [scope.tenant_id, scope.unit_id];
  if (!pag) {
    return runQuery(`${COM_DIA} ${CAMPOS_E_ORIGEM} ${DO_ESCOPO} ORDER BY a.id DESC LIMIT 200`, [dataLocalISO(), ...base]);
  }
  const termo = filtroTermo(filtros.termo);
  const dentro = [termo.sql];
  const params = [dataLocalISO(), ...base, ...termo.params];
  if (Number(filtros.plano_id)) { dentro.push(' AND a.plano_id = ?'); params.push(Number(filtros.plano_id)); }
  const fora = [];
  if (['ativo', 'inativo'].includes(filtros.status)) { fora.push('l.status_ativo = ?'); params.push(filtros.status); }
  if (['vigente', 'sem'].includes(filtros.cobertura)) { fora.push('l.cobertura_paga_vigente = ?'); params.push(filtros.cobertura === 'vigente' ? 1 : 0); }
  const consulta = `(${CAMPOS_E_ORIGEM} ${DO_ESCOPO}${dentro.join('')}) l ${fora.length ? `WHERE ${fora.join(' AND ')}` : ''}`;
  const { total } = await runGet(`${COM_DIA} SELECT COUNT(*) AS total FROM ${consulta}`, params);
  const sentido = filtros.ordem === 'desc' ? 'DESC' : 'ASC';
  const data = await runQuery(
    `${COM_DIA} SELECT l.*, (SELECT MAX(ac.data_hora) FROM acesso ac WHERE ac.aluno_id = l.id AND ac.tenant_id = l.tenant_id AND ac.unit_id = l.unit_id) AS ultimo_acesso
     FROM ${consulta} ORDER BY l.matricula ${sentido}, l.id ${sentido} LIMIT ? OFFSET ?`,
    [...params, pag.limite, pag.offset]
  );
  const planos = await runQuery(
    `SELECT DISTINCT p.id, p.nome FROM plano p JOIN aluno a ON a.plano_id = p.id AND a.tenant_id = p.tenant_id ${DO_ESCOPO} ORDER BY p.nome`, base
  );
  return { data, total: Number(total), pagina: pag.pagina, limite: pag.limite, resumo: await resumo(scope), planos };
}

async function obter(scope, id) {
  return runGet(`${COM_DIA} ${CAMPOS_E_ORIGEM} WHERE a.id = ? AND a.tenant_id = ? AND a.unit_id = ?`, [dataLocalISO(), id, scope.tenant_id, scope.unit_id]);
}

// Alunos sem cobertura paga, para o painel.
async function semCobertura(scope, limite = 3) {
  return runQuery(
    `${COM_DIA} SELECT l.* FROM (${CAMPOS_E_ORIGEM} ${DO_ESCOPO}) l WHERE l.cobertura_paga_vigente = 0 ORDER BY l.id DESC LIMIT ?`,
    [dataLocalISO(), scope.tenant_id, scope.unit_id, limite]
  );
}

// Alunos ativos que nao entram desde antes de `desde` (AAAA-MM-DD).
async function ausentes(scope, desde, limite) {
  return runQuery(
    `${COM_DIA} SELECT x.* FROM (
       SELECT l.id, l.nome, l.matricula, l.telefone, l.plano_nome, l.cobertura_data_fim,
              (SELECT MAX(ac.data_operacao) FROM acesso ac WHERE ac.aluno_id = l.id AND ac.tenant_id = l.tenant_id AND ac.unit_id = l.unit_id AND ac.resultado = 'permitido') AS ultima_entrada
       FROM (${CAMPOS_E_ORIGEM} ${DO_ESCOPO}) l WHERE l.status_ativo = 'ativo'
     ) x WHERE x.ultima_entrada IS NULL OR x.ultima_entrada < ?
     ORDER BY COALESCE(x.ultima_entrada, ''), x.nome LIMIT ?`,
    [dataLocalISO(), scope.tenant_id, scope.unit_id, desde, limite]
  );
}

module.exports = { ausentes, COM_DIA, debitoVencido, pesquisar, listar, resumo, obter, semCobertura, filtroTermo };

const express = require('express');
const router = express.Router();
const { runQuery, runGet, runTransaction } = require('../dbHelper');
const AuditService = require('../services/AuditService');
const FechamentoMensalService = require('../services/FechamentoMensalService');
const VinculoService = require('../services/VinculoService');
const { PERMISSIONS, USER_ROLES } = require('../constants/userRoles');
const { assertPermission, requirePermission } = require('../middlewares/requirePermission');
const { dataLocalISO } = require('../utils/dataLocal');
const { actorWithScope, requireScope } = require('../helpers/scope');

function toISODate(d) {
  if (!d) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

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

const baseSelect = `
  WITH dia_operacional(hoje) AS (VALUES (?))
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

router.get('/pesquisa', async (req, res) => {
  try {
    const scope = requireScope(req);
    const termo = String(req.query.termo || '').trim().toLowerCase();
    const pagina = Math.max(1, parseInt(req.query.pagina || '1'));
    const limite = Math.min(50, Math.max(1, parseInt(req.query.limite || '15')));
    const offset = (pagina - 1) * limite;

    let where = 'WHERE a.tenant_id = ? AND a.unit_id = ?';
    let params = [scope.tenant_id, scope.unit_id];
    if (termo) {
      where += ` AND (LOWER(a.nome) LIKE ? OR CAST(a.matricula AS TEXT) LIKE ?)`;
      params.push(`%${termo}%`, `%${termo}%`);
    }

    const totalRow = await runGet(`SELECT COUNT(*) AS total FROM aluno a ${where}`, params);
    const lista = await runQuery(
      `${baseSelect} ${where}
       ORDER BY a.nome ASC LIMIT ? OFFSET ?`,
      [dataLocalISO(), ...params, limite, offset]
    );

    res.json({ alunos: lista, total: totalRow.total, pagina, limite });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const rows = await runQuery(`
      ${baseSelect}
      WHERE a.tenant_id = ? AND a.unit_id = ?
      ORDER BY a.id DESC
    `, [dataLocalISO(), scope.tenant_id, scope.unit_id]);
    res.json(rows);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

// E-mail opcional (L04 sublote B): vazio grava nulo; preenchido precisa ter
// formato valido. Ausente no corpo da edicao mantem o atual.
function normalizarEmail(body) {
  if (!Object.prototype.hasOwnProperty.call(body || {}, 'email')) return { definido: false, valor: null };
  const valor = body.email == null ? '' : String(body.email).trim().toLowerCase();
  if (!valor) return { definido: true, valor: null };
  if (valor.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) {
    const erro = new Error('E-mail inválido');
    erro.statusCode = 400;
    erro.code = 'ALUNO_EMAIL_INVALIDO';
    throw erro;
  }
  return { definido: true, valor };
}

async function camposObrigatoriosFaltando(scope, { telefone, email }) {
  const PoliticaService = require('../services/PoliticaService');
  const faltando = [];
  if (await PoliticaService.obter(scope, 'cadastro.telefone_obrigatorio') && !String(telefone || '').trim()) faltando.push('telefone');
  if (await PoliticaService.obter(scope, 'cadastro.email_obrigatorio') && !email) faltando.push('e-mail');
  return faltando;
}

router.post('/', requirePermission(PERMISSIONS.ALUNOS_EDITAR), async (req, res, next) => {
  try {
    const scope = requireScope(req);
    let { nome, status, dia_vencimento, plano_id, telefone, data_nascimento } = req.body || {};

    if (!nome || !data_nascimento || plano_id === undefined || plano_id === null || plano_id === '' || dia_vencimento === undefined || dia_vencimento === null || dia_vencimento === '') {
      return res.status(400).json({ error: 'Campos obrigatórios faltando (nome, data_nascimento, plano_id, dia_vencimento)' });
    }

    const dv = Number(dia_vencimento);
    if (!dv || dv < 1 || dv > 31) {
      return res.status(400).json({ error: 'dia_vencimento inválido (1..31)' });
    }

    const planoIdFinal = Number(plano_id);
    if (Number.isNaN(planoIdFinal)) {
      return res.status(400).json({ error: 'plano_id inválido' });
    }

    const plano = await runGet('SELECT id FROM plano WHERE id = ? AND tenant_id = ?', [planoIdFinal, scope.tenant_id]);
    if (!plano) return res.status(400).json({ error: 'Plano não encontrado' });

    const dataNascISO = toISODate(data_nascimento);
    if (!dataNascISO) {
      return res.status(400).json({ error: 'data_nascimento inválida' });
    }

    let email;
    try {
      email = normalizarEmail(req.body);
    } catch (erro) {
      return res.status(400).json({ error: erro.message, code: erro.code });
    }

    // Politicas da unidade (09/12/2026): telefone e e-mail obrigatorios.
    const faltando = await camposObrigatoriosFaltando(scope, { telefone, email: email.valor });
    if (faltando.length) {
      return res.status(400).json({ error: `Campos obrigatórios nesta unidade: ${faltando.join(' e ')}`, code: 'ALUNO_CAMPO_OBRIGATORIO', campos: faltando });
    }

    const statusFinal = req.operator.papel === USER_ROLES.RECEPCAO
      ? 'ativo'
      : ((status || 'ativo') === 'inativo' ? 'inativo' : 'ativo');
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    const criado = await runTransaction(async (tx) => {
      const last = await tx.get(
        'SELECT MAX(matricula) AS ultima FROM aluno WHERE tenant_id = ? AND unit_id = ?',
        [scope.tenant_id, scope.unit_id]
      );
      const novaMatricula = (Number(last?.ultima) || 1000) + 1;
      const result = await tx.run(
        `INSERT INTO aluno (matricula, nome, status, dia_vencimento, plano_id, telefone, email, data_nascimento, tenant_id, unit_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [novaMatricula, String(nome).trim(), statusFinal, dv, planoIdFinal, telefone || null, email.valor, dataNascISO, scope.tenant_id, scope.unit_id]
      );
      await AuditService.logAction({
        actor, action: 'cadastrar_aluno', module: 'alunos', recordType: 'aluno',
        recordId: result.lastID, tenant_id: scope.tenant_id, unit_id: scope.unit_id,
      }, tx);
      return tx.get('SELECT * FROM aluno WHERE id = ?', [result.lastID]);
    });
    res.status(201).json(criado);
  } catch (error) {
    next(error);
  }
});

router.get('/:id/debito', async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    const scope = requireScope(req);
    const row = await runGet(
      `WITH dia_operacional(hoje) AS (VALUES (?))
       SELECT COUNT(*) AS total
       FROM mensalidade m CROSS JOIN dia_operacional
       WHERE tenant_id = ?
         AND unit_id = ?
         AND aluno_id = COALESCE((
           SELECT responsavel_id
           FROM plano_associado
           WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND COALESCE(status, 'ativo') != 'encerrado'
           LIMIT 1
         ), ?)
         AND ${debitoVencido}`,
      [dataLocalISO(), scope.tenant_id, scope.unit_id, id, scope.tenant_id, scope.unit_id, id]
    );
    res.json({ em_debito: row.total > 0 });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

router.put('/:id', requirePermission(PERMISSIONS.ALUNOS_EDITAR), async (req, res, next) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    let { nome, status, dia_vencimento, plano_id, telefone, data_nascimento } = req.body || {};

    if (!nome || !data_nascimento || plano_id === undefined || plano_id === null || plano_id === '' || dia_vencimento === undefined || dia_vencimento === null || dia_vencimento === '') {
      return res.status(400).json({ error: 'Campos obrigatórios faltando (nome, data_nascimento, plano_id, dia_vencimento)' });
    }

    const dv = Number(dia_vencimento);
    if (!dv || dv < 1 || dv > 31) {
      return res.status(400).json({ error: 'dia_vencimento inválido (1..31)' });
    }

    const planoIdFinal = Number(plano_id);
    if (Number.isNaN(planoIdFinal)) {
      return res.status(400).json({ error: 'plano_id inválido' });
    }

    const plano = await runGet('SELECT id FROM plano WHERE id = ? AND tenant_id = ?', [planoIdFinal, scope.tenant_id]);
    if (!plano) return res.status(400).json({ error: 'Plano não encontrado' });

    const dataNascISO = toISODate(data_nascimento);
    if (!dataNascISO) {
      return res.status(400).json({ error: 'data_nascimento inválida' });
    }

    let email;
    try {
      email = normalizarEmail(req.body);
    } catch (erro) {
      return res.status(400).json({ error: erro.message, code: erro.code });
    }

    // Politicas da unidade (09/12/2026): telefone e e-mail obrigatorios.
    const emailAtual = email.definido ? email.valor
      : (await runGet('SELECT email FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]))?.email || null;
    const faltando = await camposObrigatoriosFaltando(scope, { telefone, email: emailAtual });
    if (faltando.length) {
      return res.status(400).json({ error: `Campos obrigatórios nesta unidade: ${faltando.join(' e ')}`, code: 'ALUNO_CAMPO_OBRIGATORIO', campos: faltando });
    }

    const statusFinal = (status || 'ativo') === 'inativo' ? 'inativo' : 'ativo';
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);

    const atualizado = await runTransaction(async (tx) => {
      const antes = await tx.get('SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
      if (!antes) return null;

      const dependentes = await tx.all(
        `SELECT * FROM plano_associado
         WHERE responsavel_id = ?
           AND tenant_id = ?
           AND unit_id = ?
           AND COALESCE(status, 'ativo') = 'ativo'`,
        [id, scope.tenant_id, scope.unit_id]
      );
      const mudouPlano = Number(antes.plano_id) !== planoIdFinal;
      const mudouPlanoComDependentes = mudouPlano && dependentes.length > 0;

      const mudouStatus = status !== undefined && antes.status !== statusFinal;
      const mudouVencimento = Number(antes.dia_vencimento) !== dv;
      if (mudouStatus || mudouVencimento) {
        assertPermission(req, PERMISSIONS.ALUNOS_ALTERAR_STATUS_VENCIMENTO);
      }
      if (mudouPlano) {
        assertPermission(req, PERMISSIONS.ALUNOS_ALTERAR_PLANO_COM_DEPENDENTES);
      }

      if (mudouPlanoComDependentes) {
        await FechamentoMensalService.assertPeriodoEditavelPorData(
          dataLocalISO(),
          'mudanca de plano com dependentes',
          tx,
          scope
        );
      }

      const result = await tx.run(
        `UPDATE aluno
           SET nome = ?, status = ?, dia_vencimento = ?, plano_id = ?, telefone = ?, email = ?, data_nascimento = ?
         WHERE id = ?`,
        [String(nome).trim(), status === undefined ? antes.status : statusFinal, dv, planoIdFinal, telefone || null,
          email.definido ? email.valor : (antes.email || null), dataNascISO, id]
      );

      if (result.changes === 0) return null;

      // Rematricula depois de cancelamento ja vencido (16/12/2026): reativar o
      // aluno encerra o cancelamento antigo, senao o acesso seguiria barrado
      // como contrato cancelado e nenhum ciclo novo seria emitido.
      if (mudouStatus && statusFinal === 'ativo' && antes.cancelamento_efetivo_em && antes.cancelamento_efetivo_em < dataLocalISO()) {
        await tx.run('UPDATE aluno SET cancelamento_efetivo_em = NULL WHERE id = ?', [id]);
      }

      if (mudouPlanoComDependentes) {
        await VinculoService.marcarDependentesPendenteRegularizacao(id, actor, tx);
      }

      const depois = await tx.get('SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
      await AuditService.logAction({
        actor,
        action: mudouPlanoComDependentes ? 'alterar_aluno_e_regularizar_dependentes' : 'alterar_aluno',
        module: 'alunos',
        recordType: 'aluno',
        recordId: id,
        before: antes,
        after: depois,
        metadata: { mudou_plano_com_dependentes: mudouPlanoComDependentes },
      }, tx);

      return depois;
    });

    if (!atualizado) return res.status(404).json({ error: 'Aluno não encontrado' });
    res.json(atualizado);
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    const scope = requireScope(req);
    const row = await runGet(`
      ${baseSelect}
      WHERE a.id = ? AND a.tenant_id = ? AND a.unit_id = ?
    `, [dataLocalISO(), id, scope.tenant_id, scope.unit_id]);

    if (!row) return res.status(404).json({ error: 'Aluno não encontrado' });
    res.json(row);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

module.exports = router;

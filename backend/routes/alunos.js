const express = require('express');
const router = express.Router();
const { runGet, runTransaction } = require('../dbHelper');
const AlunoConsultaService = require('../services/AlunoConsultaService');
const AuditService = require('../services/AuditService');
const FechamentoMensalService = require('../services/FechamentoMensalService');
const VinculoService = require('../services/VinculoService');
const { PERMISSIONS, USER_ROLES } = require('../constants/userRoles');
const { assertPermission, requirePermission } = require('../middlewares/requirePermission');
const { dataLocalISO } = require('../utils/dataLocal');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { enviarLista } = require('../utils/paginacao');
const { normalizarBusca } = require('../utils/busca');

const { COM_DIA, debitoVencido } = AlunoConsultaService;

function toISODate(d) {
  if (!d) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

const enviarErro = (res, error) => res.status(error.statusCode || 500).json({ error: error.message, code: error.code });

// Busca curta (busca global, escolha de aluno em formularios).
router.get('/pesquisa', async (req, res) => {
  try {
    res.json(await AlunoConsultaService.pesquisar(requireScope(req), req.query || {}));
  } catch (error) {
    enviarErro(res, error);
  }
});

// Com `pagina`: busca, filtros e contagem no banco. Sem ela, a lista simples
// (ate 200 alunos, os mais recentes).
router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const r = await AlunoConsultaService.listar(scope, req.query || {});
    if (Array.isArray(r)) return enviarLista(res, r);
    return res.json(r);
  } catch (error) {
    return enviarErro(res, error);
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
        `INSERT INTO aluno (matricula, nome, nome_busca, status, dia_vencimento, plano_id, telefone, email, data_nascimento, tenant_id, unit_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [novaMatricula, String(nome).trim(), normalizarBusca(nome), statusFinal, dv, planoIdFinal, telefone || null, email.valor, dataNascISO, scope.tenant_id, scope.unit_id]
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
      `${COM_DIA}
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
           SET nome = ?, nome_busca = ?, status = ?, dia_vencimento = ?, plano_id = ?, telefone = ?, email = ?, data_nascimento = ?
         WHERE id = ?`,
        [String(nome).trim(), normalizarBusca(nome), status === undefined ? antes.status : statusFinal, dv, planoIdFinal, telefone || null,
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
    const row = await AlunoConsultaService.obter(scope, id);

    if (!row) return res.status(404).json({ error: 'Aluno não encontrado' });
    res.json(row);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

module.exports = router;

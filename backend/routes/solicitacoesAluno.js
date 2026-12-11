// Cancelamento e trancamento do aluno (10/12/2026): a recepcao pede, o gestor
// aprova ou recusa. Regras em services/SolicitacaoAlunoService.js.
const express = require('express');
const router = express.Router();
const SolicitacaoAlunoService = require('../services/SolicitacaoAlunoService');
const AuditService = require('../services/AuditService');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');

// Quem aprova tambem pode pedir (gestor, admin, dono): a fila exige o pedido.
const exigirAlguma = requirePermission(PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR);

const etapa = (fn, status = 200) => async (req, res, next) => {
  try {
    const scope = requireScope(req);
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    res.status(status).json(await fn(req, scope, actor));
  } catch (error) {
    next(error);
  }
};

router.get('/', exigirAlguma, etapa((req, scope) => SolicitacaoAlunoService.listar(scope, req.query || {})));
router.get('/previa', requirePermission(PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR), etapa((req, scope) => SolicitacaoAlunoService.previa(
  req.query.aluno_id, req.query.tipo, { inicio: req.query.inicio, dias: req.query.dias }, scope
)));
router.post('/', requirePermission(PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR), etapa((req, scope, actor) => SolicitacaoAlunoService.solicitar(
  req.body?.aluno_id, req.body?.tipo, req.body || {}, actor, scope
), 201));
router.post('/:id/aprovar', requirePermission(PERMISSIONS.ALUNOS_CONTRATO_APROVAR), etapa((req, scope, actor) => SolicitacaoAlunoService.decidir(
  req.params.id, true, req.body || {}, actor, scope
)));
router.post('/:id/recusar', requirePermission(PERMISSIONS.ALUNOS_CONTRATO_APROVAR), etapa((req, scope, actor) => SolicitacaoAlunoService.decidir(
  req.params.id, false, req.body || {}, actor, scope
)));

module.exports = router;

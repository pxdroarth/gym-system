// Caixa do turno por operador (L04, sublote E).
const express = require('express');
const router = express.Router();
const AppError = require('../errors/AppError');
const AuditService = require('../services/AuditService');
const CaixaService = require('../services/CaixaService');
const ConferenciaCaixaService = require('../services/ConferenciaCaixaService');
const { dataLocalISO } = require('../utils/dataLocal');
const { dataValida, somarDias } = require('../utils/calendario');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { PERMISSIONS, podeConfigurarUnidade } = require('../constants/userRoles');
const { requirePermission, assertActiveOperator } = require('../middlewares/requirePermission');

const ator = (req, scope) => actorWithScope(AuditService.getActorFromRequest(req), scope);
const etapa = (fn, status = 200) => async (req, res, next) => {
  try {
    const scope = requireScope(req);
    res.status(status).json(await fn(req, scope));
  } catch (error) {
    next(error);
  }
};

router.get('/politica', requirePermission(PERMISSIONS.CAIXA_OPERAR), etapa((req, scope) => CaixaService.obterPolitica(scope)));
router.patch('/politica', async (req, res, next) => {
  try {
    const operator = assertActiveOperator(req);
    const scope = requireScope(req);
    if (!podeConfigurarUnidade(operator.papel)) {
      throw new AppError('Somente o dono ou o admin da plataforma pode configurar a exigencia de caixa', 403, 'PERMISSAO_NEGADA');
    }
    res.json(await CaixaService.definirPolitica(req.body?.caixa_obrigatorio, ator(req, scope), scope));
  } catch (error) {
    next(error);
  }
});

router.get('/atual', requirePermission(PERMISSIONS.CAIXA_OPERAR), etapa((req, scope) => CaixaService.atual(ator(req, scope), scope)));
router.get('/', requirePermission(PERMISSIONS.CAIXA_OPERAR), etapa((req, scope) => CaixaService.listar(req.query || {}, ator(req, scope), scope)));
router.post('/abrir', requirePermission(PERMISSIONS.CAIXA_OPERAR), etapa((req, scope) => CaixaService.abrir(req.body || {}, ator(req, scope), scope), 201));
// Conferencia de um dia (padrao: ontem), a mesma conta da rotina da madrugada.
router.get('/conferencia-do-dia', requirePermission(PERMISSIONS.CAIXA_CONFERIR), etapa((req, scope) => {
  const dia = String(req.query.dia || somarDias(dataLocalISO(), -1));
  if (!dataValida(dia)) throw new AppError('Dia invalido', 400, 'DATA_INVALIDA');
  return ConferenciaCaixaService.conferirDia(scope, dia);
}));
router.get('/:id', requirePermission(PERMISSIONS.CAIXA_OPERAR), etapa((req, scope) => CaixaService.detalhe(req.params.id, ator(req, scope), scope)));
router.post('/:id/movimentos', requirePermission(PERMISSIONS.CAIXA_OPERAR),
  etapa((req, scope) => CaixaService.registrarMovimento(req.params.id, req.body || {}, ator(req, scope), scope), 201));
router.post('/:id/encerrar', requirePermission(PERMISSIONS.CAIXA_OPERAR),
  etapa((req, scope) => CaixaService.encerrar(req.params.id, req.body || {}, ator(req, scope), scope)));
router.post('/:id/conferir', requirePermission(PERMISSIONS.CAIXA_CONFERIR),
  etapa((req, scope) => CaixaService.conferir(req.params.id, req.body || {}, ator(req, scope), scope)));

module.exports = router;

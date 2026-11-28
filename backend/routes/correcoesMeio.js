// Correcao do meio registrado (L04, sublote F).
const express = require('express');
const router = express.Router();
const AuditService = require('../services/AuditService');
const CorrecaoMeioService = require('../services/CorrecaoMeioService');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');

router.get('/', requirePermission(PERMISSIONS.MEIO_CORRIGIR), async (req, res, next) => {
  try {
    res.json(await CorrecaoMeioService.listar(requireScope(req), req.query || {}));
  } catch (error) {
    next(error);
  }
});

router.post('/', requirePermission(PERMISSIONS.MEIO_CORRIGIR), async (req, res, next) => {
  try {
    const scope = requireScope(req);
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    res.status(201).json(await CorrecaoMeioService.corrigir(req.body || {}, actor, scope));
  } catch (error) {
    next(error);
  }
});

module.exports = router;

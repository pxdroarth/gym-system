const express = require('express');
const router = express.Router();
const UnitService = require('../services/UnitService');
const EncargoAtrasoService = require('../services/EncargoAtrasoService');
const { runGet, runTransaction } = require('../dbHelper');
const AuditService = require('../services/AuditService');
const AppError = require('../errors/AppError');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { PERMISSIONS, podeConfigurarUnidade } = require('../constants/userRoles');
const { assertActiveOperator, requirePermission } = require('../middlewares/requirePermission');

function escopoDono(req) {
  assertActiveOperator(req);
  const scope = requireScope(req);
  if (!podeConfigurarUnidade(req.operator.papel)) {
    throw new AppError('Somente o dono ou o admin da plataforma pode configurar a politica de retorno', 403, 'PERMISSAO_NEGADA');
  }
  return scope;
}

router.get('/politica-retorno', async (req, res, next) => {
  try {
    // Leitura para a tela de Configuracoes, como encargos e politicas.
    assertActiveOperator(req);
    const scope = requireScope(req);
    const unit = await runGet('SELECT politica_retorno_mensal FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
    res.json({ politica: unit.politica_retorno_mensal || 'proporcional', configurada: !!unit.politica_retorno_mensal });
  } catch (error) {
    next(error);
  }
});

router.patch('/politica-retorno', async (req, res, next) => {
  try {
    const scope = escopoDono(req);
    const politica = req.body?.politica;
    if (!['integral', 'proporcional'].includes(politica)) {
      throw new AppError('Politica de retorno invalida', 400, 'POLITICA_RETORNO_INVALIDA');
    }
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    await runTransaction(async (tx) => {
      const before = await tx.get('SELECT politica_retorno_mensal FROM unit WHERE id = ? AND tenant_id = ?', [scope.unit_id, scope.tenant_id]);
      await tx.run('UPDATE unit SET politica_retorno_mensal = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?',
        [politica, scope.unit_id, scope.tenant_id]);
      await AuditService.logAction({
        actor, action: 'configurar_politica_retorno', module: 'unidades', recordType: 'unit',
        recordId: scope.unit_id, before, after: { politica_retorno_mensal: politica },
        ...scope,
      }, tx);
    });
    res.json({ politica, configurada: true });
  } catch (error) {
    next(error);
  }
});

// FIN-10: encargos por atraso da unidade. Qualquer operador da unidade le
// (a tela de Configuracoes mostra em modo leitura); so o dono altera.
router.get('/encargos', async (req, res, next) => {
  try {
    assertActiveOperator(req);
    const scope = requireScope(req);
    res.json(await EncargoAtrasoService.obterConfig(scope));
  } catch (error) {
    next(error);
  }
});

router.patch('/encargos', async (req, res, next) => {
  try {
    assertActiveOperator(req);
    const scope = requireScope(req);
    if (!podeConfigurarUnidade(req.operator.papel)) {
      throw new AppError('Somente o dono ou o admin da plataforma pode configurar multa e juros', 403, 'PERMISSAO_NEGADA');
    }
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    res.json(await EncargoAtrasoService.salvarConfig(req.body || {}, actor, scope));
  } catch (error) {
    next(error);
  }
});

router.get('/me', async (req, res, next) => {
  try {
    if (!req.operator || req.operator.blocked) {
      return res.status(401).json({
        ok: false,
        error: 'Operador nao autenticado',
        code: 'OPERADOR_NAO_AUTENTICADO',
      });
    }

    res.json({
      ok: true,
      data: {
        currentUnit: req.scope?.currentUnit || null,
        allowedUnits: await UnitService.listAllowedUnits(req.operator.id),
      },
    });
  } catch (error) {
    next(error);
  }
});

// Unidades da propria Rede: o dono ve todas e cria (22/12/2026).
router.get('/rede', requirePermission(PERMISSIONS.UNIDADES_CRIAR), async (req, res, next) => {
  try { res.json(await UnitService.listUnitsByTenant(requireScope(req).tenant_id)); } catch (error) { next(error); }
});

router.post('/', requirePermission(PERMISSIONS.UNIDADES_CRIAR), async (req, res, next) => {
  try {
    const scope = requireScope(req);
    res.status(201).json(await UnitService.criarUnidade(req.body || {}, scope, actorWithScope(AuditService.getActorFromRequest(req), scope)));
  } catch (error) { next(error); }
});

router.get('/tenant/:tenantId', requirePermission(PERMISSIONS.PLATFORM_TENANT_CONFIGURAR), async (req, res, next) => {
  try {
    res.json({ ok: true, data: await UnitService.listUnitsByTenant(req.params.tenantId) });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', requirePermission(PERMISSIONS.PLATFORM_TENANT_CONFIGURAR), async (req, res, next) => {
  try {
    const unit = await UnitService.atualizarUnitBasica(req.params.id, req.body || {}, req.operator);
    res.json({ ok: true, data: unit, message: 'Unidade atualizada com sucesso' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;

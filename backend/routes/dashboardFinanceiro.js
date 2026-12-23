const express = require('express');
const router = express.Router();
const db = require('../dbHelper');
const { sincronizarFinanceiro } = require('../services/FinanceService');
const { calcularKpisFinanceiros } = require('../services/FinanceiroKpiService');
const { requireScope } = require('../helpers/scope');
const { responderErro } = require('../helpers/responderErro');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');

router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const contas = await db.runQuery(
      `SELECT * FROM conta_financeira
       WHERE origem = 'conta_financeira' AND tenant_id = ? AND unit_id = ?
       ORDER BY data_lancamento DESC`,
      [scope.tenant_id, scope.unit_id]
    );
    res.json(contas);
  } catch (error) {
    responderErro(res, error);
  }
});

router.get('/kpis', async (req, res) => {
  try {
    const scope = requireScope(req);
    const data = await calcularKpisFinanceiros(req.query || {}, scope);
    res.json(data);
  } catch (error) {
    responderErro(res, error);
  }
});

router.post('/sincronizar', requirePermission(PERMISSIONS.FINANCEIRO_SINCRONIZAR), async (req, res) => {
  try {
    const scope = requireScope(req);
    const resumo = await sincronizarFinanceiro(scope);
    res.json({ ok: true, message: 'Sincronizacao executada com sucesso!', resumo });
  } catch (e) {
    responderErro(res, e);
  }
});

module.exports = router;

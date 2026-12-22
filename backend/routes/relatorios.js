// Relatorios (22/12/2026). A permissao depende do relatorio: ver RelatorioService.
const express = require('express');
const RelatorioService = require('../services/RelatorioService');
const { requireScope } = require('../helpers/scope');
const { assertActiveOperator } = require('../middlewares/requirePermission');

const router = express.Router();

router.get('/', (req, res, next) => {
  try {
    res.json(RelatorioService.catalogo(assertActiveOperator(req).papel));
  } catch (error) {
    next(error);
  }
});

router.get('/:chave', async (req, res, next) => {
  try {
    const { papel } = assertActiveOperator(req);
    res.json(await RelatorioService.gerar(req.params.chave, papel, requireScope(req), req.query));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
